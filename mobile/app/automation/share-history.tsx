import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { alpha, radius, space } from '../../src/design-system/tokens';
import { useAlert } from '../../src/context/AlertContext';
import {
  getChatThreads,
  shareChatId,
  subscribeChatThreads,
  type ChatThread,
} from '../../src/services/chatHistory';
import {
  clearShareHistory,
  enqueueSharedPayload,
  getShareHistory,
  isShareActiveInFlight,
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

function SharePreviewThumbnail({
  uri,
  kind,
  iconColor,
}: {
  uri?: string;
  kind: ShareHistoryEntry['kind'];
  iconColor: string;
}) {
  const { colors } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);

  if (uri && !imgFailed) {
    return (
      <View
        style={[
          styles.thumbWrap,
          { borderColor: alpha(colors.foreground, 0.1), backgroundColor: colors.surfaceStrong },
        ]}
      >
        <Image
          source={{ uri }}
          style={styles.thumbImg}
          resizeMode="cover"
          onError={() => setImgFailed(true)}
        />
      </View>
    );
  }

  const iconName: keyof typeof Ionicons.glyphMap =
    kind === 'image' ? 'image-outline' : kind === 'mixed' ? 'layers-outline' : 'document-text-outline';

  return (
    <View
      style={[
        styles.thumbWrap,
        {
          borderColor: alpha(iconColor, 0.25),
          backgroundColor: alpha(iconColor, 0.12),
        },
      ]}
    >
      <Ionicons name={iconName} size={20} color={iconColor} />
    </View>
  );
}

