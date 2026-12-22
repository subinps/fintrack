import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { escapeCsvCell } from '../lib/safe-export';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { balanceSheet, cashFlow, profitAndLoss, trialBalance } from '../services/reporting';
import { reportWorkbook } from '../services/report-files';
import { LedgerError } from '../services/ledger';
import { prisma } from '../lib/prisma';
import { zonedDateParts } from '../lib/dates';

const router = createAsyncRouter();

const date = (value: unknown, fallback: Date): Date => {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00Z`);
    return fallback;
};

/** A date-only `to` means the whole day, so postings made later that day stay in the window. */
const endOfDay = (value: Date): Date =>
    new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 23, 59, 59, 999));

/** First day of the user's calendar month, as a date-only value. */
const monthStart = async (userId: string): Promise<Date> => {
    const zone = (await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';
    const { year, month } = zonedDateParts(new Date(), zone);
    return new Date(Date.UTC(year, month - 1, 1));
};

router.get('/pnl', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const to = endOfDay(date(req.query.to, new Date()));
        const from = date(req.query.from, await monthStart(req.user!.id));
        res.json(await profitAndLoss(req.user!.id, from, to, req.query.compare === 'true'));
    } catch (error) {
        console.error('[reports] pnl', error);
        res.status(500).json({ error: 'Could not build the profit and loss statement.' });
    }
});

router.get('/balance-sheet', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await balanceSheet(req.user!.id, date(req.query.asOf, new Date())));
    } catch (error) {
        console.error('[reports] balance sheet', error);
        res.status(500).json({ error: 'Could not build the balance sheet.' });
    }
});

router.get('/cash-flow', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const to = endOfDay(date(req.query.to, new Date()));
        const from = date(req.query.from, await monthStart(req.user!.id));
        res.json(await cashFlow(req.user!.id, from, to));
    } catch (error) {
        console.error('[reports] cash flow', error);
        res.status(500).json({ error: 'Could not build the cash flow statement.' });
    }
});

router.get('/trial-balance', authenticateToken, async (req: AuthRequest, res) => {
    try {
        res.json(await trialBalance(req.user!.id, date(req.query.asOf, new Date())));
    } catch (error) {
        console.error('[reports] trial balance', error);
        res.status(500).json({ error: 'Could not build the trial balance.' });
    }
});

router.post('/export-xlsx', authenticateToken, async (req: AuthRequest, res) => {
    const body = req.body ?? {};
    try {
        const sections = Array.isArray(body.sections) ? body.sections.slice(0, 20) : [];
        const grid = Array.isArray(body.rows)
            ? (body.rows as unknown[][]).slice(0, 4000).map((row) => (Array.isArray(row) ? row.slice(0, 12).map((cell) => (typeof cell === 'number' && Number.isFinite(cell) ? cell : String(cell ?? '').slice(0, 200))) : []))
            : undefined;
        const rows = sections.reduce((total: number, section: { rows?: unknown[] }) => total + (Array.isArray(section.rows) ? Math.min(section.rows.length, 400) : 0), 0) + (grid?.length ?? 0);
        // The web client sends either statement sections or one plain grid of rows.
        if (rows === 0) throw new LedgerError(400, 'EMPTY', 'Nothing to export.');
        if (rows > 4000) throw new LedgerError(400, 'TOO_LARGE', 'That report has too many lines to export at once.');
        const clean = sections.map((section: { label?: unknown; rows?: { label?: unknown; amount?: unknown }[]; totalLabel?: unknown; total?: unknown }) => ({
            label: String(section.label ?? '').slice(0, 120),
            rows: (section.rows ?? []).map((row) => ({
                label: String(row?.label ?? '').slice(0, 200),
                amount: typeof row?.amount === 'number' && Number.isFinite(row.amount) ? row.amount : null,
            })),
            totalLabel: section.totalLabel ? String(section.totalLabel).slice(0, 120) : undefined,
            total: typeof section.total === 'number' && Number.isFinite(section.total) ? section.total : null,
        }));
        const buffer = await reportWorkbook(
            {
                title: String(body.title ?? 'Report').slice(0, 80),
                subtitle: String(body.subtitle ?? '').slice(0, 160),
                sections: clean,
                note: body.note ? String(body.note).slice(0, 200) : undefined,
            },
            grid,
        );
        const name = (String(body.title ?? 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '')) || 'report';
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="fynd-money-${name}-${new Date().toISOString().slice(0, 10)}.xlsx"`);
        res.send(buffer);
    } catch (error) {
        if (error instanceof LedgerError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        console.error('[reports] xlsx', error);
        res.status(500).json({ error: 'Could not build the spreadsheet.' });
    }
});

router.post('/export-csv', authenticateToken, (req: AuthRequest, res) => {
    const raw = req.body?.rows;
    if (!Array.isArray(raw) || raw.length === 0) throw new LedgerError(400, 'EMPTY', 'Nothing to export.');
    // Cap the payload the same way the xlsx export does (BE-B11).
    if (raw.length > 4000) throw new LedgerError(400, 'TOO_LARGE', 'That report has too many rows to export at once.');
    const rows = (raw as unknown[][]).map((row) =>
        Array.isArray(row) ? row.slice(0, 12).map((cell) => (typeof cell === 'number' && Number.isFinite(cell) ? cell : String(cell ?? '').slice(0, 200))) : []
    );
    const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fynd-money-report-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
});

export default router;
