import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from '../lib/secureStore';
import api from '../lib/api';
import { DEFAULT_PUSH_PREFERENCES, type PushPreferences } from './pushPreferences';

export { DEFAULT_PUSH_PREFERENCES, type PushPreferences };

const REMINDER_TAG = 'fynd-bill-due';
const DAILY_DIGEST_ID = 'fynd-daily-digest';
export const EXPO_PUSH_TOKEN_KEY = 'expo_push_token';

export interface BillReminderRule {
  id: string;
  name: string;
  nextRunAt: string;
  isActive: boolean;
  remindDaysBefore: number;
  mode?: 'AUTO_POST' | 'CONFIRM';
  kind?: 'EXPENSE' | 'INCOME' | 'TRANSFER';
  template?: { lines?: Array<{ accountId: number }> };
}

export interface BillReminderCategoryOptions {
  billsDue?: boolean;
  recurringIncome?: boolean;
  recurringTransfer?: boolean;
}

export function resolveExpoProjectId(): string | undefined {
  return (
    Constants.expoConfig?.extra?.eas?.projectId ??
    Constants.easConfig?.projectId ??
    '3ca0c7d6-bdf1-4c7b-9f05-4627888d1789'
  );
}

export function channelForNotificationType(type?: string | null): string {
  const normalized = (type ?? '').trim().toLowerCase();
  if (normalized.startsWith('split_')) return 'splits';
  if (normalized === 'recurring_reminder') return 'bills';
  if (normalized.startsWith('recurring')) return 'recurring';
  if (normalized === 'budget') return 'budgets';
  return 'general';
}

const ALLOWED_NOTIFICATION_ROUTE_PREFIXES = [
  '/(tabs)/',
  '/ai-agent',
  '/auth/login',
  '/notifications',
  '/splits',
  '/recurring',
  '/automation',
  '/automations',
  '/transactions',
  '/edit-transaction/',
  '/add-transaction',
  '/account-details/',
  '/account-history/',
  '/edit-account/',
  '/edit-investment/',
  '/budgets',
  '/budget/',
  '/plan',
  '/settings',
  '/accounts',
  '/connect-ai',
  '/insights',
  '/reports',
  '/tax',
  '/reconcile',
  '/trash',
  '/chart-of-accounts',
  '/receipts',
];

function positiveIntParam(raw: unknown): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function parseHrefParams(href: string): { path: string; params: URLSearchParams } {
  const [rawPath = '/', rawQuery = ''] = href.split('#')[0].split('?');
  return { path: rawPath.toLowerCase(), params: new URLSearchParams(rawQuery) };
}

