import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    computeBillingStatus,
    createRazorpayOrder,
    isBillingEnabled,
    isPaywallExemptPath,
    mapRazorpayWebhookEvent,
    verifyRazorpayOrderSignature,
    verifyRazorpaySignature,
    verifyRazorpaySubscriptionSignature,
} from '../src/services/billing';

describe('fynd Plus billing (env-gated so self-hosted has zero paywall)', () => {
    const savedEnv = { ...process.env };

    beforeEach(() => {
        delete process.env.BILLING_ENABLED;
        delete process.env.TRIAL_DAYS;
        delete process.env.CLOUD_PRICE_INR;
        delete process.env.RAZORPAY_KEY_ID;
        delete process.env.RAZORPAY_KEY_SECRET;
        delete process.env.RAZORPAY_PLAN_ID;
    });

    afterEach(() => {
        process.env = { ...savedEnv };
    });

    it('keeps self-hosted instances completely free with no trial or paywall by default', () => {
        assert.equal(isBillingEnabled(), false);
        const status = computeBillingStatus({
            id: 'u1',
            email: 'selfhost@example.com',
            createdAt: new Date('2020-01-01T00:00:00Z'),
            subscriptionStatus: 'EXPIRED',
        });
        assert.equal(status.billingEnabled, false);
        assert.equal(status.hasCloudAccess, true);
        assert.equal(status.status, 'SELF_HOSTED');
        assert.equal(status.canSubscribeWeb, false);
    });

    it('grants a 30-day free trial when BILLING_ENABLED=true', () => {
        process.env.BILLING_ENABLED = 'true';
        const now = new Date('2026-12-28T00:00:00Z');
        const status = computeBillingStatus(
            {
                id: 'u2',
                email: 'user@example.com',
                createdAt: new Date('2026-12-18T00:00:00Z'),
                subscriptionStatus: 'TRIAL',
            },
            now,
        );
        assert.equal(status.billingEnabled, true);
        assert.equal(status.hasCloudAccess, true);
        assert.equal(status.status, 'TRIAL');
        assert.equal(status.trialDaysLeft, 20);
        assert.equal(status.priceInr, 89);
    });

    it('blocks Cloud writes after trial expiry while allowing active subscribers and admins', () => {
        process.env.BILLING_ENABLED = 'true';
        const now = new Date('2026-12-28T00:00:00Z');

        const expired = computeBillingStatus(
            {
                id: 'u3',
                email: 'expired@example.com',
                createdAt: new Date('2026-10-01T00:00:00Z'),
                subscriptionStatus: 'TRIAL',
            },
            now,
        );
        assert.equal(expired.hasCloudAccess, false);
        assert.equal(expired.status, 'EXPIRED');

        const active = computeBillingStatus(
            {
                id: 'u4',
                email: 'paid@example.com',
                createdAt: new Date('2026-10-01T00:00:00Z'),
                subscriptionStatus: 'ACTIVE',
                subscriptionCurrentPeriodEnd: new Date('2027-01-20T00:00:00Z'),
            },
            now,
        );
        assert.equal(active.hasCloudAccess, true);
        assert.equal(active.status, 'ACTIVE');

        const admin = computeBillingStatus(
            {
                id: 'u5',
                email: 'admin@fynd.money',
                role: 'ADMIN',
                createdAt: new Date('2026-10-01T00:00:00Z'),
                subscriptionStatus: 'EXPIRED',
            },
            now,
        );
        assert.equal(admin.hasCloudAccess, true);
        assert.equal(admin.status, 'EXEMPT');
    });

    it('always allows read, auth, billing, and export routes even when expired', () => {
        assert.equal(isPaywallExemptPath('GET', '/api/accounts'), true);
        assert.equal(isPaywallExemptPath('POST', '/api/auth/logout'), true);
        assert.equal(isPaywallExemptPath('POST', '/api/billing/razorpay/subscribe'), true);
        assert.equal(isPaywallExemptPath('POST', '/api/user/export'), true);
        assert.equal(isPaywallExemptPath('POST', '/api/transactions'), false);
        assert.equal(isPaywallExemptPath('DELETE', '/api/budgets/b1'), false);
    });

    it('verifies Razorpay webhook HMAC-SHA256 signatures safely', () => {
        const body = JSON.stringify({ event: 'subscription.charged' });
        const secret = 'whsec_test_secret';
        const validSig = crypto.createHmac('sha256', secret).update(body).digest('hex');
        assert.equal(verifyRazorpaySignature(body, validSig, secret), true);
        assert.equal(verifyRazorpaySignature(body, 'deadbeef', secret), false);
        assert.equal(verifyRazorpaySignature(body, undefined, secret), false);
    });

    it('verifies Razorpay Standard Checkout order signatures and rejects amounts below 100 paise', async () => {
        const orderId = 'order_test_123';
        const paymentId = 'pay_test_456';
        const secret = 'test_secret_xyz';
        const validSig = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
        assert.equal(verifyRazorpayOrderSignature(orderId, paymentId, validSig, secret), true);
        assert.equal(verifyRazorpayOrderSignature(orderId, paymentId, 'bad_sig', secret), false);
        assert.equal(verifyRazorpayOrderSignature('', paymentId, validSig, secret), false);
        assert.equal(verifyRazorpayOrderSignature(orderId, '', validSig, secret), false);

        process.env.RAZORPAY_KEY_ID = 'rzp_test_dummy';
        process.env.RAZORPAY_KEY_SECRET = 'dummy_secret';
        await assert.rejects(() => createRazorpayOrder({ amount: 50 }), /MIN_AMOUNT_100_PAISE/);
    });

    it('verifies Razorpay Subscriptions HMAC-SHA256 signatures (payment_id|subscription_id)', () => {
        const paymentId = 'pay_sub_789';
        const subscriptionId = 'sub_test_456';
        const secret = 'test_sub_secret';
        const validSig = crypto
            .createHmac('sha256', secret)
            .update(`${paymentId}|${subscriptionId}`)
            .digest('hex');
        assert.equal(verifyRazorpaySubscriptionSignature(paymentId, subscriptionId, validSig, secret), true);
        assert.equal(verifyRazorpaySubscriptionSignature(paymentId, subscriptionId, 'wrong_sig', secret), false);
        assert.equal(verifyRazorpaySubscriptionSignature('', subscriptionId, validSig, secret), false);
        assert.equal(verifyRazorpaySubscriptionSignature(paymentId, '', validSig, secret), false);
    });

    it('maps all 10 Razorpay subscription webhook events cleanly', () => {
        for (const ev of ['subscription.charged', 'subscription.activated', 'subscription.resumed', 'subscription.authenticated']) {
            const t = mapRazorpayWebhookEvent(ev);
            assert.equal(t.handled, true, ev);
            assert.equal(t.status, 'ACTIVE', ev);
            assert.equal(t.attachProvider, true, ev);
        }
        assert.deepEqual(mapRazorpayWebhookEvent('subscription.pending'), {
            handled: true,
            status: 'PAST_DUE',
            attachProvider: false,
        });
        for (const ev of ['subscription.paused', 'subscription.halted', 'subscription.cancelled', 'subscription.completed']) {
            const t = mapRazorpayWebhookEvent(ev);
            assert.equal(t.handled, true, ev);
            assert.equal(t.status, 'EXPIRED', ev);
        }
        assert.deepEqual(mapRazorpayWebhookEvent('subscription.updated'), {
            handled: true,
            status: null,
            attachProvider: true,
        });
        assert.equal(mapRazorpayWebhookEvent('payment.unknown').handled, false);
    });
});
