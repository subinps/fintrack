import React, { useMemo } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  GroupedItem,
  ListItem,
  ScreenList,
  SectionHeader,
  SkeletonList,
  Text,
  groupPosition,
  useSnackbar,
  useTheme,
  type GroupPosition,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetNotifications, useMarkNotificationsRead, useClearNotifications, type AppNotification } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { routeFromNotificationData } from '../src/services/pushNotifications';

const ICONS: Record<string, { icon: string; key: string }> = {
  NETWORTH: { icon: 'trending-up', key: 'networth' },
  PRICE: { icon: 'pulse', key: 'price' },
  BUDGET: { icon: 'pie-chart', key: 'budget' },
  TRANSACTION: { icon: 'swap-horizontal', key: 'transaction' },
  ACCOUNT: { icon: 'wallet', key: 'account' },
  SECURITY: { icon: 'shield-checkmark-outline', key: 'security' },
  RECURRING_CONFIRM: { icon: 'repeat', key: 'recurring' },
  RECURRING_POSTED: { icon: 'repeat', key: 'recurring' },
  RECURRING_REMINDER: { icon: 'alarm-outline', key: 'bills' },
  RECURRING_FAILED: { icon: 'warning-outline', key: 'recurring' },
  AUTOMATION: { icon: 'flash-outline', key: 'automation' },
  AUTOMATION_FAILED: { icon: 'warning-outline', key: 'automation' },
  AUTOMATION_DISABLED: { icon: 'pause-circle-outline', key: 'automation' },
  JOB_FAILED: { icon: 'warning-outline', key: 'automation' },
  PARSED_ALERT: { icon: 'sparkles-outline', key: 'automation' },
  SHARE_DRAFT: { icon: 'document-text-outline', key: 'automation' },
  SHARE_ERROR: { icon: 'alert-circle-outline', key: 'automation' },
  SHARE_NEEDS_INPUT: { icon: 'chatbubble-ellipses-outline', key: 'automation' },
  SPLIT_INVITE: { icon: 'people-outline', key: 'splits' },
  SPLIT_INVITE_ACCEPTED: { icon: 'people-outline', key: 'splits' },
  SPLIT_INVITE_DECLINED: { icon: 'people-outline', key: 'splits' },
  SPLIT_APPROVAL: { icon: 'checkmark-done-outline', key: 'splits' },
  SPLIT_APPROVAL_REJECTED: { icon: 'close-circle-outline', key: 'splits' },
  SPLIT_EXPENSE: { icon: 'receipt-outline', key: 'splits' },
  SPLIT_POST_FAILED: { icon: 'alert-circle-outline', key: 'splits' },
  SPLIT_SETTLEMENT: { icon: 'cash-outline', key: 'splits' },
};

const groupOf = (type: string) =>
  ICONS[type] ??
  ICONS[type.toUpperCase()] ?? { icon: 'notifications-outline', key: 'other' };

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

type Row =
  | { kind: 'section'; key: string; title: string; hint?: string; count?: number }
  | { kind: 'item'; key: string; item: AppNotification; position: GroupPosition };

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const snackbar = useSnackbar();
  const { data, isLoading, error, refetch, isRefetching } = useGetNotifications();
  const markRead = useMarkNotificationsRead();
  const clearAll = useClearNotifications();
  const { showAlert } = useAlert();

  const confirmClear = () => {
    showAlert('Clear notifications', 'This removes every notification on this device. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear all',
        style: 'destructive',
        onPress: () => {
          void clearAll.mutateAsync().then(() => snackbar.show({ message: 'Notifications cleared' }));
        },
      },
    ]);
  };

  const items: AppNotification[] = data?.items ?? [];
  const unread = data?.unread ?? 0;

  const rows = useMemo<Row[]>(() => {
    const unreadRows = items.filter((item) => !item.readAt);
    const readRows = items.filter((item) => item.readAt);
    const next: Row[] = [];
    if (unreadRows.length > 0) {
      next.push({ kind: 'section', key: 'section-new', title: 'New', hint: 'Tap to mark read', count: unreadRows.length });
      unreadRows.forEach((item, index) =>
        next.push({
          kind: 'item',
          key: `u-${item.id}`,
          item,
          position: groupPosition(index, unreadRows.length),
        }),
      );
    }
    if (readRows.length > 0) {
      next.push({
        kind: 'section',
        key: 'section-earlier',
        title: unreadRows.length > 0 ? 'Earlier' : 'All notifications',
      });
      readRows.forEach((item, index) =>
        next.push({
          kind: 'item',
          key: `r-${item.id}`,
          item,
          position: groupPosition(index, readRows.length),
        }),
      );
    }
    return next;
  }, [items]);

  return (
    <ScreenList
      title="Notifications"
      eyebrow={unread > 0 ? `${unread} unread` : 'All caught up'}
      info="notifications"
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        items.length > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {unread > 0 ? (
              <Button
                label="Mark all read"
                variant="ghost"
                size="sm"
                icon="checkmark-done"
                onPress={() => {
                  void markRead.mutateAsync();
                  snackbar.show({ message: 'Everything marked as read' });
                }}
              />
            ) : null}
            <Button label="Clear" variant="ghost" size="sm" icon="trash-outline" onPress={confirmClear} />
          </View>
        ) : undefined
      }
      data={isLoading ? [] : rows}
      estimatedItemSize={72}
      keyExtractor={(row) => row.key}
      getItemType={(row) => row.kind}
      empty={
        error ? (
          <ErrorState message="Could not load notifications." onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonList rows={5} />
        ) : (
          <EmptyState
            icon="notifications-outline"
            title="Nothing yet"
            body="Net worth snapshots, price moves and ledger alerts land here as they happen."
          />
        )
      }
      footer={
        !isLoading && items.length > 0 && items.every((item) => item.readAt) ? (
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            You are up to date.
          </Text>
        ) : null
      }
      renderItem={(row) => {
        if (row.kind === 'section') {
          return (
            <SectionHeader
              title={row.title}
              hint={row.hint}
              action={
                row.count ? (
                  <Chip label={`${row.count} new`} tone={colors.primarySoft} toneText={colors.primary} />
                ) : undefined
              }
            />
          );
        }
        const { item, position } = row;
        const group = groupOf(item.type);
        const isUnread = !item.readAt;
        const target = routeFromNotificationData({ type: item.type, href: item.href });
        const hasTarget = Boolean(target && target !== '/notifications');
        return (
          <GroupedItem position={position} gapAfter={space.sm}>
            <ListItem
              title={item.title}
              subtitle={item.body}
              icon={group.icon as never}
              iconTone={isUnread ? colors.primary : colors.mutedForeground}
              meta={`${relativeTime(item.createdAt)}${isUnread ? ' · unread' : ''}`}
              chevron={hasTarget}
              onPress={() => {
                if (isUnread) void markRead.mutateAsync();
                if (hasTarget) {
                  router.push(target as never);
                }
              }}
            />
          </GroupedItem>
        );
      }}
    />
  );
}
