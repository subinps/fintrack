import { z } from 'zod';
import { cardSummaries, loanSchedule, loanSummaries } from '../../services/loans';
import { computeNetWorthAccounts } from '../../services/networth';
import { formatPaise } from '../../lib/money';
import { accountFromRef, accountRef, moneyInput, rupeesToPaise, type ToolContext } from '../lib';

export function registerDebtTools({ userId, read }: ToolContext) {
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
}
