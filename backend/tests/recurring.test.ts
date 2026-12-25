import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    accountBalance,
    api,
    chartOfAccounts,
    createAccount,
    createUser,
    prisma,
    postTransactionViaApi,
    startServer,
    stopServer,
    type TestUser,
} from './harness';
import {
    accrueDays,
    applyAllocation,
    applyWeekendPolicy,
    interestPaise,
    scaleLinesToTotal,
    todayInZone,
    dayKey,
} from '../src/services/recurring';

let user: TestUser;
const today = dayKey(todayInZone('Asia/Kolkata'));
const daysAgo = (days: number) => dayKey(new Date(Date.now() - days * 86_400_000));

before(async () => {
    await startServer();
    user = await createUser('recurring');
    await chartOfAccounts(user);
});

after(async () => {
    await stopServer();
});

describe('ledger invariants', () => {
    it('rejects a transaction whose splits do not sum to zero', async () => {
        // postTransactionViaApi throws on non-200 by design; assert the
        // rejection carries the unbalanced-splits error.
        await assert.rejects(
            postTransactionViaApi(user, {
                description: 'Broken entry',
                date: today,
                lines: [
                    { accountId: user.accounts.food, amount: '50000' },
                    { accountId: user.accounts.bank, amount: '-40000' },
                ],
            }),
            /sum to zero|balance/i,
        );
    });

    it('accepts a balanced transaction and derives the balance from splits', async () => {
        const before = await accountBalance(user, user.accounts.bank);
        const created = await postTransactionViaApi(user, {
            description: 'Lunch',
            date: today,
            lines: [
                { accountId: user.accounts.food, amount: '45000' },
                { accountId: user.accounts.bank, amount: '-45000' },
            ],
        });
        assert.equal(created.status, 200, JSON.stringify(created.body));
        const after = await accountBalance(user, user.accounts.bank);
        assert.equal(after - before, -45000n);
    });

    it('keeps DRAFT and VOIDED transactions out of balances', async () => {
        const draft = await postTransactionViaApi(user, {
            description: 'Draft groceries',
            date: today,
            status: 'DRAFT',
            lines: [
                { accountId: user.accounts.food, amount: '10000' },
                { accountId: user.accounts.bank, amount: '-10000' },
            ],
        });
        assert.equal(draft.status, 200, JSON.stringify(draft.body));

        const beforeVoid = await accountBalance(user, user.accounts.bank);
        const posted = await postTransactionViaApi(user, {
            description: 'To be voided',
            date: today,
            lines: [
                { accountId: user.accounts.food, amount: '20000' },
                { accountId: user.accounts.bank, amount: '-20000' },
            ],
        });
        const afterPost = await accountBalance(user, user.accounts.bank);
        assert.equal(afterPost - beforeVoid, -20000n);

        const voided = await api(`/api/transactions/${posted.body.id}`, { method: 'DELETE', token: user.token });
        assert.ok(voided.status === 200 || voided.status === 204, `delete returned ${voided.status}`);
        const afterVoid = await accountBalance(user, user.accounts.bank);
        assert.equal(afterVoid, beforeVoid);
    });
});

