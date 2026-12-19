import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  Sheet,
  SkeletonList,
  Text,
  TextField,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { NotificationStore, type PendingNotification } from '../../src/services/notificationStore';
import {
  AutomationHistoryService,
  formatRunResultPreview,
  parseRunDetailRows,
  type AutomationLog,
  type RunDetailStatusTone,
} from '../../src/services/automationHistory';
import {
  transactionAmount,
  transactionKind,
  useTransactionDrafts,
  useTransactionFeed,
  type Transaction,
} from '../../src/hooks/useQueries';
import {
  getActiveAiParserInfo,
  runAgenticQueueProcessing,
  type ActiveAiParserInfo,
  type DraftedEntrySummary,
} from '../../src/services/aiParser';
import {
  extractNotificationContent,
  loadNotificationFilterSettings,
  shouldCaptureNotification,
} from '../../src/services/notificationFilter';
import { relativeDay } from '../../src/lib/format';
import { minor } from '../../src/lib/money';
import { useAlert } from '../../src/context/AlertContext';
import { DraftAccountProposalsSection } from '../../src/features/automation/DraftAccountProposalsSection';
import { useDraftAccountProposals } from '../../src/features/automation/useAccountProposals';

type Tab = 'PENDING' | 'HISTORY';
type HistoryFilter = 'ALL' | 'POSTED' | 'DRAFTED' | 'FAILED' | 'IGNORED';
type DerivedLogStatus = 'POSTED' | 'DRAFTED' | 'VOIDED' | 'FAILED' | 'IGNORED';

interface ResolvedHistoryItem {
  log: AutomationLog;
  derivedStatus: DerivedLogStatus;
  linkedTransactions: Transaction[];
  primaryTxId?: number;
  summaryLine: string;
}

function formatAlertTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = relativeDay(iso, locale);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}

function deriveLogStatus(
  log: AutomationLog,
  txById: Map<number, Transaction>,
): { status: DerivedLogStatus; linked: Transaction[]; primaryTxId?: number } {
  const ids = Array.isArray(log.transactionIds) ? log.transactionIds : [];
  const linked = ids
    .map((id) => txById.get(id))
    .filter((tx): tx is Transaction => Boolean(tx));

  if (linked.some((tx) => tx.status === 'COMPLETED')) {
    const firstPosted = linked.find((tx) => tx.status === 'COMPLETED');
    return { status: 'POSTED', linked, primaryTxId: firstPosted?.id ?? ids[0] };
  }
  if (linked.some((tx) => tx.status === 'DRAFT')) {
    const firstDraft = linked.find((tx) => tx.status === 'DRAFT');
    return { status: 'DRAFTED', linked, primaryTxId: firstDraft?.id ?? ids[0] };
  }
  if (linked.length > 0 && linked.every((tx) => tx.status === 'VOIDED')) {
    return { status: 'VOIDED', linked, primaryTxId: ids[0] };
  }
  if (ids.length > 0) {
    return { status: 'DRAFTED', linked, primaryTxId: ids[0] };
  }
  if (log.status === 'FAILED') return { status: 'FAILED', linked: [] };
  if (log.status === 'SUCCESS' || log.status === 'PARTIAL') {
    return { status: 'DRAFTED', linked: [] };
  }
  return { status: 'IGNORED', linked: [] };
}

function formatSummaryPreview(log: AutomationLog): string {
  const summaries = (log.details?.draftedSummaries ?? []) as DraftedEntrySummary[];
  if (Array.isArray(summaries) && summaries.length > 0) {
    return summaries
      .slice(0, 2)
      .map((s) => (s.amount ? `₹${s.amount.toLocaleString('en-IN')} ${s.description}` : s.description))
      .join(', ');
  }
  return formatRunResultPreview(log.result);
}

