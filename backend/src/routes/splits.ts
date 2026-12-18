import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { renderInviteConfirmPage, renderInviteResultPage } from '../lib/email';
import { resolveApiOrigin, resolveWebOrigin } from '../lib/request-origin';
import { badRequest, isoDateSchema, paiseSchema, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import {
    addExpense,
    addMember,
    addSettlement,
    applyCrossNetSettlement,
    attachReceiptsToExpense,
    createGroup,
    deleteExpense,
    deleteGroup,
    groupDetail,
    inviteByEmail,
    listGroups,
    listInvites,
    peekInviteByToken,
    postAdjustmentToBooks,
    postMyShare,
    postSettlementToBooks,
    personBalances,
    removeReceiptFromExpense,
    respondToInviteByToken,
    setMemberAccount,
    removeMember,
    respondToExpense,
    restoreGroup,
    respondToInvite,
    setPostAccount,
    updateGroup,
    updateMember,
} from '../services/splits';
import { LedgerError } from '../services/ledger';

const router = createAsyncRouter();

// Email invitation acceptance / decline links: GET renders a read-only confirmation
// page (preventing mail security pre-fetchers from mutating membership) and POST commits it.
router.get('/invites/accept', async (req, res) => {
    const webUrl = `${resolveWebOrigin(req)}/?tab=shared`;
    try {
        const token = typeof req.query.token === 'string' ? req.query.token : '';
        const peek = await peekInviteByToken(token);
        if (peek.status !== 'pending') {
            const statusCode = peek.status === 'invalid' || peek.status === 'expired' ? 400 : 200;
            return res.status(statusCode).type('html').send(
                renderInviteResultPage({
                    status: peek.status,
                    groupName: peek.groupName,
                    webUrl,
                    mobileAppUrl: peek.groupId ? `fyndmoney://splits/${peek.groupId}` : 'fyndmoney://splits',
                }),
            );
        }
        return res.status(200).type('html').send(
            renderInviteConfirmPage({ action: 'accept', token, groupName: peek.groupName, webUrl }),
        );
    } catch (error) {
        console.error('[splits] invite accept preview error:', error);
        return res.status(500).type('html').send(
            renderInviteResultPage({ status: 'invalid', webUrl }),
        );
    }
});

router.get('/invites/decline', async (req, res) => {
    const webUrl = `${resolveWebOrigin(req)}/?tab=shared`;
    try {
        const token = typeof req.query.token === 'string' ? req.query.token : '';
        const peek = await peekInviteByToken(token);
        if (peek.status !== 'pending') {
            const statusCode = peek.status === 'invalid' || peek.status === 'expired' ? 400 : 200;
            return res.status(statusCode).type('html').send(
                renderInviteResultPage({
                    status: peek.status,
                    groupName: peek.groupName,
                    webUrl,
                }),
            );
        }
        return res.status(200).type('html').send(
            renderInviteConfirmPage({ action: 'decline', token, groupName: peek.groupName, webUrl }),
        );
    } catch (error) {
        console.error('[splits] invite decline preview error:', error);
        return res.status(500).type('html').send(
            renderInviteResultPage({ status: 'invalid', webUrl }),
        );
    }
});

router.post('/invites/respond-link', express.urlencoded({ extended: false }), async (req, res) => {
    const webUrl = `${resolveWebOrigin(req)}/?tab=shared`;
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token : '';
        const accept = req.body?.action !== 'decline';
        const outcome = await respondToInviteByToken(token, accept);
        const statusCode = outcome.status === 'invalid' || outcome.status === 'expired' ? 400 : 200;
        return res.status(statusCode).type('html').send(
            renderInviteResultPage({
                status: outcome.status,
                groupName: outcome.groupName,
                webUrl,
                mobileAppUrl: outcome.groupId ? `fyndmoney://splits/${outcome.groupId}` : 'fyndmoney://splits',
            }),
        );
    } catch (error) {
        console.error('[splits] invite respond-link error:', error);
        return res.status(500).type('html').send(
            renderInviteResultPage({ status: 'invalid', webUrl }),
        );
    }
});

