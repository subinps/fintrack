import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { computeNetWorthAccounts, computeNetWorthTimeline, snapshotNetWorth } from '../../services/networth';
import { digest, insights, search } from '../../services/insights';
import { getProfile, normalizeDeduction, taxSummary, type DeductionInput } from '../../services/tax';
import { capitalGainsStatement } from '../../services/capital-gains';
import { getBankCashflow, getIncomeExpenseAnalytics, getLiabilityCycles, getOverviewAnalytics } from '../../services/dashboard-analytics';
import { accountBalanceHistory } from '../../services/accounts';
import { formatPaise } from '../../lib/money';
import { normalizeTimeZone, zonedDayKey } from '../../lib/dates';
import { providerDisplayName } from '../../lib/storage-providers';
import { accountFromRef, accountRef, getUserTimeZone, type ToolContext } from '../lib';

export function registerReportTools({ userId, read, write }: ToolContext) {
    read(
        'net_worth_breakdown',
        'What net worth is made of: every asset and liability with its balance and share, plus the totals, at a date or now.',
        { as_of: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Value the balance sheet on this date') },
        async (input: any) => {
            const asOf = input.as_of ? new Date(`${input.as_of}T23:59:59.999Z`) : undefined;
            const breakdown = await computeNetWorthAccounts(userId, asOf);
            const money = (paise: number) => ({
                paise: String(paise),
                formatted: `₹${(paise / 100).toLocaleString('en-IN')}`,
            });
            return {
                asOf: asOf ? input.as_of : zonedDayKey(new Date(), await getUserTimeZone(userId)),
                assets: money(breakdown.assets),
                liabilities: money(breakdown.liabilities),
                netWorth: money(breakdown.netWorth),
                accounts: breakdown.accounts.map((account) => ({
                    id: account.id,
                    name: account.name,
                    type: account.type,
                    subType: account.subType,
                    balance: money(account.balance),
                })),
                _summary: `net worth ${money(breakdown.netWorth).formatted} across ${breakdown.accounts.length} accounts`,
            };
        }
    );

    read(
        'net_worth_timeline',
        'Month-end net worth, assets and liabilities rebuilt from the ledger.',
        { months: z.number().int().min(1).max(24).optional().describe('How many months back, default 12') },
        async (input: any) => computeNetWorthTimeline(userId, input.months ?? 12)
    );

    write(
        'snapshot_net_worth',
        'Record today’s net worth snapshot immediately.',
        {},
        async () => {
            const result = await snapshotNetWorth(userId);
            return { ...(result?.totals ?? {}), snapshotDate: result?.snapshot?.date ?? null, _summary: 'recorded net worth snapshot' };
        }
    );

    read(
        'account_history',
        'Closing balance of one account per day or per month.',
        {
            account: accountRef,
            period: z.enum(['day', 'month']).optional().describe('Bucket size, default day'),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account);
            const points = await accountBalanceHistory(userId, account.id, input.period ?? 'day');
            return { account: account.name, points: points.map((point) => ({ date: point.date, balance: formatPaise(BigInt(point.balance)) })) };
        }
    );

    read(
        'get_analytics_overview',
        'Overview analytics: cash flow, category slices, recurring, activity, and liability cycles.',
        { months: z.number().int().min(1).max(24).optional() },
        async (input: any) => getOverviewAnalytics(userId, input.months ?? 12)
    );

    read(
        'get_income_expense_analytics',
        'Income vs expense analytics over the requested month window.',
        { months: z.number().int().min(0).max(24).optional() },
        async (input: any) => getIncomeExpenseAnalytics(userId, input.months ?? 0)
    );

    read(
        'get_bank_cashflow',
        'Net bank/liquid cash flow across months.',
        { months: z.number().int().min(1).max(24).optional() },
        async (input: any) => getBankCashflow(userId, input.months ?? 6)
    );

    read(
        'get_liability_cycles',
        'Credit card billing cycles, due dates, and statement status.',
        {},
        async () => getLiabilityCycles(userId)
    );

    read(
        'financial_insights',
        'What the numbers say right now: savings rate, budget drift, goal pace, card utilisation and other findings with severity.',
        {},
        async () => insights(userId)
    );

    read(
        'financial_digest',
        'A short written summary of the month: income, spend, biggest movements and what to watch.',
        {},
        async () => digest(userId)
    );

    read(
        'search',
        'Search accounts, transactions, goals and shared expenses by text.',
        { query: z.string().trim().min(2).max(80) },
        async (input: any) => search(userId, input.query)
    );

    read(
        'tax_summary',
        'Estimated tax for the financial year: income, deductions used and remaining, capital gains, advance-tax schedule.',
        {},
        async () => taxSummary(userId)
    );

    read(
        'get_tax_profile',
        'Read the user’s tax regime, fiscal year start month, deductions, and notes.',
        {},
        async () => getProfile(userId)
    );

    write(
        'update_tax_profile',
        'Update tax regime (new/old), fiscal year start month, deductions, or notes.',
        {
            fiscal_year_start_month: z.number().int().min(1).max(12).optional(),
            regime: z.enum(['new', 'old']).optional(),
            deductions: z
                .array(
                    z.object({
                        label: z.string().min(1).max(60),
                        tag: z.string().min(1).max(40),
                        limitPaise: z.string().regex(/^\d+$/).optional(),
                        limitRupees: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
                    }),
                )
                .optional(),
            notes: z.string().max(400).nullable().optional(),
        },
        async (input: any) => {
            await getProfile(userId);
            const updated = await prisma.taxProfile.update({
                where: { userId },
                data: {
                    ...(input.fiscal_year_start_month ? { fiscalYearStartMonth: input.fiscal_year_start_month } : {}),
                    ...(input.regime ? { regime: input.regime } : {}),
                    ...(input.deductions
                        ? { deductions: (input.deductions as DeductionInput[]).map(normalizeDeduction) as any }
                        : {}),
                    ...(input.notes !== undefined ? { notes: input.notes } : {}),
                },
            });
            return { ...updated, _summary: 'updated tax profile' };
        }
    );

    read(
        'capital_gains_statement',
        'FIFO capital gains statement (STCG/LTCG) for investment sales in a date range.',
        {
            from: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
            to: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        },
        async (input: any) => {
            const now = new Date();
            const fyStartYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
            const from = input.from ? new Date(`${input.from}T00:00:00.000Z`) : new Date(Date.UTC(fyStartYear, 3, 1));
            const to = input.to ? new Date(`${input.to}T23:59:59.999Z`) : now;
            return capitalGainsStatement(userId, from, to);
        }
    );

    read(
        'get_user_profile',
        'Read basic profile preferences (name, email, timezone). Never returns password hashes or secrets.',
        {},
        async () => {
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { id: true, name: true, email: true, timezone: true, role: true, createdAt: true },
            });
            return user;
        }
    );

    write(
        'update_user_preferences',
        'Update display name or IANA timezone preference.',
        {
            name: z.string().trim().min(1).max(80).optional(),
            timezone: z.string().trim().min(1).max(64).optional(),
        },
        async (input: any) => {
            const data: { name?: string; timezone?: string } = {};
            if (input.name !== undefined) data.name = input.name;
            if (input.timezone !== undefined) data.timezone = normalizeTimeZone(input.timezone);
            const user = await prisma.user.update({
                where: { id: userId },
                data,
                select: { id: true, name: true, email: true, timezone: true },
            });
            return { ...user, _summary: 'updated profile preferences' };
        }
    );

    read(
        'get_storage_status',
        'List connected external receipt storage providers (status and labels only; never exposes credentials).',
        {},
        async () => {
            const connections = await prisma.storageConnection.findMany({
                where: { userId },
                orderBy: { createdAt: 'asc' },
                select: { id: true, provider: true, label: true, status: true, lastError: true, lastCheckedAt: true, createdAt: true },
            });
            return {
                connections: connections.map((c) => ({ ...c, providerName: providerDisplayName(c.provider) })),
                activeProvider: connections.find((c) => c.status === 'ACTIVE')?.provider ?? 'platform',
            };
        }
    );
}
