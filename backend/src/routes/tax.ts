import express from 'express';
import { Prisma } from '@prisma/client';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { capitalGainsStatement } from '../services/capital-gains';
import { getProfile, normalizeDeduction, taxSummary, type DeductionInput } from '../services/tax';
import { rupeesToPaise } from '../lib/money';

const router = createAsyncRouter();

/**
 * `limitPaise` is integer paise (symmetric with every other *Paise field);
 * `limitRupees` is the explicit rupees spelling. Stored rows are normalised
 * to paise with a unit marker, so legacy rupees-encoded rows keep their value.
 */
const profileSchema = z.object({
    fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
    regime: z.enum(['new', 'old']).optional(),
    deductions: z
        .array(
            z.object({
                label: z.string().min(1).max(60),
                tag: z.string().min(1).max(40),
                limitPaise: z.string().regex(/^\d+$/).optional(),
                limitRupees: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
                unit: z.literal('paise').optional(),
            })
        )
        .max(12)
        .optional(),
    notes: z.string().max(2000).nullish(),
});

const normalizeDeductions = (rows: NonNullable<z.infer<typeof profileSchema>['deductions']>): DeductionInput[] =>
    rows.map((row) =>
        normalizeDeduction({
            label: row.label,
            tag: row.tag,
            limitPaise: row.limitRupees !== undefined && row.limitPaise === undefined
                ? rupeesToPaise(row.limitRupees).toString()
                : row.limitPaise ?? '0',
            unit: 'paise',
        }),
    );

router.get('/profile', authenticateToken, async (req: AuthRequest, res) => {
    const profile = await getProfile(req.user!.id);
    res.json(profile);
});

router.put('/profile', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Check the tax settings.', details: parsed.error.flatten() });
    await getProfile(req.user!.id);
    const profile = await prisma.taxProfile.update({
        where: { userId: req.user!.id },
        data: {
            ...(parsed.data.fiscalYearStartMonth ? { fiscalYearStartMonth: parsed.data.fiscalYearStartMonth } : {}),
            ...(parsed.data.regime ? { regime: parsed.data.regime } : {}),
            ...(parsed.data.deductions ? { deductions: normalizeDeductions(parsed.data.deductions) as unknown as Prisma.InputJsonValue } : {}),
            ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes ?? null } : {}),
        },
    });
    res.json(profile);
});

router.get('/summary', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await taxSummary(req.user!.id));
    } catch (error) {
        console.error('[tax]', error);
        res.status(500).json({ error: 'Could not build the tax summary.' });
    }
});

// Lot-wise capital gains statement. Dates are ISO days; they default to the
// same fiscal window the summary uses.
router.get('/capital-gains', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = z
        .object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
        .safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Dates must be YYYY-MM-DD.', code: 'VALIDATION_ERROR' });
    try {
        const summary = await taxSummary(req.user!.id);
        const from = parsed.data.from ? new Date(`${parsed.data.from}T00:00:00.000Z`) : new Date(summary.fiscalYear.from);
        // The `to` day is inclusive: sales on that date belong in the statement.
        const to = parsed.data.to ? new Date(`${parsed.data.to}T23:59:59.999Z`) : new Date(summary.fiscalYear.to);
        res.json(await capitalGainsStatement(req.user!.id, from, to));
    } catch (error) {
        console.error('[tax]', error);
        res.status(500).json({ error: 'Could not build the capital gains statement.' });
    }
});

export default router;
