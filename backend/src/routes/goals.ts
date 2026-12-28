import { Router, type Response } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { isoDateSchema, paiseSchema, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { LedgerError } from '../services/ledger';
import {
    archiveGoal,
    cancelGoalContribution,
    contributeToGoal,
    createGoal,
    findGoal,
    goalDetail,
    goalList,
    inviteGoalMember,
    leaveSharedGoal,
    listGoalInvites,
    removeGoalMember,
    respondToGoalInvite,
    scheduleGoalContribution,
    serialiseGoal,
    serialiseGoalDetail,
    serialiseGoalInvite,
    updateGoal,
    updateMemberLinkedAccount,
} from '../services/goals';

const router = createAsyncRouter();

router.use(authenticateToken);

const goalSchema = z.object({
    name: z.string().trim().min(1).max(80),
    targetAmountPaise: paiseSchema,
    openingSavedPaise: paiseSchema.nullish(),
    targetDate: isoDateSchema.nullish(),
    linkedAccountId: z.coerce.number().int().positive().nullish(),
    notes: z.string().trim().max(500).nullish(),
});

const sendError = (res: Response, error: unknown) => {
    if (error instanceof LedgerError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
    console.error('[goals]', error);
    return res.status(500).json({ error: 'Could not update the goal' });
};

router.get('/', readLimiter, async (req: AuthRequest, res) => {
    const goals = await goalList(req.user!.id);
    res.json({ data: goals.map(serialiseGoal) });
});

router.get('/invites', readLimiter, async (req: AuthRequest, res) => {
    const invites = await listGoalInvites(req.user!.id);
    res.json({ data: invites.map(serialiseGoalInvite) });
});

router.post('/invites/:memberId/respond', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(z.object({ accept: z.boolean() }), req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const result = await respondToGoalInvite(req.user!.id, req.params.memberId, parsed.data.accept);
        res.json({ data: result });
    } catch (error) {
        sendError(res, error);
    }
});

router.get('/:id', readLimiter, async (req: AuthRequest, res) => {
    const goal = await findGoal(req.user!.id, req.params.id);
    if (!goal) return res.status(404).json({ error: 'Goal not found', code: 'GOAL_NOT_FOUND' });
    res.json({ data: serialiseGoalDetail(await goalDetail(goal, new Date(), req.user!.id)) });
});

router.post('/', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(goalSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const goal = await createGoal(req.user!.id, {
            name: parsed.data.name,
            targetAmountPaise: BigInt(parsed.data.targetAmountPaise),
            openingSavedPaise: parsed.data.openingSavedPaise ? BigInt(parsed.data.openingSavedPaise) : null,
            targetDate: parsed.data.targetDate ? new Date(parsed.data.targetDate) : null,
            linkedAccountId: parsed.data.linkedAccountId ?? null,
            notes: parsed.data.notes ?? null,
        });
        res.status(201).json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.patch('/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(goalSchema.partial(), req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const goal = await updateGoal(req.user!.id, req.params.id, {
            name: parsed.data.name,
            targetAmountPaise: parsed.data.targetAmountPaise ? BigInt(parsed.data.targetAmountPaise) : undefined,
            openingSavedPaise: parsed.data.openingSavedPaise === undefined ? undefined : parsed.data.openingSavedPaise ? BigInt(parsed.data.openingSavedPaise) : 0n,
            targetDate: parsed.data.targetDate === undefined ? undefined : parsed.data.targetDate ? new Date(parsed.data.targetDate) : null,
            linkedAccountId: parsed.data.linkedAccountId,
            notes: parsed.data.notes,
        });
        res.json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.delete('/:id', writeLimiter, async (req: AuthRequest, res) => {
    try {
        await archiveGoal(req.user!.id, req.params.id);
        res.json({ data: { ok: true } });
    } catch (error) {
        sendError(res, error);
    }
});

router.post('/:id/contribute', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({
            amountPaise: paiseSchema,
            fromAccountId: z.coerce.number().int().positive().nullish(),
            date: isoDateSchema.optional(),
            note: z.string().trim().max(200).nullish(),
            confirmOverdraft: z.boolean().optional(),
            confirmLargeAmount: z.boolean().optional(),
        }),
        req.body
    );
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const goal = await contributeToGoal(req.user!.id, req.params.id, {
            amountPaise: BigInt(parsed.data.amountPaise),
            fromAccountId: parsed.data.fromAccountId ?? null,
            date: parsed.data.date ? new Date(parsed.data.date) : null,
            note: parsed.data.note ?? null,
            confirmOverdraft: parsed.data.confirmOverdraft,
            confirmLargeAmount: parsed.data.confirmLargeAmount,
        });
        res.json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.post('/:id/members', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(z.object({ email: z.string().trim().email().max(160) }), req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const goal = await inviteGoalMember(req.user!.id, req.params.id, parsed.data.email);
        res.status(201).json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.delete('/:id/members/:memberId', writeLimiter, async (req: AuthRequest, res) => {
    try {
        const goal = await removeGoalMember(req.user!.id, req.params.id, req.params.memberId);
        res.json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.post('/:id/leave', writeLimiter, async (req: AuthRequest, res) => {
    try {
        const result = await leaveSharedGoal(req.user!.id, req.params.id);
        res.json({ data: result });
    } catch (error) {
        sendError(res, error);
    }
});

router.patch('/:id/my-account', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(z.object({ linkedAccountId: z.coerce.number().int().positive().nullable() }), req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    try {
        const goal = await updateMemberLinkedAccount(req.user!.id, req.params.id, parsed.data.linkedAccountId);
        res.json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

router.post('/:id/auto-contribute', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({
            amountPaise: paiseSchema,
            dayOfMonth: z.coerce.number().int().min(1).max(28),
            fromAccountId: z.coerce.number().int().positive(),
        }),
        req.body
    );
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const scheduled = await scheduleGoalContribution(req.user!.id, req.params.id, {
            amountPaise: BigInt(parsed.data.amountPaise),
            dayOfMonth: parsed.data.dayOfMonth,
            fromAccountId: parsed.data.fromAccountId,
        });
        res.status(201).json({
            data: {
                goal: serialiseGoal(scheduled.goal),
                rule: { id: scheduled.rule.id, nextRunAt: scheduled.rule.nextRunAt.toISOString(), rrule: scheduled.rule.rrule },
            },
        });
    } catch (error) {
        sendError(res, error);
    }
});

router.delete('/:id/auto-contribute', writeLimiter, async (req: AuthRequest, res) => {
    try {
        const goal = await cancelGoalContribution(req.user!.id, req.params.id);
        res.json({ data: serialiseGoal(goal) });
    } catch (error) {
        sendError(res, error);
    }
});

export default router;
