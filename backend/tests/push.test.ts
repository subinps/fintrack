import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    channelForNotificationType,
    DEFAULT_PUSH_PREFS,
    isExpoPushToken,
    normalizePushPreferences,
    preferenceKeyForNotificationType,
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
});
