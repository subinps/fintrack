import React, { useMemo } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  Text,
  useSnackbar,
  useTheme,
} from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { useGetTrash, useRestoreTransaction, useBulkTransactionAction, type Transaction } from '../src/hooks/useQueries';
import { useAlert } from '../src/context/AlertContext';
import { transactionTotal } from '../src/lib/format';
import { formatDate } from '../src/lib/format';

export default function TrashScreen() {
  const { colors, locale } = useTheme();
  const { showAlert } = useAlert();
  const snackbar = useSnackbar();
  const { data: transactions, isLoading, refetch, isRefetching } = useGetTrash();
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

  const voidedTotal = useMemo(() => rows.length, [rows]);

  return (
    <Screen
      title="Trash"
      eyebrow={voidedTotal === 0 ? 'Empty' : `${voidedTotal} voided`}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      right={
        rows.length > 0 ? (
          <Button label="Restore all" variant="ghost" size="sm" icon="refresh" onPress={restoreAll} />
        ) : undefined
      }
    >
      {isLoading ? (
        <SkeletonList rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="sparkles-outline"
          title="Nothing in the trash"
          body="Deleted transactions pause here first, so a mistake costs a tap rather than a balance."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <SectionHeader title="Voided transactions" hint="Restoring rewrites the ledger entry" />
          <Card padding={0}>
            {rows.map((row, index) => {
              const amount = transactionTotal(row);
              const accounts = row.splits
                .map((split) => split.account?.name)
                .filter(Boolean)
                .join(' · ');
              return (
                <ListItem
                  key={row.id}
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
                  divider={index < rows.length - 1}
                />
              );
            })}
          </Card>
          <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
            Restored entries keep their original date and category.
          </Text>
        </View>
      )}
    </Screen>
  );
}
