import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken, type AuthRequest } from '../middleware/auth';
import {
    cancelRazorpaySubscription,
    createRazorpayOrder,
    createRazorpaySubscription,
    getCloudPriceInr,
    getUserBillingStatus,
    isBillingEnabled,
    isGooglePlayConfigured,
    isRazorpayConfigured,
    isRazorpayOrderConfigured,
    verifyGooglePlaySubscription,
    verifyRazorpayOrderSignature,
    verifyRazorpaySignature,
    verifyRazorpaySubscriptionSignature,
} from '../services/billing';

const router = createAsyncRouter();

router.get('/status', authenticateToken, async (req: AuthRequest, res) => {
    const status = await getUserBillingStatus(req.user!.id);
    res.json({ data: status });
});

/**
 * Standard Checkout Step 1: Create a Razorpay Order.
 * Minimum amount is 100 paise. Defaults to Cloud Mode price (8900 paise = Rs 89).
 */
router.post('/razorpay/create-order', authenticateToken, async (req: AuthRequest, res) => {
    if (!isRazorpayOrderConfigured()) {
        return res.status(401).json({ error: 'Razorpay credentials are not configured on this server.', code: 'RAZORPAY_NOT_CONFIGURED' });
    }
    const rawAmount = req.body?.amount;
    const amount = rawAmount === undefined || rawAmount === null ? getCloudPriceInr() * 100 : Math.round(Number(rawAmount));
    if (!Number.isFinite(amount) || amount < 100) {
        return res.status(400).json({ error: 'Amount must be at least 100 paise.', code: 'INVALID_AMOUNT' });
    }
    const currency = typeof req.body?.currency === 'string' && req.body.currency.trim() ? req.body.currency.trim().toUpperCase() : 'INR';
    const receipt = typeof req.body?.receipt === 'string' && req.body.receipt.trim()
        ? req.body.receipt.trim()
        : `fynd_${req.user!.id.slice(0, 8)}_${Date.now()}`;

    try {
        const order = await createRazorpayOrder({
            amount,
            currency,
            receipt,
            notes: { userId: req.user!.id, email: req.user!.email },
        });
        return res.json(order);
    } catch (error) {
        const statusCode = (error as { statusCode?: number })?.statusCode;
        if (statusCode === 401) {
            return res.status(401).json({ error: 'Razorpay authentication failed. Check API keys.', code: 'RAZORPAY_AUTH_FAILED' });
        }
        const msg =
            (error as { error?: { description?: string } })?.error?.description ??
            (error instanceof Error ? error.message : 'Could not create Razorpay order');
        return res.status(500).json({ error: msg, code: 'RAZORPAY_ORDER_FAILED' });
    }
});

/**
 * Standard Checkout Step 3: Verify payment signature HMAC-SHA256(order_id|payment_id, KEY_SECRET).
 * Marks Cloud Mode ACTIVE for 30 days only if the signature matches.
 */
router.post('/razorpay/verify-payment', authenticateToken, async (req: AuthRequest, res) => {
    const orderId = typeof req.body?.razorpay_order_id === 'string' ? req.body.razorpay_order_id.trim() : '';
    const paymentId = typeof req.body?.razorpay_payment_id === 'string' ? req.body.razorpay_payment_id.trim() : '';
    const signature = typeof req.body?.razorpay_signature === 'string' ? req.body.razorpay_signature.trim() : '';
    if (!orderId || !paymentId || !signature) {
        return res.status(400).json({
            error: 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
            code: 'MISSING_FIELDS',
        });
    }
    const secret = process.env.RAZORPAY_KEY_SECRET?.trim() ?? '';
    if (!secret) {
        return res.status(401).json({ error: 'Razorpay secret is not configured on this server.', code: 'RAZORPAY_NOT_CONFIGURED' });
    }
    const valid = verifyRazorpayOrderSignature(orderId, paymentId, signature, secret);
    if (!valid) {
        return res.status(400).json({ error: 'Invalid payment signature. Payment was not verified.', code: 'INVALID_SIGNATURE' });
    }

    const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await prisma.user.update({
        where: { id: req.user!.id },
        data: {
            subscriptionStatus: 'ACTIVE',
            subscriptionProvider: 'RAZORPAY',
            subscriptionCurrentPeriodEnd: periodEnd,
        },
    });
    return res.json({
        verified: true,
        paymentId,
        orderId,
        subscriptionStatus: 'ACTIVE',
        currentPeriodEnd: periodEnd.toISOString(),
    });
});