export default function ShareHistoryScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();

  const [entries, setEntries] = useState<ShareHistoryEntry[]>([]);
  const [threadsById, setThreadsById] = useState<Map<string, ChatThread>>(new Map());
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [list, threads] = await Promise.all([getShareHistory(), getChatThreads()]);
    setEntries(list);
    setThreadsById(new Map(threads.map((t) => [t.id, t])));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const unsubHistory = subscribeShareHistory((next) => {
      setEntries(next);
      setLoading(false);
    });
    const unsubThreads = subscribeChatThreads((nextThreads) => {
      setThreadsById(new Map(nextThreads.map((t) => [t.id, t])));
    });
    return () => {
      unsubHistory();
      unsubThreads();
    };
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
      else if (
        item.status === 'needs_input' ||
        item.status === 'needs_auth' ||
        item.status === 'processing' ||
        item.status === 'queued'
      ) {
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

  const openChatForEntry = (entry: ShareHistoryEntry, retry = false) => {
    if (entry.status === 'needs_auth' && !retry) {
      if (entry.retryPayload) {
        enqueueSharedPayload(entry.retryPayload, { force: true });
      }
      router.push('/auth/login');
      return;
    }

    const cid = entry.chatId ?? shareChatId(entry.id);
    if (retry && entry.retryPayload) {
      enqueueSharedPayload(entry.retryPayload, { force: true });
    }
    const qs = [
      `chatId=${encodeURIComponent(cid)}`,
      `shareId=${encodeURIComponent(entry.id)}`,
      ...(retry ? ['retry=1'] : []),
    ].join('&');
    router.push(`/ai-agent?${qs}` as never);
  };

  const openDraftForEntry = (entry: ShareHistoryEntry, thread?: ChatThread) => {
    const txId = entry.draftTransactionIds?.[0] ?? thread?.draftTransactionIds?.[0];
    if (txId) {
      router.push(`/edit-transaction/${txId}`);
    } else {
      router.push('/(tabs)/transactions?view=drafts');
    }
  };

  const statusToneColor = (status: ShareHistoryStatus) => {
    if (status === 'drafted') return colors.income;
    if (status === 'error') return colors.expense;
    if (status === 'needs_input' || status === 'needs_auth') return colors.warning;
    return colors.primary;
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
              ? 'Share a UPI screenshot or payment message from any app to fynd.money, and its linked chat thread and status will appear here.'
              : 'Try switching filters above to view other shared items.'
          }
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader
            title="Shared items"
            hint={`${filtered.length} ${filtered.length === 1 ? 'item' : 'items'} · Tap any item to open its chat`}
          />

          <View style={styles.cardList}>
            {filtered.map((entry) => {
              const cid = entry.chatId ?? shareChatId(entry.id);
              const linkedThread = threadsById.get(cid);
              const tone = statusToneColor(entry.status);
              const activeInFlight = entry.status === 'processing' && isShareActiveInFlight(entry.id);
              const title =
                entry.summary ||
                linkedThread?.title ||
                (entry.kind === 'image'
                  ? `Shared screenshot (${entry.fileCount || 1})`
                  : entry.kind === 'mixed'
                    ? 'Shared screenshot & note'
                    : 'Shared message');
              const sourceLabel = entry.source === 'background' ? 'Background AI' : 'In-app AI';
              const formattedTime = new Date(entry.updatedAt).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });
              const previewImgUri =
                entry.retryPayload?.files?.[0]?.uri ??
                linkedThread?.messages.find((m) => m.images?.length)?.images?.[0]?.uri;
              const draftIds = entry.draftTransactionIds ?? linkedThread?.draftTransactionIds ?? [];
              const detailMessage = entry.message || linkedThread?.errorMessage || '';

              return (
                <Pressable
                  key={entry.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}, ${STATUS_LABELS[entry.status]}. Open in chat`}
                  onPress={() => openChatForEntry(entry)}
                  style={({ pressed }) => [{ opacity: pressed ? 0.88 : 1 }]}
                >
                  <Card
                    padding={space.md}
                    style={[
                      styles.entryCard,
                      entry.status === 'error'
                        ? { borderColor: alpha(colors.expense, 0.35) }
                        : entry.status === 'drafted'
                          ? { borderColor: alpha(colors.income, 0.3) }
                          : undefined,
                    ]}
                  >
                    <View style={styles.headerRow}>
                      <SharePreviewThumbnail uri={previewImgUri} kind={entry.kind} iconColor={tone} />
                      <View style={styles.titleCol}>
                        <Text variant="title" numberOfLines={2}>
                          {title}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {formattedTime} · {sourceLabel}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusPill,
                          {
                            backgroundColor: alpha(tone, 0.14),
                            borderColor: alpha(tone, 0.3),
                          },
                        ]}
                      >
                        {activeInFlight ? <ActivityIndicator size="small" color={tone} /> : null}
                        <Text variant="caption" color={tone} style={{ fontWeight: '700' }}>
                          {STATUS_LABELS[entry.status]}
                        </Text>
                      </View>
                    </View>

                    {entry.previewText ? (
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {entry.previewText}
                      </Text>
                    ) : entry.fileNames.length > 0 ? (
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {entry.fileNames.join(', ')}
                      </Text>
                    ) : null}

                    {entry.status === 'error' ? (
                      <View
                        style={[
                          styles.messageBanner,
                          {
                            backgroundColor: alpha(colors.expense, 0.1),
                            borderColor: alpha(colors.expense, 0.25),
                          },
                        ]}
                      >
                        <Ionicons name="alert-circle" size={16} color={colors.expense} style={{ marginTop: 1 }} />
                        <Text variant="caption" color={colors.expense} style={styles.flex}>
                          {detailMessage || 'Processing failed. Open chat to see details and retry.'}
                        </Text>
                      </View>
                    ) : detailMessage ? (
                      <Text variant="body" tone="muted" numberOfLines={3}>
                        {detailMessage}
                      </Text>
                    ) : null}

                    <View style={styles.footerRow}>
                      <Chip
                        label="Open chat"
                        icon="chatbubble-ellipses-outline"
                        compact
                        selected
                        onPress={() => openChatForEntry(entry)}
                      />
                      {entry.status === 'drafted' ? (
                        <Chip
                          label={draftIds.length > 0 ? 'Review draft' : 'View drafts'}
                          icon="open-outline"
                          compact
                          tone={colors.income}
                          onPress={() => openDraftForEntry(entry, linkedThread)}
                        />
                      ) : null}
                      {entry.status === 'error' || entry.status === 'needs_input' ? (
                        <Chip
                          label="Retry"
                          icon="refresh-outline"
                          compact
                          tone={entry.status === 'error' ? colors.expense : colors.warning}
                          onPress={() => openChatForEntry(entry, true)}
                        />
                      ) : null}
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.mutedForeground}
                        style={{ marginLeft: 'auto' }}
                      />
                    </View>
                  </Card>
                </Pressable>
              );
            })}
          </View>

          <Button
            label="Review pending Drafts"
            variant="tonal"
            icon="checkmark-done-outline"
            fullWidth
            onPress={() => router.push('/(tabs)/transactions?view=drafts')}
          />

          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Every shared item is linked to its AI chat thread so you can inspect receipts, see failures, or continue chatting.
          </Text>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  cardList: {
    gap: space.sm,
  },
  entryCard: {
    gap: space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  thumbWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    flexShrink: 0,
  },
  messageBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs + 2,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.xs,
    paddingTop: 2,
  },
  flex: {
    flex: 1,
  },
});