describe('recurring rules', () => {
    it('supports the full rule lifecycle and posts through the ledger exactly once', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Morning coffee',
                template: {
                    description: 'Morning coffee',
                    lines: [
                        { accountId: user.accounts.food, amountPaise: '12000' },
                        { accountId: user.accounts.bank, amountPaise: '-12000' },
                    ],
                },
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: today,
                mode: 'AUTO_POST',
                catchUp: 'ALL',
                amountMode: 'FIXED',
            },
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const ruleId = created.body.data.id;

        const before = await accountBalance(user, user.accounts.bank);
        const firstRun = await api(`/api/recurring/${ruleId}/run-now`, { method: 'POST', token: user.token });
        assert.equal(firstRun.status, 200, JSON.stringify(firstRun.body));
        assert.equal(firstRun.body.data.posted, 1);

        const secondRun = await api(`/api/recurring/${ruleId}/run-now`, { method: 'POST', token: user.token });
        assert.equal(secondRun.status, 200);
        assert.equal(secondRun.body.data.posted, 0, 'a rule must not post twice for the same due date');

        const after = await accountBalance(user, user.accounts.bank);
        assert.equal(after - before, -12000n);

        const occurrences = await api<{ data: unknown[] }>(`/api/recurring/${ruleId}/occurrences`, { token: user.token });
        assert.equal(occurrences.body.data.length, 1);
        assert.equal((occurrences.body.data[0] as { status: string }).status, 'POSTED');

        const paused = await api(`/api/recurring/${ruleId}/pause`, { method: 'POST', token: user.token });
        assert.equal(paused.status, 200);
        const resumed = await api(`/api/recurring/${ruleId}/resume`, { method: 'POST', token: user.token });
        assert.equal(resumed.status, 200);
        assert.equal(resumed.body.isActive, true);
    });

    it('catches up every missed occurrence with catchUp=ALL', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Weekly top-up',
                template: {
                    description: 'Weekly top-up',
                    lines: [
                        { accountId: user.accounts.cash, amountPaise: '10000' },
                        { accountId: user.accounts.bank, amountPaise: '-10000' },
                    ],
                },
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: daysAgo(4),
                catchUp: 'ALL',
            },
        });
        const ruleId = created.body.data.id;
        await prisma.recurringRule.update({
            where: { id: ruleId },
            data: { nextRunAt: new Date(`${daysAgo(4)}T00:00:00.000Z`) },
        });

        const run = await api<{ data: { posted: number } }>(`/api/recurring/${ruleId}/run-now`, {
            method: 'POST',
            token: user.token,
        });
        assert.ok(run.body.data.posted >= 4, `expected at least 4 catch-up posts, got ${run.body.data.posted}`);

        const occurrences = await api<{ data: { dueDate: string }[] }>(`/api/recurring/${ruleId}/occurrences`, {
            token: user.token,
        });
        const unique = new Set(occurrences.body.data.map((occurrence) => occurrence.dueDate));
        assert.equal(unique.size, occurrences.body.data.length, 'occurrences are unique per due date');
    });

    it('skips missed occurrences with catchUp=SKIP', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Skipper',
                template: {
                    description: 'Skipper',
                    lines: [
                        { accountId: user.accounts.cash, amountPaise: '5000' },
                        { accountId: user.accounts.bank, amountPaise: '-5000' },
                    ],
                },
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: daysAgo(3),
                catchUp: 'SKIP',
            },
        });
        const ruleId = created.body.data.id;
        await prisma.recurringRule.update({
            where: { id: ruleId },
            data: { nextRunAt: new Date(`${daysAgo(3)}T00:00:00.000Z`) },
        });
        const before = await accountBalance(user, user.accounts.bank);
        const run = await api<{ data: { posted: number; skipped: number } }>(`/api/recurring/${ruleId}/run-now`, {
            method: 'POST',
            token: user.token,
        });
        // H5: SKIP skips past occurrences only - today's occurrence still posts.
        assert.equal(run.body.data.posted, 1);
        assert.ok(run.body.data.skipped >= 3);
        assert.equal(await accountBalance(user, user.accounts.bank), before - 5000n);
    });

    it('creates DRAFT transactions plus a notification in CONFIRM mode', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Rent confirm',
                template: {
                    description: 'Rent',
                    lines: [
                        { accountId: user.accounts.rent, amountPaise: '1500000' },
                        { accountId: user.accounts.bank, amountPaise: '-1500000' },
                    ],
                },
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: today,
                mode: 'CONFIRM',
            },
        });
        const ruleId = created.body.data.id;
        await prisma.recurringRule.update({ where: { id: ruleId }, data: { nextRunAt: new Date(`${today}T00:00:00.000Z`) } });

        const before = await accountBalance(user, user.accounts.bank);
        const run = await api<{ data: { pending: number } }>(`/api/recurring/${ruleId}/run-now`, {
            method: 'POST',
            token: user.token,
        });
        assert.equal(run.body.data.pending, 1);
        assert.equal(await accountBalance(user, user.accounts.bank), before, 'a draft must not move balances');

        const notifications = await api<{ items: { type: string }[] }>('/api/notifications', { token: user.token });
        assert.ok(notifications.body.items.some((item) => item.type === 'RECURRING_CONFIRM'));

        const cleared = await api<{ deleted: number }>('/api/notifications', { method: 'DELETE', token: user.token });
        assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
        assert.ok(cleared.body.deleted >= 1);
        const afterClear = await api<{ items: unknown[]; unread: number }>('/api/notifications', { token: user.token });
        assert.equal(afterClear.body.items.length, 0, 'clear all removes every notification');
        assert.equal(afterClear.body.unread, 0);

        const occurrences = await api<{ data: { status: string; transactionId: number }[] }>(
            `/api/recurring/${ruleId}/occurrences`,
            { token: user.token }
        );
        assert.equal(occurrences.body.data[0].status, 'PENDING');

        const approve = await api(`/api/transactions/${occurrences.body.data[0].transactionId}/approve`, {
            method: 'PUT',
            token: user.token,
        });
        assert.equal(approve.status, 200, JSON.stringify(approve.body));
        assert.equal(await accountBalance(user, user.accounts.bank), before - 1500000n);
    });

    it("does not let one user read another user's rule", async () => {
        const other = await createUser('intruder');
        await chartOfAccounts(other);
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Private rule',
                template: {
                    description: 'Private rule',
                    lines: [
                        { accountId: user.accounts.cash, amountPaise: '1000' },
                        { accountId: user.accounts.bank, amountPaise: '-1000' },
                    ],
                },
                rrule: 'FREQ=WEEKLY',
                startDate: today,
            },
        });
        const response = await api(`/api/recurring/${created.body.data.id}`, { token: other.token });
        assert.equal(response.status, 404);
    });

    it('rejects a rule whose template is unbalanced', async () => {
        const response = await api('/api/recurring', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Bad rule',
                template: {
                    description: 'Bad',
                    lines: [
                        { accountId: user.accounts.food, amountPaise: '500' },
                        { accountId: user.accounts.bank, amountPaise: '-400' },
                    ],
                },
                rrule: 'FREQ=DAILY',
                startDate: today,
            },
        });
        assert.equal(response.status, 400);
    });
});