router.use(authenticateToken);

function handleError(res: any, error: unknown) {
    if (error instanceof LedgerError) {
        return res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details ? { details: error.details } : {}),
        });
    }
    console.error('[splits]', error);
    return res.status(500).json({ error: 'Server error', code: 'SERVER_ERROR' });
}

const memberSchema = z
    .object({
        name: z.string().trim().min(1).max(60).optional(),
        email: z.string().trim().email().max(160).nullish(),
        /// An existing asset/liability account in the owner's books.
        accountId: z.coerce.number().int().positive().nullish(),
        /// Create a person account for them now.
        createAccount: z.boolean().optional(),
    })
    .refine((value) => Boolean(value.name) || Boolean(value.email), {
        message: 'A member needs a name or an email',
    });

const postingModeSchema = z.enum(['AUTO', 'DRAFT', 'APPROVE']);

const groupSchema = z.object({
    name: z.string().trim().min(1).max(80),
    emoji: z.string().trim().max(8).nullish(),
    postingMode: postingModeSchema.optional(),
    crossNetEnabled: z.boolean().optional(),
    members: z.array(memberSchema).max(50).optional(),
});

const groupPatchSchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    emoji: z.string().trim().max(8).nullish(),
    postingMode: postingModeSchema.optional(),
    crossNetEnabled: z.boolean().optional(),
});

const memberPatchSchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    email: z.union([z.string().trim().email().max(160), z.literal('')]).nullish(),
    shareExpenseIds: z.array(z.string().uuid()).max(500).optional(),
});

const inviteSchema = z.object({ email: z.string().trim().email().max(160) });

const inviteResponseSchema = z.object({ accept: z.boolean() });

const approvalSchema = z.object({
    decision: z.enum(['APPROVE', 'REJECT']),
    confirmLargeAmount: z.boolean().optional(),
});

const entryTypeSchema = z.enum(['EXPENSE', 'ASSET', 'LIABILITY', 'INCOME']);

const expenseSchema = z.object({
    entryType: entryTypeSchema.optional(),
    description: z.string().trim().min(1).max(120),
    amountPaise: paiseSchema,
    date: isoDateSchema.optional(),
    category: z.string().trim().max(60).nullish(),
    paidById: z.string().uuid(),
    memberIds: z.array(z.string().uuid()).max(100).optional(),
    shares: z
        .array(z.object({ memberId: z.string().uuid(), amountPaise: paiseSchema }))
        .max(100)
        .optional(),
    accountId: z.coerce.number().int().positive().nullish(),
    categoryAccountId: z.coerce.number().int().positive().nullish(),
    postMine: z.boolean().optional(),
    attachmentIds: z.array(z.string().uuid()).max(10).optional(),
    clientRequestId: z.string().trim().min(1).max(120).optional(),
    confirmLargeAmount: z.boolean().optional(),
    confirmOverdraft: z.boolean().optional(),
});

const expenseReceiptsSchema = z.object({
    attachmentIds: z.array(z.string().uuid()).min(1).max(10),
});

const settlementSchema = z.object({
    fromId: z.string().uuid(),
    toId: z.string().uuid(),
    amountPaise: paiseSchema,
    note: z.string().trim().max(120).nullish(),
    post: z.boolean().optional(),
    accountId: z.coerce.number().int().positive().nullish(),
    applyCrossNet: z.boolean().optional(),
    confirmLargeAmount: z.boolean().optional(),
    confirmOverdraft: z.boolean().optional(),
});

const postAccountSchema = z.object({ accountId: z.coerce.number().int().positive() });

const postShareSchema = z.object({
    accountId: z.coerce.number().int().positive().optional(),
    categoryAccountId: z.coerce.number().int().positive().optional(),
    counterAccountId: z.coerce.number().int().positive().optional(),
    description: z.string().trim().min(1).max(160).optional(),
    date: isoDateSchema.optional(),
    confirmLargeAmount: z.boolean().optional(),
    confirmOverdraft: z.boolean().optional(),
});