function sanitizeNotificationRoute(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > 240) return null;
  if (!value.startsWith('/') || value.startsWith('//') || /[\u0000-\u001f\u007f\\]/.test(value)) {
    return null;
  }
  const pathOnly = value.split(/[?#]/)[0];
  if (ALLOWED_NOTIFICATION_ROUTE_PREFIXES.some((prefix) => pathOnly === prefix || pathOnly.startsWith(prefix))) {
    return value;
  }
  return null;
}

export function routeFromNotificationData(data: Record<string, unknown> | undefined | null): string {
  if (!data) return '/notifications';
  const explicit = sanitizeNotificationRoute(data.route);
  if (explicit) return explicit;
  const url = sanitizeNotificationRoute(data.url);
  if (url) return url;

  const type = typeof data.type === 'string' ? data.type.trim().toLowerCase() : '';
  const rawHref = typeof data.href === 'string' ? data.href.trim() : '';
  const parsedHref = rawHref ? parseHrefParams(rawHref) : null;
  const txId =
    positiveIntParam(data.transactionId) ??
    positiveIntParam(parsedHref?.params.get('draft')) ??
    positiveIntParam(parsedHref?.params.get('tx'));

  if (type === 'parsed_alert' || type === 'notification_parsed' || type === 'share_draft') {
    return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions?view=drafts';
  }
  if (type === 'share_needs_input' || type === 'share_error') {
    const chatId = typeof data.chatId === 'string' ? data.chatId.trim() : '';
    return chatId ? `/ai-agent?chatId=${encodeURIComponent(chatId)}` : '/automation/share-history';
  }
  if (type === 'share_needs_ai') {
    return '/automation/engine-cloud';
  }
  if (type === 'share_auth') {
    return '/auth/login';
  }
  if (type.startsWith('split_')) {
    return '/splits';
  }
  if (type === 'recurring_confirm') {
    return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions?view=drafts';
  }
  if (type === 'recurring_posted') {
    return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions';
  }
  if (type === 'recurring_failed' || type === 'recurring_reminder' || type.startsWith('recurring')) {
    return '/recurring';
  }
  if (type === 'budget') {
    return '/(tabs)/plan';
  }
  if (type === 'automation_failed' || type === 'automation_disabled') {
    return '/automation?tab=history&filter=FAILED';
  }
  if (type === 'automation' || type === 'job_failed') {
    return '/automation';
  }
  if (type === 'security') {
    const hrefLower = rawHref.toLowerCase();
    return hrefLower.includes('connect-ai') || hrefLower.includes('mcp') ? '/connect-ai' : '/settings';
  }
  if (type === 'transaction') {
    return txId ? `/edit-transaction/${txId}` : '/(tabs)/transactions';
  }
  if (type === 'account') {
    return '/(tabs)/accounts';
  }
  if (type === 'networth') {
    return '/(tabs)/';
  }
  if (type === 'price' || type === 'investment') {
    return '/(tabs)/investments';
  }
  if (type === 'debt') {
    return '/(tabs)/debts';
  }
  if (type === 'goal') {
    return '/(tabs)/plan';
  }

  if (parsedHref) {
    const { path, params } = parsedHref;
    const tab = (params.get('tab') ?? '').toLowerCase();
    if (txId && (path.startsWith('/edit-transaction/') || tab === 'transactions')) {
      return `/edit-transaction/${txId}`;
    }
    if (path === '/splits' || tab === 'shared' || path.includes('split')) return '/splits';
    if (path === '/recurring' || tab === 'recurring') return '/recurring';
    if (path === '/settings' || tab === 'profile' || tab === 'settings') return '/settings';
    if (path === '/connect-ai' || tab === 'connect-ai') return '/connect-ai';
    if (path === '/ai-agent' || tab === 'ai-agent') return '/ai-agent';
    if (path === '/automation' || path === '/automations' || tab === 'automations') return '/automation';
    if (tab === 'transactions' || path === '/transactions') {
      return params.get('view')?.toLowerCase() === 'drafts'
        ? '/(tabs)/transactions?view=drafts'
        : '/(tabs)/transactions';
    }
    if (tab === 'budgets' || tab === 'goals' || path.includes('budget') || path.includes('plan')) {
      return '/(tabs)/plan';
    }
    if (tab === 'accounts' || path === '/accounts') return '/(tabs)/accounts';
    if (tab === 'investments' || path === '/investments') return '/(tabs)/investments';
    if (tab === 'debts' || path === '/debts') return '/(tabs)/debts';
    if (tab === 'overview') return '/(tabs)/';
    if (tab === 'insights' || path === '/insights') return '/insights';
    if (tab === 'reports' || path === '/reports') return '/reports';
    if (tab === 'tax' || path === '/tax') return '/tax';
    if (tab === 'reconcile' || path === '/reconcile') return '/reconcile';
    if (tab === 'trash' || path === '/trash') return '/trash';
  }

  return '/notifications';
}

let channelsInitPromise: Promise<void> | null = null;

export async function ensureNotificationChannelsAsync(): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (channelsInitPromise) return channelsInitPromise;

  channelsInitPromise = Promise.all([
    Notifications.setNotificationChannelAsync('splits', {
      name: 'Shared Splits',
      description: 'New shared expenses, approvals, and settlements',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 100, 180],
    }),
    Notifications.setNotificationChannelAsync('bills', {
      name: 'Bills Due',
      description: 'Upcoming recurring bill due-date reminders',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
    }),
    Notifications.setNotificationChannelAsync('recurring', {
      name: 'Recurring Payments',
      description: 'Recurring draft approvals and auto-posted payments',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync('budgets', {
      name: 'Budget Alerts',
      description: 'Budget warning and over-limit alerts',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync('general', {
      name: 'General & Automation',
      description: 'Daily summaries, sync status, and test alerts',
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync('share-progress', {
      name: 'Receipt Sharing Status',
      description: 'Silent live status while shared receipts are being read and drafted',
      importance: Notifications.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      showBadge: false,
    }),
  ]).then(
    () => undefined,
    (err) => {
      channelsInitPromise = null;
      throw err;
    },
  );
  return channelsInitPromise;
}

export async function getPushPermissionStatus(): Promise<boolean> {
  const perms = await Notifications.getPermissionsAsync();
  return perms.status === 'granted';
}

export async function requestPushPermissionsAsync(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.status === 'granted') return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === 'granted';
}

export type PushRegistrationStatus =
  | 'registered'
  | 'web'
  | 'permission_denied'
  | 'local_mode'
  | 'simulator'
  | 'missing_firebase'
  | 'no_token'
  | 'error';

export interface PushRegistrationResult {
  token: string | null;
  status: PushRegistrationStatus;
  errorMessage?: string;
}

function classifyPushRegistrationError(error: unknown): {
  status: 'missing_firebase' | 'error';
  errorMessage: string;
} {
  const rawMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Push registration failed';
  const normalized = rawMessage.toLowerCase();
  if (
    normalized.includes('firebaseapp') ||
    normalized.includes('google-services.json') ||
    normalized.includes('missing_instanceid_service') ||
    normalized.includes('default firebaseapp is not initialized')
  ) {
    return {
      status: 'missing_firebase',
      errorMessage: 'Android build is missing Firebase config (google-services.json / FCM credentials).',
    };
  }
  return { status: 'error', errorMessage: rawMessage };
}

export async function registerForPushNotificationsDetailed(options?: {
  promptPermission?: boolean;
  isLocalMode?: boolean;
}): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web') return { token: null, status: 'web' };

  await ensureNotificationChannelsAsync();

  const granted = options?.promptPermission
    ? await requestPushPermissionsAsync()
    : await getPushPermissionStatus();
  if (!granted) {
    return {
      token: null,
      status: 'permission_denied',
      errorMessage: 'Notification permission is denied in Android/system settings.',
    };
  }

  if (options?.isLocalMode) return { token: null, status: 'local_mode' };
  if (Constants.isDevice === false && Platform.OS === 'ios') {
    return {
      token: null,
      status: 'simulator',
      errorMessage: 'Push notifications require a physical iOS device.',
    };
  }

  try {
    const projectId = resolveExpoProjectId();
    const tokenResult = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResult.data;
    if (!token) {
      return {
        token: null,
        status: 'no_token',
        errorMessage: 'Expo returned an empty push token.',
      };
    }

    await api.post('/notifications/push-token', {
      token,
      platform: Platform.OS,
      deviceName: Constants.deviceName ?? undefined,
    });
    await SecureStore.setItemAsync(EXPO_PUSH_TOKEN_KEY, token).catch(() => undefined);

    return { token, status: 'registered' };
  } catch (error) {
    const classified = classifyPushRegistrationError(error);
    return {
      token: null,
      status: classified.status,
      errorMessage: classified.errorMessage,
    };
  }
}

export async function registerForPushNotificationsAsync(options?: {
  promptPermission?: boolean;
  isLocalMode?: boolean;
}): Promise<string | null> {
  const result = await registerForPushNotificationsDetailed(options);
  return result.token;
}

export async function unregisterPushTokenAsync(token?: string | null): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const stored = token ?? (await SecureStore.getItemAsync(EXPO_PUSH_TOKEN_KEY).catch(() => null));
    await api.delete('/notifications/push-token', {
      data: stored ? { token: stored } : undefined,
    });
    await SecureStore.deleteItemAsync(EXPO_PUSH_TOKEN_KEY).catch(() => undefined);
  } catch {
    // Best-effort cleanup during logout or push opt-out.
  }
}

export async function triggerLocalTestNotification(): Promise<void> {
  await ensureNotificationChannelsAsync();
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'fynd.money Notifications Active',
      body: 'You will be notified for upcoming bills, recurring payments, and split activity.',
      sound: 'default',
      data: { type: 'TEST_PUSH', route: '/notifications' },
    },
    trigger: Platform.OS === 'android' ? { channelId: 'general' } : null,
  });
}