describe('phase 1 pure logic', () => {
    it('allocates scaled amounts without losing paise', () => {
        const lines = [
            { accountId: 1, amount: 3333n },
            { accountId: 2, amount: 3333n },
            { accountId: 3, amount: -6666n },
        ];
        const scaled = scaleLinesToTotal(lines, 10000n);
        const total = scaled.reduce((sum, line) => sum + line.amount, 0n);
        assert.equal(total, 0n);
        const debits = scaled.filter((line) => line.amount > 0n).reduce((sum, line) => sum + line.amount, 0n);
        assert.equal(debits, 10000n);
    });

    it('moves weekend dates according to the policy', () => {
        const saturday = new Date('2026-11-28T00:00:00.000Z');
        assert.equal(dayKey(applyWeekendPolicy(saturday, 'SAME')), '2026-11-28');
        assert.equal(dayKey(applyWeekendPolicy(saturday, 'PREV_BUSINESS')), '2026-11-27');
        assert.equal(dayKey(applyWeekendPolicy(saturday, 'NEXT_BUSINESS')), '2026-11-30');
    });

    it('computes daily interest in paise without float drift', () => {
        // ₹1,00,000 at 6.5% p.a. for one day: 10_000_000 × 650 ÷ (10_000 × 365) = ₹17.808… → ₹17.81
        assert.equal(interestPaise(10_000_000n, 6.5, 1), 1781n);
        assert.equal(interestPaise(10_000_000n, 6.5, 30), 53425n);
        assert.equal(interestPaise(10_000_000n, 6.5, 30, 360), 54167n);
        assert.equal(interestPaise(0n, 6.5, 1), 0n);
    });

    it('takes accrual days from the schedule', () => {
        const rule = { rrule: 'FREQ=DAILY;INTERVAL=1', startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: null };
        assert.equal(accrueDays(rule, new Date('2026-03-10T00:00:00.000Z')), 1);
        // Weekly from Thu 1 Jan: the Thursday run covers the week since the previous Thursday.
        assert.equal(accrueDays({ ...rule, rrule: 'FREQ=WEEKLY' }, new Date('2026-03-12T00:00:00.000Z')), 7);
        // Monthly on the 1st: February had 28 days.
        const monthly = accrueDays({ ...rule, rrule: 'FREQ=MONTHLY' }, new Date('2026-03-01T00:00:00.000Z'));
        assert.equal(monthly, 28);
    });

    it('distributes a total into percent shares plus the rest', () => {
        const lines = [
            { accountId: 1, amount: 1000n },
            { accountId: 2, amount: 9000n },
            { accountId: 3, amount: -10000n },
        ];
        const split = applyAllocation(
            lines,
            { mode: 'PERCENT', entries: [{ accountId: 1, percent: 10 }, { accountId: 2, rest: true }] },
            1781n
        );
        assert.equal(split.find((line) => line.accountId === 1)?.amount, 178n);
        assert.equal(split.find((line) => line.accountId === 2)?.amount, 1603n);
        assert.equal(split.find((line) => line.accountId === 3)?.amount, -1781n);
        assert.equal(split.reduce((sum, line) => sum + line.amount, 0n), 0n);
    });

    it('distributes fixed paise and gives the remainder to the rest row', () => {
        const lines = [
            { accountId: 1, amount: 1000n },
            { accountId: 2, amount: 9000n },
            { accountId: 3, amount: -10000n },
        ];
        const split = applyAllocation(
            lines,
            { mode: 'AMOUNT', entries: [{ accountId: 1, amountPaise: '1000' }, { accountId: 2, rest: true }] },
            1781n
        );
        assert.equal(split.find((line) => line.accountId === 1)?.amount, 1000n);
        assert.equal(split.find((line) => line.accountId === 2)?.amount, 781n);
        assert.equal(split.find((line) => line.accountId === 3)?.amount, -1781n);
    });

    it('refuses a distribution that leaves accounts without a share', () => {
        const lines = [
            { accountId: 1, amount: 1000n },
            { accountId: 2, amount: 9000n },
            { accountId: 3, amount: -10000n },
        ];
        assert.throws(
            () => applyAllocation(lines, { mode: 'PERCENT', entries: [{ accountId: 1, percent: 100 }] }, 2000n),
            /every account a share/i
        );
    });
});

