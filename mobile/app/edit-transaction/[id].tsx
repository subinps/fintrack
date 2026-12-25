import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EntryScreen } from '../../src/features/transaction/EntryScreen';

export default function EditTransactionScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const raw = Array.isArray(id) ? id[0] : id;
  const parsed = raw ? Number(raw) : NaN;
  const transactionId = Number.isInteger(parsed) && parsed > 0 ? parsed : 0;

  return <EntryScreen key={`edit-${transactionId}`} mode="edit" transactionId={transactionId} />;
}
