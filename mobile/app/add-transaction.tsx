import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EntryScreen, type EntryKind } from '../src/features/transaction/EntryScreen';

const KINDS: EntryKind[] = ['EXPENSE', 'INCOME', 'TRANSFER'];

export default function AddTransactionScreen() {
  const { type } = useLocalSearchParams<{ type?: string }>();
  const kind = KINDS.find((value) => value === type?.toUpperCase());
  return <EntryScreen mode="create" initialKind={kind} />;
}