describe('recurring extras', () => {
    it('forecasts cash flow for the requested number of days', async () => {
        const response = await api<{ data: { date: string; balance: number }[] }>('/api/recurring/forecast?days=30', {
            token: user.token,
        });
        assert.equal(response.status, 200);
        assert.equal(response.body.data.length, 31);
        assert.equal(typeof response.body.data[0].balance, 'number');
    });

    it('suggests a recurring rule from repeated history', async () => {
        const fresh = await createUser('suggester');
        await chartOfAccounts(fresh);
        for (const offset of [90, 60, 30]) {
            const date = dayKey(new Date(Date.now() - offset * 86_400_000));
            const posted = await postTransactionViaApi(fresh, {
                description: 'Netflix Subscription',
                date,
                lines: [
                    { accountId: fresh.accounts.food, amount: '45000' },
                    { accountId: fresh.accounts.bank, amount: '-45000' },
                ],
            });
            assert.equal(posted.status, 200, JSON.stringify(posted.body));
        }
        const suggestions = await api<{ data: { rrule: string; description: string }[] }>('/api/recurring/suggestions', {
            token: fresh.token,
        });
        assert.equal(suggestions.status, 200);
        assert.ok(
            suggestions.body.data.some((suggestion) => suggestion.description === 'Netflix Subscription'),
            JSON.stringify(suggestions.body)
        );
    });

    it('builds a rule from an existing transaction', async () => {
        const posted = await postTransactionViaApi(user, {
            description: 'Gym membership',
            date: today,
            lines: [
                { accountId: user.accounts.food, amount: '200000' },
                { accountId: user.accounts.bank, amount: '-200000' },
            ],
        });
        const created = await api<{ data: { name: string; template: { lines: unknown[] } } }>(
            `/api/recurring/from-transaction/${posted.body.id}`,
            { method: 'POST', token: user.token, body: { name: 'Gym membership' } }
        );
        assert.equal(created.status, 201, JSON.stringify(created.body));
        assert.equal(created.body.data.template.lines.length, 2);
    });
});

