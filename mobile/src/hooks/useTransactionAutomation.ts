import { useState, useEffect, useCallback } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useNotificationListener } from './useNotificationListener';
import {
  getActiveAiParserInfo,
  getAutoProcessNotificationsEnabled,
  runAgenticQueueProcessing,
} from '../services/aiParser';
import { NotificationStore } from '../services/notificationStore';

export const useTransactionAutomation = () => {
  const [isProcessing, setIsProcessing] = useState(false);
  const queryClient = useQueryClient();

  const invalidateLedger = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['transactions', 'drafts'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['networth'] });
  }, [queryClient]);

  const flushPendingWithAgent = useCallback(async () => {
    try {
      const [autoEnabled, aiInfo, pending] = await Promise.all([
        getAutoProcessNotificationsEnabled(),
        getActiveAiParserInfo(),
        NotificationStore.getPending(),
      ]);
      if (!autoEnabled || !aiInfo.ready || pending.length === 0) return;

      setIsProcessing(true);
      const res = await runAgenticQueueProcessing({ respectFilter: true });
      if (res.draftedCount > 0 || res.accountProposalCount > 0) {
        invalidateLedger();
      }
    } catch {
      // Queued alerts remain safe in NotificationStore if network/AI fails
    } finally {
      setIsProcessing(false);
    }
  }, [invalidateLedger]);

  const handleNotification = useCallback(async () => {
    await flushPendingWithAgent();
  }, [flushPendingWithAgent]);

  const { hasPermission, requestPermission } = useNotificationListener(handleNotification);

  useEffect(() => {
    if (!hasPermission) return;
    void flushPendingWithAgent();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void flushPendingWithAgent();
      }
    });
    return () => sub.remove();
  }, [hasPermission, flushPendingWithAgent]);

  return {
    hasPermission,
    requestPermission,
    isProcessing,
    flushPendingWithAgent,
  };
};
