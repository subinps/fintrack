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
import { useAlert } from '../../src/context/AlertContext';
import {
  clearShareHistory,
  enqueueSharedPayload,
  getShareHistory,
  subscribeShareHistory,
  type ShareHistoryEntry,
  type ShareHistoryStatus,
} from '../../src/services/shareIntent';

type FilterTab = 'ALL' | 'DRAFTED' | 'ATTENTION' | 'FAILED';

const STATUS_LABELS: Record<ShareHistoryStatus, string> = {
  queued: 'Queued',
  processing: 'Processing',
  drafted: 'Drafted',
  needs_input: 'Needs detail',
  needs_auth: 'Sign in needed',
  error: 'Failed',
};

export default function ShareHistoryScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [entries, setEntries] = useState<ShareHistoryEntry[]>([]);
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const list = await getShareHistory();
    setEntries(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const unsub = subscribeShareHistory((next) => {
      setEntries(next);
      setLoading(false);
    });
    return unsub;
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const counts = useMemo(() => {
    let drafted = 0;
    let attention = 0;
    let failed = 0;
    for (const item of entries) {
      if (item.status === 'drafted') drafted += 1;
      else if (item.status === 'needs_input' || item.status === 'needs_auth' || item.status === 'processing' || item.status === 'queued') {
        attention += 1;
      } else if (item.status === 'error') {
        failed += 1;
      }
    }
    return { all: entries.length, drafted, attention, failed };
  }, [entries]);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return entries;
    if (filter === 'DRAFTED') return entries.filter((item) => item.status === 'drafted');
    if (filter === 'FAILED') return entries.filter((item) => item.status === 'error');
    return entries.filter(
      (item) =>
        item.status === 'needs_input' ||
        item.status === 'needs_auth' ||
        item.status === 'processing' ||
        item.status === 'queued',
    );
  }, [entries, filter]);

  const handleClear = () => {
    showAlert('Clear share history', 'Remove all local Share-to-fynd history records from this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await clearShareHistory();
          snackbar.show({ message: 'Share history cleared' });
        },
      },
    ]);
  };

  const handleOpenItem = (entry: ShareHistoryEntry) => {
    if (entry.status === 'drafted') {
      const txId = entry.draftTransactionIds?.[0];
      if (txId) {
        router.push(`/edit-transaction/${txId}`);
      } else {
        router.push('/(tabs)/transactions?view=drafts');
      }
      return;
    }

    if (entry.status === 'needs_auth') {
      if (entry.retryPayload) enqueueSharedPayload(entry.retryPayload);
      router.push('/auth/login');
      return;
    }

    if (entry.retryPayload) {
      enqueueSharedPayload(entry.retryPayload);
      router.push('/ai-agent');
      return;
    }

    router.push('/ai-agent');
  };

  const statusToneColor = (status: ShareHistoryStatus) => {
    if (status === 'drafted') return colors.income;
    if (status === 'error') return colors.expense;
    if (status === 'needs_input' || status === 'needs_auth') return colors.warning;
    return colors.primary;
  };

  const iconForKind = (kind: ShareHistoryEntry['kind']) => {
    if (kind === 'image') return 'image-outline';
    if (kind === 'mixed') return 'layers-outline';
    return 'document-text-outline';
  };

  return (
    <Screen
      title="Share history"
      eyebrow="Share to fynd.money"
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      right={
        entries.length > 0 ? (
          <Button label="Clear" variant="ghost" size="sm" icon="trash-outline" onPress={handleClear} />
        ) : undefined
      }
    >
      <SegmentedControl<FilterTab>
        value={filter}
        onChange={setFilter}
        dense
        accessibilityLabel="Filter share history"
        options={[
          { value: 'ALL', label: 'All', count: counts.all },
          { value: 'DRAFTED', label: 'Drafted', count: counts.drafted },
          { value: 'ATTENTION', label: 'Pending', count: counts.attention },
          { value: 'FAILED', label: 'Failed', count: counts.failed },
        ]}
      />

      {loading ? (
        <SkeletonList rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="share-social-outline"
          title={entries.length === 0 ? 'No shared receipts yet' : 'Nothing in this filter'}
          body={
            entries.length === 0
              ? 'Share a UPI screenshot or payment message from any app to fynd.money, and its processing status will appear here.'
              : 'Try switching filters above to view other shared items.'
          }
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title="Shared items"
            hint={`${filtered.length} ${filtered.length === 1 ? 'item' : 'items'} on this device`}
          />
          <Card padding={0}>
            {filtered.map((entry, index) => {
              const title =
                entry.summary ||
                (entry.kind === 'image'
                  ? `Shared screenshot (${entry.fileCount || 1})`
                  : entry.kind === 'mixed'
                    ? `Shared screenshot & note`
                    : 'Shared message');
              const detailLines = [entry.message, entry.previewText].filter(Boolean).join(' · ');
              const sourceLabel = entry.source === 'background' ? 'Background AI' : 'In-app AI';
              const formattedTime = new Date(entry.updatedAt).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <ListItem
                  key={entry.id}
                  title={title}
                  subtitle={detailLines || entry.fileNames.join(', ') || 'Queued for processing'}
                  meta={`${formattedTime} · ${sourceLabel}`}
                  icon={iconForKind(entry.kind)}
                  iconTone={statusToneColor(entry.status)}
                  trailing={
                    <Chip
                      label={STATUS_LABELS[entry.status]}
                      compact
                      selected
                      tone={statusToneColor(entry.status)}
                      toneText="#FFFFFF"
                    />
                  }
                  chevron
                  divider={index < filtered.length - 1}
                  onPress={() => handleOpenItem(entry)}
                />
              );
            })}
          </Card>

          <Button
            label="Review pending Drafts"
            variant="tonal"
            icon="checkmark-done-outline"
            fullWidth
            onPress={() => router.push('/(tabs)/transactions?view=drafts')}
          />

          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Tap any drafted entry to review it, or tap a failed/pending share to retry with fynd.money AI.
          </Text>
        </View>
      )}
    </Screen>
  );
}
