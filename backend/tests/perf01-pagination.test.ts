import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    BASE_URL,
    api,
    chartOfAccounts,
    createUser,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';

describe('PERF-01 bounded pagination, server filtering & analytics aggregation', () => {
    let userA: TestUser;
    let userB: TestUser;
    let cardId: number;
    let extraExpenseId: number;

    before(async () => {
        await startServer();
        userA = await createUser('perf01-a');
        await chartOfAccounts(userA);
        userB = await createUser('perf01-b');
        await chartOfAccounts(userB);

        const card = await prisma.account.create({
            data: {
                userId: userA.id,
                name: 'PERF01 Card',
                type: 'LIABILITY',
                subType: 'credit-card',
                dueDay: 15,
                dueDate: new Date('2026-01-15T00:00:00.000Z'),
                interestRate: 36,
            },
        });
        cardId = card.id;

        const dining = await prisma.account.create({
            data: {
                userId: userA.id,
                name: 'Dining Out',
                type: 'EXPENSE',
                subType: 'category',
            },
        });
        extraExpenseId = dining.id;

        const now = new Date();
        // Seed 260 completed transactions (> MAX_PAGE = 200) across multiple months for userA
        for (let i = 0; i < 260; i += 1) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15, 0, 0, 0));
            d.setUTCDate(d.getUTCDate() - i);
            const isIncome = i % 20 === 0;
            const isTransfer = !isIncome && i % 25 === 0;
            const isDining = !isIncome && !isTransfer && i % 3 === 0;
            const paise = isIncome ? 500000n : BigInt((i + 1) * 100);
            const debitAcc = isIncome
                ? userA.accounts.bank
                : isTransfer
                  ? cardId
                  : isDining
                    ? extraExpenseId
                    : userA.accounts.food;
            const creditAcc = isIncome ? userA.accounts.salary : userA.accounts.bank;
            await prisma.transaction.create({
                data: {
                    userId: userA.id,
                    description: isTransfer ? `Card payoff #${i}` : isIncome ? `Salary #${i}` : isDining ? `Cafe bite #${i}` : `Groceries #${i}`,
                    date: d,
                    status: 'COMPLETED',
                    tags: i % 5 === 0 ? ['tagged'] : [],
                    splits: {
                        create: [
                            { accountId: debitAcc, amount: paise },
                            { accountId: creditAcc, amount: -paise },
                        ],
                    },
                },
            });
        }

        // Foreign transaction for userB that must never leak to userA
        await prisma.transaction.create({
            data: {
                userId: userB.id,
                description: 'User B secret payroll',
                date: now,
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: userB.accounts.bank, amount: 99999900n },
                        { accountId: userB.accounts.salary, amount: -99999900n },
                    ],
                },
            },
        });
    });

    after(async () => {
        await stopServer();
    });

    it('never allows limit=-1 or history=all to exceed MAX_PAGE=200', async () => {
        const baselineAll = await fetch(`${BASE_URL}/api/transactions?limit=-1&history=all`, {
            headers: { Authorization: `Bearer ${userA.token}` },
        });
        assert.equal(baselineAll.status, 200);
        const bodyAll = (await baselineAll.json()) as { data: unknown[]; pagination: { limit: number } };
        const payloadBytes = Buffer.byteLength(JSON.stringify(bodyAll));
        console.log(`[PERF-01 measurement] limit=-1&history=all -> rows=${bodyAll.data.length}, bytes=${payloadBytes}, limit=${bodyAll.pagination.limit}`);
        assert.ok(bodyAll.data.length <= 200, `Expected <= 200 rows, got ${bodyAll.data.length}`);
        assert.ok(bodyAll.pagination.limit >= 1 && bodyAll.pagination.limit <= 200, `Expected clamped limit, got ${bodyAll.pagination.limit}`);

        const oversized = await api<{ data: unknown[]; pagination: { limit: number } }>('/api/transactions?limit=5000', {
            token: userA.token,
        });
        assert.equal(oversized.status, 200);
        assert.equal(oversized.body.pagination.limit, 200);
        assert.equal(oversized.body.data.length, 200);
    });

    it('paginates all 260 rows via cursor and applies server-side filters strictly scoped to userA', async () => {
        const seenIds = new Set<number>();
        let cursor: string | null = null;
        let pages = 0;
        do {
            const qs = cursor ? `?limit=200&cursor=${encodeURIComponent(cursor)}` : '?limit=200';
            const res = await api<{ data: { id: number; description: string }[]; pagination: { nextCursor: string | null } }>(
                `/api/transactions${qs}`,
                { token: userA.token }
            );
            assert.equal(res.status, 200);
            for (const row of res.body.data) {
                assert.notEqual(row.description, 'User B secret payroll');
                seenIds.add(row.id);
            }
            cursor = res.body.pagination.nextCursor;
            pages += 1;
        } while (cursor);

        assert.equal(pages, 2);
        assert.equal(seenIds.size, 260);

        // Server filter by q + type + minAmount finds matching rows beyond the top 200
        const filtered = await api<{ data: { description: string }[]; pagination: { total: number } }>(
            '/api/transactions?q=Cafe&type=expense&minAmount=200&limit=50',
            { token: userA.token }
        );
        assert.equal(filtered.status, 200);
        assert.ok(filtered.body.data.length > 0);
        assert.ok(filtered.body.data.every((row) => row.description.includes('Cafe bite')));

        // Foreign accountId must not return userB rows
        const foreignFilter = await api<{ data: unknown[]; pagination: { total: number } }>(
            `/api/transactions?accountId=${userB.accounts.bank}&limit=50`,
            { token: userA.token }
        );
        assert.equal(foreignFilter.status, 200);
        assert.equal(foreignFilter.body.data.length, 0);
        assert.equal(foreignFilter.body.pagination.total, 0);
    });

    it('serves compact bounded dashboard analytics scoped to the authenticated user', async () => {
        const t0 = performance.now();
        const ov = await api<{
            cashflow: { key: string; income: number; expense: number; net: number }[];
            incomeCategories: { name: string; value: number }[];
            categorySlices: { slices: { name: string; total: number }[]; total: number };
            activity: unknown[];
            recurring: unknown[];
        }>('/api/analytics/overview?months=12', { token: userA.token });
        const ovMs = performance.now() - t0;
        assert.equal(ov.status, 200);
        const ovBytes = Buffer.byteLength(JSON.stringify(ov.body));
        console.log(`[PERF-01 measurement] /api/analytics/overview -> ${ovMs.toFixed(1)}ms, ${ovBytes} bytes`);
        assert.equal(ov.body.cashflow.length, 12);
        assert.ok(ov.body.activity.length <= 6);
        assert.ok(ovBytes < 32_768, `Expected compact overview payload (<32KB), got ${ovBytes}`);

        const ie = await api<{
            income: { total: number; count: number; categories: { name: string; amount: number }[] };
            expense: { total: number; count: number; categories: { name: string; amount: number }[] };
            cashflow: unknown[];
        }>('/api/analytics/income-expense?months=12', { token: userA.token });
        assert.equal(ie.status, 200);
        assert.ok(ie.body.income.count > 0);
        assert.ok(ie.body.expense.count > 0);
        // Ensure User B's ₹999,999 salary (99,999,900 paise) is excluded and values are in paise (₹5,000 * 13 = 6,500,000 paise)
        assert.equal(ie.body.income.total, 6_500_000);
        assert.ok(ie.body.income.total < 50_000_000);
        const ovCashflowIn = ov.body.cashflow.reduce((sum, p) => sum + p.income, 0);
        assert.equal(ovCashflowIn, 6_500_000);
        const ovSliceTotal = ov.body.categorySlices.slices.reduce((sum, s) => sum + s.total, 0);
        assert.equal(ovSliceTotal, ov.body.categorySlices.total);

        const bankFlow = await api<{ key: string; inflow: number; outflow: number }[]>(
            '/api/analytics/bank-cashflow?months=6',
            { token: userA.token }
        );
        assert.equal(bankFlow.status, 200);
        assert.equal(bankFlow.body.length, 6);
        assert.ok(bankFlow.body.some((b) => b.inflow >= 500_000));

        const cycles = await api<Record<string, { due: string; days: number; paidPaise: number; expectedPaise: number } | null>>(
            '/api/analytics/liability-cycles',
            { token: userA.token }
        );
        assert.equal(cycles.status, 200);
        assert.ok(cardId in cycles.body);
    });
});
