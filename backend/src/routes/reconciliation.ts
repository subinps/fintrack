import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { z } from 'zod';
import { completeReconciliation, listLines, listLinesPage, summarise, undoReconciliation, adjustmentSuggestion } from '../services/reconciliation';
import { LedgerError } from '../services/ledger';

const router = createAsyncRouter();

const parseId = (value: string): number => {
    const id = Number.parseInt(value, 10);
    if (!Number.isFinite(id)) throw new LedgerError(400, 'BAD_ACCOUNT', 'Account id is not valid.');
    return id;
};

const send = (res: express.Response, error: unknown, fallback: string) => {
    if (error instanceof LedgerError) {
        return res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details ? { details: error.details } : {}),
        });
    }
    console.error('[reconciliation]', error);
    return res.status(500).json({ error: fallback });
};

const linesQuerySchema = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(['all', 'cleared', 'uncleared']).default('all'),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
    cursor: z.coerce.number().int().positive().optional(),
});

router.get('/:accountId/lines', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = linesQuerySchema.safeParse(req.query);
        if (!parsed.success) return res.status(400).json({ error: 'Check the line filters.', code: 'BAD_QUERY' });
        const options = { from: parsed.data.from, to: parsed.data.to, status: parsed.data.status, limit: parsed.data.limit };
        if (parsed.data.cursor !== undefined || req.query.paginate === '1') {
            return res.json(await listLinesPage(req.user!.id, parseId(req.params.accountId), { ...options, cursor: parsed.data.cursor }));
        }
        res.json(await listLines(req.user!.id, parseId(req.params.accountId), options));
    } catch (error) {
        send(res, error, 'Could not load statement lines.');
    }
});

router.get('/:accountId/summary', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await summarise(req.user!.id, parseId(req.params.accountId)));
    } catch (error) {
        send(res, error, 'Could not load the reconciliation summary.');
    }
});

const completeSchema = z.object({
    splitIds: z.array(z.number().int().positive()).min(1).max(1000),
    statementBalance: z.string().max(40).optional(),
    allowReReconcile: z.boolean().optional(),
});

router.post('/:accountId/complete', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = completeSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Select between 1 and 1000 valid lines to reconcile.', code: 'BAD_SPLIT_IDS' });
        const result = await completeReconciliation(
            req.user!.id,
            parseId(req.params.accountId),
            parsed.data.splitIds,
            parsed.data.statementBalance,
            { allowReReconcile: parsed.data.allowReReconcile },
        );
        res.json(result);
    } catch (error) {
        send(res, error, 'Could not complete the reconciliation.');
    }
});

router.post('/:accountId/undo', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = completeSchema.pick({ splitIds: true }).safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Select between 1 and 1000 valid lines.', code: 'BAD_SPLIT_IDS' });
        res.json(await undoReconciliation(req.user!.id, parseId(req.params.accountId), parsed.data.splitIds));
    } catch (error) {
        send(res, error, 'Could not undo the reconciliation.');
    }
});

router.get('/:accountId/adjustment', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const statementBalance = String(req.query.statementBalance ?? '');
        res.json(await adjustmentSuggestion(req.user!.id, parseId(req.params.accountId), statementBalance));
    } catch (error) {
        send(res, error, 'Could not work out the adjustment.');
    }
});

export default router;
