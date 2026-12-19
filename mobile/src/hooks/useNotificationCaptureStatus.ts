import { useCallback, useEffect, useState } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { NotificationStore } from '../services/notificationStore';
import { DraftAccountProposalStore } from '../services/draftProposals';

const { RNAndroidNotificationListener } = NativeModules;

export interface NotificationCaptureStatus {
  enabled: boolean;
  hasPermission: boolean;
  appCount: number;
  pendingCount: number;
  proposalCount: number;
  reload: () => Promise<void>;
}

/**
 * Reports whether Android notification capture is genuinely enabled by the user
 * (native listener available + OS permission granted + at least 1 app monitored).
 */
export function useNotificationCaptureStatus(): NotificationCaptureStatus {
  const [hasPermission, setHasPermission] = useState(false);
  const [appCount, setAppCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [proposalCount, setProposalCount] = useState(0);

  const reload = useCallback(async () => {
    if (Platform.OS !== 'android' || !RNAndroidNotificationListener) {
      setHasPermission(false);
      setAppCount(0);
      setPendingCount(0);
      setProposalCount(0);
      return;
    }
    try {
      const [status, apps, pending, proposals] = await Promise.all([
        RNAndroidNotificationListener.getPermissionStatus().catch(() => 'denied'),
        NotificationStore.getWhitelistedApps(),
        NotificationStore.getPending(),
        DraftAccountProposalStore.getProposals(),
      ]);
      setHasPermission(status === 'authorized');
      setAppCount(apps.length);
      setPendingCount(pending.length);
      setProposalCount(proposals.length);
    } catch {
      // Keep previous safe state if native module or store read fails
    }
  }, []);

  useEffect(() => {
    void reload();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    const unsubProposals = DraftAccountProposalStore.subscribe((items) => {
      setProposalCount(items.length);
    });
    return () => {
      sub.remove();
      unsubProposals();
    };
  }, [reload]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return {
    enabled: Platform.OS === 'android' && Boolean(RNAndroidNotificationListener) && hasPermission && appCount > 0,
    hasPermission,
    appCount,
    pendingCount,
    proposalCount,
    reload,
  };
}