router.get('/groups', readLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await listGroups(req.user!.id) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(groupSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        const group = await createGroup(req.user!.id, parsed.data, {
            apiOrigin: resolveApiOrigin(req),
            webOrigin: resolveWebOrigin(req),
        });
        res.status(201).json({ data: group });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/groups/:id', readLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await groupDetail(req.user!.id, req.params.id) });
    } catch (error) {
        handleError(res, error);
    }
});

router.patch('/groups/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(groupPatchSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.json({ data: await updateGroup(req.user!.id, req.params.id, parsed.data) });
    } catch (error) {
        handleError(res, error);
    }
});

router.delete('/groups/:id', writeLimiter, async (req: AuthRequest, res) => {
    try {
        await deleteGroup(req.user!.id, req.params.id);
        res.status(204).send();
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/restore', writeLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await restoreGroup(req.user!.id, req.params.id) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/members', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(memberSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await addMember(req.user!.id, req.params.id, parsed.data, {
                apiOrigin: resolveApiOrigin(req),
                webOrigin: resolveWebOrigin(req),
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.patch('/groups/:id/members/:memberId', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(memberPatchSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        const cleanEmail =
            parsed.data.email === undefined
                ? undefined
                : parsed.data.email === null || parsed.data.email === ''
                  ? null
                  : parsed.data.email;
        res.json({
            data: await updateMember(
                req.user!.id,
                req.params.id,
                req.params.memberId,
                {
                    name: parsed.data.name,
                    email: cleanEmail,
                    shareExpenseIds: parsed.data.shareExpenseIds,
                },
                {
                    apiOrigin: resolveApiOrigin(req),
                    webOrigin: resolveWebOrigin(req),
                },
            ),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/members/:memberId/account', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(memberSchema.partial(), req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.json({ data: await setMemberAccount(req.user!.id, req.params.id, req.params.memberId, parsed.data) });
    } catch (error) {
        handleError(res, error);
    }
});

router.delete('/groups/:id/members/:memberId', writeLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await removeMember(req.user!.id, req.params.id, req.params.memberId) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/expenses', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(expenseSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        const expense = await addExpense(req.user!.id, req.params.id, {
            entryType: parsed.data.entryType,
            description: parsed.data.description,
            amountPaise: BigInt(parsed.data.amountPaise),
            date: parsed.data.date ? new Date(parsed.data.date) : undefined,
            category: parsed.data.category ?? null,
            paidById: parsed.data.paidById,
            memberIds: parsed.data.memberIds,
            shares: parsed.data.shares?.map((share) => ({
                memberId: share.memberId,
                amountPaise: BigInt(share.amountPaise),
            })),
            accountId: parsed.data.accountId ?? null,
            categoryAccountId: parsed.data.categoryAccountId ?? null,
            postMine: parsed.data.postMine ?? false,
            attachmentIds: parsed.data.attachmentIds,
            clientRequestId: parsed.data.clientRequestId ?? null,
            confirmLargeAmount: parsed.data.confirmLargeAmount,
            confirmOverdraft: parsed.data.confirmOverdraft,
        });
        const detail = await groupDetail(req.user!.id, req.params.id);
        res.status(201).json({ data: detail, expenseId: expense.id, autoPostFailures: expense.autoPostFailures ?? [] });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/expenses/:expenseId/attachments', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(expenseReceiptsSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await attachReceiptsToExpense(
                req.user!.id,
                req.params.id,
                req.params.expenseId,
                parsed.data.attachmentIds,
            ),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.delete('/groups/:id/expenses/:expenseId/attachments/:attachmentId', writeLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({
            data: await removeReceiptFromExpense(
                req.user!.id,
                req.params.id,
                req.params.expenseId,
                req.params.attachmentId,
            ),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.delete('/groups/:id/expenses/:expenseId', writeLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await deleteExpense(req.user!.id, req.params.id, req.params.expenseId) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/settlements', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(settlementSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await addSettlement(req.user!.id, req.params.id, {
                fromId: parsed.data.fromId,
                toId: parsed.data.toId,
                amountPaise: BigInt(parsed.data.amountPaise),
                note: parsed.data.note ?? null,
                post: parsed.data.post ?? false,
                accountId: parsed.data.accountId ?? null,
                applyCrossNet: parsed.data.applyCrossNet,
                confirmLargeAmount: parsed.data.confirmLargeAmount,
                confirmOverdraft: parsed.data.confirmOverdraft,
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/settlements/:settlementId/post', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({
            accountId: z.coerce.number().int().positive().optional(),
            confirmLargeAmount: z.boolean().optional(),
            confirmOverdraft: z.boolean().optional(),
        }),
        req.body ?? {}
    );
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await postSettlementToBooks(req.user!.id, req.params.id, req.params.settlementId, parsed.data.accountId, {
                confirmLargeAmount: parsed.data.confirmLargeAmount,
                confirmOverdraft: parsed.data.confirmOverdraft,
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/cross-net/apply', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({
            postToBooks: z.boolean().optional(),
            confirmLargeAmount: z.boolean().optional(),
            confirmOverdraft: z.boolean().optional(),
        }),
        req.body ?? {}
    );
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await applyCrossNetSettlement(req.user!.id, req.params.id, {
                postToBooks: parsed.data.postToBooks,
                confirmLargeAmount: parsed.data.confirmLargeAmount,
                confirmOverdraft: parsed.data.confirmOverdraft,
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/adjustments/:adjustmentId/post', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(
        z.object({ confirmLargeAmount: z.boolean().optional(), confirmOverdraft: z.boolean().optional() }),
        req.body ?? {}
    );
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await postAdjustmentToBooks(req.user!.id, req.params.id, req.params.adjustmentId, {
                confirmLargeAmount: parsed.data.confirmLargeAmount,
                confirmOverdraft: parsed.data.confirmOverdraft,
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/expenses/:expenseId/post', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(postShareSchema, req.body ?? {});
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        const result = await postMyShare(req.user!.id, req.params.id, req.params.expenseId, {
            accountId: parsed.data.accountId,
            categoryAccountId: parsed.data.categoryAccountId,
            counterAccountId: parsed.data.counterAccountId,
            description: parsed.data.description,
            date: parsed.data.date ? new Date(parsed.data.date) : undefined,
            confirmLargeAmount: parsed.data.confirmLargeAmount,
            confirmOverdraft: parsed.data.confirmOverdraft,
        });
        res.status(201).json({ data: result });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/people', readLimiter, async (req: AuthRequest, res) => {
    try {
        res.json({ data: await personBalances(req.user!.id) });
    } catch (error) {
        handleError(res, error);
    }
});

router.get('/invites', readLimiter, async (req: AuthRequest, res) => {    try {
        res.json({ data: await listInvites(req.user!.id) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/invites/:groupId/respond', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(inviteResponseSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.json({ data: await respondToInvite(req.user!.id, req.params.groupId, parsed.data.accept) });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/invites', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(inviteSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.status(201).json({
            data: await inviteByEmail(req.user!.id, req.params.id, parsed.data.email, {
                apiOrigin: resolveApiOrigin(req),
                webOrigin: resolveWebOrigin(req),
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/expenses/:expenseId/respond', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(approvalSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.json({
            data: await respondToExpense(req.user!.id, req.params.id, req.params.expenseId, parsed.data.decision, {
                confirmLargeAmount: parsed.data.confirmLargeAmount,
            }),
        });
    } catch (error) {
        handleError(res, error);
    }
});

router.post('/groups/:id/post-account', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(postAccountSchema, req.body);
    if (!parsed.ok) return badRequest(res, parsed.error.error, parsed.error.code, parsed.error.details);
    try {
        res.json({ data: await setPostAccount(req.user!.id, req.params.id, parsed.data.accountId) });
    } catch (error) {
        handleError(res, error);
    }
});

export default router;
