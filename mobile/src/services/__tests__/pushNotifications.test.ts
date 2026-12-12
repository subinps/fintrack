jest.mock('../../lib/api', () => ({
  __esModule: true,
  default: {
    post: jest.fn(async () => ({ data: { ok: true } })),
    delete: jest.fn(async () => ({ data: { ok: true } })),
  },
}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
  setNotificationChannelAsync: jest.fn(async () => undefined),
  getPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[mobile_test_token_12345]' })),
  scheduleNotificationAsync: jest.fn(async () => 'sched-id'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  getAllScheduledNotificationsAsync: jest.fn(async () => [
    { identifier: 'old-bill-1', content: { data: { kind: 'fintrack-bill-due' } } },
    { identifier: 'daily-reminder', content: { data: { type: 'DAILY_REMINDER' } } },
  ]),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    isDevice: true,
    deviceName: 'Pixel 8',
    expoConfig: { extra: { eas: { projectId: '0200b7e7-dd74-47e2-a2a7-202284c252e7' } } },
  },
}));

jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import * as Notifications from 'expo-notifications';
import api from '../../lib/api';
import {
  channelForNotificationType,
  registerForPushNotificationsAsync,
  registerForPushNotificationsDetailed,
  routeFromNotificationData,
  syncLocalBillReminders,
} from '../pushNotifications';

describe('pushNotifications mobile service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes split, recurring, bill, budget, and automation notifications accurately', () => {
    expect(routeFromNotificationData({ route: '/splits' })).toBe('/splits');
    expect(routeFromNotificationData({ route: '/(tabs)/transactions?view=drafts' })).toBe('/(tabs)/transactions?view=drafts');
    expect(routeFromNotificationData({ url: '/(tabs)/transactions?view=drafts' })).toBe('/(tabs)/transactions?view=drafts');
    expect(routeFromNotificationData({ type: 'split_expense' })).toBe('/splits');
    expect(routeFromNotificationData({ type: 'RECURRING_REMINDER' })).toBe('/recurring');
    expect(routeFromNotificationData({ type: 'RECURRING_POSTED' })).toBe('/recurring');
    expect(routeFromNotificationData({ type: 'BUDGET' })).toBe('/(tabs)/plan');
    expect(routeFromNotificationData({ type: 'AUTOMATION' })).toBe('/automation');
    expect(routeFromNotificationData(undefined)).toBe('/notifications');

    expect(channelForNotificationType('split_invite')).toBe('splits');
    expect(channelForNotificationType('RECURRING_REMINDER')).toBe('bills');
    expect(channelForNotificationType('RECURRING_POSTED')).toBe('recurring');
    expect(channelForNotificationType('BUDGET')).toBe('budgets');
  });

  it('registers Expo push token and sends device info to backend', async () => {
    const token = await registerForPushNotificationsAsync({ promptPermission: true, isLocalMode: false });
    expect(token).toBe('ExponentPushToken[mobile_test_token_12345]');
    expect(api.post).toHaveBeenCalledWith('/notifications/push-token', {
      token: 'ExponentPushToken[mobile_test_token_12345]',
      platform: expect.any(String),
      deviceName: 'Pixel 8',
    });
  });

  it('syncs upcoming active bill reminders without cancelling daily digest notifications', async () => {
    const now = Date.UTC(2026, 11, 1, 8, 0, 0);
    const count = await syncLocalBillReminders(
      [
        {
          id: 'rule-1',
          name: 'Rent',
          nextRunAt: new Date(now + 4 * 24 * 60 * 60 * 1000).toISOString(),
          isActive: true,
          remindDaysBefore: 2,
          mode: 'CONFIRM',
        },
        {
          id: 'rule-2',
          name: 'Paused Gym',
          nextRunAt: new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString(),
          isActive: false,
          remindDaysBefore: 1,
          mode: 'AUTO_POST',
        },
      ],
      true,
      now
    );

    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('old-bill-1');
    expect(count).toBe(1);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Upcoming bill: Rent',
          data: expect.objectContaining({
            kind: 'fintrack-bill-due',
            type: 'RECURRING_REMINDER',
            ruleId: 'rule-1',
            route: '/recurring',
          }),
        }),
      })
    );
  });

  it('classifies missing Firebase google-services configuration clearly', async () => {
    (Notifications.getExpoPushTokenAsync as jest.Mock).mockRejectedValueOnce(
      new Error('Default FirebaseApp is not initialized in this process in.subinps.fintrack.')
    );

    const result = await registerForPushNotificationsDetailed({
      promptPermission: true,
      isLocalMode: false,
    });

    expect(result.token).toBeNull();
    expect(result.status).toBe('missing_firebase');
    expect(result.errorMessage).toContain('google-services.json');
  });
});
