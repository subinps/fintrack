import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { z } from 'zod';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { clearNotifications, listNotifications, markRead } from '../services/notifications';
import {
    getPushPreferences,
    getPushStatus,
    isExpoPushToken,
    PushTokenOwnershipError,
    registerPushToken,
    sendTestPush,
    unregisterPushToken,
    updatePushPreferences,
} from '../services/push';
import { prisma } from '../lib/prisma';

const router = createAsyncRouter();

const pushPrefsSchema = z.object({
    enabled: z.boolean().optional(),
    splits: z.boolean().optional(),
    recurring: z.boolean().optional(),
    billsDue: z.boolean().optional(),
    recurringIncome: z.boolean().optional(),
    recurringTransfer: z.boolean().optional(),
    budgets: z.boolean().optional(),
    automation: z.boolean().optional(),
});

const pushTokenSchema = z.object({
    token: z.string().min(10).max(255),
    platform: z.string().max(32).optional(),
    deviceName: z.string().max(120).optional().nullable(),
});

router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const rawLimit = req.query.limit !== undefined ? Number.parseInt(req.query.limit as string, 10) : 20;
        const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 20;
        res.json(await listNotifications(req.user!.id, limit));
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/unread-count', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const unread = await prisma.notification.count({ where: { userId: req.user!.id, readAt: null } });
        res.json({ unread });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/read', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const updated = await markRead(req.user!.id);
        res.json({ updated });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/preferences', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const prefs = await getPushPreferences(req.user!.id);
        res.json(prefs);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.put('/preferences', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = pushPrefsSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({ error: 'Invalid notification preferences' });
        }
        const prefs = await updatePushPreferences(req.user!.id, parsed.data);
        res.json(prefs);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.get('/push-status', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const status = await getPushStatus(req.user!.id);
        res.json(status);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/push-token', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = pushTokenSchema.safeParse(req.body);
        if (!parsed.success || !isExpoPushToken(parsed.data.token)) {
            return res.status(400).json({ error: 'Valid Expo push token is required' });
        }
        const saved = await registerPushToken(req.user!.id, parsed.data);
        res.status(201).json(saved);
    } catch (error) {
        if (error instanceof PushTokenOwnershipError) {
            return res.status(409).json({ error: error.message, code: 'PUSH_TOKEN_OWNED' });
        }
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/push-token', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const token = typeof req.body?.token === 'string'
            ? req.body.token
            : (typeof req.query.token === 'string' ? req.query.token : undefined);
        await unregisterPushToken(req.user!.id, token);
        res.json({ ok: true });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/test-push', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const result = await sendTestPush(req.user!.id);
        res.json(result);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/read', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parsePositiveIntId(req.params.id);
        if (id === null) {
            return res.status(400).json({ error: 'Invalid notification id' });
        }
        const updated = await markRead(req.user!.id, id);
        res.json({ updated });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const deleted = await clearNotifications(req.user!.id);
        res.json({ deleted });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const id = parsePositiveIntId(req.params.id);
        if (id === null) {
            return res.status(400).json({ error: 'Invalid notification id' });
        }
        const deleted = await clearNotifications(req.user!.id, id);
        if (!deleted) return res.status(404).json({ error: 'Notification not found' });
        res.json({ deleted });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Server error' });
    }
});

export default router;
