import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getApiBaseUrl } from '../lib/api';
import * as SecureStore from '../lib/secureStore';
import { syncAiSettingsFromServer } from './aiProviders';
import {
  buildDraftNotificationMessage,
  describeAiProcessingError,
  getActiveAiParserInfo,
  getAutoProcessNotificationsEnabled,
  isTransientNetworkError,
  runAgenticQueueProcessing,
} from './aiParser';
import { AutomationHistoryService } from './automationHistory';
import {
  extractNotificationContent,
  loadNotificationFilterSettings,
  shouldCaptureNotification,
} from './notificationFilter';
import { NotificationStore } from './notificationStore';
import { ensureNotificationChannelsAsync } from './pushNotifications';

export const headlessNotificationHandler = async (data: any) => {
  let { notification } = data ?? {};

  if (typeof notification === 'string') {
    try {
      notification = JSON.parse(notification);
    } catch (e) {
      console.error('[HeadlessTask] Failed to parse notification string:', e);
      return;
    }
  }

  if (!notification) return;

  const { packageName, appName, title, text, subText } = extractNotificationContent(notification);

  if (!text && !title) return;

  try {
    // 1. Strict allowlist + keyword check against full notification text (including bigText & grouped lines)
    const [whitelistedApps, ignoredApps, filterSettings] = await Promise.all([
      NotificationStore.getWhitelistedApps(),
      NotificationStore.getIgnoredApps(),
      loadNotificationFilterSettings(),
    ]);

    const check = shouldCaptureNotification({
      packageName,
      title,
      text,
      subText,
      whitelistedPackages: whitelistedApps.map((a) => a.packageName),
      ignoredPackages: ignoredApps,
      keywords: filterSettings.keywords,
      keywordFilterEnabled: filterSettings.keywordFilterEnabled,
      ignoredKeywords: filterSettings.ignoredKeywords,
    });

    if (!check.capture) return;

    const matchedApp = whitelistedApps.find(
      (a) => a.packageName.toLowerCase() === packageName.toLowerCase(),
    );
    if (matchedApp) {
      await NotificationStore.addWhitelistedApp({
        ...matchedApp,
        lastSeen: new Date().toISOString(),
      });
    }

    // Deduplicate identical alerts captured within 60 seconds
    const existing = await NotificationStore.getPending();
    const nowMs = Date.now();
    const isDup = existing.some(
      (item) =>
        item.packageName === packageName &&
        item.title === title &&
        item.text === text &&
        nowMs - Date.parse(item.timestamp) < 60_000,
    );
    if (isDup) return;

    // 2. Persist to pending queue first so nothing is lost if background network is sleeping
    await NotificationStore.addPending({
      packageName,
      appName: matchedApp?.appName || appName,
      title,
      text,
      matchedKeyword: check.matchedKeyword,
      fullData: notification,
    });

    // 3. Process with AI only when auto-draft is enabled and the session is ready;
    //    never emit a notification before processing completes with real drafts.
    const [autoProcess, mode, accessToken, refreshToken] = await Promise.all([
      getAutoProcessNotificationsEnabled(),
      SecureStore.getItemAsync('app_mode'),
      SecureStore.getItemAsync('accessToken'),
      SecureStore.getItemAsync('refreshToken'),
    ]);

    if (!autoProcess) return;
    if (mode !== 'local' && !accessToken && !refreshToken) return;

    if (mode !== 'local') {
      await getApiBaseUrl();
    }

    let parserInfo = await getActiveAiParserInfo();
    if (!parserInfo.ready && mode !== 'local') {
      await syncAiSettingsFromServer().catch(() => ({ synced: false }));
      parserInfo = await getActiveAiParserInfo();
    }
    if (!parserInfo.ready) return;

    try {
      const res = await runAgenticQueueProcessing({ respectFilter: true });
      if (res.draftedSummaries.length > 0) {
        const msg = buildDraftNotificationMessage(res.draftedSummaries);
        const primaryTxId = res.createdTransactionIds.length === 1 ? res.createdTransactionIds[0] : undefined;
        await ensureNotificationChannelsAsync().catch(() => undefined);
        await Notifications.scheduleNotificationAsync({
          content: {
            title: msg.title,
            body: msg.body,
            sound: 'default',
            data: {
              type: 'PARSED_ALERT',
              route: msg.route,
              url: msg.route,
              ...(primaryTxId ? { transactionId: primaryTxId } : {}),
            },
            ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
          },
          trigger: null,
        });
      }
    } catch (agentErr) {
      const errorText = describeAiProcessingError(agentErr);
      await AutomationHistoryService.addLog({
        notificationText: `${title || appName}: ${text}`,
        status: 'FAILED',
        result: errorText,
      });
      if (!isTransientNetworkError(agentErr)) {
        await ensureNotificationChannelsAsync().catch(() => undefined);
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Could not auto-draft alert',
            body: `${errorText.slice(0, 120)} · Tap to review status`,
            sound: 'default',
            data: {
              type: 'AUTOMATION_FAILED',
              route: '/automation?tab=history&filter=FAILED',
              url: '/automation?tab=history&filter=FAILED',
            },
            ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
          },
          trigger: null,
        }).catch(() => undefined);
      }
    }
  } catch (error) {
    console.error('[HeadlessTask] Error:', error);
  }
};
