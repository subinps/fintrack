import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    channelForNotificationType,
    DEFAULT_PUSH_PREFS,
    isExpoPushToken,
    normalizePushPreferences,
    preferenceKeyForNotificationType,
    PushTokenOwnershipError,
    registerPushToken,
    routeForNotification,
    sendExpoPushMessages,
} from '../src/services/push';

describe('push notification service helpers', () => {
    it('normalizes partial or invalid preference payloads with defaults', () => {
        assert.deepEqual(normalizePushPreferences(null), DEFAULT_PUSH_PREFS);
        assert.deepEqual(
            normalizePushPreferences({ enabled: false, splits: false, billsDue: 'yes' }),
            {
                ...DEFAULT_PUSH_PREFS,
                enabled: false,
                splits: false,
                billsDue: true,
            }
        );
    });

    it('maps notification types to preference categories and Android channels', () => {
        assert.equal(preferenceKeyForNotificationType('split_invite'), 'splits');
        assert.equal(preferenceKeyForNotificationType('split_expense'), 'splits');
        assert.equal(preferenceKeyForNotificationType('split_settlement'), 'splits');
        assert.equal(preferenceKeyForNotificationType('RECURRING_CONFIRM'), 'recurring');
        assert.equal(preferenceKeyForNotificationType('RECURRING_POSTED'), 'recurring');
        assert.equal(preferenceKeyForNotificationType('RECURRING_REMINDER'), 'billsDue');
        assert.equal(preferenceKeyForNotificationType('BUDGET'), 'budgets');
        assert.equal(preferenceKeyForNotificationType('AUTOMATION'), 'automation');
        assert.equal(preferenceKeyForNotificationType('JOB_FAILED'), 'automation');

        assert.equal(channelForNotificationType('split_approval'), 'splits');
        assert.equal(channelForNotificationType('RECURRING_REMINDER'), 'bills');
        assert.equal(channelForNotificationType('RECURRING_POSTED'), 'recurring');
        assert.equal(channelForNotificationType('BUDGET'), 'budgets');
        assert.equal(channelForNotificationType('NETWORTH'), 'general');
    });

    it('resolves deep-link mobile routes from notification types and href hints', () => {
        assert.equal(routeForNotification('split_expense'), '/splits');
        assert.equal(routeForNotification('RECURRING_REMINDER'), '/recurring');
        assert.equal(routeForNotification('RECURRING_POSTED'), '/recurring');
        assert.equal(routeForNotification('BUDGET'), '/(tabs)/plan');
        assert.equal(routeForNotification('AUTOMATION'), '/automation');
        assert.equal(routeForNotification('UNKNOWN', '/?tab=transactions&draft=5'), '/(tabs)/transactions');
        assert.equal(routeForNotification('UNKNOWN'), '/notifications');
    });

    it('validates Expo push token format', () => {
        assert.equal(isExpoPushToken('ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'), true);
        assert.equal(isExpoPushToken('ExpoPushToken[abc1234567890]'), true);
        assert.equal(isExpoPushToken('not-a-token'), false);
        assert.equal(isExpoPushToken('ExponentPushToken[]'), false);
    });

    it('chunks messages and counts sent vs failed Expo tickets', async () => {
        const requests: unknown[][] = [];
        const messages = Array.from({ length: 105 }, (_, i) => ({
            to: `ExponentPushToken[token_${i}_1234567890]`,
            sound: 'default' as const,
            title: 'Bill due',
            body: `Reminder ${i}`,
            channelId: 'bills',
            data: { type: 'RECURRING_REMINDER', route: '/recurring' },
        }));

        const result = await sendExpoPushMessages(
            messages,
            async (_url, body) => {
                const batch = body as unknown[];
                requests.push(batch);
                return {
                    data: {
                        data: batch.map((_, idx) =>
                            requests.length === 2 && idx === 0
                                ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
                                : { status: 'ok', id: `ticket-${idx}` }
                        ),
                    },
                };
            },
            false
        );

        assert.equal(requests.length, 2);
        assert.equal(requests[0].length, 100);
        assert.equal(requests[1].length, 5);
        assert.deepEqual(result, { sent: 104, failed: 1, errors: ['DeviceNotRegistered'] });
    });

    it('surfaces non-registration Expo ticket errors such as InvalidCredentials', async () => {
        const result = await sendExpoPushMessages(
            [
                {
                    to: 'ExponentPushToken[fcm_error_token_12345]',
                    sound: 'default',
                    title: 'Test',
                    body: 'Body',
                    channelId: 'general',
                    data: { type: 'TEST_PUSH', route: '/notifications' },
                },
            ],
            async () => ({
                data: {
                    data: [
                        {
                            status: 'error',
                            message: 'FCM server key missing',
                            details: { error: 'InvalidCredentials' },
                        },
                    ],
                },
            }),
            false
        );

        assert.deepEqual(result, {
            sent: 0,
            failed: 1,
            errors: ['InvalidCredentials: FCM server key missing'],
        });
    });

    it('blocks reassigning an actively enabled token owned by another user and alerts them', async () => {
        const notifications: unknown[] = [];
        let upserted = false;
        const fakeDb = {
            pushToken: {
                findUnique: async () => ({ userId: 'user-a', enabled: true }),
                upsert: async () => {
                    upserted = true;
                    return { id: 1, platform: 'android', deviceName: 'Phone', enabled: true, updatedAt: new Date() };
                },
            },
            notification: {
                create: async (args: unknown) => {
                    notifications.push(args);
                    return args;
                },
            },
        };

        await assert.rejects(
            () =>
                registerPushToken(
                    'user-b',
                    { token: 'ExponentPushToken[shared_device_12345]', platform: 'android', deviceName: 'Pixel' },
                    fakeDb as never
                ),
            PushTokenOwnershipError
        );
        assert.equal(upserted, false);
        assert.equal(notifications.length, 1);
    });

    it('reassigns a disabled token after logout without alerting the previous account', async () => {
        const notifications: unknown[] = [];
        let upsertArgs: { update?: { userId?: string; enabled?: boolean } } | null = null;
        const fakeDb = {
            pushToken: {
                findUnique: async () => ({ userId: 'user-a', enabled: false }),
                upsert: async (args: { update?: { userId?: string; enabled?: boolean } }) => {
                    upsertArgs = args;
                    return { id: 2, platform: 'android', deviceName: 'Pixel', enabled: true, updatedAt: new Date() };
                },
            },
            notification: {
                create: async (args: unknown) => {
                    notifications.push(args);
                    return args;
                },
            },
        };

        await registerPushToken(
            'user-b',
            { token: 'ExponentPushToken[shared_device_12345]', platform: 'android', deviceName: 'Pixel' },
            fakeDb as never
        );
        assert.equal(notifications.length, 0);
        assert.equal(upsertArgs?.update?.userId, 'user-b');
        assert.equal(upsertArgs?.update?.enabled, true);
    });

    it('registers distinct tokens for multiple phones on the same account', async () => {
        const rows = new Map<string, { userId: string; enabled: boolean }>();
        const fakeDb = {
            pushToken: {
                findUnique: async ({ where }: { where: { token: string } }) => rows.get(where.token) ?? null,
                upsert: async ({
                    where,
                    create,
                }: {
                    where: { token: string };
                    create: { userId: string; enabled: boolean };
                }) => {
                    rows.set(where.token, { userId: create.userId, enabled: create.enabled });
                    return { id: rows.size, platform: 'android', deviceName: null, enabled: true, updatedAt: new Date() };
                },
            },
            notification: {
                create: async () => {
                    throw new Error('Should not notify for distinct device tokens');
                },
            },
        };

        await registerPushToken('user-a', { token: 'ExponentPushToken[phone_one_12345678]', platform: 'android' }, fakeDb as never);
        await registerPushToken('user-a', { token: 'ExponentPushToken[phone_two_12345678]', platform: 'android' }, fakeDb as never);
        assert.equal(rows.size, 2);
    });
});
