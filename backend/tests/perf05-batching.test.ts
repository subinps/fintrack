import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    api,
    chartOfAccounts,
    createAccount,
    createUser,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';
import { goalList } from '../src/services/goals';
import { evaluateBudgetAlerts, safeToSpend } from '../src/services/budgets';
import { createPlan, planOverview, replacePlanLines } from '../src/services/budget-plans';

describe('PERF-05 N+1 query elimination and batching', () => {
    let userA: TestUser;
    let userB: TestUser;
    let planId: string;
    const expenseAccounts: number[] = [];

    before(async () => {
        await startServer();
        userA = await createUser('perf05-a');
        await chartOfAccounts(userA);
        userB = await createUser('perf05-b');
        await chartOfAccounts(userB);

        // 10 extra expense categories + 10 linked asset goals + 4 due-soon liabilities
        for (let i = 0; i < 10; i += 1) {
            expenseAccounts.push(await createAccount(userA, `Cat-${i}`, 'EXPENSE', 'category'));
            const savingsAcc = await createAccount(userA, `GoalVault-${i}`, 'ASSET', 'savings');
            await prisma.transaction.create({
                data: {
                    userId: userA.id,
                    description: `Seed vault ${i}`,
                    date: new Date(),
                    status: 'COMPLETED',
                    splits: {
                        create: [
                            { accountId: savingsAcc, amount: BigInt((i + 1) * 10000) },
                            { accountId: userA.accounts.bank, amount: -BigInt((i + 1) * 10000) },
                        ],
                    },
                },
            });
            await prisma.goal.create({
                data: {
                    userId: userA.id,
                    name: `Goal ${i}`,
                    targetAmount: 500000n,
                    linkedAccountId: savingsAcc,
                },
            });
        }

        // Foreign user linked goal to confirm tenant isolation
        await prisma.goal.create({
            data: {
                userId: userB.id,
                name: 'Foreign Goal',
                targetAmount: 100000n,
                linkedAccountId: userB.accounts.bank,
            },
        });

        for (let i = 0; i < 4; i += 1) {
            const card = await createAccount(userA, `Card-${i}`, 'LIABILITY', 'credit-card');
            await prisma.account.update({
                where: { id: card },
                data: { dueDate: new Date(Date.now() + 5 * 86_400_000) },
            });
            await prisma.transaction.create({
                data: {
                    userId: userA.id,
                    description: `Card spend ${i}`,
                    date: new Date(),
                    status: 'COMPLETED',
                    splits: {
                        create: [
                            { accountId: expenseAccounts[i], amount: 25000n },
                            { accountId: card, amount: -25000n },
                        ],
                    },
                },
            });
        }

        const plan = await createPlan(userA.id, { name: 'Perf Plan', mode: 'FIXED', period: 'MONTHLY', rolloverDefault: true });
        planId = plan.id;
        await replacePlanLines(userA.id, planId, [
            ...expenseAccounts.map((accId, idx) => ({
                id: `line-${idx}`,
                label: `Bucket ${idx}`,
                accountIds: [accId],
                targetPaise: 100000,
                rollover: true,
            })),
        ]);
    });

    after(async () => {
        await stopServer();
    });

    it('batches budget-plan status, goals list, safe-to-spend, and statement commit without leaking tenants', async () => {
        const tGoals = performance.now();
        const goals = await goalList(userA.id);
        const goalsMs = performance.now() - tGoals;
        assert.equal(goals.length, 10);
        assert.equal(goals[0].progressPaise, 10000n);

        const tPlan = performance.now();
        const plans = await planOverview(userA.id);
        const planMs = performance.now() - tPlan;
        assert.equal(plans.length, 1);
        assert.equal(plans[0].lines.length, 10);

        const tSafe = performance.now();
        const safe = await safeToSpend(userA.id, 30);
        const safeMs = performance.now() - tSafe;
        assert.equal(safe.debtDuesPaise, 100000n); // 4 cards * 25000n

        const rows = Array.from({ length: 60 }, (_, idx) => ({
            date: '2026-12-01',
            description: `Statement row #${idx}`,
            amount: '-125.00',
            categoryAccountId: expenseAccounts[idx % expenseAccounts.length],
            externalId: `perf05-ext-${idx}`,
        }));
        const tCommit = performance.now();
        const commitRes = await api<{ posted: number; failed: unknown[] }>('/api/import/commit', {
            method: 'POST',
            token: userA.token,
            body: { accountId: userA.accounts.bank, mode: 'statement', rows },
        });
        const commitMs = performance.now() - tCommit;
        assert.equal(commitRes.status, 200, JSON.stringify(commitRes.body));
        assert.equal(commitRes.body.posted, 60);
        assert.equal(commitRes.body.failed.length, 0);

        // Verify alerts also work cleanly
        await evaluateBudgetAlerts(userA.id);

        console.log(
            `[PERF-05 measurement] goals=${goalsMs.toFixed(1)}ms, plans=${planMs.toFixed(1)}ms, safeToSpend=${safeMs.toFixed(1)}ms, commit60=${commitMs.toFixed(1)}ms`
        );
    });
});
