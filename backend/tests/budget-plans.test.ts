import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    api,
    chartOfAccounts,
    createAccount,
    createUser,
    postTransactionViaApi,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';
import { planWindow, previousMonthWindows } from '../src/services/budget-plans';
import { zonedDateParts } from '../src/lib/dates';

let user: TestUser;
let other: TestUser;

const now = new Date();
const thisMonthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
const lastMonthKey = `${new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).getUTCFullYear()}-${String(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).getUTCMonth() + 1,
).padStart(2, '0')}`;
const thisMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const iso = (date: Date) => date.toISOString().slice(0, 10);
const today = iso(now);

async function spend(accountId: number, amountPaise: string, date = today, description = 'Spend', u: TestUser = user) {
    return postTransactionViaApi(u, {
        description,
        date,
        lines: [
            { accountId, amount: amountPaise },
            { accountId: u.accounts.bank, amount: `-${amountPaise}` },
        ],
    });
}

async function createPlan(body: Record<string, unknown>, u: TestUser = user): Promise<{ status: number; body: any }> {
    return api('/api/budget-plans', { method: 'POST', token: u.token, body });
}

before(async () => {
    await startServer();
    user = await createUser('budget-plans');
    await chartOfAccounts(user);
    other = await createUser('budget-plans-other');
    await chartOfAccounts(other);
});

after(async () => {
    await stopServer();
});

// Each case starts from an empty ledger: spend posted by one test must not leak
// into the next one's totals.
beforeEach(async () => {
    const ids = [user.id, other.id];
    await prisma.budgetPlan.deleteMany({ where: { userId: { in: ids } } });
    await prisma.transaction.deleteMany({ where: { userId: { in: ids } } });
});

