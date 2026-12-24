import * as Notifications from 'expo-notifications';
import { NativeModules, Platform } from 'react-native';
import * as SecureStore from '../lib/secureStore';
import { ensureNotificationChannelsAsync } from './pushNotifications';

export const SHARE_LIVE_STATUS_KEY = 'share_live_status_notifications';
export const SHARE_PROGRESS_CHANNEL_ID = 'share-progress';

const lastProgressTextByShare = new Map<string, string>();
const latestSeqByShare = new Map<string, number>();
const queueByShare = new Map<string, Promise<void>>();
let prefCache: boolean | null = null;

function syncNativeLiveStatusPref(enabled: boolean): void {
  if (Platform.OS !== 'android') return;
  try {
    const mod = NativeModules.FyndShareIntent as
      | { setLiveStatusNotificationsEnabled?: (value: boolean) => void }
      | undefined;
    mod?.setLiveStatusNotificationsEnabled?.(enabled);
  } catch {
    // Older native builds without this bridge method ignore gracefully.
  }
}

function notificationIdForShare(shareId: string): string {
  const safe = shareId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'receipt';
  return `share-live-${safe}`;
}

export async function getShareLiveStatusNotificationsEnabled(): Promise<boolean> {
  if (prefCache !== null) return prefCache;
  try {
    const raw = await SecureStore.getItemAsync(SHARE_LIVE_STATUS_KEY);
    const enabled = raw !== 'false';
    prefCache = enabled;
    syncNativeLiveStatusPref(enabled);
    return enabled;
  } catch {
    return true;
  }
}

export async function setShareLiveStatusNotificationsEnabled(enabled: boolean): Promise<void> {
  prefCache = enabled;
  syncNativeLiveStatusPref(enabled);
  await SecureStore.setItemAsync(SHARE_LIVE_STATUS_KEY, enabled ? 'true' : 'false');
}

export function resetShareLiveStatusCacheForTests(): void {
  prefCache = null;
  lastProgressTextByShare.clear();
  latestSeqByShare.clear();
  queueByShare.clear();
}

function enqueueForShare(shareId: string, task: () => Promise<void>): Promise<void> {
  const prev = queueByShare.get(shareId) ?? Promise.resolve();
  const next = prev.then(task, task).finally(() => {
    if (queueByShare.get(shareId) === next) {
      queueByShare.delete(shareId);
    }
  });
  queueByShare.set(shareId, next);
  return next;
}

async function dismissProgressNotificationsForShare(shareId: string, identifier: string): Promise<void> {
  if (typeof Notifications.dismissNotificationAsync === 'function') {
    await Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
  }
  if (
    typeof Notifications.getPresentedNotificationsAsync === 'function' &&
    typeof Notifications.dismissNotificationAsync === 'function'
  ) {
    try {
      const presented = await Notifications.getPresentedNotificationsAsync();
      for (const item of presented) {
        const req = item?.request;
        if (!req?.identifier || req.identifier === identifier) continue;
        const data = (req.content?.data ?? {}) as Record<string, unknown>;
        if (data.shareId === shareId && String(data.type ?? '').toLowerCase() === 'share_progress') {
          await Notifications.dismissNotificationAsync(req.identifier).catch(() => undefined);
        }
      }
    } catch {
      // Ignore if platform does not support querying presented notifications.
    }
  }
}

export async function updateShareLiveNotification(params: {
  shareId: string;
  title: string;
  body: string;
  route: string;
  phase: 'progress' | 'done' | 'needs_input' | 'error';
  type?: string;
  transactionId?: number;
}): Promise<void> {
  if (Platform.OS === 'web') return;
  const isProgress = params.phase === 'progress';
  const identifier = notificationIdForShare(params.shareId);
  const seq = (latestSeqByShare.get(params.shareId) ?? 0) + 1;
  latestSeqByShare.set(params.shareId, seq);

  return enqueueForShare(params.shareId, async () => {
    if (isProgress) {
      // Drop superseded progress updates so an older in-flight call can never
      // re-post "Processing shared receipt…" after drafting finishes.
      if (latestSeqByShare.get(params.shareId) !== seq) return;
      const enabled = await getShareLiveStatusNotificationsEnabled();
      if (!enabled) return;
      if (latestSeqByShare.get(params.shareId) !== seq) return;
      const dedupeKey = `${params.title}|${params.body}`;
      if (lastProgressTextByShare.get(params.shareId) === dedupeKey) return;
      lastProgressTextByShare.set(params.shareId, dedupeKey);
    } else {
      lastProgressTextByShare.delete(params.shareId);
    }

    try {
      await ensureNotificationChannelsAsync();
      if (isProgress) {
        if (latestSeqByShare.get(params.shareId) !== seq) return;
      } else {
        // Clear ongoing sticky progress before posting the final dismissible alert
        // on the regular channel (Android channels cannot change per-update).
        await dismissProgressNotificationsForShare(params.shareId, identifier);
      }
      const targetChannel = isProgress ? SHARE_PROGRESS_CHANNEL_ID : 'general';
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: params.title,
          body: params.body,
          ...(isProgress
            ? {
                sound: false,
                vibrate: [],
                sticky: true,
                autoDismiss: false,
                priority: Notifications.AndroidNotificationPriority.LOW,
              }
            : {
                sound: 'default',
                sticky: false,
                autoDismiss: true,
              }),
          data: {
            route: params.route,
            url: params.route,
            type: params.type ?? (isProgress ? 'share_progress' : `share_${params.phase}`),
            shareId: params.shareId,
            ...(params.transactionId ? { transactionId: params.transactionId } : {}),
          },
        },
        // expo-notifications ignores content.channelId on Android and reads trigger.channelId;
        // trigger: null falls back to expo_notifications_fallback_notification_channel (loud).
        trigger: Platform.OS === 'android' ? { channelId: targetChannel } : null,
      });
    } catch {
      // Notifications may be denied on Android 13+; outcome is still persisted.
    }
  });
}

export async function dismissShareLiveNotification(shareId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const seq = (latestSeqByShare.get(shareId) ?? 0) + 1;
  latestSeqByShare.set(shareId, seq);
  lastProgressTextByShare.delete(shareId);
  return enqueueForShare(shareId, async () => {
    try {
      await dismissProgressNotificationsForShare(shareId, notificationIdForShare(shareId));
    } catch {
      // Ignore missing/denied notification errors.
    }
  });
}
