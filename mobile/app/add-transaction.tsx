import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EntryScreen } from '../src/features/transaction/EntryScreen';

export default function AddTransactionScreen() {
  const { tab, duplicateId } = useLocalSearchParams<{ tab?: string; duplicateId?: string }>();
  const initialTab = tab === 'advanced' ? 'advanced' : 'simple';
  const dup = duplicateId ? Number(duplicateId) : undefined;
  return (
    <EntryScreen
      mode="create"
      initialTab={initialTab}
      duplicateId={dup && Number.isFinite(dup) ? dup : undefined}
    />
  );
}