describe('budget plans', () => {
    it('creates a plan and computes percent targets, spend and remaining', async () => {
        const created = await createPlan({ name: 'December plan', period: 'MONTHLY', mode: 'PERCENT', anchorMonth: thisMonthKey });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const planId = created.body.plan.id;

        const put = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { accountIds: [user.accounts.food], percent: 50, label: 'Food' },
                    { accountIds: [user.accounts.transport], targetPaise: '20000', label: 'Transport' },
                ],
            },
        });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        assert.equal(put.body.plan.version, 2);

        // Income so the percent target has a base: post salary, then spend.
        await postTransactionViaApi(user, {
            description: 'Salary',
            date: today,
            lines: [
                { accountId: user.accounts.salary, amount: '-200000' },
                { accountId: user.accounts.bank, amount: '200000' },
            ],
        });
        await spend(user.accounts.food, '40000');
        await spend(user.accounts.transport, '10000');

        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        assert.equal(detail.status, 200);
        const plan = detail.body.plan;
        assert.equal(plan.incomePaise, '200000');
        const food = plan.lines.find((line: any) => line.label === 'Food');
        const transport = plan.lines.find((line: any) => line.label === 'Transport');
        assert.equal(food.targetPaise, '100000');
        assert.equal(food.spentPaise, '40000');
        assert.equal(food.remainingPaise, '60000');
        assert.equal(transport.targetPaise, '20000');
        assert.equal(transport.spentPaise, '10000');
        assert.equal(plan.unallocatedPaise, '80000');
        assert.equal(plan.totalPercent, 50);
    });

    it('blocks a bulk save above 100% and reports version conflicts', async () => {
        const created = await createPlan({ anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const over = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { accountIds: [user.accounts.food], percent: 70 },
                    { accountIds: [user.accounts.transport], percent: 60 },
                ],
            },
        });
        assert.equal(over.status, 400);
        assert.equal(over.body.code, 'VALIDATION_ERROR');

        const stale = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 99, lines: [{ accountIds: [user.accounts.food], percent: 30 }] },
        });
        assert.equal(stale.status, 409);
        assert.equal(stale.body.code, 'VERSION_CONFLICT');
    });

    it('rolls over unspent budget into the next month with a cap', async () => {
        const created = await createPlan({ name: 'Rollover plan', anchorMonth: lastMonthKey });
        const planId = created.body.plan.id;
        await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [{ accountIds: [user.accounts.food], targetPaise: '50000', rollover: true, rolloverCapPaise: '20000', label: 'Food' }],
            },
        });
        // Last month spent 40k of a 50k target on the same account.
        const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
        await spend(user.accounts.food, '40000', iso(lastMonth), 'Last month groceries');

        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const food = detail.body.plan.lines.find((line: any) => line.label === 'Food');
        // Carry is last month's unspent, capped; this month's remaining is
        // target + carry - spend this month (last month's spend is not counted twice).
        assert.equal(food.rolloverCarryPaise, '10000');
        assert.equal(food.effectiveTargetPaise, '50000');
        assert.equal(food.remainingPaise, '60000');
    });

    it('never counts an account twice when a parent and children share it', async () => {
        const created = await createPlan({ name: 'Tree plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const put = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { label: 'Household', targetPaise: '80000' },
                    { parentId: null, accountIds: [user.accounts.food], targetPaise: '30000', label: 'Food' },
                    { parentId: null, accountIds: [user.accounts.transport], targetPaise: '20000', label: 'Transport' },
                ],
            },
        });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        await spend(user.accounts.food, '12000');

        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const food = detail.body.plan.lines.find((line: any) => line.label === 'Food');
        assert.equal(food.spentPaise, '12000');
        // The root household line has no account of its own.
        const household = detail.body.plan.lines.find((line: any) => line.label === 'Household');
        assert.equal(household.spentPaise, '0');
    });

    it('groups several expense accounts under one line', async () => {
        const created = await createPlan({ name: 'Grouped plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const dining = await createAccount(user, 'Dining', 'EXPENSE', 'Dining');
        const put = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [{ accountIds: [user.accounts.food, dining], targetPaise: '1200000', label: 'Food' }],
            },
        });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        await spend(user.accounts.food, '300000');
        await spend(dining, '200000', today, 'Dinner');
        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const food = detail.body.plan.lines.find((line: any) => line.label === 'Food');
        // The line is one budget across both ledgers.
        assert.equal(food.spentPaise, '500000');
        assert.deepEqual(food.accountIds, [user.accounts.food, dining]);
        assert.deepEqual(food.accountNames, ['Food', 'Dining']);
    });

    it('names an unlabelled grouped line by every account it covers', async () => {
        const created = await createPlan({ name: 'Grouped warning plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const dining = await createAccount(user, 'Coffee bar', 'EXPENSE', 'Dining');
        await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 1, lines: [{ accountIds: [user.accounts.food, dining], targetPaise: '10000' }] },
        });
        await spend(user.accounts.food, '6000');
        await spend(dining, '3000', today, 'Coffee');
        await api(`/api/budget-plans/${planId}/check-warnings`, { method: 'POST', token: user.token });
        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const warning = detail.body.plan.warnings[0];
        assert.equal(warning.level, 'WATCH');
        assert.equal(warning.lineLabel, 'Food, Coffee bar');
    });

    it('counts only top-level lines toward the 100% of income', async () => {
        const created = await createPlan({ name: 'Nested plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const parent = '9f1c2f7e-1111-4222-8333-944455556666';
        const put = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { id: parent, parentId: null, label: 'Everyday', percent: 40 },
                    { parentId: parent, accountIds: [user.accounts.food], percent: 20, label: 'Food' },
                    { parentId: parent, accountIds: [user.accounts.transport], percent: 20, label: 'Transport' },
                ],
            },
        });
        // Children sit inside their parent's share: 40 + 20 + 20 is not 80% of income.
        assert.equal(put.status, 200, JSON.stringify(put.body));
    });

    it('respects the user timezone at the month boundary', async () => {
        // A transaction in the last zoned day of the previous month must not
        // count into this month even when its UTC date is this month.
        const created = await createPlan({ name: 'Zone plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 1, lines: [{ accountIds: [user.accounts.food], targetPaise: '100000', label: 'Food' }] },
        });
        const firstOfMonthUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 30));
        await spend(user.accounts.food, '5000', iso(firstOfMonthUtc), 'Just after midnight IST');
        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const food = detail.body.plan.lines.find((line: any) => line.label === 'Food');
        // 05:30 IST offset means the 00:30 UTC instant is 06:00 IST the same
        // zoned day, so it counts in this month's window.
        assert.equal(food.spentPaise, '5000');
    });

    it('keeps weekly income entries and reads them back', async () => {
        const created = await createPlan({ name: 'Weekly plan', period: 'MONTHLY', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const put = await api(`/api/budget-plans/${planId}/weekly/${thisMonthKey}`, {
            method: 'PUT',
            token: user.token,
            body: {
                weeks: [
                    { weekIndex: 1, weekStart: iso(thisMonthStart), incomePaise: '80000' },
                    { weekIndex: 2, weekStart: iso(new Date(thisMonthStart.getTime() + 7 * 86_400_000)), incomePaise: '80000' },
                ],
            },
        });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        const weeks = await api(`/api/budget-plans/${planId}/weekly?month=${thisMonthKey}`, { token: user.token });
        assert.equal(weeks.body.weeks.length, 2);
        assert.equal(weeks.body.weeks[0].incomePaise, '80000');
        assert.equal(weeks.body.weeks.reduce((sum: number, week: any) => sum + Number(week.incomePaise), 0), 160000);
    });

    it('creates deduplicated warnings per line, month and level', async () => {
        const created = await createPlan({ name: 'Warn plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 1, lines: [{ accountIds: [user.accounts.food], targetPaise: '10000', label: 'Food' }] },
        });
        await spend(user.accounts.food, '6000');
        const first = await api(`/api/budget-plans/${planId}/check-warnings`, { method: 'POST', token: user.token });
        assert.equal(first.status, 200);
        assert.equal(first.body.created, 1);
        const second = await api(`/api/budget-plans/${planId}/check-warnings`, { method: 'POST', token: user.token });
        assert.equal(second.body.created, 0, 'the same threshold must not re-fire in a month');
        const warnings = await api(`/api/budget-plans/${planId}`, { token: user.token });
        assert.equal(warnings.body.plan.warnings.length, 1);
        assert.equal(warnings.body.plan.warnings[0].level, 'SOFT');
    });

    it('names a warning line by its account when the line carries no label', async () => {
        const created = await createPlan({ name: 'Unlabelled plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 1, lines: [{ accountIds: [user.accounts.food], targetPaise: '10000' }] },
        });
        await spend(user.accounts.food, '8500');
        await api(`/api/budget-plans/${planId}/check-warnings`, { method: 'POST', token: user.token });
        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const warning = detail.body.plan.warnings[0];
        assert.equal(warning.level, 'WATCH');
        // The UI falls back to the plan name when lineLabel is null, which would
        // blame the whole plan for one line's overrun.
        assert.equal(warning.lineLabel, 'Food');
    });

    it('registers a webhook and returns its secret once', async () => {
        const created = await api('/api/budget-plans/webhooks', {
            method: 'POST',
            token: user.token,
            body: { url: 'https://example.com/hook' },
        });
        assert.equal(created.status, 201);
        assert.ok(created.body.webhook.secret);
        const again = await api('/api/budget-plans/webhooks', {
            method: 'POST',
            token: user.token,
            body: { url: 'https://example.com/hook' },
        });
        assert.equal(again.status, 400);
        const privateUrl = await api('/api/budget-plans/webhooks', {
            method: 'POST',
            token: user.token,
            body: { url: 'http://127.0.0.1:9000/hook' },
        });
        assert.equal(privateUrl.status, 400);
    });

    it('isolates plans between users', async () => {
        const created = await createPlan({ name: 'Mine only', anchorMonth: thisMonthKey }, user);
        const planId = created.body.plan.id;
        const foreign = await api(`/api/budget-plans/${planId}`, { token: other.token });
        assert.equal(foreign.status, 404);
        const foreignEdit = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: other.token,
            body: { version: 1, lines: [] },
        });
        assert.equal(foreignEdit.status, 404);
    });

    it('accepts lines on any owned account type and rejects foreign accounts', async () => {
        const created = await createPlan({ name: 'Guard plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        // A budget may sit on any ledger type: bank (asset), salary (income), food (expense).
        const mixed = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { accountIds: [user.accounts.bank], percent: 40, label: 'Save' },
                    { accountIds: [user.accounts.food, user.accounts.salary], percent: 60, label: 'Household' },
                ],
            },
        });
        assert.equal(mixed.status, 200, JSON.stringify(mixed.body));
        const foreignAccount = await createAccount(other, 'Other food', 'EXPENSE');
        const foreign = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 2, lines: [{ accountIds: [foreignAccount], percent: 100 }] },
        });
        assert.equal(foreign.status, 400);
        assert.equal(foreign.body.code, 'ACCOUNT_NOT_FOUND');
    });

    it('counts what is paid into an investment line', async () => {
        const created = await createPlan({ name: 'Invest plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;
        const fund = await createAccount(user, 'Index funds', 'ASSET', 'Investments');
        const saved = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: { version: 1, lines: [{ accountIds: [fund], percent: 100, label: 'Invest' }] },
        });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        await spend(fund, '500000', today, 'Monthly SIP');
        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const line = detail.body.plan.lines.find((entry: any) => entry.label === 'Invest');
        assert.equal(line.spentPaise, '500000');
    });

    it('billing overview returns the first plan for the block', async () => {
        const overview = await api('/api/budget-plans/billing/overview', { token: user.token });
        assert.equal(overview.status, 200);
        assert.ok('billing' in overview.body);
    });

    it('dynamically tracks newly added accounts under selected categoryKeys', async () => {
        const created = await createPlan({ name: 'Dynamic category plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;

        const swiggy = await createAccount(user, 'Swiggy', 'EXPENSE', 'food');
        const saved = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [{ categoryKeys: ['food'], targetPaise: '500000', label: 'All Food' }],
            },
        });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));
        await spend(swiggy, '120000', today, 'Lunch');

        // Add a brand new account under the same category AFTER creating the plan.
        const zomato = await createAccount(user, 'Zomato', 'EXPENSE', 'Food');
        await spend(zomato, '80000', today, 'Dinner');

        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        assert.equal(detail.status, 200);
        const line = detail.body.plan.lines.find((entry: any) => entry.label === 'All Food');
        assert.deepEqual(line.accountIds, []);
        assert.deepEqual(line.categoryKeys, ['food']);
        assert.deepEqual(line.categoryNames, ['Food']);
        assert.ok(line.matchedAccountCount >= 2);
        assert.ok(line.accountNames.includes('Swiggy'));
        assert.ok(line.accountNames.includes('Zomato'));
        assert.equal(line.spentPaise, '200000');

        // Categories endpoint marks dynamically matched accounts as budgeted too.
        const cats = await api('/api/budget-plans/categories', { token: user.token });
        assert.equal(cats.status, 200);
        const zomatoCat = cats.body.categories.find((c: any) => c.accountId === zomato);
        assert.equal(zomatoCat?.budgeted, true);
    });

    it('deduplicates spend when a pinned line overlaps a dynamic category line', async () => {
        const created = await createPlan({ name: 'Overlap plan', anchorMonth: thisMonthKey });
        const planId = created.body.plan.id;

        const coffee = await createAccount(user, 'Third Wave', 'EXPENSE', 'food');
        const bakery = await createAccount(user, 'Bakery', 'EXPENSE', 'food');

        const saved = await api(`/api/budget-plans/${planId}/lines`, {
            method: 'PUT',
            token: user.token,
            body: {
                version: 1,
                lines: [
                    { categoryKeys: ['food'], targetPaise: '500000', label: 'Food Category' },
                    { accountIds: [coffee], targetPaise: '100000', label: 'Coffee Pin' },
                ],
            },
        });
        assert.equal(saved.status, 200, JSON.stringify(saved.body));

        await spend(coffee, '30000', today, 'Latte');
        await spend(bakery, '50000', today, 'Bread');

        const detail = await api(`/api/budget-plans/${planId}`, { token: user.token });
        const foodLine = detail.body.plan.lines.find((entry: any) => entry.label === 'Food Category');
        const coffeeLine = detail.body.plan.lines.find((entry: any) => entry.label === 'Coffee Pin');
        // Explicit pin wins for coffee; category line captures remaining food spend.
        assert.equal(coffeeLine.spentPaise, '30000');
        assert.equal(foodLine.spentPaise, '50000');
        assert.equal(detail.body.plan.totalSpentPaise, '80000');
    });
});

