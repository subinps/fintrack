import { z } from 'zod';
import { computeNetWorthAccounts, computeNetWorthTimeline } from '../../services/networth';
import { digest, insights, search } from '../../services/insights';
import { taxSummary } from '../../services/tax';
import { accountBalanceHistory } from '../../services/accounts';
import { formatPaise } from '../../lib/money';
import { zonedDayKey } from '../../lib/dates';
import { accountFromRef, accountRef, getUserTimeZone, type ToolContext } from '../lib';

export function registerReportTools({ userId, read }: ToolContext) {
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
}
