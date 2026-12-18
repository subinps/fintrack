import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { parsePositiveIntId } from '../lib/id';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { amortise, amortiseRaw, cardSummaries, loanSchedule, loanSummaries } from '../services/loans';
import { rupeesToPaise, formatPaise } from '../lib/money';
import { LedgerError } from '../services/ledger';
import { serializeAccount } from '../lib/serialize';

const router = createAsyncRouter();

router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await loanSummaries(req.user!.id));
    } catch (error) {
        console.error('[loans]', error);
        res.status(500).json({ error: 'Could not load your loans.' });
    }
});

router.get('/cards', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await cardSummaries(req.user!.id));
    } catch (error) {
        console.error('[loans] cards', error);
        res.status(500).json({ error: 'Could not load your cards.' });
    }
});

router.get('/:accountId/schedule', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const accountId = parsePositiveIntId(req.params.accountId);
        if (accountId === null) return res.status(400).json({ error: 'Invalid account id' });
        const extra = req.query.extra ? rupeesToPaise(String(req.query.extra)) : 0n;
        const plan = await loanSchedule(req.user!.id, accountId, extra);
        res.json({
            accountId: plan.accountId,
            outstanding: plan.outstanding,
            principal: plan.principal,
            interestRate: plan.interestRate,
            tenureMonths: plan.tenureMonths,
            extraPayment: plan.extraPayment,
            totalInterest: plan.totalInterest,
            schedule: plan.schedule,
        });
    } catch (error) {
        if (error instanceof LedgerError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
        console.error('[loans] schedule', error);
        res.status(500).json({ error: 'Could not build the repayment schedule.' });
    }
});

/**
 * Symmetric money boundary: `*Paise` fields carry integer paise in both
 * directions (a GET value echoed into PATCH is unchanged). Clients that hold
 * rupees use the explicit `*Rupees` fields instead.
 */
export const parsePaiseField = (value: string): bigint => BigInt(value);

const termsSchema = z.object({
    interestRate: z.number().min(0).max(100).nullish(),
    tenureMonths: z.number().int().min(1).max(600).nullish(),
    loanPrincipalPaise: z.string().regex(/^\d+$/).nullish(),
    emiPaise: z.string().regex(/^\d+$/).nullish(),
    creditLimitPaise: z.string().regex(/^\d+$/).nullish(),
    loanPrincipalRupees: z.string().regex(/^\d+(\.\d{1,2})?$/).nullish(),
    emiRupees: z.string().regex(/^\d+(\.\d{1,2})?$/).nullish(),
    creditLimitRupees: z.string().regex(/^\d+(\.\d{1,2})?$/).nullish(),
    dueDay: z.number().int().min(1).max(31).nullish(),
    statementDay: z.number().int().min(1).max(31).nullish(),
});

router.patch('/:accountId', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = termsSchema.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: 'Check the loan details.', details: parsed.error.flatten() });
        const accountId = parsePositiveIntId(req.params.accountId);
        if (accountId === null) return res.status(400).json({ error: 'Invalid account id' });
        const account = await prisma.account.findFirst({ where: { id: accountId, userId: req.user!.id }, select: { id: true } });
        if (!account) return res.status(404).json({ error: 'Account not found.' });
        const data = parsed.data;
        const fromPaise = (value: string | null | undefined) => (value === null ? null : value === undefined ? undefined : parsePaiseField(value));
        const fromRupees = (value: string | null | undefined) => (value === null ? null : value === undefined ? undefined : rupeesToPaise(value));
        // *Paise wins when both spellings arrive; *Rupees is the explicit rupees path.
        const pick = (paise: string | null | undefined, rupees: string | null | undefined) =>
            paise !== undefined ? fromPaise(paise) : fromRupees(rupees);
        const loanPrincipalPaise = pick(data.loanPrincipalPaise, data.loanPrincipalRupees);
        const emiPaise = pick(data.emiPaise, data.emiRupees);
        const creditLimitPaise = pick(data.creditLimitPaise, data.creditLimitRupees);
        const updated = await prisma.account.update({
            where: { id: accountId },
            data: {
                ...(data.interestRate !== undefined ? { interestRate: data.interestRate } : {}),
                ...(data.tenureMonths !== undefined ? { tenureMonths: data.tenureMonths } : {}),
                ...(loanPrincipalPaise !== undefined ? { loanPrincipalPaise } : {}),
                ...(emiPaise !== undefined ? { emiPaise } : {}),
                ...(creditLimitPaise !== undefined ? { creditLimitPaise } : {}),
                ...(data.dueDay !== undefined ? { dueDay: data.dueDay } : {}),
                ...(data.statementDay !== undefined ? { statementDay: data.statementDay } : {}),
            },
            select: { id: true, name: true, interestRate: true, tenureMonths: true, loanPrincipalPaise: true, emiPaise: true, creditLimitPaise: true, dueDay: true, statementDay: true },
        });
        res.json(serializeAccount(updated));
    } catch (error) {
        console.error('[loans]', error);
        res.status(500).json({ error: 'Could not save the loan details.' });
    }
});

export default router;