export default function AutomationHubScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors, locale } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('PENDING');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [parserInfo, setParserInfo] = useState<ActiveAiParserInfo | null>(null);
  const [pending, setPending] = useState<PendingNotification[]>([]);
  const [history, setHistory] = useState<AutomationLog[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [appFilter, setAppFilter] = useState<string>('ALL');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('ALL');
  const [activeLogSheet, setActiveLogSheet] = useState<ResolvedHistoryItem | null>(null);

  const draftsQuery = useTransactionDrafts();
  const feedQuery = useTransactionFeed({ limit: 200 });
  const { count: accountProposalCount, reload: reloadProposals } = useDraftAccountProposals();

  const txById = useMemo(() => {
    const map = new Map<number, Transaction>();
    for (const tx of feedQuery.data ?? []) {
      map.set(tx.id, tx);
    }
    for (const tx of draftsQuery.data?.data ?? []) {
      map.set(tx.id, tx);
    }
    return map;
  }, [feedQuery.data, draftsQuery.data?.data]);

  const loadData = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const [rawPending, logs, activeAi, whitelistedApps, ignoredApps, filterSettings] =
          await Promise.all([
            NotificationStore.getPending(),
            AutomationHistoryService.getLogs(),
            getActiveAiParserInfo(),
            NotificationStore.getWhitelistedApps(),
            NotificationStore.getIgnoredApps(),
            loadNotificationFilterSettings(),
          ]);
        await reloadProposals();

        // Keep ONLY keyword-matched items from selected apps in the Queue; purge stale mismatches.
        const staleIds: string[] = [];
        const matchedPending: PendingNotification[] = [];
        const whitelistedPackages = whitelistedApps.map((a) => a.packageName);
        for (const entry of rawPending) {
          const extracted = entry.fullData
            ? extractNotificationContent(entry.fullData)
            : { packageName: entry.packageName, title: entry.title, text: entry.text, subText: '' };
          const check = shouldCaptureNotification({
            packageName: extracted.packageName || entry.packageName,
            title: extracted.title || entry.title,
            text: extracted.text || entry.text,
            subText: extracted.subText,
            whitelistedPackages,
            ignoredPackages: ignoredApps,
            keywords: filterSettings.keywords,
            keywordFilterEnabled: filterSettings.keywordFilterEnabled,
          });
          if (check.capture) {
            matchedPending.push({
              ...entry,
              matchedKeyword: entry.matchedKeyword || check.matchedKeyword,
            });
          } else {
            staleIds.push(entry.id);
          }
        }
        if (staleIds.length > 0) {
          await NotificationStore.removePending(staleIds);
        }

        setPending(matchedPending);
        setHistory(logs);
        setParserInfo(activeAi);
      } catch {
        snackbar.show({ message: 'Could not read captured notifications', tone: 'expense' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [reloadProposals, snackbar],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void getActiveAiParserInfo().then(setParserInfo).catch(() => undefined);
      void loadData({ silent: true });
    }, [loadData]),
  );

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runProcessingForIds = async (ids: string[]) => {
    if (ids.length === 0) {
      snackbar.show({ message: 'Select at least one notification first' });
      return;
    }
    setProcessing(true);
    setProcessingId(ids.length === 1 ? ids[0] : null);
    setProgressLabel('Starting fynd.money AI agent…');
    try {
      const activeAi = await getActiveAiParserInfo();
      setParserInfo(activeAi);
      if (!activeAi.ready) {
        snackbar.show({ message: activeAi.setupHint, tone: 'expense' });
        return;
      }

      const result = await runAgenticQueueProcessing({
        notificationIds: ids,
        onStatus: (status) => setProgressLabel(status),
      });

      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });

      if (result.draftedCount > 0 || result.accountProposalCount > 0) {
        void queryClient.invalidateQueries({ queryKey: ['transactions'] });
        void queryClient.invalidateQueries({ queryKey: ['accounts'] });
        void queryClient.invalidateQueries({ queryKey: ['networth'] });
        const total = result.draftedCount + result.accountProposalCount;
        snackbar.show({
          message:
            total === 1
              ? 'Entry drafted — approve to post it'
              : `${total} entries drafted — approve to post them`,
          tone: 'income',
        });
      } else {
        snackbar.show({
          message: result.reply || 'No financial transactions found in those alerts',
        });
      }
      await loadData({ silent: true });
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Processing failed. Check AI Settings.';
      snackbar.show({ message, tone: 'expense' });
    } finally {
      setProcessing(false);
      setProcessingId(null);
      setProgressLabel(null);
    }
  };

  const removePending = async (id: string) => {
    await NotificationStore.removePending([id]);
    setSelected((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    await loadData({ silent: true });
  };

  const clearPending = () => {
    showAlert('Clear queue', `Discard all ${pending.length} matched alerts from the queue?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          await NotificationStore.clearPending();
          setSelected(new Set());
          await loadData({ silent: true });
        },
      },
    ]);
  };

  const clearHistory = () => {
    showAlert('Clear history', 'This removes local capture history logs. Rules and transactions stay intact.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await AutomationHistoryService.clearLogs();
          await loadData({ silent: true });
        },
      },
    ]);
  };

  const appCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of pending) {
      const label = item.appName || item.packageName;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [pending]);

  const filteredPending = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pending.filter((entry) => {
      const appLabel = entry.appName || entry.packageName;
      if (appFilter !== 'ALL' && appLabel !== appFilter) return false;
      if (!q) return true;
      return `${appLabel} ${entry.title} ${entry.text} ${entry.matchedKeyword ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [pending, appFilter, searchQuery]);

  const resolvedHistory = useMemo<ResolvedHistoryItem[]>(
    () =>
      history.map((log) => {
        const derived = deriveLogStatus(log, txById);
        return {
          log,
          derivedStatus: derived.status,
          linkedTransactions: derived.linked,
          primaryTxId: derived.primaryTxId,
          summaryLine: formatSummaryPreview(log),
        };
      }),
    [history, txById],
  );

  const historyCounts = useMemo(() => {
    const counts: Record<HistoryFilter, number> = {
      ALL: resolvedHistory.length,
      POSTED: 0,
      DRAFTED: 0,
      FAILED: 0,
      IGNORED: 0,
    };
    for (const item of resolvedHistory) {
      if (item.derivedStatus === 'POSTED') counts.POSTED += 1;
      else if (item.derivedStatus === 'DRAFTED') counts.DRAFTED += 1;
      else if (item.derivedStatus === 'FAILED') counts.FAILED += 1;
      else if (item.derivedStatus === 'IGNORED') counts.IGNORED += 1;
    }
    return counts;
  }, [resolvedHistory]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resolvedHistory.filter((item) => {
      if (historyFilter !== 'ALL' && item.derivedStatus !== historyFilter) return false;
      if (!q) return true;
      return `${item.log.notificationText} ${item.log.result} ${item.summaryLine}`
        .toLowerCase()
        .includes(q);
    });
  }, [resolvedHistory, historyFilter, searchQuery]);

  const openHistoryItem = (item: ResolvedHistoryItem) => {
    if (item.linkedTransactions.length === 1) {
      router.push({ pathname: '/edit-transaction/[id]', params: { id: item.linkedTransactions[0].id } });
      return;
    }
    if (item.linkedTransactions.length === 0 && item.primaryTxId) {
      router.push({ pathname: '/edit-transaction/[id]', params: { id: item.primaryTxId } });
      return;
    }
    setActiveLogSheet(item);
  };

  const allVisibleSelected =
    filteredPending.length > 0 && filteredPending.every((entry) => selected.has(entry.id));
  const totalDraftsReady = (draftsQuery.data?.total ?? 0) + accountProposalCount;

  const badgeTone = (status: DerivedLogStatus): { bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap; label: string } => {
    switch (status) {
      case 'POSTED':
        return { bg: alpha(colors.income, 0.14), fg: colors.income, icon: 'checkmark-circle', label: 'Posted' };
      case 'DRAFTED':
        return { bg: alpha(colors.warning, 0.16), fg: colors.warning, icon: 'document-text-outline', label: 'Drafted' };
      case 'VOIDED':
        return { bg: alpha(colors.mutedForeground, 0.14), fg: colors.mutedForeground, icon: 'ban-outline', label: 'Voided' };
      case 'FAILED':
        return { bg: alpha(colors.expense, 0.14), fg: colors.expense, icon: 'alert-circle-outline', label: 'Failed' };
      default:
        return { bg: alpha(colors.mutedForeground, 0.12), fg: colors.mutedForeground, icon: 'remove-circle-outline', label: 'Ignored' };
    }
  };

  const detailToneMeta = (
    tone: RunDetailStatusTone,
  ): { bg: string; fg: string; label: string } => {
    switch (tone) {
      case 'drafted':
        return { bg: alpha(colors.income, 0.14), fg: colors.income, label: 'Drafted' };
      case 'already_drafted':
        return { bg: alpha(colors.primary, 0.14), fg: colors.primaryStrong, label: 'Already drafted' };
      case 'needs_account':
        return { bg: alpha(colors.warning, 0.16), fg: colors.warning, label: 'Needs account' };
      case 'failed':
        return { bg: alpha(colors.expense, 0.14), fg: colors.expense, label: 'Failed' };
      case 'skipped':
        return { bg: alpha(colors.mutedForeground, 0.14), fg: colors.mutedForeground, label: 'Skipped' };
      default:
        return { bg: alpha(colors.mutedForeground, 0.1), fg: colors.mutedForeground, label: 'Note' };
    }
  };

  const parsedActiveLog = useMemo(
    () => (activeLogSheet ? parseRunDetailRows(activeLogSheet.log.result) : null),
    [activeLogSheet],
  );

  return (
    <Screen
      title="Alert Capture"
      eyebrow="AI notification parser"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void Promise.all([draftsQuery.refetch(), feedQuery.refetch(), loadData({ silent: true })]);
      }}
      right={
        <Button
          label="Rules"
          variant="outline"
          size="sm"
          icon="settings-outline"
          onPress={() => router.push('/automation/settings')}
        />
      }
      headerExtra={
        <View style={{ gap: space.md }}>
          <View style={styles.kpiRow}>
            <Pressable
              onPress={() => setTab('PENDING')}
              style={[
                styles.kpiTile,
                { backgroundColor: colors.card, borderColor: tab === 'PENDING' ? alpha(colors.primary, 0.45) : colors.border },
              ]}
            >
              <Text variant="h2" tabular color={pending.length > 0 ? colors.primaryStrong : colors.foreground}>
                {pending.length}
              </Text>
              <Text variant="caption" tone="muted">Queued</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/(tabs)/transactions?view=drafts')}
              style={[
                styles.kpiTile,
                { backgroundColor: colors.card, borderColor: totalDraftsReady > 0 ? alpha(colors.warning, 0.45) : colors.border },
              ]}
            >
              <Text variant="h2" tabular color={totalDraftsReady > 0 ? colors.warning : colors.foreground}>
                {totalDraftsReady}
              </Text>
              <Text variant="caption" tone="muted">To approve</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setTab('HISTORY');
                setHistoryFilter('POSTED');
              }}
              style={[
                styles.kpiTile,
                { backgroundColor: colors.card, borderColor: tab === 'HISTORY' && historyFilter === 'POSTED' ? alpha(colors.income, 0.45) : colors.border },
              ]}
            >
              <Text variant="h2" tabular color={historyCounts.POSTED > 0 ? colors.income : colors.foreground}>
                {historyCounts.POSTED}
              </Text>
              <Text variant="caption" tone="muted">Posted</Text>
            </Pressable>
          </View>

          <SegmentedControl<Tab>
            variant="tabs"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setSearchQuery('');
            }}
            accessibilityLabel="Queue or history"
            options={[
              { value: 'PENDING', label: 'Queue', count: pending.length + accountProposalCount },
              { value: 'HISTORY', label: 'History', count: history.length },
            ]}
          />
        </View>
      }
    >
      {loading ? (
        <SkeletonList rows={5} />
      ) : (
        <View style={{ gap: space.md }}>
          {/* Quick AI status & shortcut strip */}
          <Card padding={space.md} style={{ gap: space.sm }}>
            <View style={styles.statusRow}>
              <View style={styles.statusLeft}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: parserInfo?.ready ? colors.income : colors.warning },
                  ]}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="label" numberOfLines={1}>
                    {parserInfo?.ready ? 'AI parser ready' : 'Add an AI key to auto-draft'}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {parserInfo?.label ?? 'Checking configuration…'}
                  </Text>
                </View>
              </View>
              <Button
                label={parserInfo?.ready ? 'Engine' : 'Connect'}
                variant="tonal"
                size="sm"
                onPress={() => router.push('/automation/engine-cloud')}
              />
            </View>
            <View style={styles.shortcutRow}>
              <Chip label="Apps" icon="apps-outline" compact onPress={() => router.push('/automation/alert-apps')} />
              <Chip label="Keywords" icon="funnel-outline" compact onPress={() => router.push('/automation/keywords')} />
              <Chip label="Drafts" icon="checkmark-done-outline" compact onPress={() => router.push('/(tabs)/transactions?view=drafts')} />
            </View>
          </Card>

          <TextField
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={
              tab === 'PENDING'
                ? 'Search app, keyword, or alert text…'
                : 'Search history runs, amounts, or status…'
            }
            icon="search"
          />

          {tab === 'PENDING' ? (
            <View style={{ gap: space.md }}>
              {totalDraftsReady > 0 ? (
                <Card
                  padding={space.md}
                  style={{
                    borderColor: alpha(colors.primary, 0.3),
                    backgroundColor: alpha(colors.primary, 0.06),
                  }}
                >
                  <View style={styles.bannerRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text variant="label" color={colors.primaryStrong}>
                        {totalDraftsReady} {totalDraftsReady === 1 ? 'entry drafted' : 'entries drafted'} · approve to post
                      </Text>
                      <Text variant="caption" tone="muted">
                        {draftsQuery.data?.total ?? 0} draft{(draftsQuery.data?.total ?? 0) === 1 ? '' : 's'}
                        {accountProposalCount > 0 ? ` · ${accountProposalCount} with new draft account${accountProposalCount === 1 ? '' : 's'}` : ''}
                      </Text>
                    </View>
                    <Button
                      label="Review"
                      size="sm"
                      variant="filled"
                      onPress={() => router.push('/(tabs)/transactions?view=drafts')}
                    />
                  </View>
                </Card>
              ) : null}

              <DraftAccountProposalsSection />

              {pending.length > 0 ? (
                <View style={{ gap: space.sm }}>
                  {appCounts.length > 1 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.filterRow}
                    >
                      <Chip
                        label={`All (${pending.length})`}
                        compact
                        selected={appFilter === 'ALL'}
                        onPress={() => setAppFilter('ALL')}
                      />
                      {appCounts.map(([appLabel, count]) => (
                        <Chip
                          key={appLabel}
                          label={`${appLabel} (${count})`}
                          compact
                          selected={appFilter === appLabel}
                          onPress={() => setAppFilter(appFilter === appLabel ? 'ALL' : appLabel)}
                        />
                      ))}
                    </ScrollView>
                  ) : null}

                  <SectionHeader
                    title={`Matched alerts (${filteredPending.length})`}
                    hint="Only keyword-matched notifications appear here"
                  />

                  <View style={styles.actionBar}>
                    <Chip
                      label={allVisibleSelected ? 'Clear selection' : 'Select all'}
                      icon={allVisibleSelected ? 'checkbox' : 'square-outline'}
                      compact
                      selected={allVisibleSelected}
                      onPress={() => {
                        if (allVisibleSelected) {
                          setSelected(new Set());
                        } else {
                          setSelected(new Set(filteredPending.map((e) => e.id)));
                        }
                      }}
                    />
                    {selected.size > 0 ? <Chip label={`${selected.size} selected`} compact /> : null}
                    <View style={{ flex: 1 }} />
                    <Button label="Discard all" variant="ghost" size="sm" onPress={clearPending} />
                  </View>

                  {filteredPending.length === 0 ? (
                    <EmptyState
                      icon="search-outline"
                      title="No matching alerts"
                      body="Try clearing the search query or switching the app filter above."
                    />
                  ) : (
                    <View style={{ gap: space.sm }}>
                      {filteredPending.map((entry) => {
                        const isPicked = selected.has(entry.id);
                        const isBusyOne = processing && processingId === entry.id;
                        const detailToneMeta = (
    tone: RunDetailStatusTone,
  ): { bg: string; fg: string; label: string } => {
    switch (tone) {
      case 'drafted':
        return { bg: alpha(colors.income, 0.14), fg: colors.income, label: 'Drafted' };
      case 'already_drafted':
        return { bg: alpha(colors.primary, 0.14), fg: colors.primaryStrong, label: 'Already drafted' };
      case 'needs_account':
        return { bg: alpha(colors.warning, 0.16), fg: colors.warning, label: 'Needs account' };
      case 'failed':
        return { bg: alpha(colors.expense, 0.14), fg: colors.expense, label: 'Failed' };
      case 'skipped':
        return { bg: alpha(colors.mutedForeground, 0.14), fg: colors.mutedForeground, label: 'Skipped' };
      default:
        return { bg: alpha(colors.mutedForeground, 0.1), fg: colors.mutedForeground, label: 'Note' };
    }
  };

  const parsedActiveLog = useMemo(
    () => (activeLogSheet ? parseRunDetailRows(activeLogSheet.log.result) : null),
    [activeLogSheet],
  );

  return (
                          <Pressable
                            key={entry.id}
                            onPress={() => toggle(entry.id)}
                            style={({ pressed }) => [
                              styles.queueCard,
                              {
                                backgroundColor: isPicked ? alpha(colors.primary, 0.08) : colors.card,
                                borderColor: isPicked ? alpha(colors.primary, 0.5) : colors.border,
                                opacity: pressed ? 0.92 : 1,
                              },
                            ]}
                          >
                            <View style={styles.queueCardTop}>
                              <Ionicons
                                name={isPicked ? 'checkbox' : 'square-outline'}
                                size={20}
                                color={isPicked ? colors.primaryStrong : colors.mutedForeground}
                              />
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <View style={styles.pillRow}>
                                  <View style={[styles.metaPill, { backgroundColor: alpha(colors.primary, 0.12) }]}>
                                    <Text variant="caption" color={colors.primaryStrong} weight="600" numberOfLines={1}>
                                      {entry.appName || entry.packageName}
                                    </Text>
                                  </View>
                                  {entry.matchedKeyword ? (
                                    <View style={[styles.metaPill, { backgroundColor: alpha(colors.income, 0.12) }]}>
                                      <Text variant="caption" color={colors.income} numberOfLines={1}>
                                        #{entry.matchedKeyword}
                                      </Text>
                                    </View>
                                  ) : null}
                                </View>
                              </View>
                              <Text variant="caption" tone="muted">
                                {formatAlertTime(entry.timestamp, locale)}
                              </Text>
                            </View>

                            <View style={{ gap: 2, paddingLeft: 28 }}>
                              <Text variant="label" numberOfLines={1}>
                                {entry.title || entry.appName}
                              </Text>
                              <Text variant="caption" tone="muted" numberOfLines={3}>
                                {entry.text}
                              </Text>
                            </View>

                            <View style={styles.queueCardFooter}>
                              <Button
                                label={isBusyOne ? 'Drafting…' : 'Draft'}
                                size="sm"
                                variant="tonal"
                                icon="sparkles-outline"
                                loading={isBusyOne}
                                disabled={processing}
                                onPress={() => void runProcessingForIds([entry.id])}
                              />
                              <Button
                                label="Skip"
                                size="sm"
                                variant="ghost"
                                disabled={processing}
                                onPress={() => void removePending(entry.id)}
                              />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  <Button
                    label={
                      processing
                        ? (progressLabel ?? 'Running fynd.money AI…')
                        : selected.size > 0
                          ? `Draft ${selected.size} selected with AI`
                          : `Draft all (${filteredPending.length}) with AI`
                    }
                    fullWidth
                    size="lg"
                    icon="sparkles-outline"
                    loading={processing}
                    disabled={processing || filteredPending.length === 0}
                    onPress={() =>
                      void runProcessingForIds(
                        selected.size > 0 ? Array.from(selected) : filteredPending.map((e) => e.id),
                      )
                    }
                  />
                </View>
              ) : accountProposalCount === 0 ? (
                <Card>
                  <EmptyState
                    icon="sparkles-outline"
                    title="Queue is clear"
                    body="Only alerts matching your keywords appear here. Non-matching notifications are ignored automatically."
                    actionLabel={totalDraftsReady > 0 ? `Review Drafts (${totalDraftsReady})` : 'Configure Keywords'}
                    onAction={() =>
                      router.push(
                        totalDraftsReady > 0 ? '/(tabs)/transactions?view=drafts' : '/automation/keywords',
                      )
                    }
                  />
                </Card>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {(['ALL', 'POSTED', 'DRAFTED', 'FAILED', 'IGNORED'] as HistoryFilter[]).map((key) => (
                  <Chip
                    key={key}
                    label={`${key === 'ALL' ? 'All' : key[0] + key.slice(1).toLowerCase()} (${historyCounts[key]})`}
                    compact
                    selected={historyFilter === key}
                    onPress={() => setHistoryFilter(key)}
                  />
                ))}
              </ScrollView>

              <SectionHeader
                title={`History (${filteredHistory.length})`}
                action={
                  history.length > 0 ? (
                    <Button label="Clear" variant="ghost" size="sm" onPress={clearHistory} />
                  ) : undefined
                }
              />

              {filteredHistory.length === 0 ? (
                <Card>
                  <EmptyState
                    icon="time-outline"
                    title={history.length === 0 ? 'No runs yet' : 'No matching history'}
                    body={
                      history.length === 0
                        ? 'Processed alerts appear here with live Drafted / Posted status and direct transaction links.'
                        : 'Try clearing your search or choosing another status filter.'
                    }
                  />
                </Card>
              ) : (
                <View style={{ gap: space.sm }}>
                  {filteredHistory.map((item) => {
                    const meta = badgeTone(item.derivedStatus);
                    const hasTx = Boolean(item.primaryTxId || item.linkedTransactions.length > 0);
                    const detailToneMeta = (
    tone: RunDetailStatusTone,
  ): { bg: string; fg: string; label: string } => {
    switch (tone) {
      case 'drafted':
        return { bg: alpha(colors.income, 0.14), fg: colors.income, label: 'Drafted' };
      case 'already_drafted':
        return { bg: alpha(colors.primary, 0.14), fg: colors.primaryStrong, label: 'Already drafted' };
      case 'needs_account':
        return { bg: alpha(colors.warning, 0.16), fg: colors.warning, label: 'Needs account' };
      case 'failed':
        return { bg: alpha(colors.expense, 0.14), fg: colors.expense, label: 'Failed' };
      case 'skipped':
        return { bg: alpha(colors.mutedForeground, 0.14), fg: colors.mutedForeground, label: 'Skipped' };
      default:
        return { bg: alpha(colors.mutedForeground, 0.1), fg: colors.mutedForeground, label: 'Note' };
    }
  };

  const parsedActiveLog = useMemo(
    () => (activeLogSheet ? parseRunDetailRows(activeLogSheet.log.result) : null),
    [activeLogSheet],
  );

  return (
                      <Pressable
                        key={item.log.id}
                        onPress={() => openHistoryItem(item)}
                        style={({ pressed }) => [
                          styles.historyCard,
                          {
                            backgroundColor: colors.card,
                            borderColor: item.derivedStatus === 'POSTED' ? alpha(colors.income, 0.35) : colors.border,
                            opacity: pressed ? 0.9 : 1,
                          },
                        ]}
                      >
                        <View style={styles.historyTop}>
                          <View style={[styles.historyIcon, { backgroundColor: meta.bg }]}>
                            <Ionicons name={meta.icon} size={18} color={meta.fg} />
                          </View>
                          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                            <Text variant="label" numberOfLines={2}>
                              {item.log.notificationText}
                            </Text>
                            <Text variant="caption" tone="muted" numberOfLines={2}>
                              {item.summaryLine}
                            </Text>
                          </View>
                          <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
                            <Text variant="caption" color={meta.fg} weight="600">
                              {meta.label}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.historyFooter}>
                          <Text variant="caption" tone="muted">
                            {formatAlertTime(item.log.timestamp, locale)}
                          </Text>
                          {hasTx ? (
                            <View style={styles.linkHint}>
                              <Text variant="caption" color={item.derivedStatus === 'POSTED' ? colors.income : colors.primaryStrong} weight="600">
                                {item.linkedTransactions.length > 1
                                  ? `View ${item.linkedTransactions.length} transactions`
                                  : item.derivedStatus === 'POSTED'
                                    ? 'View transaction'
                                    : 'Review & approve'}
                              </Text>
                              <Ionicons
                                name="chevron-forward"
                                size={14}
                                color={item.derivedStatus === 'POSTED' ? colors.income : colors.primaryStrong}
                              />
                            </View>
                          ) : (
                            <Text variant="caption" tone="muted">Details</Text>
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </View>
      )}

      <Sheet
        visible={Boolean(activeLogSheet)}
        onClose={() => setActiveLogSheet(null)}
        title={activeLogSheet?.derivedStatus === 'FAILED' ? 'Run failed' : 'Run details'}
        description={
          activeLogSheet
            ? `${formatAlertTime(activeLogSheet.log.timestamp, locale)}${parsedActiveLog?.isTable ? ` · ${parsedActiveLog.rows.length} items` : ''}`
            : undefined
        }
        height={parsedActiveLog?.isTable ? '80%' : undefined}
      >
        {activeLogSheet ? (
          <View style={{ gap: space.md }}>
            <Card padding={space.md} style={{ gap: space.xs }}>
              <Text variant="caption" tone="muted">Captured alert</Text>
              <Text variant="body">{activeLogSheet.log.notificationText}</Text>
            </Card>

            {parsedActiveLog && parsedActiveLog.rows.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <SectionHeader
                  title={parsedActiveLog.headline || 'Parser summary'}
                  hint={parsedActiveLog.isTable ? formatRunResultPreview(activeLogSheet.log.result) : undefined}
                />
                {parsedActiveLog.rows.map((row) => {
                  const tone = detailToneMeta(row.statusTone);
                  const linkedDraft = row.draftId ? txById.get(row.draftId) : undefined;
                  const cardContent = (
                    <View style={{ gap: space.xs }}>
                      <View style={styles.detailRowTop}>
                        <View style={styles.pillRow}>
                          {row.source ? (
                            <View style={[styles.metaPill, { backgroundColor: alpha(colors.primary, 0.12) }]}>
                              <Text variant="caption" color={colors.primaryStrong} weight="600" numberOfLines={1}>
                                {row.index ? `#${row.index} · ` : ''}{row.source}
                              </Text>
                            </View>
                          ) : null}
                          {parsedActiveLog.isTable || row.statusTone !== 'info' ? (
                            <View style={[styles.metaPill, { backgroundColor: tone.bg }]}>
                              <Text variant="caption" color={tone.fg} weight="600">
                                {tone.label}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {linkedDraft ? (
                          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                        ) : null}
                      </View>
                      <Text variant="body" style={styles.detailText}>
                        {row.detail}
                      </Text>
                      {row.action ? (
                        <Text variant="caption" tone="muted" style={styles.detailText}>
                          {row.action}
                        </Text>
                      ) : null}
                    </View>
                  );
                  return linkedDraft ? (
                    <Card
                      key={row.id}
                      padding={space.md}
                      onPress={() => {
                        setActiveLogSheet(null);
                        router.push({ pathname: '/edit-transaction/[id]', params: { id: linkedDraft.id } });
                      }}
                    >
                      {cardContent}
                    </Card>
                  ) : (
                    <Card key={row.id} padding={space.md}>
                      {cardContent}
                    </Card>
                  );
                })}
              </View>
            ) : (
              <Card padding={space.md} style={{ gap: space.xs }}>
                <Text variant="caption" tone="muted">Parser result</Text>
                <Text variant="body" style={styles.detailText}>{activeLogSheet.log.result}</Text>
              </Card>
            )}
            {activeLogSheet.linkedTransactions.length > 0 ? (
              <View style={{ gap: space.xs }}>
                <SectionHeader title="Linked transactions" />
                {activeLogSheet.linkedTransactions.map((tx) => {
                  const kind = transactionKind(tx);
                  const amt = transactionAmount(tx);
                  const signed = kind === 'EXPENSE' ? -minor(amt) : minor(amt);
                  const detailToneMeta = (
    tone: RunDetailStatusTone,
  ): { bg: string; fg: string; label: string } => {
    switch (tone) {
      case 'drafted':
        return { bg: alpha(colors.income, 0.14), fg: colors.income, label: 'Drafted' };
      case 'already_drafted':
        return { bg: alpha(colors.primary, 0.14), fg: colors.primaryStrong, label: 'Already drafted' };
      case 'needs_account':
        return { bg: alpha(colors.warning, 0.16), fg: colors.warning, label: 'Needs account' };
      case 'failed':
        return { bg: alpha(colors.expense, 0.14), fg: colors.expense, label: 'Failed' };
      case 'skipped':
        return { bg: alpha(colors.mutedForeground, 0.14), fg: colors.mutedForeground, label: 'Skipped' };
      default:
        return { bg: alpha(colors.mutedForeground, 0.1), fg: colors.mutedForeground, label: 'Note' };
    }
  };

  const parsedActiveLog = useMemo(
    () => (activeLogSheet ? parseRunDetailRows(activeLogSheet.log.result) : null),
    [activeLogSheet],
  );

  return (
                    <Card
                      key={tx.id}
                      padding={space.md}
                      onPress={() => {
                        setActiveLogSheet(null);
                        router.push({ pathname: '/edit-transaction/[id]', params: { id: tx.id } });
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text variant="label" numberOfLines={1}>{tx.description}</Text>
                        <Text variant="caption" tone="muted">
                          {tx.status === 'COMPLETED' ? 'Posted' : tx.status === 'DRAFT' ? 'Draft' : tx.status}
                        </Text>
                      </View>
                      <Money value={signed} size="title" signed tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'} />
                      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                    </Card>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  kpiRow: { flexDirection: 'row', gap: space.sm },
  kpiTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    paddingVertical: space.sm + 2,
    gap: 2,
  },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  statusLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 0 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  shortcutRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  filterRow: { flexDirection: 'row', gap: space.xs, paddingRight: space.md },
  actionBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  queueCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: space.md,
    gap: space.sm,
  },
  queueCardTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  metaPill: {
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  queueCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.xs,
    paddingTop: 2,
  },
  historyCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    padding: space.md,
    gap: space.sm,
  },
  historyTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  historyIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
  },
  historyFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  linkHint: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  detailRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  detailText: { textAlign: 'left' },
});
