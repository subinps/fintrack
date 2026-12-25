import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ImpactFeedbackStyle, impactHaptic } from '../../lib/haptics';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Money,
  SkeletonList,
  StaggerView,
  Text,
  lockParentSwipe,
  useSnackbar,
  useTheme,
} from '../../design-system';
import { alpha, space } from '../../design-system/tokens';
import { useBulkTransactionAction } from '../../hooks/useMcp';
import {
  transactionAmount,
  transactionKind,
  useBulkTransactionAction as useBulkTrashRestore,
  useTransactionDrafts,
  type Transaction,
} from '../../hooks/useQueries';
import { normalizeTransactionSource, transactionSourceLabel } from '../../lib/transactionSources';
import { relativeDay } from '../../lib/format';
import { minor } from '../../lib/money';
import { SourceBadge } from '../../components/SourceBadge';
import { DraftAccountProposalsSection } from '../automation/DraftAccountProposalsSection';
import { useDraftAccountProposals } from '../automation/useAccountProposals';

function formatDraftFlow(entry: Transaction): string {
  const fromName = entry.splits.find((split) => BigInt(split.amount ?? 0) < 0n)?.account?.name;
  const toName = entry.splits.find((split) => BigInt(split.amount ?? 0) > 0n)?.account?.name;
  if (fromName && toName) return `${fromName} → ${toName}`;
  return entry.splits
    .map((split) => split.account?.name)
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ');
}

/**
 * Everything a machine or rule staged that still awaits human sign-off:
 * automation alerts, recurring prompts, MCP writes, or imports saved as drafts.
 */
