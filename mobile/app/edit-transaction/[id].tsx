import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EntryScreen } from '../../src/features/transaction/EntryScreen';

export default function EditTransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();

  return <EntryScreen mode="edit" transactionId={Number(id)} />;
}
