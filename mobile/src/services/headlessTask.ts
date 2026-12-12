import * as Notifications from 'expo-notifications';
import * as SecureStore from '../lib/secureStore';
import {
  getActiveAiParserInfo,
  getAutoProcessNotificationsEnabled,
  runAgenticQueueProcessing,
} from './aiParser';
import { AutomationHistoryService } from './automationHistory';
import { NotificationStore } from './notificationStore';

const DEFAULT_KEYWORDS = [
  'spent',
  'debited',
  'credited',
  'bank',
  'acct',
  'txn',
  'payment',
  'sent',
  'received',
  'purchase',
  'paid',
  'upi',
];

export const headlessNotificationHandler = async (data: any) => {
  let { notification } = data;

  if (typeof notification === 'string') {
    try {
      notification = JSON.parse(notification);
    } catch (e) {
      console.error('[HeadlessTask] Failed to parse notification string:', e);
      return;
    }
  }

  if (!notification) return;

  const text = notification.text || notification.bigText || '';
  const title = notification.title || notification.titleBig || '';
  const subText = notification.subText || '';
  const packageName = notification.app || notification.packageName || 'unknown';
  const appName = notification.appName || packageName;

  if (!text && !title) return;

  try {
    // 1. Check ignored & whitelist status
    const [isIgnored, isWhitelisted, keywordsStr] = await Promise.all([
      NotificationStore.isIgnored(packageName),
      NotificationStore.isWhitelisted(packageName),
      SecureStore.getItemAsync('notification_keywords'),
    ]);
    if (isIgnored) return;

    const keywords = keywordsStr
      ? keywordsStr
          .split(',')
          .map((k) => k.trim().toLowerCase())
          .filter((k) => k.length > 0)
      : DEFAULT_KEYWORDS;

    const fullContent = `${title} ${text} ${subText}`.toLowerCase();
    const hasKeyword = keywords.some((k) => fullContent.includes(k));
    if (!hasKeyword) return;

    if (!isWhitelisted) {
      // Auto-discover likely payment apps matching trigger keywords
      await NotificationStore.addWhitelistedApp({
        packageName,
        appName,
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

    // 2. Always persist to pending queue first so nothing is lost if offline
    await NotificationStore.addPending({
      packageName,
      appName,
      title,
      text,
      fullData: notification,
    });

    // 3. Automatically process with FinTrack Agentic AI & MCP tools when configured
    const [autoProcess, parserInfo] = await Promise.all([
      getAutoProcessNotificationsEnabled(),
      getActiveAiParserInfo(),
    ]);

    if (autoProcess && parserInfo.ready) {
      try {
        const res = await runAgenticQueueProcessing();
        if (res.draftedCount > 0) {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: `${res.draftedCount} Draft Transaction${res.draftedCount > 1 ? 's' : ''} Ready`,
              body: 'FinTrack AI drafted your alert using your accounts. Tap to review and approve.',
              data: { url: '/(tabs)/transactions' },
            },
            trigger: null,
          });
        }
        return;
      } catch (agentErr) {
        await AutomationHistoryService.addLog({
          notificationText: `${title || appName}: ${text}`,
          status: 'FAILED',
          result:
            agentErr instanceof Error
              ? `Auto-draft queued: ${agentErr.message}`
              : 'Auto-draft queued for manual review.',
        });
      }
    }

    // Fallback: let the user know an alert is queued for review
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Transaction Alert Captured',
        body: 'Tap to let FinTrack AI draft and file this alert.',
        data: { url: '/automation' },
      },
      trigger: null,
    });
  } catch (error) {
    console.error('[HeadlessTask] Error:', error);
  }
};
