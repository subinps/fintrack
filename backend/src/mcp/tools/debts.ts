import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { fetchLastClosingPrice, lookupSymbol, searchTickers } from '../../lib/market-price';
import { cardSummaries, loanSchedule, loanSummaries } from '../../services/loans';
import { computeNetWorthAccounts } from '../../services/networth';
import { formatPaise } from '../../lib/money';
import { accountFromRef, accountRef, moneyInput, rupeesToPaise, type ToolContext } from '../lib';

const SYMBOL_PATTERN = /^[A-Za-z0-9.\-^]{1,16}$/;

export function registerDebtTools({ userId, read, write }: ToolContext) {
    read(
        'list_debts',
        'Loans and credit cards: outstanding, EMI, rate, months left, payoff date, card utilisation and next due dates.',
        {},
        async () => {
            const [loans, cards, worth] = await Promise.all([loanSummaries(userId), cardSummaries(userId), computeNetWorthAccounts(userId)]);
            return {
                loans,
                cards,
                totals: {
                    loanCount: loans.length,
                    cardCount: cards.length,
                    debtOutstanding: formatPaise(BigInt(worth.liabilities)),
                },
                _summary: `${loans.length} loans and ${cards.length} cards`,
            };
        }
    );

    read(
        'list_credit_cards',
        'Credit cards with utilisation, credit limit, statement day, due day, and current balance.',
        {},
        async () => cardSummaries(userId)
    );

    read(
        'loan_schedule',
        'Month-by-month repayment schedule for one loan, with total interest and payoff date. Add an extra monthly payment to see the difference.',
        {
            account: accountRef.describe('The loan account'),
            extra_monthly: moneyInput.optional().describe('Extra principal paid each month, in rupees'),
            months: z.number().int().min(1).max(600).optional().describe('How many rows to return (default 60)'),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, 'LIABILITY');
            const plan = await loanSchedule(userId, account.id, input.extra_monthly ? rupeesToPaise(input.extra_monthly) : 0n, input.months ?? 60);
            return {
                ...plan,
                _summary: `${plan.months} months, ${plan.totalInterest} interest remaining on ${plan.name}`,
            };
        }
    );

    write(
        'update_loan_terms',
        'Update interest rate, tenure, principal, EMI, credit limit, statement day, or due day for a loan or credit card.',
        {
            account: accountRef,
            interest_rate: z.number().min(0).max(100).nullable().optional(),
            tenure_months: z.number().int().min(1).max(600).nullable().optional(),
            loan_principal: moneyInput.nullable().optional(),
            emi: moneyInput.nullable().optional(),
            credit_limit: moneyInput.nullable().optional(),
            due_day: z.number().int().min(1).max(31).nullable().optional(),
            statement_day: z.number().int().min(1).max(31).nullable().optional(),
        },
        async (input: any) => {
            const account = await accountFromRef(userId, input.account, 'LIABILITY', { write: true });
            const updated = await prisma.account.update({
                where: { id: account.id },
                data: {
                    ...(input.interest_rate !== undefined ? { interestRate: input.interest_rate } : {}),
                    ...(input.tenure_months !== undefined ? { tenureMonths: input.tenure_months } : {}),
                    ...(input.loan_principal !== undefined
                        ? { loanPrincipalPaise: input.loan_principal === null ? null : rupeesToPaise(input.loan_principal) }
                        : {}),
                    ...(input.emi !== undefined ? { emiPaise: input.emi === null ? null : rupeesToPaise(input.emi) } : {}),
                    ...(input.credit_limit !== undefined
                        ? { creditLimitPaise: input.credit_limit === null ? null : rupeesToPaise(input.credit_limit) }
                        : {}),
                    ...(input.due_day !== undefined ? { dueDay: input.due_day } : {}),
                    ...(input.statement_day !== undefined ? { statementDay: input.statement_day } : {}),
                },
            });
            return { id: updated.id, name: updated.name, interestRate: updated.interestRate, tenureMonths: updated.tenureMonths, dueDay: updated.dueDay, statementDay: updated.statementDay, _summary: `updated loan/card terms for ${updated.name}` };
        }
    );

    read(
        'lookup_market_price',
        'Lookup a Yahoo Finance ticker profile and latest closing price (e.g. RELIANCE.NS, BTC-USD).',
        { symbol: z.string().trim().regex(SYMBOL_PATTERN) },
        async (input: any) => lookupSymbol(String(input.symbol).toUpperCase())
    );

    read(
        'search_market_symbols',
        'Search Yahoo Finance ticker symbols by company or fund name.',
        { query: z.string().trim().min(1).max(48) },
        async (input: any) => ({ query: input.query, results: await searchTickers(input.query) })
    );

    read(
        'batch_market_prices',
        'Fetch cached or live closing prices for up to 25 ticker symbols.',
        { symbols: z.array(z.string().trim().regex(SYMBOL_PATTERN)).min(1).max(25) },
        async (input: any) => {
            const unique = [...new Set(input.symbols.map((s: string) => s.toUpperCase()))] as string[];
            const out = await Promise.all(
                unique.map(async (symbol) => {
                    try {
                        const res = await fetchLastClosingPrice(symbol);
                        await prisma.marketPrice.upsert({
                            where: { symbol },
                            create: { symbol, price: res.price, lastUpdated: new Date() },
                            update: { price: res.price, lastUpdated: new Date() },
                        });
                        return { symbol, price: res.price };
                    } catch (e) {
                        return { symbol, error: e instanceof Error ? e.message : 'Unavailable' };
                    }
                })
            );
            return out;
        }
    );
}
