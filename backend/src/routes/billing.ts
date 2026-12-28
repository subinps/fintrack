import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { prisma } from '../lib/prisma';
import { authenticateToken, type AuthRequest } from '../middleware/auth';
import {
    cancelRazorpaySubscription,
    createRazorpaySubscription,
    getUserBillingStatus,
    isBillingEnabled,
    isRazorpayConfigured,
    verifyRazorpaySignature,
} from '../services/billing';

const router = createAsyncRouter();

router.get('/status', authenticateToken, async (req: AuthRequest, res) => {
    const status = await getUserBillingStatus(req.user!.id);
    res.json({ data: status });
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
