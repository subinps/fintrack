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

describe('PERF-04 SQL aggregation, streaming export, no write-on-GET & deduped computations', () => {
    let userA: TestUser;
    let userB: TestUser;
    let loanId: number;
    let groupId: string;
    let payerMemberId: string;

    before(async () => {
        await startServer();
        userA = await createUser('perf04-a');
        await chartOfAccounts(userA);
        userB = await createUser('perf04-b');
        await chartOfAccounts(userB);

        const loan = await prisma.account.create({
            data: {
                userId: userA.id,
                name: 'PERF04 Car Loan',
                type: 'LIABILITY',
                subType: 'loan',
                loanPrincipalPaise: 50000000n,
                interestRate: 9.5,
                tenureMonths: 36,
                dueDay: 10,
            },
        });
        loanId = loan.id;

        // Seed 150 transactions across prior and current month
        const now = new Date();
        for (let i = 0; i < 150; i += 1) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15));
            d.setUTCDate(d.getUTCDate() - i);
            const isIncome = i % 15 === 0;
            const amt = isIncome ? 800000n : 25000n;
            await prisma.transaction.create({
                data: {
                    userId: userA.id,
                    description: isIncome ? `Salary #${i}` : `Spend #${i}`,
                    date: d,
                    status: 'COMPLETED',
                    splits: {
                        create: isIncome
                            ? [
                                  { accountId: userA.accounts.bank, amount: amt },
                                  { accountId: userA.accounts.salary, amount: -amt },
                              ]
                            : [
                                  { accountId: userA.accounts.food, amount: amt },
                                  { accountId: userA.accounts.bank, amount: -amt },
                              ],
                    },
                },
            });
        }

        await prisma.transaction.create({
            data: {
                userId: userA.id,
                description: 'Loan drawdown',
                date: now,
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: userA.accounts.bank, amount: 40000000n },
                        { accountId: loanId, amount: -40000000n },
                    ],
                },
            },
        });

        // Foreign user transaction to verify isolation
        await prisma.transaction.create({
            data: {
                userId: userB.id,
                description: 'Foreign secret tx',
                date: now,
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: userB.accounts.bank, amount: 12345600n },
                        { accountId: userB.accounts.salary, amount: -12345600n },
                    ],
                },
            },
        });

        const groupRes = await api<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>('/api/splits/groups', {
            method: 'POST',
            token: userA.token,
            body: { name: 'PERF04 Flat', members: [{ name: 'Sam' }] },
        });
        assert.equal(groupRes.status, 201, JSON.stringify(groupRes.body));
        groupId = groupRes.body.data.id;
        payerMemberId = groupRes.body.data.members.find((m) => m.isMe)!.id;
    });

    after(async () => {
        await stopServer();
    });

    it('computes account ledger with opening balance, reports, loans, and balance-history accurately and fast', async () => {
        const start = new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10);
        const t0 = performance.now();
        const ledger = await api<{ id: unknown; balance: string }[]>(
            `/api/accounts/${userA.accounts.bank}/ledger?startDate=${start}`,
            { token: userA.token }
        );
        const ledgerMs = performance.now() - t0;
        assert.equal(ledger.status, 200);
        assert.ok(ledger.body.length > 0);
        assert.equal(ledger.body[0].id, 'opening');

        // Foreign account ledger rejected
        const foreignLedger = await api(`/api/accounts/${userB.accounts.bank}/ledger`, { token: userA.token });
        assert.equal(foreignLedger.status, 404);

        const t1 = performance.now();
        const [pnl, bs, tb, loans, bh] = await Promise.all([
            api<{ totalIncome: string; totalExpenses: string }>('/api/reports/pnl?from=2020-01-01&to=2099-12-31&compare=true', { token: userA.token }),
            api<{ balanced: boolean; totalAssets: string }>('/api/reports/balance-sheet', { token: userA.token }),
            api<{ balanced: boolean }>('/api/reports/trial-balance', { token: userA.token }),
            api<{ accountId: number; interestRemaining: string | null; payoffDate: string | null; schedule: unknown[] }[]>('/api/loans', { token: userA.token }),
            api<{ date: string; balance: number }[]>(`/api/analytics/balance-history/${userA.accounts.bank}?period=month`, { token: userA.token }),
        ]);
        const reportsMs = performance.now() - t1;
        console.log(`[PERF-04 measurement] ledger=${ledgerMs.toFixed(1)}ms, reports+loans+history=${reportsMs.toFixed(1)}ms`);

        assert.equal(pnl.status, 200);
        assert.equal(Number(pnl.body.totalIncome), 80000); // 10 income entries * 8000 rupees
        assert.equal(bs.status, 200);
        assert.equal(bs.body.balanced, true);
        assert.equal(tb.status, 200);
        assert.equal(tb.body.balanced, true);
        assert.equal(loans.status, 200);
        const myLoan = loans.body.find((l) => l.accountId === loanId);
        assert.ok(myLoan);
        assert.ok(myLoan.interestRemaining !== null);
        assert.ok(myLoan.payoffDate !== null);
        assert.ok(myLoan.schedule.length <= 24);
        assert.equal(bh.status, 200);
        assert.ok(bh.body.length > 0);
    });

    it('streams valid /api/user/export JSON and keeps GET /analytics/net-worth-history read-only', async () => {
        const beforeCount = await prisma.netWorthSnapshot.count({ where: { userId: userA.id } });
        const nw1 = await api<{ date: string; netWorth: number }[]>('/api/analytics/net-worth-history', { token: userA.token });
        assert.equal(nw1.status, 200);
        assert.ok(nw1.body.length >= 1);
        const nw2 = await api<{ date: string; netWorth: number }[]>('/api/analytics/net-worth-history', { token: userA.token });
        assert.equal(nw2.status, 200);
        const afterCount = await prisma.netWorthSnapshot.count({ where: { userId: userA.id } });
        assert.equal(afterCount, beforeCount);

        const tExp = performance.now();
        const expRes = await fetch(`${BASE_URL}/api/user/export`, {
            headers: { Authorization: `Bearer ${userA.token}` },
        });
        const expText = await expRes.text();
        const expMs = performance.now() - tExp;
        console.log(`[PERF-04 measurement] export=${expMs.toFixed(1)}ms, bytes=${Buffer.byteLength(expText)}`);
        assert.equal(expRes.status, 200);
        const parsed = JSON.parse(expText) as {
            version: number;
            accounts: { userId: string }[];
            categories: { userId: string }[];
            transactions: { userId: string; description: string; splits: { amount: string }[] }[];
        };
        assert.equal(parsed.version, 2); // H11: export v2 carries goals/budgets/recurring
        assert.equal(parsed.transactions.length, 151);
        assert.ok(parsed.transactions.every((t) => t.userId === userA.id && t.description !== 'Foreign secret tx'));
        assert.ok(parsed.accounts.every((a) => a.userId === userA.id));
    });

    it('adds shared expense cleanly when no INVITED members exist', async () => {
        const exp = await api('/api/splits/groups/' + groupId + '/expenses', {
            method: 'POST',
            token: userA.token,
            body: {
                description: 'Dinner',
                amountPaise: 50000,
                paidById: payerMemberId,
            },
        });
        assert.equal(exp.status, 201, JSON.stringify(exp.body));
    });

    it('bounds the ledger payload with ?limit and keeps every running balance exact (RPERF-01)', async () => {
        type LedgerRow = { id: string; transactionId?: number | null; balance: string };
        const base = `/api/accounts/${userA.accounts.bank}/ledger`;

        const full = await api<LedgerRow[]>(base, { token: userA.token });
        assert.equal(full.status, 200);
        assert.ok(full.body.length > 40, `expected a multi-page ledger, got ${full.body.length} rows`);

        // The unbounded read still returns everything below the cap, byte for byte.
        const capped = await api<LedgerRow[]>(`${base}?limit=1000`, { token: userA.token });
        assert.equal(capped.status, 200);
        assert.deepEqual(capped.body.map((r) => r.id), full.body.map((r) => r.id));

        const windowed = await api<LedgerRow[]>(`${base}?limit=20`, { token: userA.token });
        assert.equal(windowed.status, 200);
        assert.equal(windowed.body[0].id, 'opening', 'a truncated window must carry an opening balance row');

        const transactions = [...new Set(full.body.map((r) => r.transactionId))];
        const newestIds = new Set(transactions.slice(-20));
        const expected = full.body.filter((r) => newestIds.has(r.transactionId));
        assert.equal(windowed.body.length, expected.length + 1);
        assert.deepEqual(
            windowed.body.slice(1).map((r) => r.id).sort(),
            expected.map((r) => r.id).sort()
        );

        const balanceById = new Map(full.body.map((r) => [r.id, r.balance]));
        for (const row of windowed.body.slice(1)) {
            assert.equal(row.balance, balanceById.get(row.id), `row ${row.id} lost its carried balance`);
        }
        assert.equal(
            windowed.body[windowed.body.length - 1].balance,
            full.body[full.body.length - 1].balance,
            'the newest row must still show the account balance'
        );

        // beforeId walks backwards without overlapping or skipping rows.
        const cursor = windowed.body[1].transactionId;
        const older = await api<LedgerRow[]>(`${base}?limit=20&beforeId=${cursor}`, { token: userA.token });
        assert.equal(older.status, 200);
        assert.equal(older.body[0].id, 'opening');
        const olderIds = new Set(older.body.slice(1).map((r) => r.id));
        assert.equal(older.body.length - 1, 20);
        for (const id of olderIds) assert.ok(!windowed.body.slice(1).some((r) => r.id === id), `cursor repeated row ${id}`);
        for (const row of older.body.slice(1)) assert.equal(row.balance, balanceById.get(row.id));
    });
});
