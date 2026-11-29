import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState, IconButton, SkeletonCard, Text, useTheme } from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import { TransactionForm } from '../../src/features/transaction/TransactionForm';
import { useGetTransaction } from '../../src/hooks/useQueries';

export default function EditTransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const transactionId = Number(id);
  const transaction = useGetTransaction(transactionId);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" variant="tonal" onPress={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', gap: 1 }}>
          <Text variant="title">Edit transaction</Text>
          <Text variant="caption" tone="muted">
            {transaction.data ? new Date(transaction.data.date).toLocaleDateString() : 'Loading'}
          </Text>
        </View>
        <View style={{ width: 44 }} />
      </View>
      {transaction.isLoading ? (
        <View style={{ padding: space.xl }}>
          <SkeletonCard height={220} />
        </View>
      ) : transaction.error || !transaction.data ? (
        <ErrorState
          title="That transaction is not available"
          message="It may have been deleted from another device."
          onRetry={() => void transaction.refetch()}
        />
      ) : (
        <TransactionForm mode="edit" initial={transaction.data} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    height: 56,
  },
});