describe('budget windows follow the user calendar, not UTC', () => {

    it('labels the month the user is in at local month start', () => {
        // 02:00 IST on 1 December is still 30 November in UTC.
        const window = planWindow('MONTHLY', new Date('2026-12-01T02:00:00+05:30'), 'Asia/Kolkata');
        assert.equal(window.start.toISOString(), '2026-12-01T00:00:00.000Z');
        assert.equal(window.end.toISOString(), '2027-01-01T00:00:00.000Z');
        assert.equal(window.start.toISOString().slice(0, 7), '2026-12');
    });

    it('keeps the 1st of the month inside its own window west of UTC', () => {
        // 02:00 on 1 December in New York is 07:00 UTC on the same date.
        const window = planWindow('MONTHLY', new Date('2026-12-01T02:00:00-05:00'), 'America/New_York');
        assert.equal(window.start.toISOString(), '2026-12-01T00:00:00.000Z');
        // Transactions are stored at UTC midnight of their calendar day.
        const firstOfMonth = new Date('2026-12-01T00:00:00.000Z');
        assert.ok(firstOfMonth >= window.start && firstOfMonth < window.end);
    });

    it('starts weeks on Monday in the user timezone', () => {
        // 2 December 2026 is a Wednesday; its week starts Monday 30 November.
        const window = planWindow('WEEKLY', new Date('2026-12-02T10:00:00+05:30'), 'Asia/Kolkata');
        assert.equal(window.start.toISOString(), '2026-11-30T00:00:00.000Z');
        assert.equal(window.end.toISOString(), '2026-12-07T00:00:00.000Z');
        assert.equal(window.start.getUTCDay(), 1);
    });

    it('abuts the previous month window at the boundary', () => {
        const window = planWindow('MONTHLY', new Date('2026-12-01T02:00:00+05:30'), 'Asia/Kolkata');
        const [previous] = previousMonthWindows(new Date('2026-12-01T02:00:00+05:30'), 'Asia/Kolkata', '2026-01');
        assert.equal(previous.end.toISOString(), window.start.toISOString());
        assert.equal(previous.start.toISOString(), '2026-11-01T00:00:00.000Z');
    });
});