describe('recurring interest with a distribution', () => {
    let owner: TestUser;
    let savings: number;
    let wallet: number;
    let interestIncome: number;

    const template = () => ({
        description: 'Daily interest',
        lines: [
            { accountId: savings, amountPaise: '1000' },
            { accountId: wallet, amountPaise: '9000' },
            { accountId: interestIncome, amountPaise: '-10000' },
        ],
    });

    const formula = () => ({
        kind: 'INTEREST_ON_BALANCE' as const,
        accountId: savings,
        annualRatePercent: 6.5,
        dayCountBasis: 365,
    });

    const allocation = () => ({
        mode: 'PERCENT' as const,
        entries: [
            { accountId: savings, percent: 10 },
            { accountId: wallet, rest: true },
        ],
    });

    const ruleBody = () => ({
        name: 'Daily interest split',
        template: template(),
        rrule: 'FREQ=DAILY;INTERVAL=1',
        startDate: today,
        mode: 'AUTO_POST',
        catchUp: 'ALL',
        amountMode: 'FORMULA',
        formula: formula(),
        allocation: allocation(),
    });

    before(async () => {
        owner = await createUser('interest');
        await chartOfAccounts(owner);
        savings = owner.accounts.bank;
        wallet = await createAccount(owner, 'ICICI Bank', 'ASSET', 'Bank');
        interestIncome = await createAccount(owner, 'Interest income', 'INCOME', 'Interest');
        await postTransactionViaApi(owner, {
            description: 'Opening deposit',
            date: daysAgo(30),
            lines: [
                { accountId: savings, amount: '10000000' },
                { accountId: owner.accounts.cash, amount: '-10000000' },
            ],
        });
    });

    it('estimates the split before saving', async () => {
        const estimate = await api<{
            data: { totalPaise: string; balancePaise: string; days: number; lines: { accountId: number; amountPaise: string; side: string }[] };
        }>('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: { ...ruleBody(), dueDate: today },
        });
        assert.equal(estimate.status, 200, JSON.stringify(estimate.body));
        assert.equal(estimate.body.data.balancePaise, '10000000');
        assert.equal(estimate.body.data.days, 1);
        assert.equal(estimate.body.data.totalPaise, '1781');
        const byAccount = new Map(estimate.body.data.lines.map((line) => [line.accountId, line]));
        assert.equal(byAccount.get(savings)?.amountPaise, '178');
        assert.equal(byAccount.get(wallet)?.amountPaise, '1603');
        assert.equal(byAccount.get(interestIncome)?.amountPaise, '1781');
        assert.equal(byAccount.get(interestIncome)?.side, 'CREDIT');
    });

    it('posts interest on the closing balance, 10% to one account and the rest to the other', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: owner.token,
            body: ruleBody(),
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const ruleId = created.body.data.id;

        const before = {
            savings: await accountBalance(owner, savings),
            wallet: await accountBalance(owner, wallet),
            income: await accountBalance(owner, interestIncome),
        };
        const run = await api<{ data: { posted: number } }>(`/api/recurring/${ruleId}/run-now`, {
            method: 'POST',
            token: owner.token,
        });
        assert.equal(run.status, 200, JSON.stringify(run.body));
        assert.equal(run.body.data.posted, 1);

        assert.equal((await accountBalance(owner, savings)) - before.savings, 178n);
        assert.equal((await accountBalance(owner, wallet)) - before.wallet, 1603n);
        assert.equal((await accountBalance(owner, interestIncome)) - before.income, -1781n);

        const posted = await prisma.transaction.findFirst({
            where: { userId: owner.id, source: 'RECURRING' },
            include: { splits: true },
            orderBy: { id: 'desc' },
        });
        assert.ok(posted, 'no recurring transaction was posted');
        assert.equal(posted.splits.reduce((sum, split) => sum + split.amount, 0n), 0n);
        const rule = await prisma.recurringRule.findUniqueOrThrow({ where: { id: ruleId } });
        assert.deepEqual(rule.allocation, allocation());
    });

    it('mirrors the entry when the balance is negative, taking the interest out of the accounts', async () => {
        const overdraft = await createAccount(owner, 'Overdraft', 'ASSET', 'Bank');
        await postTransactionViaApi(owner, {
            description: 'Spent on overdraft',
            date: daysAgo(20),
            lines: [
                { accountId: owner.accounts.cash, amount: '2000000' },
                { accountId: overdraft, amount: '-2000000' },
            ],
        });
        const estimate = await api<{
            data: { totalPaise: string; balancePaise: string; lines: { accountId: number; amountPaise: string; side: string }[] };
        }>('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: {
                ...ruleBody(),
                template: {
                    description: 'Overdraft interest',
                    lines: [
                        { accountId: overdraft, amountPaise: '1000' },
                        { accountId: interestIncome, amountPaise: '-1000' },
                    ],
                },
                formula: { ...formula(), accountId: overdraft },
                allocation: null,
                dueDate: today,
            },
        });
        assert.equal(estimate.status, 200, JSON.stringify(estimate.body));
        assert.equal(estimate.body.data.balancePaise, '-2000000');
        assert.equal(estimate.body.data.totalPaise, '-356');
        const byAccount = new Map(estimate.body.data.lines.map((line) => [line.accountId, line]));
        assert.equal(byAccount.get(overdraft)?.side, 'CREDIT');
        assert.equal(byAccount.get(overdraft)?.amountPaise, '356');
        assert.equal(byAccount.get(interestIncome)?.side, 'DEBIT');
    });

    it('rejects a distribution that does not add up', async () => {
        const badPercent = await api('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: {
                ...ruleBody(),
                allocation: { mode: 'PERCENT', entries: [{ accountId: savings, percent: 10 }, { accountId: wallet, percent: 80 }] },
            },
        });
        assert.equal(badPercent.status, 400);
        assert.match(String(badPercent.body.error), /100|rest/i);

        const notADebit = await api('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: {
                ...ruleBody(),
                allocation: { mode: 'PERCENT', entries: [{ accountId: savings, percent: 100 }, { accountId: interestIncome, rest: true }] },
            },
        });
        assert.equal(notADebit.status, 400);
        assert.match(String(notADebit.body.error), /credits|rest|share/i);
    });

    it('rejects a distribution on a fixed amount', async () => {
        const created = await api('/api/recurring', {
            method: 'POST',
            token: owner.token,
            body: { ...ruleBody(), amountMode: 'FIXED' },
        });
        assert.equal(created.status, 400);
        assert.match(String(created.body.error), /formula/i);
    });
});

