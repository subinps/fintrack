import * as Notifications from 'expo-notifications';
import {
  getActiveAiParserInfo,
  getAutoProcessNotificationsEnabled,
  runAgenticQueueProcessing,
} from './aiParser';
import { AutomationHistoryService } from './automationHistory';
import {
  loadNotificationFilterSettings,
  shouldCaptureNotification,
} from './notificationFilter';
import { NotificationStore } from './notificationStore';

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
    // 1. Strict allowlist + keyword check:
    //    Only capture notifications from apps selected by the user,
    //    and only when active keywords match (if keyword filtering is set).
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
    });

    if (!check.capture) return;

    // Update lastSeen timestamp for the already-selected app
    const matchedApp = whitelistedApps.find((a) => a.packageName === packageName);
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

    // 2. Always persist to pending queue first so nothing is lost if offline
    await NotificationStore.addPending({
      packageName,
      appName: matchedApp?.appName || appName,
      title,
      text,
      fullData: notification,
    });

    // 3. Automatically process with Fynd Money Agentic AI & MCP tools when configured
    const [autoProcess, parserInfo] = await Promise.all([
      getAutoProcessNotificationsEnabled(),
      getActiveAiParserInfo(),
    ]);

    if (autoProcess && parserInfo.ready) {
      try {
        const res = await runAgenticQueueProcessing();
        if (res.draftedCount > 0 || res.accountProposalCount > 0) {
          const parts: string[] = [];
          if (res.draftedCount > 0) {
            parts.push(`${res.draftedCount} Transaction Draft${res.draftedCount > 1 ? 's' : ''}`);
          }
          if (res.accountProposalCount > 0) {
            parts.push(
              `${res.accountProposalCount} Account Proposal${res.accountProposalCount > 1 ? 's' : ''}`,
            );
          }
          await Notifications.scheduleNotificationAsync({
            content: {
              title: `${parts.join(' & ')} Ready`,
              body:
                res.accountProposalCount > 0
                  ? 'Tap to approve suggested accounts and review your drafted alerts in Drafts.'
                  : 'Fynd Money AI drafted your alert using your accounts. Tap to review and approve.',
              data: {
                route: '/(tabs)/transactions?view=drafts',
                url: '/(tabs)/transactions?view=drafts',
              },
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
        body: 'Tap to let Fynd Money AI draft and file this alert.',
        data: { route: '/automation', url: '/automation' },
      },
      trigger: null,
    });
  } catch (error) {
    console.error('[HeadlessTask] Error:', error);
  }
};