/**
 * Verify a Razorpay Subscriptions checkout immediately after modal success:
 * HMAC-SHA256(razorpay_payment_id|razorpay_subscription_id, KEY_SECRET).
 * Webhooks remain authoritative for monthly renewals and cancellations.
 */
router.post('/razorpay/verify-subscription', authenticateToken, async (req: AuthRequest, res) => {
    const paymentId = typeof req.body?.razorpay_payment_id === 'string' ? req.body.razorpay_payment_id.trim() : '';
    const subscriptionId = typeof req.body?.razorpay_subscription_id === 'string' ? req.body.razorpay_subscription_id.trim() : '';
    const signature = typeof req.body?.razorpay_signature === 'string' ? req.body.razorpay_signature.trim() : '';
    if (!paymentId || !subscriptionId || !signature) {
        return res.status(400).json({
            error: 'razorpay_payment_id, razorpay_subscription_id, and razorpay_signature are required.',
            code: 'MISSING_FIELDS',
        });
    }
    const secret = process.env.RAZORPAY_KEY_SECRET?.trim() ?? '';
    if (!secret) {
        return res.status(401).json({ error: 'Razorpay secret is not configured on this server.', code: 'RAZORPAY_NOT_CONFIGURED' });
    }
    if (!verifyRazorpaySubscriptionSignature(paymentId, subscriptionId, signature, secret)) {
        return res.status(400).json({ error: 'Invalid subscription signature.', code: 'INVALID_SIGNATURE' });
    }
    const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await prisma.user.update({
        where: { id: req.user!.id },
        data: {
            subscriptionStatus: 'ACTIVE',
            subscriptionProvider: 'RAZORPAY',
            razorpaySubscriptionId: subscriptionId,
            subscriptionCurrentPeriodEnd: periodEnd,
        },
    });
    return res.json({
        verified: true,
        paymentId,
        subscriptionId,
        subscriptionStatus: 'ACTIVE',
        currentPeriodEnd: periodEnd.toISOString(),
    });
});

/** Verify an Android Google Play subscription purchaseToken. */
router.post('/google-play/verify', authenticateToken, async (req: AuthRequest, res) => {
    if (!isBillingEnabled()) {
        return res.status(400).json({ error: 'Billing is disabled on this self-hosted instance.', code: 'BILLING_DISABLED' });
    }
    const purchaseToken = typeof req.body?.purchaseToken === 'string' ? req.body.purchaseToken.trim() : '';
    if (!purchaseToken) {
        return res.status(400).json({ error: 'purchaseToken is required.', code: 'MISSING_FIELDS' });
    }
    if (!isGooglePlayConfigured()) {
        return res.status(503).json({
            error: 'Google Play Billing verification is not configured on this server yet.',
            code: 'GOOGLE_PLAY_NOT_CONFIGURED',
        });
    }
    try {
        const result = await verifyGooglePlaySubscription(purchaseToken);
        await prisma.user.update({
            where: { id: req.user!.id },
            data: {
                subscriptionStatus: result.isActive ? 'ACTIVE' : 'EXPIRED',
                subscriptionProvider: 'GOOGLE_PLAY',
                googlePlayPurchaseToken: purchaseToken,
                ...(result.currentPeriodEnd ? { subscriptionCurrentPeriodEnd: result.currentPeriodEnd } : {}),
            },
        });
        return res.json({
            verified: result.isActive,
            subscriptionStatus: result.isActive ? 'ACTIVE' : 'EXPIRED',
            currentPeriodEnd: result.currentPeriodEnd ? result.currentPeriodEnd.toISOString() : null,
            productId: result.productId,
        });
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Google Play verification failed';
        return res.status(400).json({ error: msg, code: 'GOOGLE_PLAY_VERIFY_FAILED' });
    }
});

