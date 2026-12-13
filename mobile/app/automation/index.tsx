import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { NotificationStore, type PendingNotification } from '../../src/services/notificationStore';
import { AutomationHistoryService, type AutomationLog } from '../../src/services/automationHistory';
import { useQueryClient } from '@tanstack/react-query';
import { useTransactionDrafts } from '../../src/hooks/useQueries';
import {
  getActiveAiParserInfo,
  runAgenticQueueProcessing,
  type ActiveAiParserInfo,
} from '../../src/services/aiParser';
import { useAlert } from '../../src/context/AlertContext';
import { DraftAccountProposalsSection } from '../../src/features/automation/DraftAccountProposalsSection';
import { useDraftAccountProposals } from '../../src/features/automation/useAccountProposals';

type Tab = 'PENDING' | 'HISTORY';

const STATUS_TONE: Record<string, 'income' | 'expense' | 'muted'> = {
  SUCCESS: 'income',
  PARTIAL: 'muted',
  FAILED: 'expense',
};

export default function AutomationHubScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [tab, setTab] = useState<Tab>('PENDING');
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [parserInfo, setParserInfo] = useState<ActiveAiParserInfo | null>(null);
  const [pending, setPending] = useState<PendingNotification[]>([]);
  const [history, setHistory] = useState<AutomationLog[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const draftsQuery = useTransactionDrafts();
  const { count: accountProposalCount, reload: reloadProposals } = useDraftAccountProposals();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pendingRows, logs, activeAi] = await Promise.all([
        NotificationStore.getPending(),
        AutomationHistoryService.getLogs(),
        getActiveAiParserInfo(),
        reloadProposals(),
      ]);
      setPending(pendingRows);
      setHistory(logs);
      setParserInfo(activeAi);
    } catch (error) {
      snackbar.show({ message: 'Could not read captured notifications', tone: 'expense' });
    } finally {
      setLoading(false);
    }
  }, [reloadProposals, snackbar]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      void getActiveAiParserInfo().then(setParserInfo).catch(() => undefined);
    }, []),
  );

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const allSelected = pending.length > 0 && selected.size === pending.length;

  const process = async () => {
    if (selected.size === 0) {
      snackbar.show({ message: 'Pick at least one notification first' });
      return;
    }
    setProcessing(true);
    setProgressLabel('Starting fynd.money AI agent…');
    try {
      const activeAi = await getActiveAiParserInfo();
      setParserInfo(activeAi);
      if (!activeAi.ready) {
        snackbar.show({ message: activeAi.setupHint, tone: 'expense' });
        return;
      }

      const result = await runAgenticQueueProcessing({
        notificationIds: Array.from(selected),
        onStatus: (status) => setProgressLabel(status),
      });

      setSelected(new Set());
      if (result.draftedCount > 0 || result.accountProposalCount > 0) {
        void queryClient.invalidateQueries({ queryKey: ['transactions'] });
        void queryClient.invalidateQueries({ queryKey: ['accounts'] });
        void queryClient.invalidateQueries({ queryKey: ['networth'] });
        const parts: string[] = [];
        if (result.draftedCount > 0) {
          parts.push(`${result.draftedCount} transaction draft${result.draftedCount > 1 ? 's' : ''}`);
        }
        if (result.accountProposalCount > 0) {
          parts.push(`${result.accountProposalCount} account proposal${result.accountProposalCount > 1 ? 's' : ''}`);
        }
        snackbar.show({
          message: `Staged ${parts.join(' & ')} in Drafts`,
          tone: 'income',
        });
      } else {
        snackbar.show({
          message: result.reply || 'No financial transactions found in those alerts',
        });
      }
      await loadData();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Processing failed. Check AI Settings.';
      snackbar.show({ message, tone: 'expense' });
    } finally {
      setProcessing(false);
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
    await loadData();
  };

  const clearPending = () => {
    showAlert('Clear queue', `Discard all ${pending.length} captured notifications?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          await NotificationStore.clearPending();
          setSelected(new Set());
          await loadData();
        },
      },
    ]);
  };

  const clearHistory = () => {
    showAlert('Clear history', 'The automation log on this device is wiped. Rules stay put.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await AutomationHistoryService.clearLogs();
          await loadData();
        },
      },
    ]);
  };

  const openLog = (log: AutomationLog) => {
    const first = log.transactionIds?.[0];
    if (first) {
      router.push({ pathname: '/edit-transaction/[id]', params: { id: first } });
    } else {
      showAlert('Run detail', log.result);
    }
  };

  const pendingCount = useMemo(() => pending.length, [pending]);
  const totalDraftsReady = (draftsQuery.data?.total ?? 0) + accountProposalCount;

  return (
    <Screen
      title="Automation"
      eyebrow="Captured purchases"
      refreshing={false}
      onRefresh={() => {
        void draftsQuery.refetch();
        void loadData();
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
          <SegmentedControl<Tab>
            variant="tabs"
            value={tab}
            onChange={setTab}
            accessibilityLabel="Pending or history"
            options={[
              { value: 'PENDING', label: 'Queue', count: pendingCount + accountProposalCount },
              { value: 'HISTORY', label: 'History', count: history.length },
            ]}
          />
          {tab === 'PENDING' && (pendingCount > 0 || parserInfo) ? (
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
              {parserInfo ? (
                <Chip
                  label={parserInfo.label}
                  selected={parserInfo.ready}
                  tone={parserInfo.ready ? undefined : colors.expense}
                  toneText={parserInfo.ready ? undefined : colors.surface}
                  onPress={() => router.push('/automation/settings')}
                />
              ) : null}
              {pendingCount > 0 ? (
                <>
                  <Chip
                    label={allSelected ? 'Clear selection' : 'Select all'}
                    selected={allSelected}
                    onPress={() =>
                      setSelected(allSelected ? new Set() : new Set(pending.map((entry) => entry.id)))
                    }
                  />
                  <Chip label={`${selected.size} selected`} />
                  <Chip label="Discard queue" onPress={clearPending} tone={colors.expense} toneText={colors.surface} />
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      }
    >
      {loading ? (
        <SkeletonList rows={5} />
      ) : tab === 'PENDING' ? (
        <View style={{ gap: space.md }}>
          {totalDraftsReady > 0 ? (
            <Card padding={space.md}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text variant="label">
                    {totalDraftsReady} item{totalDraftsReady === 1 ? '' : 's'} ready in Drafts
                  </Text>
                  <Text variant="caption" tone="muted">
                    {draftsQuery.data?.total ?? 0} transaction{(draftsQuery.data?.total ?? 0) === 1 ? '' : 's'} · {accountProposalCount} suggested account{accountProposalCount === 1 ? '' : 's'}
                  </Text>
                </View>
                <Button
                  label="Review Drafts"
                  size="sm"
                  variant="tonal"
                  icon="checkmark-done-outline"
                  onPress={() => router.push('/(tabs)/transactions?view=drafts')}
                />
              </View>
            </Card>
          ) : null}

          <DraftAccountProposalsSection />

          {pendingCount === 0 && accountProposalCount === 0 ? (
            <EmptyState
              icon="sparkles-outline"
              title="Queue is clear"
              body="Captured payment alerts automatically run through fynd.money AI using your ledger tools and appear as Drafts in Activity."
              actionLabel={totalDraftsReady > 0 ? `Review Drafts (${totalDraftsReady})` : 'Open Drafts'}
              onAction={() => router.push('/(tabs)/transactions?view=drafts')}
            />
          ) : pendingCount > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title="New notifications" hint="Tick the ones worth turning into drafts" />
              <Card padding={0}>
                {pending.map((entry, index) => (
                  <ListItem
                    key={entry.id}
                    title={entry.title || entry.appName}
                    subtitle={entry.text}
                    meta={new Date(entry.timestamp).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    icon={selected.has(entry.id) ? 'checkbox' : 'square-outline'}
                    iconTone={selected.has(entry.id) ? colors.primary : colors.mutedForeground}
                    divider={index < pending.length - 1}
                    onPress={() => toggle(entry.id)}
                    trailing={
                      <Button label="Skip" variant="ghost" size="sm" onPress={() => void removePending(entry.id)} />
                    }
                  />
                ))}
              </Card>
              <Button
                label={processing ? (progressLabel ?? 'Running AI agent…') : `Draft ${selected.size || 0} with AI Agent`}
                fullWidth
                size="lg"
                icon="sparkles-outline"
                loading={processing}
                disabled={selected.size === 0}
                onPress={() => void process()}
              />
            </View>
          ) : null}
        </View>
      ) : history.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No runs yet"
          body="Every batch the parser handles is logged here with what it created."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title="Recent runs"
            action={<Button label="Clear" variant="ghost" size="sm" onPress={clearHistory} />}
          />
          <Card padding={0}>
            {history.map((log, index) => (
              <ListItem
                key={`${log.timestamp}-${index}`}
                title={log.notificationText}
                subtitle={log.result}
                meta={new Date(log.timestamp).toLocaleString('en-IN')}
                icon="flash-outline"
                iconTone={log.status === 'FAILED' ? colors.expense : colors.income}
                trailing={<Chip label={log.status} tone={STATUS_TONE[log.status] === 'expense' ? colors.expense : undefined} />}
                chevron
                divider={index < history.length - 1}
                onPress={() => openLog(log)}
              />
            ))}
          </Card>
          <Button
            label={totalDraftsReady > 0 ? `Review & Approve Drafts (${totalDraftsReady})` : 'Review & Approve Drafts'}
            variant="tonal"
            icon="checkmark-done-outline"
            fullWidth
            onPress={() => router.push('/(tabs)/transactions?view=drafts')}
          />
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Tap any run above to edit its draft, or review all pending Drafts in Activity.
          </Text>
        </View>
      )}
    </Screen>
  );
}