export function DraftsInboxView() {
  const router = useRouter();
  const { colors, locale, reduceMotion } = useTheme();
  const snackbar = useSnackbar();
  const drafts = useTransactionDrafts();
  const { proposals, reload: reloadProposals } = useDraftAccountProposals();
  const bulk = useBulkTransactionAction();
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const restoreBulk = useBulkTrashRestore();

  const draftRefreshControl = (
    <RefreshControl
      refreshing={drafts.isRefetching}
      onRefresh={() => {
        void impactHaptic(ImpactFeedbackStyle.Light);
        void Promise.all([drafts.refetch(), reloadProposals()]);
      }}
      tintColor={colors.primary}
      colors={[colors.primary]}
      progressBackgroundColor={colors.card}
    />
  );

  const rows = drafts.data?.data ?? [];
  const bySource = drafts.data?.bySource ?? [];

  const filtered = useMemo(() => {
    if (sourceFilter === 'ALL') return rows;
    return rows.filter((entry) => normalizeTransactionSource(entry.source) === sourceFilter);
  }, [rows, sourceFilter]);

  const totalPaise = useMemo(
    () => filtered.reduce((sum, entry) => sum + transactionAmount(entry), 0n),
    [filtered],
  );

  const visibleIds = useMemo(() => filtered.map((entry) => entry.id), [filtered]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visible = new Set(visibleIds);
      let changed = false;
      const next = new Set<number>();
      for (const id of prev) {
        if (visible.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleIds]);

  const selectedVisibleIds = useMemo(
    () => visibleIds.filter((id) => selectedIds.has(id)),
    [visibleIds, selectedIds],
  );
  const selectedCount = selectedVisibleIds.length;
  const allVisibleSelected = visibleIds.length > 0 && selectedCount === visibleIds.length;

  const toggleSelect = (id: number) => {
    void impactHaptic(ImpactFeedbackStyle.Light);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    void impactHaptic(ImpactFeedbackStyle.Light);
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  const targetIds = selectedCount > 0 ? selectedVisibleIds : visibleIds;

  const approve = (ids: number[]) => {
    if (ids.length === 0) return;
    void impactHaptic(ImpactFeedbackStyle.Medium);
    bulk.mutate(
      { ids, action: 'approve' },
      {
        onSuccess: () => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of ids) next.delete(id);
            return next;
          });
          snackbar.show({
            message: ids.length === 1 ? 'Draft approved and posted' : `${ids.length} drafts approved and posted`,
            tone: 'income',
          });
        },
        onError: () => snackbar.show({ message: 'Could not approve draft', tone: 'expense' }),
      },
    );
  };

  const reject = (ids: number[]) => {
    if (ids.length === 0) return;
    void impactHaptic(ImpactFeedbackStyle.Light);
    bulk.mutate(
      { ids, action: 'void' },
      {
        onSuccess: () => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of ids) next.delete(id);
            return next;
          });
          snackbar.show({
            message: ids.length === 1 ? 'Draft rejected' : `${ids.length} drafts rejected`,
            actionLabel: 'Undo',
            onAction: () => {
              void restoreBulk.mutateAsync({ ids, action: 'restore' }).then(() => {
                snackbar.show({ message: ids.length === 1 ? 'Draft restored' : `${ids.length} drafts restored`, tone: 'income' });
              });
            },
          });
        },
        onError: () => snackbar.show({ message: 'Could not reject draft', tone: 'expense' }),
      },
    );
  };

  if (drafts.isLoading) {
    return <SkeletonList rows={4} />;
  }

  if (drafts.error) {
    return (
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 168 }}
        refreshControl={draftRefreshControl}
      >
        <ErrorState message="Could not load pending drafts." onRetry={() => void drafts.refetch()} />
      </ScrollView>
    );
  }

  if (rows.length === 0 && proposals.length === 0) {
    return (
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 168 }}
        refreshControl={draftRefreshControl}
      >
        <Card>
          <EmptyState
            icon="checkmark-done-outline"
            title="You're all caught up"
            body="No pending drafts right now. Scan a receipt with AI or enable alerts to draft entries automatically."
            actionLabel="Scan receipt with AI"
            onAction={() => router.push('/ai-agent')}
          />
        </Card>
      </ScrollView>
    );
  }

  return (
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={draftRefreshControl}
        contentContainerStyle={styles.listContent}
      >
      <DraftAccountProposalsSection />

      {rows.length > 0 && bySource.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          onScrollBeginDrag={() => lockParentSwipe(500)}
          contentContainerStyle={styles.chipRow}
        >
          <Chip
            label={`All (${rows.length})`}
            compact
            selected={sourceFilter === 'ALL'}
            onPress={() => setSourceFilter('ALL')}
          />
          {bySource.map((group) => (
            <Chip
              key={group.source}
              label={`${group.label} (${group.count})`}
              compact
              selected={sourceFilter === group.source}
              onPress={() => setSourceFilter(sourceFilter === group.source ? 'ALL' : group.source)}
            />
          ))}
        </ScrollView>
      ) : null}

      {rows.length > 0 ? (
        <Card padding={space.lg} style={styles.bulkCard}>
          <View style={styles.bulkTop}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text variant="eyebrow" tone="muted">
                {selectedCount > 0
                  ? `${selectedCount} OF ${filtered.length} SELECTED`
                  : `${filtered.length} ${filtered.length === 1 ? 'DRAFT WAITING' : 'DRAFTS WAITING'}`}
              </Text>
              <Money value={totalPaise} size="h2" />
            </View>
            <View style={styles.bulkActions}>
              <Button
                label={selectedCount > 0 ? `Approve (${selectedCount})` : 'Approve all'}
                size="sm"
                icon="checkmark-done-outline"
                disabled={bulk.isPending || targetIds.length === 0}
                onPress={() => approve(targetIds)}
              />
              <Button
                label={selectedCount > 0 ? `Reject (${selectedCount})` : 'Reject'}
                size="sm"
                variant="outline"
                disabled={bulk.isPending || targetIds.length === 0}
                onPress={() => reject(targetIds)}
              />
            </View>
          </View>
          {filtered.length > 1 ? (
            <View style={styles.selectBar}>
              <Chip
                label={allVisibleSelected ? 'Clear selection' : 'Select all'}
                icon={allVisibleSelected ? 'checkbox' : 'square-outline'}
                compact
                selected={allVisibleSelected}
                onPress={toggleSelectAll}
              />
              {selectedCount > 0 && !allVisibleSelected ? (
                <Chip
                  label="Clear"
                  icon="close-circle-outline"
                  compact
                  onPress={() => setSelectedIds(new Set())}
                />
              ) : null}
            </View>
          ) : null}
        </Card>
      ) : null}

      {filtered.map((entry: Transaction, index: number) => {
        const kind = transactionKind(entry);
        const amount = transactionAmount(entry);
        const flowLabel = formatDraftFlow(entry);
        const signedValue = kind === 'EXPENSE' ? -minor(amount) : minor(amount);
        const isSelected = selectedIds.has(entry.id);
        return (
          <Animated.View
            key={entry.id}
            exiting={reduceMotion ? undefined : FadeOutUp.duration(180)}
            layout={reduceMotion ? undefined : LinearTransition.duration(200)}
          >
            <StaggerView index={index}>
              <Card
                padding={space.lg}
                style={[
                  styles.draftCard,
                  isSelected
                    ? {
                        borderColor: alpha(colors.primary, 0.55),
                        backgroundColor: alpha(colors.primary, 0.06),
                      }
                    : null,
                ]}
              >
            <View style={styles.draftHead}>
              <Pressable
                onPress={() => toggleSelect(entry.id)}
                hitSlop={10}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={`Select ${entry.description || 'draft'}`}
                style={styles.checkboxHit}
              >
                <Ionicons
                  name={isSelected ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={isSelected ? colors.primaryStrong : colors.mutedForeground}
                />
              </Pressable>
              <Pressable
                onPress={() => router.push(`/edit-transaction/${entry.id}`)}
                style={{ flex: 1, minWidth: 0, gap: 4 }}
              >
                <View style={styles.titleRow}>
                  <Text variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {entry.description || 'Untitled draft'}
                  </Text>
                  <SourceBadge source={entry.source} showManual />
                </View>
                <Text variant="caption" tone="muted" numberOfLines={2}>
                  {relativeDay(entry.date, locale)}
                  {flowLabel ? ` · ${flowLabel}` : ''}
                  {` · ${transactionSourceLabel(entry.source)}`}
                </Text>
              </Pressable>
              <Money
                value={signedValue}
                size="title"
                signed
                tone={kind === 'INCOME' ? 'income' : kind === 'EXPENSE' ? 'expense' : 'default'}
              />
            </View>
            <View style={styles.cardActions}>
              <Button
                label="Edit"
                size="sm"
                variant="outline"
                icon="create-outline"
                onPress={() => router.push(`/edit-transaction/${entry.id}`)}
              />
              <Button
                label="Approve"
                size="sm"
                variant="tonal"
                icon="checkmark"
                disabled={bulk.isPending}
                onPress={() => approve([entry.id])}
              />
              <Button
                label="Reject"
                size="sm"
                variant="ghost"
                icon="close"
                disabled={bulk.isPending}
                onPress={() => reject([entry.id])}
              />
              </View>
              </Card>
            </StaggerView>
          </Animated.View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  listContent: { gap: space.md, paddingBottom: 168 },
  chipRow: { flexDirection: 'row', gap: space.sm, paddingRight: space.md },
  bulkCard: { gap: space.sm },
  bulkTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
  bulkActions: { flexDirection: 'row', gap: space.sm },
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  draftCard: { gap: space.md },
  draftHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  checkboxHit: { paddingTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
});
