import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { computeBudgetStatus } from '../src/services/budgets';

describe('budgets service tenant isolation (SEC-01)', () => {
    const origAggregate = prisma.transactionSplit.aggregate;
    const origUserFindUnique = prisma.user.findUnique;
    const origAccountFindMany = prisma.account.findMany;
    const origOccurrenceFindMany = prisma.recurringOccurrence.findMany;

    afterEach(() => {
        (prisma.transactionSplit as any).aggregate = origAggregate;
        (prisma.user as any).findUnique = origUserFindUnique;
        (prisma.account as any).findMany = origAccountFindMany;
        (prisma.recurringOccurrence as any).findMany = origOccurrenceFindMany;
    });

    it('scopes tag-based budget spendInWindow queries to the budget owner userId', async () => {
        const attackerId = 'user-attacker';
        const victimId = 'user-victim';
        const capturedWheres: Array<Record<string, any>> = [];

        (prisma.user as any).findUnique = async () => ({ timezone: 'UTC' });
        (prisma.account as any).findMany = async () => [];
        (prisma.recurringOccurrence as any).findMany = async () => [];

        const mockSplits = [
            { userId: victimId, accountType: 'EXPENSE', tags: ['holiday'], amount: 50_000_00n },
            { userId: attackerId, accountType: 'EXPENSE', tags: ['holiday'], amount: 1_200_00n },
        ];

        (prisma.transactionSplit as any).aggregate = async (args: any) => {
            capturedWheres.push(args.where);
            const txFilter = args?.where?.transaction ?? {};
            const accFilter = args?.where?.account ?? {};
            const total = mockSplits
                .filter((split) => {
                    if (txFilter.userId && split.userId !== txFilter.userId) return false;
                    if (accFilter.userId && split.userId !== accFilter.userId) return false;
                    if (txFilter.tags?.has && !split.tags.includes(txFilter.tags.has)) return false;
                    if (accFilter.type && split.accountType !== accFilter.type) return false;
                    return true;
                })
                .reduce((sum, split) => sum + split.amount, 0n);
            return { _sum: { amount: total } };
        };

        const now = new Date('2026-06-15T12:00:00.000Z');
        const status = await computeBudgetStatus(
            attackerId,
            {
                id: 'budget-1',
                userId: attackerId,
                name: 'Holiday tag budget',
                period: 'MONTHLY',
                type: 'FIXED',
                rollover: false,
                rolloverCapPaise: null,
                startDate: new Date('2026-06-01T00:00:00.000Z'),
                endDate: null,
                notes: null,
                deletedAt: null,
                createdAt: now,
                updatedAt: now,
                items: [
                    {
                        id: 'item-tag-1',
                        budgetId: 'budget-1',
                        name: 'Holiday tag',
                        accountId: null,
                        tag: 'holiday',
                        amountPaise: 5_000_00n,
                        percent: null,
                        parentId: null,
                        alertAt: [50, 80, 100],
                        createdAt: now,
                    },
                ],
            },
            now
        );

        assert.equal(status.totalSpentPaise, 1_200_00n, 'must only sum splits belonging to attackerId, not victimId');
        const tagQuery = capturedWheres.find((where) => where?.transaction?.tags?.has === 'holiday');
        assert.ok(tagQuery, 'expected a tag-based aggregate query');
        assert.equal(tagQuery.transaction.userId, attackerId);
        assert.equal(tagQuery.account?.userId, attackerId);
    });
});