export async function syncLocalBillReminders(
  rules: BillReminderRule[],
  enabled: boolean,
  nowMs: number = Date.now(),
  categories?: BillReminderCategoryOptions,
): Promise<number> {
  if (Platform.OS === 'web') return 0;

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const existingReminderIds = scheduled
    .filter((req) => (req.content?.data as Record<string, unknown> | undefined)?.kind === REMINDER_TAG)
    .map((req) => req.identifier);

  await Promise.all(
    existingReminderIds.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined))
  );

  if (!enabled || rules.length === 0) return 0;

  const granted = await getPushPermissionStatus();
  if (!granted) return 0;

  await ensureNotificationChannelsAsync();

  let scheduledCount = 0;
  const maxHorizonMs = nowMs + 30 * 24 * 60 * 60 * 1000;

  for (const rule of rules) {
    if (!rule.isActive) continue;
    const ruleKind = rule.kind ?? 'EXPENSE';
    if (ruleKind === 'EXPENSE' && categories?.billsDue === false) continue;
    if (ruleKind === 'INCOME' && categories?.recurringIncome !== true) continue;
    if (ruleKind === 'TRANSFER' && categories?.recurringTransfer !== true) continue;
    const dueMs = new Date(rule.nextRunAt).getTime();
    if (!Number.isFinite(dueMs)) continue;

    const rawLead = Number(rule.remindDaysBefore ?? 0);
    if (!Number.isFinite(rawLead) || rawLead <= 0) continue;
    const leadDays = Math.min(14, rawLead);
    const remindDate = new Date(dueMs - leadDays * 24 * 60 * 60 * 1000);
    // Aim for 9:00 AM local time on the reminder day.
    remindDate.setHours(9, 0, 0, 0);

    let triggerDate = remindDate;
    if (triggerDate.getTime() <= nowMs) {
      // If today's 9:00 AM passed but the item is still upcoming, remind shortly if within window.
      if (dueMs > nowMs && dueMs <= nowMs + (leadDays + 1) * 24 * 60 * 60 * 1000) {
        triggerDate = new Date(nowMs + 60_000);
      } else {
        continue;
      }
    }

    if (triggerDate.getTime() > maxHorizonMs) continue;

    const dueLabel = new Date(dueMs).toISOString().slice(0, 10);
    const title =
      ruleKind === 'INCOME'
        ? leadDays === 0
          ? `Expected income today: ${rule.name}`
          : `Upcoming income: ${rule.name}`
        : ruleKind === 'TRANSFER'
          ? leadDays === 0
            ? `Scheduled transfer today: ${rule.name}`
            : `Scheduled transfer: ${rule.name}`
          : leadDays === 0
            ? `Bill due today: ${rule.name}`
            : `Upcoming bill: ${rule.name}`;
    const body =
      rule.mode === 'CONFIRM'
        ? `Scheduled for ${dueLabel}. Open Recurring to review and approve.`
        : ruleKind === 'INCOME'
          ? `Expected on ${dueLabel}.`
          : ruleKind === 'TRANSFER'
            ? `Scheduled for ${dueLabel}.`
            : `Scheduled for ${dueLabel}. Make sure your account balance is ready.`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        data: {
          kind: REMINDER_TAG,
          type: 'RECURRING_REMINDER',
          ruleId: rule.id,
          route: '/recurring',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        ...(Platform.OS === 'android' ? { channelId: 'bills' } : {}),
      },
    });
    scheduledCount += 1;
  }

  return scheduledCount;
}

export async function toggleDailySpendReminder(enable: boolean): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  await Notifications.cancelScheduledNotificationAsync(DAILY_DIGEST_ID).catch(() => undefined);

  if (!enable) return false;

  const granted = await requestPushPermissionsAsync();
  if (!granted) return false;

  await ensureNotificationChannelsAsync();
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_DIGEST_ID,
    content: {
      title: 'Daily Expense Check-in',
      body: 'Take a moment to log today’s cash or card expenses in fynd.money.',
      sound: 'default',
      data: { type: 'DAILY_REMINDER', route: '/(tabs)/transactions' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 20,
      minute: 0,
      ...(Platform.OS === 'android' ? { channelId: 'general' } : {}),
    },
  });
  return true;
}
