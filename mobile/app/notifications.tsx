import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetNotifications, useMarkNotificationsRead, type AppNotification } from '../src/hooks/useQueries';

const ICONS: Record<string, { icon: string; key: string }> = {
  NETWORTH: { icon: 'trending-up', key: 'networth' },
  PRICE: { icon: 'pulse', key: 'price' },
  BUDGET: { icon: 'pie-chart', key: 'budget' },
  TRANSACTION: { icon: 'swap-horizontal', key: 'transaction' },
  ACCOUNT: { icon: 'wallet', key: 'account' },
};

const groupOf = (type: string) => ICONS[type] ?? { icon: 'notifications-outline', key: 'other' };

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

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const { data, isLoading, refetch, isRefetching } = useGetNotifications();
  const markRead = useMarkNotificationsRead();

  const items: AppNotification[] = data?.items ?? [];
  const unread = data?.unread ?? 0;

  const unreadRows = useMemo(() => items.filter((item) => !item.readAt), [items]);
  const readRows = useMemo(() => items.filter((item) => item.readAt), [items]);

  const renderRow = (item: AppNotification, index: number, count: number) => {
    const group = groupOf(item.type);
    const isUnread = !item.readAt;
    return (
      <ListItem
        key={item.id}
        title={item.title}
        subtitle={item.body}
        icon={group.icon as never}
        iconTone={isUnread ? colors.primary : colors.mutedForeground}
        meta={`${relativeTime(item.createdAt)}${isUnread ? ' · unread' : ''}`}
        divider={index < count - 1}
        onPress={() => {
          if (isUnread) void markRead.mutateAsync();
        }}
      />
    );
  };

  return (
    <Screen
      title="Activity"
      eyebrow={unread > 0 ? `${unread} unread` : 'All caught up'}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        unread > 0 ? (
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
        ) : undefined
      }
    >
      {isLoading ? (
        <SkeletonList rows={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="notifications-outline"
          title="Nothing yet"
          body="Net worth snapshots, price moves and ledger alerts land here as they happen."
        />
      ) : (
        <>
          {unreadRows.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader
                title="New"
                hint="Tap to mark read"
                action={<Chip label={`${unreadRows.length} new`} tone={colors.primarySoft} toneText={colors.primary} />}
              />
              <Card padding={0}>{unreadRows.map((item, index) => renderRow(item, index, unreadRows.length))}</Card>
            </View>
          ) : null}
          {readRows.length > 0 ? (
            <View style={{ gap: space.sm }}>
              <SectionHeader title={unreadRows.length > 0 ? 'Earlier' : 'All notifications'} />
              <Card padding={0}>{readRows.map((item, index) => renderRow(item, index, readRows.length))}</Card>
            </View>
          ) : (
            <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
              You are up to date.
            </Text>
          )}
        </>
      )}
    </Screen>
  );
}
