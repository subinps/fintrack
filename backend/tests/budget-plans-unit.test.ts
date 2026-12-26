import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/lib/prisma';
import budgetPlansRouter from '../src/routes/budget-plans';
import { ALL_EXPENSES_CATEGORY_KEY, accountMatchesCategoryKeys, computePlanStatus } from '../src/services/budget-plans';

describe('budget-plans tenant isolation (SEC-03)', () => {
    const origPlanFindUnique = prisma.budgetPlan.findUnique;
    const origAccountFindMany = prisma.account.findMany;
    const origLineUpdate = prisma.budgetLine.update;
    const origPlanUpdate = prisma.budgetPlan.update;
    const origAggregate = prisma.transactionSplit.aggregate;
    const origUserFindUnique = prisma.user.findUnique;

    afterEach(() => {
        (prisma.budgetPlan as any).findUnique = origPlanFindUnique;
        (prisma.account as any).findMany = origAccountFindMany;
        (prisma.budgetLine as any).update = origLineUpdate;
        (prisma.budgetPlan as any).update = origPlanUpdate;
        (prisma.transactionSplit as any).aggregate = origAggregate;
        (prisma.user as any).findUnique = origUserFindUnique;
    });

    it('rejects foreign accountIds on PATCH /:id/lines/:lineId', async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';
        const token = jwt.sign({ id: 'user-attacker', email: 'a@example.com' , type: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
        let updatedCalled = false;

        (prisma.budgetPlan as any).findUnique = async () => ({
            id: '11111111-1111-4111-8111-111111111111',
            userId: 'user-attacker',
            deletedAt: null,
            version: 1,
            rolloverDefault: false,
            lines: [
                {
                    id: '22222222-2222-4222-8222-222222222222',
                    planId: '11111111-1111-4111-8111-111111111111',
                    accountIds: [],
                },
            ],
            warnings: [],
        });
        (prisma.account as any).findMany = async () => [];
        (prisma.budgetLine as any).update = async () => {
            updatedCalled = true;
            return {};
        };
        (prisma.budgetPlan as any).update = async () => ({});

        const app = express();
        app.use(express.json());
        app.use('/api/budget-plans', budgetPlansRouter);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        try {
            const res = await fetch(
                `http://127.0.0.1:${port}/api/budget-plans/11111111-1111-4111-8111-111111111111/lines/22222222-2222-4222-8222-222222222222`,
                {
                    method: 'PATCH',
                    headers: {
                        'content-type': 'application/json',
                        authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({ accountIds: [999] }),
                }
            );
            const body = (await res.json()) as { code?: string };
            assert.equal(res.status, 400, `expected 400 rejecting unowned accountIds, got ${res.status}`);
            assert.equal(body.code, 'ACCOUNT_NOT_FOUND');
            assert.equal(updatedCalled, false);
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it('scopes spendInWindow in computePlanStatus to userId', async () => {
        const attackerId = 'user-attacker';
        const victimId = 'user-victim';
        const now = new Date('2026-06-15T12:00:00.000Z');
        const capturedWheres: Array<Record<string, any>> = [];

        (prisma.user as any).findUnique = async () => ({ timezone: 'UTC' });
        (prisma.account as any).findMany = async () => [
            { id: 10, name: 'Food', type: 'EXPENSE', subType: 'food', deletedAt: null },
        ];

        const mockSplits = [
            { userId: victimId, accountId: 999, accountType: 'EXPENSE', amount: 42_000_00n },
            { userId: attackerId, accountId: 10, accountType: 'EXPENSE', amount: 1_000_00n },
            { userId: victimId, accountId: 10, accountType: 'EXPENSE', amount: 9_000_00n },
        ];

        const prevGroupBy = (prisma.transactionSplit as any).groupBy;
        (prisma.transactionSplit as any).aggregate = async (args: any) => {
            capturedWheres.push(args.where);
            const txFilter = args?.where?.transaction ?? {};
            const accFilter = args?.where?.account ?? {};
            const total = mockSplits
                .filter((split) => {
                    if (args?.where?.accountId && split.accountId !== args.where.accountId) return false;
                    if (txFilter.userId && split.userId !== txFilter.userId) return false;
                    if (accFilter.userId && split.userId !== accFilter.userId) return false;
                    if (accFilter.type && split.accountType !== accFilter.type) return false;
                    return true;
                })
                .reduce((sum, split) => sum + split.amount, 0n);
            return { _sum: { amount: total } };
        };
        (prisma.transactionSplit as any).groupBy = async (args: any) => {
            capturedWheres.push(args.where);
            const ids: number[] = args?.where?.accountId?.in ?? [];
            const txFilter = args?.where?.transaction ?? {};
            const accFilter = args?.where?.account ?? {};
            const sums = new Map<number, bigint>();
            for (const split of mockSplits) {
                if (ids.length > 0 && !ids.includes(split.accountId)) continue;
                if (txFilter.userId && split.userId !== txFilter.userId) continue;
                if (accFilter.userId && split.userId !== accFilter.userId) continue;
                sums.set(split.accountId, (sums.get(split.accountId) ?? 0n) + split.amount);
            }
            return [...sums.entries()].map(([accountId, amount]) => ({ accountId, _sum: { amount } }));
        };
        try {

        const status = await computePlanStatus(
            attackerId,
            {
                id: '11111111-1111-4111-8111-111111111111',
                userId: attackerId,
                name: 'Plan',
                period: 'MONTHLY',
                mode: 'FIXED',
                rolloverDefault: false,
                anchorMonth: '2026-06',
                customStart: null,
                customEnd: null,
                version: 1,
                deletedAt: null,
                createdAt: now,
                updatedAt: now,
                warnings: [],
                lines: [
                    {
                        id: '22222222-2222-4222-8222-222222222222',
                        planId: '11111111-1111-4111-8111-111111111111',
                        parentId: null,
                        accountIds: [10, 999],
                        categoryKeys: [],
                        label: 'Mixed',
                        percent: null,
                        targetPaise: 50_000_00n,
                        rollover: false,
                        rolloverCapPaise: null,
                        order: 0,
                        notes: null,
                        createdAt: now,
                        updatedAt: now,
                    },
                ],
            },
            now,
            'UTC'
        );

        assert.equal(status.totalSpentPaise, 1_000_00n);
        const spendQuery = capturedWheres.find(
            (where) => Array.isArray(where?.accountId?.in) && where.accountId.in.includes(10),
        );
        assert.ok(spendQuery, 'expected batched spend query for owned accountId 10');
        assert.equal(spendQuery.accountId.in.includes(999), false, 'foreign accountId 999 must be excluded');
        assert.equal(spendQuery.transaction.userId, attackerId);
        assert.equal(spendQuery.account?.userId, attackerId);
        } finally {
            (prisma.transactionSplit as any).groupBy = prevGroupBy;
        }
    });
});

describe('all-expenses dynamic budget matching', () => {
    it('matches all active EXPENSE accounts including null subType and excludes deleted or non-expense accounts', () => {
        const keys = new Set([ALL_EXPENSES_CATEGORY_KEY]);
        assert.equal(accountMatchesCategoryKeys({ type: 'EXPENSE', subType: 'food', deletedAt: null }, keys), true);
        assert.equal(accountMatchesCategoryKeys({ type: 'EXPENSE', subType: 'custom-pets', deletedAt: null }, keys), true);
        assert.equal(accountMatchesCategoryKeys({ type: 'EXPENSE', subType: null, deletedAt: null }, keys), true);
        assert.equal(accountMatchesCategoryKeys({ type: 'EXPENSE', subType: 'food', deletedAt: new Date() }, keys), false);
        assert.equal(accountMatchesCategoryKeys({ type: 'INCOME', subType: 'salary', deletedAt: null }, keys), false);
        assert.equal(accountMatchesCategoryKeys({ type: 'ASSET', subType: 'savings', deletedAt: null }, keys), false);
        assert.equal(accountMatchesCategoryKeys({ type: 'LIABILITY', subType: 'credit-card', deletedAt: null }, keys), false);
    });
});
