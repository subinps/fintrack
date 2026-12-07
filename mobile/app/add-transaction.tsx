import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { EntryScreen } from '../src/features/transaction/EntryScreen';

export default function AddTransactionScreen() {
  const { tab, duplicateId, attachmentId, description } = useLocalSearchParams<{
    tab?: string;
    duplicateId?: string;
    attachmentId?: string;
    description?: string;
  }>();
  const initialTab = tab === 'advanced' ? 'advanced' : 'simple';
  const dup = duplicateId ? Number(duplicateId) : undefined;
  return (
    <EntryScreen
      mode="create"
      initialTab={initialTab}
      duplicateId={dup && Number.isFinite(dup) ? dup : undefined}
      initialAttachmentId={typeof attachmentId === 'string' && attachmentId ? attachmentId : undefined}
      initialDescription={typeof description === 'string' && description ? description : undefined}
    />
  );
}