describe('recurring custom formula', () => {
    let owner: TestUser;
    let savings: number;
    let interestIncome: number;

    const body = (formula: Record<string, unknown>) => ({
        name: 'Formula interest',
        template: {
            description: 'Daily interest',
            lines: [
                { accountId: savings, amountPaise: '100' },
                { accountId: interestIncome, amountPaise: '-100' },
            ],
        },
        rrule: 'FREQ=DAILY;INTERVAL=1',
        startDate: today,
        mode: 'AUTO_POST',
        catchUp: 'ALL',
        amountMode: 'FORMULA',
        formula,
    });

    before(async () => {
        owner = await createUser('formula');
        await chartOfAccounts(owner);
        savings = owner.accounts.bank;
        interestIncome = await createAccount(owner, 'Interest income', 'INCOME', 'Interest');
        await postTransactionViaApi(owner, {
            description: 'Opening deposit',
            date: daysAgo(10),
            lines: [
                { accountId: savings, amount: '10000000' },
                { accountId: owner.accounts.cash, amount: '-10000000' },
            ],
        });
    });

    it('estimates a two-account rule from a formula over the closing balance', async () => {
        const estimate = await api<{
            data: { totalPaise: string; balancePaise: string; lines: { accountId: number; amountPaise: string; side: string }[] };
        }>('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', accountId: savings, expression: 'balance * 6.5% / 365 * days' }),
        });
        assert.equal(estimate.status, 200, JSON.stringify(estimate.body));
        assert.equal(estimate.body.data.totalPaise, '1781');
        const byAccount = new Map(estimate.body.data.lines.map((line) => [line.accountId, line]));
        assert.equal(byAccount.get(savings)?.amountPaise, '1781');
        assert.equal(byAccount.get(savings)?.side, 'DEBIT');
        assert.equal(byAccount.get(interestIncome)?.amountPaise, '1781');
        assert.equal(byAccount.get(interestIncome)?.side, 'CREDIT');
    });

    it('rounds inside the formula and stays inside its floor and cap', async () => {
        const rounded = await api<{ data: { totalPaise: string } }>('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({
                kind: 'EXPRESSION',
                accountId: savings,
                expression: 'round(balance * 6.5% / 365 * days)',
            }),
        });
        assert.equal(rounded.status, 200, JSON.stringify(rounded.body));
        assert.equal(rounded.body.data.totalPaise, '1800');

        const floored = await api<{ data: { totalPaise: string } }>('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', accountId: savings, expression: 'balance * 6.5% / 365 * days', minPaise: '2000' }),
        });
        assert.equal(floored.status, 200, JSON.stringify(floored.body));
        assert.equal(floored.body.data.totalPaise, '2000');
    });

    it('posts the formula amount with the two legs summing to zero', async () => {
        const created = await api<{ data: { id: string } }>('/api/recurring', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', accountId: savings, expression: 'balance * 6.5% / 365 * days' }),
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const before = { savings: await accountBalance(owner, savings), income: await accountBalance(owner, interestIncome) };
        const run = await api<{ data: { posted: number } }>(`/api/recurring/${created.body.data.id}/run-now`, {
            method: 'POST',
            token: owner.token,
        });
        assert.equal(run.status, 200, JSON.stringify(run.body));
        assert.equal(run.body.data.posted, 1);
        assert.equal((await accountBalance(owner, savings)) - before.savings, 1781n);
        assert.equal((await accountBalance(owner, interestIncome)) - before.income, -1781n);
    });

    it('rejects a formula it cannot parse and one that reads a balance without an account', async () => {
        const broken = await api('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', accountId: savings, expression: 'balance * ' }),
        });
        assert.equal(broken.status, 400);

        const misspelt = await api('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', accountId: savings, expression: 'blance * 2' }),
        });
        assert.equal(misspelt.status, 400);
        assert.match(String(misspelt.body.error), /balance|days/i);

        const noAccount = await api('/api/recurring/estimate', {
            method: 'POST',
            token: owner.token,
            body: body({ kind: 'EXPRESSION', expression: 'balance * 2' }),
        });
        assert.equal(noAccount.status, 400);
        assert.match(String(noAccount.body.error), /account/i);
    });
});
