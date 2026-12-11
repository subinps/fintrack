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
import {
  getActiveAiParserInfo,
  processNotificationsWithActiveAi,
  type ActiveAiParserInfo,
} from '../../src/services/aiParser';
import api from '../../src/lib/api';
import { majorToMinor } from '../../src/lib/money';
import { useAlert } from '../../src/context/AlertContext';

type Tab = 'PENDING' | 'HISTORY';

const STATUS_TONE: Record<string, 'income' | 'expense' | 'muted'> = {
  SUCCESS: 'income',
  PARTIAL: 'muted',
  FAILED: 'expense',
};

export default function AutomationHubScreen() {
  const router = useRouter();
  const { colors, currency } = useTheme();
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

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pendingRows, logs, activeAi] = await Promise.all([
        NotificationStore.getPending(),
        AutomationHistoryService.getLogs(),
        getActiveAiParserInfo(),
      ]);
      setPending(pendingRows);
      setHistory(logs);
      setParserInfo(activeAi);
    } catch (error) {
      snackbar.show({ message: 'Could not read captured notifications', tone: 'expense' });
    } finally {
      setLoading(false);
    }
  }, [snackbar]);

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
    setProgressLabel(null);
    try {
      const activeAi = await getActiveAiParserInfo();
      setParserInfo(activeAi);
      if (!activeAi.ready) {
        snackbar.show({ message: activeAi.setupHint, tone: 'expense' });
        return;
      }

      const accountsRes = await api.get('/accounts');
      const accounts: { id: number; name: string }[] = accountsRes.data;
      const accountNames = accounts.map((account) => account.name);

      let suspense = accounts.find((account) => account.name.toLowerCase() === 'suspense');
      if (!suspense) {
        const created = await api.post('/accounts', { name: 'Suspense', type: 'ASSET', subType: 'Other' });
        suspense = created.data;
        accounts.push(suspense as { id: number; name: string });
      }
      const suspenseId = suspense!.id;

      const toProcess = pending.filter((entry) => selected.has(entry.id));
      const { transactions: parsed } = await processNotificationsWithActiveAi(
        toProcess.map((entry) => ({
          id: entry.id,
          title: entry.title,
          text: entry.text,
          timestamp: entry.timestamp,
          appName: entry.appName,
        })),
        accountNames,
        (completed, total) => {
          setProgressLabel(
            completed < total ? `Parsing ${completed + 1}/${total} on device…` : 'Finalizing drafts…',
          );
        },
      );

      if (parsed.length === 0) {
        snackbar.show({ message: 'The parser found no transactions in those notifications', tone: 'expense' });
        return;
      }

      let createdCount = 0;
      let failedCount = 0;
      const notifToTx = new Map<string, number[]>();

      for (const tx of parsed) {
        const resolveId = (name: string | null) => {
          if (!name) return suspenseId;
          const account = accounts.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
          return account ? account.id : suspenseId;
        };
        const sourceId = resolveId(tx.sourceAccount);
        const destId = resolveId(tx.destinationAccount);
        try {
          const res = await api.post('/transactions', {
            description: tx.description || 'Auto-Draft',
            date: tx.date || new Date().toISOString(),
            splits: [
              {
                accountId: tx.type === 'INCOME' ? destId : sourceId,
                amount: majorToMinor(Math.abs(tx.amount), currency).toString(),
              },
              {
                accountId: tx.type === 'INCOME' ? sourceId : destId,
                amount: (-majorToMinor(Math.abs(tx.amount), currency)).toString(),
              },
            ],
            status: 'DRAFT',
          });
          createdCount += 1;
          if (res.data?.id && Array.isArray(tx.notificationIds)) {
            tx.notificationIds.forEach((notificationId: string) => {
              notifToTx.set(notificationId, [...(notifToTx.get(notificationId) ?? []), res.data.id]);
            });
          }
        } catch (error) {
          failedCount += 1;
        }
      }

      for (const notification of toProcess) {
        await AutomationHistoryService.addLog({
          notificationText: `${notification.title}: ${notification.text}`,
          status: failedCount > 0 ? 'PARTIAL' : 'SUCCESS',
          result: `Batch processed. Created: ${createdCount}, Failed: ${failedCount}`,
          transactionIds: notifToTx.get(notification.id) ?? [],
          details: { batchSize: toProcess.length },
        });
      }

      await NotificationStore.removePending(Array.from(selected));
      setSelected(new Set());
      snackbar.show({
        message:
          failedCount > 0
            ? `${createdCount} drafts created, ${failedCount} could not be mapped`
            : `${createdCount} draft transactions created`,
        tone: failedCount > 0 ? 'expense' : 'default',
      });
      await loadData();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Processing failed. Check AI parser settings.';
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

  return (
    <Screen
      title="Automation"
      eyebrow="Captured purchases"
      refreshing={false}
      onRefresh={() => void loadData()}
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
            value={tab}
            onChange={setTab}
            accessibilityLabel="Pending or history"
            options={[
              { value: 'PENDING', label: 'Queue', count: pendingCount },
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
        pendingCount === 0 ? (
          <EmptyState
            icon="notifications-outline"
            title="Nothing captured"
            body="Bank and wallet notifications land here once notification access is on and the app is whitelisted."
            actionLabel="Choose apps"
            onAction={() => router.push('/automation/settings')}
          />
        ) : (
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
              label={processing ? (progressLabel ?? 'Parsing…') : `Create drafts from ${selected.size || 0}`}
              fullWidth
              size="lg"
              icon="sparkles-outline"
              loading={processing}
              disabled={selected.size === 0}
              onPress={() => void process()}
            />
          </View>
        )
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
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Drafts wait in the Activity tab until you confirm them.
          </Text>
        </View>
      )}
    </Screen>
  );
}
