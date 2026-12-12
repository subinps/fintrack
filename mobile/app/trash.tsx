import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  EmptyState,
  ErrorState,
  ListItem,
  Money,
  ScreenList,
  SectionHeader,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { alpha, radius, space } from '../src/design-system/tokens';
import { useGetTrash, useRestoreTransaction, useBulkTransactionAction, type Transaction } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { formatDate, transactionTotal } from '../src/lib/format';

export default function TrashScreen() {
  const { colors, dark, locale } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();
  const { data: transactions, isLoading, error, refetch, isRefetching } = useGetTrash();
  const restore = useRestoreTransaction();
  const bulk = useBulkTransactionAction();

  const rows: Transaction[] = transactions ?? [];

  const restoreOne = async (id: number) => {
    try {
      await restore.mutateAsync(id);
      snackbar.show({ message: 'Back in the ledger' });
    } catch (error) {
      snackbar.show({ message: 'Could not restore that transaction', tone: 'expense' });
    }
  };

  const restoreAll = () => {
    if (rows.length === 0) return;
    showAlert('Restore everything', `Put all ${rows.length} voided transactions back in the ledger?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore all',
        onPress: async () => {
          try {
            await bulk.mutateAsync({ ids: rows.map((row) => row.id), action: 'restore' });
            snackbar.show({ message: 'Ledger restored' });
          } catch (error) {
            snackbar.show({ message: 'Could not restore them', tone: 'expense' });
          }
        },
      },
    ]);
  };

  return (
    <ScreenList
      title="Trash"
      eyebrow={rows.length === 0 ? 'Empty' : `${rows.length} voided`}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        rows.length > 0 ? (
          <Button label="Restore all" variant="ghost" size="sm" icon="refresh" onPress={restoreAll} />
        ) : undefined
      }
      data={isLoading ? [] : rows}
      estimatedItemSize={76}
      keyExtractor={(row) => String(row.id)}
      header={
        rows.length > 0 ? <SectionHeader title="Voided transactions" hint="Restoring rewrites the ledger entry" /> : null
      }
      empty={
        error ? (
          <ErrorState message="Could not load trash." onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonList rows={4} />
        ) : (
          <EmptyState
            icon="sparkles-outline"
            title="Nothing in the trash"
            body="Deleted transactions pause here first, so a mistake costs a tap rather than a balance."
          />
        )
      }
      footer={
        rows.length > 0 ? (
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Restored entries keep their original date and category.
          </Text>
        ) : null
      }
      renderItem={(row, index) => {
        const amount = transactionTotal(row);
        const accounts = row.splits
          .map((split) => split.account?.name)
          .filter(Boolean)
          .join(' · ');
        const isFirst = index === 0;
        const isLast = index === rows.length - 1;
        return (
          <View
            style={{
              backgroundColor: colors.card,
              borderTopLeftRadius: isFirst ? radius.lg : 0,
              borderTopRightRadius: isFirst ? radius.lg : 0,
              borderBottomLeftRadius: isLast ? radius.lg : 0,
              borderBottomRightRadius: isLast ? radius.lg : 0,
              borderCurve: 'continuous',
              borderLeftWidth: StyleSheet.hairlineWidth,
              borderRightWidth: StyleSheet.hairlineWidth,
              borderTopWidth: isFirst ? StyleSheet.hairlineWidth : 0,
              borderBottomWidth: isLast ? StyleSheet.hairlineWidth : 0,
              borderColor: alpha(colors.foreground, dark ? 0.08 : 0.05),
              overflow: 'hidden',
            }}
          >
            <ListItem
              title={row.description}
              subtitle={`${formatDate(row.date, locale)}${accounts ? ` · ${accounts}` : ''}`}
              icon="trash-outline"
              iconTone={colors.expense}
              trailing={
                <View style={{ alignItems: 'flex-end', gap: space.xs }}>
                  <Money value={amount} size="body" />
                  <Button
                    label="Restore"
                    variant="tonal"
                    size="sm"
                    accent={colors.income}
                    onPress={() => void restoreOne(row.id)}
                  />
                </View>
              }
              divider={!isLast}
            />
          </View>
        );
      }}
    />
  );
}
