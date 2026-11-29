import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton, Text, useTheme } from '../src/design-system';
import { space } from '../src/design-system/tokens';
import { TransactionForm } from '../src/features/transaction/TransactionForm';

export default function AddTransactionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const kind =
    params.type === 'INCOME' ? 'INCOME' : params.type === 'TRANSFER' ? 'TRANSFER' : 'EXPENSE';

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Close" variant="tonal" onPress={() => router.back()} />
        <Text variant="title" style={{ flex: 1, textAlign: 'center' }}>
          {kind === 'INCOME' ? 'Record income' : kind === 'TRANSFER' ? 'Move money' : 'Record expense'}
        </Text>
        <Ionicons name="sparkles-outline" size={20} color={colors.primary} />
      </View>
      <TransactionForm mode="create" defaultKind={kind} />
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