router.post('/razorpay/subscribe', authenticateToken, async (req: AuthRequest, res) => {
    if (!isBillingEnabled()) {
        return res.status(400).json({ error: 'Billing is disabled on this self-hosted instance.', code: 'BILLING_DISABLED' });
    }
    if (!isRazorpayConfigured()) {
        return res.status(503).json({ error: 'Razorpay is not configured on this server yet.', code: 'RAZORPAY_NOT_CONFIGURED' });
    }
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user!.id },
            select: { id: true, email: true, name: true },
        });
        if (!user) return res.status(404).json({ error: 'User not found' });
        const result = await createRazorpaySubscription(user);
        return res.json({ data: result });
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Could not start subscription';
        return res.status(502).json({ error: msg, code: 'RAZORPAY_ERROR' });
    }
});

router.post('/razorpay/cancel', authenticateToken, async (req: AuthRequest, res) => {
    if (!isBillingEnabled()) {
        return res.status(400).json({ error: 'Billing is disabled on this self-hosted instance.', code: 'BILLING_DISABLED' });
    }
    try {
        const result = await cancelRazorpaySubscription(req.user!.id);
        return res.json({ data: result });
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Could not cancel subscription';
        if (msg === 'NO_ACTIVE_SUBSCRIPTION') {
            return res.status(400).json({ error: 'No active Razorpay subscription found for this account.', code: 'NO_ACTIVE_SUBSCRIPTION' });
        }
        if (msg === 'RAZORPAY_NOT_CONFIGURED') {
            return res.status(503).json({ error: 'Razorpay is not configured on this server yet.', code: 'RAZORPAY_NOT_CONFIGURED' });
        }
        return res.status(502).json({ error: msg, code: 'RAZORPAY_ERROR' });
    }
});

/**
 * Razorpay subscription webhook (public, HMAC-SHA256 verified against the raw
 * request body captured in index.ts). Updates User.subscriptionStatus cleanly.
 */
router.post('/razorpay/webhook', async (req, res) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? '';
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = (req as { rawBody?: Buffer }).rawBody;
    const payloadBuf = rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!verifyRazorpaySignature(payloadBuf, typeof signature === 'string' ? signature : undefined, secret)) {
        return res.status(400).json({ error: 'Invalid webhook signature', code: 'INVALID_SIGNATURE' });
    }

    const event = String(req.body?.event ?? '');
    const sub = req.body?.payload?.subscription?.entity as
        | { id?: string; current_end?: number | null; notes?: { userId?: string } }
        | undefined;
    const subscriptionId = typeof sub?.id === 'string' ? sub.id : null;
    const noteUserId = typeof sub?.notes?.userId === 'string' ? sub.notes.userId : null;

    if (!subscriptionId && !noteUserId) {
        return res.json({ ok: true, ignored: true });
    }

    const user = subscriptionId
        ? await prisma.user.findFirst({ where: { razorpaySubscriptionId: subscriptionId }, select: { id: true } })
        : noteUserId
          ? await prisma.user.findUnique({ where: { id: noteUserId }, select: { id: true } })
          : null;

    if (!user) {
        return res.json({ ok: true, ignored: true });
    }

    const currentPeriodEnd =
        typeof sub?.current_end === 'number' && Number.isFinite(sub.current_end)
            ? new Date(sub.current_end * 1000)
            : null;

    if (event === 'subscription.activated' || event === 'subscription.charged') {
        await prisma.user.update({
            where: { id: user.id },
            data: {
                subscriptionStatus: 'ACTIVE',
                subscriptionProvider: 'RAZORPAY',
                ...(subscriptionId ? { razorpaySubscriptionId: subscriptionId } : {}),
                ...(currentPeriodEnd ? { subscriptionCurrentPeriodEnd: currentPeriodEnd } : {}),
            },
        });
    } else if (event === 'subscription.pending') {
        await prisma.user.update({
            where: { id: user.id },
            data: { subscriptionStatus: 'PAST_DUE' },
        });
    } else if (event === 'subscription.cancelled' || event === 'subscription.halted' || event === 'subscription.completed') {
        await prisma.user.update({
            where: { id: user.id },
            data: {
                subscriptionStatus: 'EXPIRED',
                ...(currentPeriodEnd ? { subscriptionCurrentPeriodEnd: currentPeriodEnd } : {}),
            },
        });
    }

    return res.json({ ok: true });
});

export default router;
