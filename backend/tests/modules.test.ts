import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    accountBalance,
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

/**
 * Coverage for the modules that shipped without tests: tags, the four
 * statements, tax, investment analytics, loans and insights.
 */

let user: TestUser;

const today = new Date().toISOString().slice(0, 10);
const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString().slice(0, 10);

before(async () => {
    await startServer();
    user = await createUser('modules');
    await chartOfAccounts(user);

    await postTransactionViaApi(user, {
        description: 'Groceries',
        date: today,
        tags: ['groceries', 'weekly'],
        lines: [
            { accountId: user.accounts.food, amount: '250000' },
            { accountId: user.accounts.bank, amount: '-250000' },
        ],
    });
    await postTransactionViaApi(user, {
        description: 'Salary',
        date: today,
        tags: ['income'],
        lines: [
            { accountId: user.accounts.bank, amount: '9000000' },
            { accountId: user.accounts.salary, amount: '-9000000' },
        ],
    });
});

after(async () => {
    await stopServer();
});

describe('transaction tags', () => {
    it('stores tags sent with a transaction', async () => {
        const list = await api('/api/transactions', { token: user.token });
        const groceries = list.body.data.find((row: any) => row.description === 'Groceries');
        assert.deepEqual(groceries.tags, ['groceries', 'weekly']);
    });

    it('normalises case and spacing', async () => {
        const created = await postTransactionViaApi(user, {
            description: 'Normalise me',
            date: today,
            tags: ['  Travel  ', 'Travel', 'Big  Trip'],
            lines: [
                { accountId: user.accounts.food, amount: '1000' },
                { accountId: user.accounts.bank, amount: '-1000' },
            ],
        });
        assert.equal(created.status, 200);
        assert.deepEqual(created.body.tags, ['travel', 'big-trip']);
    });

    it('lists distinct tags with counts and filters by one', async () => {
        const tags = await api('/api/transactions/tags', { token: user.token });
        const groceries = tags.body.data.find((tag: any) => tag.name === 'groceries');
        assert.equal(groceries.count, 1);

        const filtered = await api('/api/transactions?tag=income', { token: user.token });
        assert.equal(filtered.body.data.length, 1);
        assert.equal(filtered.body.data[0].description, 'Salary');
    });
});

describe('posting days', () => {
    const window = (from: string, to: string) => `/api/transactions/dates?from=${from}&to=${to}`;
    const tomorrow = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1))
        .toISOString()
        .slice(0, 10);

    it('groups the user postings by day inside the window', async () => {
        const res = await api(window(monthStart, tomorrow), { token: user.token });
        assert.equal(res.status, 200);
        const row = res.body.data.find((entry: any) => entry.date === today);
        assert.ok(row, 'today should be listed once it carries postings');
        assert.ok(row.count >= 2, 'both seeded postings land on the same day');
        for (const entry of res.body.data) {
            assert.ok(entry.date >= monthStart && entry.date < tomorrow, `${entry.date} is inside the window`);
        }
    });

    it('leaves other users out of the answer', async () => {
        const stranger = await createUser('days-other');
        await chartOfAccounts(stranger);
        const past = '2024-02-15';
        const posted = await postTransactionViaApi(stranger, {
            description: 'Not mine',
            date: past,
            lines: [
                { accountId: stranger.accounts.food, amount: '1000' },
                { accountId: stranger.accounts.bank, amount: '-1000' },
            ],
        });
        assert.equal(posted.status, 200);

        const mine = await api(window('2024-02-01', '2024-03-01'), { token: user.token });
        assert.equal(mine.status, 200);
        assert.deepEqual(mine.body.data, [], 'another user postings must not leak');

        const theirs = await api(window('2024-02-01', '2024-03-01'), { token: stranger.token });
        assert.equal(theirs.body.data.length, 1);
        assert.equal(theirs.body.data[0].date, past);
        assert.equal(theirs.body.data[0].count, 1);
    });

    it('rejects an empty or oversized window', async () => {
        const empty = await api(window('2026-01-10', '2026-01-10'), { token: user.token });
        assert.equal(empty.status, 400);
        assert.equal(empty.body.code, 'INVALID_RANGE');

        const oversized = await api(window('2025-01-01', '2026-06-01'), { token: user.token });
        assert.equal(oversized.status, 400);
        assert.equal(oversized.body.code, 'INVALID_RANGE');

        const anonymous = await api(window(monthStart, tomorrow));
        assert.equal(anonymous.status, 401);
    });
});

describe('categories', () => {
    it('lists the default categories for every type, not just used ones', async () => {
        const res = await api('/api/categories', { token: user.token });
        assert.equal(res.status, 200);
        const names = (type: string) => res.body.filter((c: any) => c.type === type).map((c: any) => c.name);
        for (const [type, expected] of Object.entries({
            ASSET: 'Savings',
            LIABILITY: 'Credit Card',
            INCOME: 'Salary',
            EXPENSE: 'Groceries',
            EQUITY: 'Capital',
        })) {
            assert.ok(names(type).includes(expected), `${type} should include the default "${expected}"`);
        }
    });

    it('renames a category and the accounts that use it', async () => {
        const categories = await api('/api/categories', { token: user.token });
        const groceries = categories.body.find((c: any) => c.type === 'EXPENSE' && c.name === 'Groceries');
        assert.ok(groceries, 'default Groceries category should exist');

        const accountId = await createAccount(user, 'Big Basket', 'EXPENSE', 'Groceries');
        const renamed = await api(`/api/categories/${groceries.id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: 'Food & Groceries' },
        });
        assert.equal(renamed.status, 200);
        assert.equal(renamed.body.name, 'Food & Groceries');

        const accounts = await api('/api/accounts', { token: user.token });
        const account = accounts.body.find((a: any) => a.id === accountId);
        assert.equal(account.subType, 'food-groceries', 'accounts follow the rename to its new key');
    });

    it('does not resurrect a renamed or deleted default on later reads', async () => {
        const before = await api('/api/categories', { token: user.token });
        assert.ok(!before.body.some((c: any) => c.type === 'EXPENSE' && c.name === 'Groceries'), 'renamed default should stay renamed');
        const groceries = before.body.find((c: any) => c.type === 'EXPENSE' && c.name === 'Food & Groceries');
        assert.ok(groceries, 'the renamed category should still be listed');
    });

    it('rejects a rename that collides with an existing category', async () => {
        const categories = await api('/api/categories', { token: user.token });
        const rent = categories.body.find((c: any) => c.type === 'EXPENSE' && c.name === 'Food & Groceries');
        const food = categories.body.find((c: any) => c.type === 'EXPENSE' && c.name === 'Food');
        const res = await api(`/api/categories/${rent.id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: food.name },
        });
        assert.equal(res.status, 409);
    });

    it('keeps one mutual fund category however the investment was added', async () => {
        const fromInvestments = await api('/api/accounts', {
            method: 'POST',
            token: user.token,
            body: { name: 'Nippon Growth', type: 'ASSET', subType: 'mutual-fund', units: 10, purchasePrice: 100 },
        });
        assert.equal(fromInvestments.status, 200, JSON.stringify(fromInvestments.body));
        const fromChart = await api('/api/accounts', {
            method: 'POST',
            token: user.token,
            body: { name: 'HDFC Flexi Cap', type: 'ASSET', subType: 'Mutual Fund', units: 5, purchasePrice: 200 },
        });
        assert.equal(fromChart.status, 200, JSON.stringify(fromChart.body));

        const categories = await api('/api/categories', { token: user.token });
        const funds = categories.body.filter((c: any) => c.type === 'ASSET' && c.key === 'mutual-fund');
        assert.equal(funds.length, 1, 'a second spelling must not create a second mutual fund category');
        assert.equal(funds[0].name, 'Mutual Fund');
        assert.equal(funds[0].isSystem, true, 'investments read this key, so it is locked');
        assert.equal(fromInvestments.body.subType, 'mutual-fund');
        assert.equal(fromChart.body.subType, 'mutual-fund', 'both spellings store the canonical key');
    });

    it('posts every opening balance to one equity account, whatever it is called', async () => {
        const first = await api('/api/accounts', {
            method: 'POST',
            token: user.token,
            body: { name: 'ICICI Savings', type: 'ASSET', subType: 'Bank', openingBalance: '5000' },
        });
        assert.equal(first.status, 200, JSON.stringify(first.body));

        const created = await prisma.account.findMany({ where: { userId: user.id, type: 'EQUITY' } });
        assert.equal(created.length, 1, 'one equity account holds the opening balance');
        const [equity] = created;
        assert.equal(equity.name, 'Opening Balance Equity');
        assert.equal(equity.subType, 'opening-balance', 'the posting target carries the canonical key');

        // An account an older build named "Opening Balances" (or one renamed by hand,
        // which drops the key) must still be found instead of a second one appearing.
        await prisma.account.update({ where: { id: equity.id }, data: { name: 'Opening Balances', subType: null } });
        const second = await api('/api/accounts', {
            method: 'POST',
            token: user.token,
            body: { name: 'Cash Tin', type: 'ASSET', subType: 'Cash', openingBalance: '1500' },
        });
        assert.equal(second.status, 200, JSON.stringify(second.body));

        const after = await prisma.account.findMany({ where: { userId: user.id, type: 'EQUITY' } });
        assert.equal(after.length, 1, 'renaming the equity account must not create another one');
        assert.equal(after[0].id, equity.id, 'both openings post to the row that already holds them');
        assert.equal(after[0].subType, 'opening-balance', 'the key is repaired on that row');
        assert.equal(await accountBalance(user, equity.id), -650000n, 'the equity side carries both openings');
    });

    it('locks the opening balance category features post to', async () => {
        const categories = await api('/api/categories', { token: user.token });
        const opening = categories.body.find((c: any) => c.type === 'EQUITY' && c.key === 'opening-balance');
        assert.ok(opening, 'the catalog seeds the opening balance category');
        assert.equal(opening.isSystem, true);

        const renamed = await api(`/api/categories/${opening.id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: 'Start of books' },
        });
        assert.equal(renamed.status, 409);
        assert.equal(renamed.body.code, 'CATEGORY_LOCKED');

        const deleted = await api(`/api/categories/${opening.id}`, { method: 'DELETE', token: user.token });
        assert.equal(deleted.status, 409);
        assert.equal(deleted.body.code, 'CATEGORY_LOCKED');
    });

    it('refuses to rename or delete a category a feature reads', async () => {
        const categories = await api('/api/categories', { token: user.token });
        const fund = categories.body.find((c: any) => c.type === 'ASSET' && c.key === 'mutual-fund');
        const renamed = await api(`/api/categories/${fund.id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: 'Funds' },
        });
        assert.equal(renamed.status, 409);
        assert.equal(renamed.body.code, 'CATEGORY_LOCKED');

        const deleted = await api(`/api/categories/${fund.id}`, { method: 'DELETE', token: user.token });
        assert.equal(deleted.status, 409);

        const stillThere = await api('/api/categories', { token: user.token });
        assert.equal(stillThere.body.filter((c: any) => c.type === 'ASSET' && c.key === 'mutual-fund').length, 1);
    });
});

describe('reports', () => {
    it('builds a profit and loss from the ledger', async () => {
        const pnl = await api(`/api/reports/pnl?from=${monthStart}&to=${today}`, { token: user.token });
        assert.equal(pnl.status, 200);
        assert.ok(Number(pnl.body.totalIncome) > 0, 'income should show the posted salary');
        const net = Number(pnl.body.netProfit);
        const income = Number(pnl.body.totalIncome);
        const expenses = Number(pnl.body.totalExpenses);
        assert.equal(Math.round((income - expenses) * 100), Math.round(net * 100));
    });

    it('balances the balance sheet', async () => {
        const sheet = await api(`/api/reports/balance-sheet?asOf=${today}`, { token: user.token });
        assert.equal(sheet.status, 200);
        assert.equal(sheet.body.balanced, true);
        assert.equal(
            Math.round(Number(sheet.body.totalAssets) * 100),
            Math.round(Number(sheet.body.totalLiabilitiesAndEquity) * 100)
        );
    });

    it('returns a trial balance that nets to zero', async () => {
        const trial = await api(`/api/reports/trial-balance?asOf=${today}`, { token: user.token });
        assert.equal(trial.status, 200);
        assert.equal(trial.body.balanced, true);
        const debit = trial.body.rows.reduce((sum: number, row: any) => sum + Number(row.debit), 0);
        const credit = trial.body.rows.reduce((sum: number, row: any) => sum + Number(row.credit), 0);
        assert.equal(Math.round(debit * 100), Math.round(credit * 100));
        assert.equal(Math.round(debit * 100), Math.round(Number(trial.body.totalDebit) * 100));
    });

    it('leaves unapproved drafts out of the statements', async () => {
        const before = await api(`/api/reports/pnl?from=${monthStart}&to=${today}`, { token: user.token });
        const draft = await postTransactionViaApi(user, {
            description: 'Draft dinner',
            date: today,
            status: 'DRAFT',
            lines: [
                { accountId: user.accounts.food, amount: '80000' },
                { accountId: user.accounts.bank, amount: '-80000' },
            ],
        });
        assert.equal(draft.status, 200, JSON.stringify(draft.body));

        const after = await api(`/api/reports/pnl?from=${monthStart}&to=${today}`, { token: user.token });
        assert.equal(Number(after.body.totalExpenses), Number(before.body.totalExpenses), 'a draft is not an expense yet');
        assert.equal(Number(after.body.netProfit), Number(before.body.netProfit));
    });
});

describe('tax and insights', () => {
    it('summarises tax against the stored profile', async () => {
        const summary = await api('/api/tax/summary', { token: user.token });
        assert.equal(summary.status, 200);
        assert.equal(typeof summary.body, 'object');
        assert.ok('profile' in summary.body || 'advanceTax' in summary.body || 'deductions' in summary.body);
    });

    it('searches transactions and returns insight cards', async () => {
        const search = await api('/api/search?q=grocer', { token: user.token });
        assert.equal(search.status, 200);
        assert.ok(Array.isArray(search.body.transactions));

        const cards = await api('/api/insights', { token: user.token });
        assert.equal(cards.status, 200);
        assert.ok(Array.isArray(cards.body.insights));
    });

    it('formats insight money for reading, not as a raw number', async () => {
        const cards = await api('/api/insights', { token: user.token });
        const withMoney = cards.body.insights.filter((card: any) => /₹/.test(card.detail));
        assert.ok(withMoney.length > 0, 'at least one card quotes an amount');
        for (const card of withMoney) {
            assert.ok(!/₹\d+\.\d{2}/.test(card.detail), `raw decimal left in: ${card.detail}`);
        }
    });
});

describe('investments and loans', () => {
    it('computes holdings and gains for a priced account', async () => {
        const analytics = await api('/api/investments/analytics', { token: user.token });
        assert.equal(analytics.status, 200);
        assert.ok(Array.isArray(analytics.body.holdings));
        const fund = await createAccount(user, 'Index fund', 'ASSET', 'INVESTMENT');
        const priced = await api(`/api/accounts/${fund}`, {
            method: 'PUT',
            token: user.token,
            body: { units: 10, lastMarketPrice: 150, symbol: 'NIFTYBEES' },
        });
        assert.equal(priced.status, 200);
        const after = await api('/api/investments/analytics', { token: user.token });
        const holding = after.body.holdings.find((row: any) => row.accountId === fund);
        assert.ok(holding, 'a priced fund shows up as a holding');
        assert.equal(holding.units, 10);
        assert.equal(holding.marketValue, '1500.00');
    });

    it('lists loans and amortises a schedule', async () => {
        const loan = await createAccount(user, 'Car loan', 'LIABILITY', 'LOAN');
        const updated = await api(`/api/loans/${loan}`, {
            method: 'PATCH',
            token: user.token,
            body: { interestRate: 9.5, tenureMonths: 60, loanPrincipalRupees: '500000.00' },
        });
        assert.equal(updated.status, 200);

        const schedule = await api(`/api/loans/${loan}/schedule`, { token: user.token });
        assert.equal(schedule.status, 200);
        assert.ok(schedule.body.schedule.length > 0, 'a schedule is produced');
        assert.ok(Number(schedule.body.totalInterest) > 0, 'a priced loan accrues interest');
        const first = schedule.body.schedule[0];
        assert.ok(first && 'principal' in first && 'interest' in first);
    });
});

describe('balance sheet signs', () => {
    it('shows equity credit-positive when the ledger carries it as a debit', async () => {
        const opener = await createUser('signs');
        await chartOfAccounts(opener);
        const equity = await createAccount(opener, 'Opening Balance', 'EQUITY', 'Equity');

        const posted = await postTransactionViaApi(opener, {
            description: 'Opening balances',
            date: today,
            lines: [
                { accountId: equity, amount: '500000' },
                { accountId: opener.accounts.bank, amount: '-500000' },
            ],
        });
        assert.equal(posted.status, 200);

        const sheet = await api(`/api/reports/balance-sheet?asOf=${today}`, { token: opener.token });
        assert.equal(sheet.status, 200);
        assert.equal(sheet.body.balanced, true, 'assets must equal liabilities plus equity');

        const line = sheet.body.equity.find((row: any) => row.accountId === equity);
        assert.equal(Number(line.amount), -5000, 'equity is presented credit-positive');
        assert.equal(Number(sheet.body.totalEquity), -5000);
        assert.equal(
            Math.round(Number(sheet.body.totalAssets) * 100),
            Math.round(Number(sheet.body.totalLiabilitiesAndEquity) * 100),
        );
    });
});

describe('report spreadsheet export', () => {
    it('answers an empty export with a 400 instead of dropping the server', async () => {
        const empty = await api('/api/reports/export-xlsx', {
            method: 'POST',
            token: user.token,
            body: { title: 'Profit and loss', sections: [] },
        });
        assert.equal(empty.status, 400, 'an async route must answer, not reject');
        assert.equal(empty.body.code, 'EMPTY');

        const health = await api('/api/health/live');
        assert.equal(health.status, 200, 'the API process must still serve requests afterwards');
    });

    it('returns a real xlsx for sections with rows', async () => {
        const exported = await api('/api/reports/export-xlsx', {
            method: 'POST',
            token: user.token,
            body: {
                title: 'Profit and loss',
                subtitle: 'This month',
                sections: [{ label: 'Income', rows: [{ label: 'Salary', amount: 1000 }], totalLabel: 'Total income', total: 1000 }],
            },
        });
        assert.equal(exported.status, 200);
        assert.match(String(exported.body), /PK/);
    });

    it('accepts a plain grid of rows, which is what the web client sends', async () => {
        const exported = await api('/api/reports/export-xlsx', {
            method: 'POST',
            token: user.token,
            body: { title: 'Profit and loss', rows: [['Account', 'Amount (INR)'], ['Salary', 1000]] },
        });
        assert.equal(exported.status, 200, 'the Excel button posts rows, not sections');
        assert.match(String(exported.body), /PK/);

        const csv = await api('/api/reports/export-csv', {
            method: 'POST',
            token: user.token,
            body: { rows: [['Account', 'Amount (INR)'], ['Salary', 1000]] },
        });
        assert.equal(csv.status, 200);
        assert.match(String(csv.body), /Salary/);
    });
});

describe('loan due dates', () => {
    it('clamps a 31st due day to the end of a short month', async () => {
        const { nextDueDate } = await import('../src/services/loans');
        assert.deepEqual(nextDueDate(31, new Date('2027-02-10T12:00:00Z')), { due: '2027-02-28', days: 18 });
    });

    it('keeps "due today" on today for the whole day', async () => {
        const { nextDueDate } = await import('../src/services/loans');
        assert.deepEqual(nextDueDate(5, new Date('2026-12-05T20:00:00Z')), { due: '2026-12-05', days: 0 });
    });
});

describe('transaction date contract', () => {
    it('sends a calendar day, not a midnight instant', async () => {
        const created = await postTransactionViaApi(user, {
            description: 'Calendar day check',
            date: '2026-03-01',
            lines: [
                { accountId: user.accounts.food, amount: '1500' },
                { accountId: user.accounts.bank, amount: '-1500' },
            ],
        });
        assert.equal(created.status, 200, JSON.stringify(created.body));
        assert.equal(created.body.date, '2026-03-01');

        const list = await api('/api/transactions?limit=20', { token: user.token });
        const row = list.body.data.find((entry: any) => entry.description === 'Calendar day check');
        assert.equal(row.date, '2026-03-01');
    });
});

describe('balance history', () => {
    it('files each split under the user\'s calendar day, not the UTC day', async () => {
        const savings = await createAccount(user, 'Late-night savings', 'ASSET', 'Bank');
        // 01:30 IST on 2 March; still 1 March in UTC.
        await prisma.transaction.create({
            data: {
                userId: user.id,
                description: 'Late transfer',
                date: new Date('2026-03-01T20:00:00Z'),
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: savings, amount: 50000n },
                        { accountId: user.accounts.salary, amount: -50000n },
                    ],
                },
            },
        });

        const history = await api(`/api/analytics/balance-history/${savings}?period=day`, { token: user.token });
        assert.equal(history.status, 200, JSON.stringify(history.body));
        assert.deepEqual(history.body.map((point: any) => point.date), ['2026-03-02']);
    });
});

describe('net worth history', () => {
    it('returns one point per calendar day even when rows share a day', async () => {
        const day = new Date(Date.UTC(2026, 4, 4, 12, 0, 0));
        // One row from before the day marker was floored to midnight, one after.
        await prisma.netWorthSnapshot.createMany({
            data: [
                { userId: user.id, date: new Date(day.getTime() + 638), netWorth: 1000, assets: 1500, liabilities: 500 },
                { userId: user.id, date: new Date(day.getTime() + 901), netWorth: 1200, assets: 1700, liabilities: 500 },
            ],
        });

        const history = await api('/api/analytics/net-worth-history', { token: user.token });
        assert.equal(history.status, 200, JSON.stringify(history.body));
        const points = history.body.filter((point: any) => point.date === '2026-05-04');
        assert.equal(points.length, 1, `expected one point per day, got ${points.length}`);
        assert.equal(points[0].netWorth, 1200);
    });

    it("values today's point the same way as the headline net worth", async () => {
        const units = 10;
        const price = 250; // rupees per unit
        await prisma.account.create({
            data: {
                userId: user.id,
                name: 'Index units',
                type: 'ASSET',
                subType: 'mutual-fund',
                symbol: 'TESTFUND',
                units,
                lastMarketPrice: price,
            },
        });
        await prisma.marketPrice.upsert({
            where: { symbol: 'TESTFUND' },
            create: { symbol: 'TESTFUND', price },
            update: { price },
        });

        const headline = await api('/api/networth', { token: user.token });
        assert.equal(headline.status, 200, JSON.stringify(headline.body));

        const history = await api('/api/analytics/net-worth-history', { token: user.token });
        assert.equal(history.status, 200, JSON.stringify(history.body));
        const latest = history.body[history.body.length - 1];
        assert.equal(latest.netWorth, headline.body.netWorth, 'trend must not disagree with the headline');
    });

    it('rebuilds daily points from completed transactions even when no prior snapshots exist', async () => {
        const fresh = await createUser('nw-daily-ledger');
        await chartOfAccounts(fresh);
        const opening = await prisma.transaction.create({
            data: {
                userId: fresh.id,
                description: 'Opening deposit',
                date: new Date('2026-06-02T10:00:00Z'),
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: fresh.accounts.bank, amount: 100000n },
                        { accountId: fresh.accounts.salary, amount: -100000n },
                    ],
                },
            },
        });
        assert.ok(opening.id);
        await prisma.transaction.create({
            data: {
                userId: fresh.id,
                description: 'Groceries',
                date: new Date('2026-06-05T10:00:00Z'),
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: fresh.accounts.bank, amount: -25000n },
                        { accountId: fresh.accounts.food, amount: 25000n },
                    ],
                },
            },
        });

        const history = await api<{ date: string; netWorth: number }[]>('/api/analytics/net-worth-history', { token: fresh.token });
        assert.equal(history.status, 200, JSON.stringify(history.body));
        const day1 = history.body.find((point) => point.date === '2026-06-02');
        const day2 = history.body.find((point) => point.date === '2026-06-05');
        assert.equal(day1?.netWorth, 100000);
        assert.equal(day2?.netWorth, 75000);
    });
});

describe('capital gains from investment sales', () => {
    let fund: number;

    before(async () => {
        fund = await createAccount(user, 'Flexi Cap Fund', 'ASSET', 'mutual-fund');
        await prisma.account.update({ where: { id: fund }, data: { units: 0, symbol: 'FCF' } });
        const post = async (date: string, amount: bigint, units: number) => {
            await prisma.transaction.create({
                data: {
                    userId: user.id,
                    description: `fund leg ${date}`,
                    date: new Date(`${date}T10:00:00Z`),
                    status: 'COMPLETED',
                    splits: {
                        create: [
                            { accountId: fund, amount, units },
                            { accountId: user.accounts.bank, amount: -amount },
                        ],
                    },
                },
            });
        };
        // Buy 100 units at ₹200 (20,000) 375 days before the sale: long-term.
        await post('2025-04-10', -20000_00n, 100);
        // Buy 50 units at ₹300 (15,000) this fiscal year: short-term.
        await post('2026-04-01', -15000_00n, 50);
        // Sell 120 units at ₹400 (48,000): 100 from the old lot, 20 from the new.
        await post('2026-04-20', 48000_00n, -120);
    });

    it('matches sale legs FIFO and splits STCG from LTCG', async () => {
        const statement = await api(`/api/tax/capital-gains?from=2026-04-01&to=2027-03-31`, { token: user.token });
        assert.equal(statement.status, 200, JSON.stringify(statement.body));

        const { sales, totals } = statement.body;
        assert.equal(sales.length, 2, `expected one lot per FIFO match, got ${JSON.stringify(sales)}`);

        const ltcg = sales.find((lot: any) => lot.term === 'LTCG');
        const stcg = sales.find((lot: any) => lot.term === 'STCG');
        assert.ok(ltcg && stcg, 'a 365+ day lot must be long-term, the rest short-term');
        assert.equal(ltcg.units, 100);
        assert.equal(ltcg.cost, '20000.00');
        assert.equal(ltcg.proceeds, '40000.00');
        assert.equal(ltcg.gain, '20000.00');
        assert.equal(stcg.units, 20);
        assert.equal(stcg.cost, '6000.00');
        assert.equal(stcg.proceeds, '8000.00');
        assert.equal(stcg.gain, '2000.00');

        assert.equal(totals.proceeds, '48000.00');
        assert.equal(totals.cost, '26000.00');
        assert.equal(totals.gain, '22000.00');
        assert.equal(totals.shortTerm, '2000.00');
        assert.equal(totals.longTerm, '20000.00');
    });

    it('feeds the same lot-wise numbers into the tax summary', async () => {
        const summary = await api('/api/tax/summary', { token: user.token });
        assert.equal(summary.status, 200, JSON.stringify(summary.body));
        assert.equal(summary.body.capitalGains.proceeds, '48000.00');
        assert.equal(summary.body.capitalGains.estimatedCost, '26000.00');
        assert.equal(summary.body.capitalGains.estimatedGain, '22000.00');
        assert.equal(summary.body.capitalGains.shortTerm, '2000.00');
        assert.equal(summary.body.capitalGains.longTerm, '20000.00');
    });

    it('leaves sales outside the window out of the statement', async () => {
        const statement = await api(`/api/tax/capital-gains?from=2027-04-01&to=2028-03-31`, { token: user.token });
        assert.equal(statement.status, 200);
        assert.equal(statement.body.sales.length, 0);
        assert.equal(statement.body.totals.gain, '0.00');
    });

    it('serves parallel tax requests for a brand-new user without a profile race', async () => {
        const fresh = await createUser('tax-race');
        const responses = await Promise.all([
            api('/api/tax/summary', { token: fresh.token }),
            api('/api/tax/capital-gains', { token: fresh.token }),
            api('/api/tax/profile', { token: fresh.token }),
            api('/api/tax/summary', { token: fresh.token }),
        ]);
        assert.deepEqual(
            responses.map((response) => response.status),
            [200, 200, 200, 200]
        );
    });
});

describe('net worth timeline', () => {
    it('walks every month in the window and ends on the headline net worth', async () => {
        const timeline = await api('/api/networth/timeline?months=6', { token: user.token });
        assert.equal(timeline.status, 200, JSON.stringify(timeline.body));
        const points = timeline.body.points as { month: string; assets: number; liabilities: number; netWorth: number }[];
        assert.ok(points.length >= 1, 'the ledger has activity this month, so at least one point is expected');

        for (let index = 1; index < points.length; index += 1) {
            assert.ok(points[index].month > points[index - 1].month, 'months must ascend');
        }
        const last = points[points.length - 1];
        assert.equal(last.assets - last.liabilities, last.netWorth, 'a month cannot disagree with itself');

        const headline = await api('/api/networth', { token: user.token });
        assert.equal(last.netWorth, Number(headline.body.netWorth), 'the chart must end on the headline figure');
    });

    it('rejects a window outside the supported range', async () => {
        const tooLong = await api('/api/networth/timeline?months=36', { token: user.token });
        assert.equal(tooLong.status, 400);
        const notANumber = await api('/api/networth/timeline?months=abc', { token: user.token });
        assert.equal(notANumber.status, 400);
    });
});

describe('goal detail', () => {
    it('reads dated history from the ledger for a goal linked to an account', async () => {
        const created = await api('/api/goals', {
            method: 'POST',
            token: user.token,
            body: {
                name: 'Laptop',
                targetAmountPaise: '10000000',
                targetDate: '2027-03-31',
                linkedAccountId: user.accounts.bank,
            },
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const goalId = created.body.data.id;

        const contributed = await api(`/api/goals/${goalId}/contribute`, {
            method: 'POST',
            token: user.token,
            body: { amountPaise: '500000', fromAccountId: user.accounts.cash },
        });
        assert.equal(contributed.status, 200, JSON.stringify(contributed.body));

        const detail = await api(`/api/goals/${goalId}`, { token: user.token });
        assert.equal(detail.status, 200, JSON.stringify(detail.body));
        assert.equal(detail.body.data.history.length, 1, 'the transfer that moved the money is the history entry');
        assert.equal(detail.body.data.history[0].amountPaise, '500000');
        assert.equal(detail.body.data.history[0].source, 'ledger');
        assert.ok(detail.body.data.series.length >= 1, 'the chart needs at least the current month');
        assert.equal(detail.body.data.untrackedPaise, '0');

        // The contribution is a real ledger posting, not a number held in the response.
        const posted = await prisma.transaction.findFirst({
            where: { userId: user.id, description: 'Goal · Laptop', status: 'COMPLETED', deletedAt: null },
            select: { id: true, splits: { select: { accountId: true } } },
        });
        assert.ok(posted, 'the money movement must exist in the database');
        assert.equal(posted.id > 0, true);
    });

    it('reports a running total as untracked for a goal with no linked account', async () => {
        const created = await api('/api/goals', {
            method: 'POST',
            token: user.token,
            body: { name: 'Kyoto trip', targetAmountPaise: '5000000' },
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const goalId = created.body.data.id;

        await api(`/api/goals/${goalId}/contribute`, {
            method: 'POST',
            token: user.token,
            body: { amountPaise: '120000' },
        });

        const detail = await api(`/api/goals/${goalId}`, { token: user.token });
        assert.equal(detail.status, 200, JSON.stringify(detail.body));
        assert.equal(detail.body.data.history.length, 0, 'no dated rows exist for this goal yet');
        assert.equal(detail.body.data.untrackedPaise, '120000', 'the saved total is reported, not invented as history');

        // The contribution survived the request: read it straight from the database.
        const stored = await prisma.goal.findUnique({ where: { id: goalId }, select: { savedPaise: true } });
        assert.equal(stored?.savedPaise, 120000n, 'the saved total is persisted, not computed in the response');
    });

    it('refuses a dated contribution on a goal with no linked account instead of dropping the date', async () => {
        const created = await api('/api/goals', {
            method: 'POST',
            token: user.token,
            body: { name: 'Camera fund', targetAmountPaise: '3000000' },
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const goalId = created.body.data.id;

        const refused = await api(`/api/goals/${goalId}/contribute`, {
            method: 'POST',
            token: user.token,
            body: { amountPaise: '90000', date: '2026-11-05' },
        });
        assert.equal(refused.status, 400, JSON.stringify(refused.body));
        assert.equal(refused.body.code, 'GOAL_NOT_LINKED');

        const untouched = await prisma.goal.findUnique({ where: { id: goalId }, select: { savedPaise: true } });
        assert.equal(untouched?.savedPaise, 0n, 'a refused contribution must not move the total');

        const plain = await api(`/api/goals/${goalId}/contribute`, {
            method: 'POST',
            token: user.token,
            body: { amountPaise: '90000' },
        });
        assert.equal(plain.status, 200, JSON.stringify(plain.body));
        assert.equal(plain.body.data.savedPaise, '90000', 'an undated contribution still updates the running total');
    });
});

describe('portfolio analytics across investment types', () => {
    it('values a units holding at cost and a balance-only holding at its ledger balance', async () => {
        const stockId = await createAccount(user, 'ITC', 'ASSET', 'stock');
        await prisma.account.update({ where: { id: stockId }, data: { units: 10, symbol: 'ITC.NS', lastMarketPrice: 450 } });
        const depositId = await createAccount(user, 'HDFC FD', 'ASSET', 'other-investment');
        const when = new Date();

        await prisma.transaction.create({
            data: {
                userId: user.id,
                date: when,
                description: 'Buy ITC',
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: stockId, amount: 400000n, units: 10 },
                        { accountId: user.accounts.bank, amount: -400000n },
                    ],
                },
            },
        });
        await prisma.transaction.create({
            data: {
                userId: user.id,
                date: when,
                description: 'Open FD',
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: depositId, amount: 5000000n },
                        { accountId: user.accounts.bank, amount: -5000000n },
                    ],
                },
            },
        });

        const analytics = await api('/api/investments/analytics', { token: user.token });
        assert.equal(analytics.status, 200, JSON.stringify(analytics.body));

        const stock = analytics.body.holdings.find((holding: { name: string }) => holding.name === 'ITC');
        const deposit = analytics.body.holdings.find((holding: { name: string }) => holding.name === 'HDFC FD');
        assert.ok(stock, 'a units holding is part of the portfolio');
        assert.ok(deposit, 'a holding without units is part of the portfolio too');

        // Asset splits are positive when money goes in; cost must not come out negative.
        assert.equal(stock.invested, '4000.00');
        assert.equal(stock.marketValue, '4500.00');
        assert.equal(stock.unrealised, '500.00');
        assert.equal(stock.kind, 'units');
        assert.equal(deposit.kind, 'balance');
        assert.equal(deposit.marketValue, '50000.00');

        const classKeys = analytics.body.classes.map((group: { key: string }) => group.key);
        assert.ok(classKeys.includes('stock'), 'allocation groups stocks');
        assert.ok(classKeys.includes('other-investment'), 'allocation groups whole-value holdings');
        const weight = analytics.body.holdings.reduce((sum: number, holding: { weightPercent: number }) => sum + holding.weightPercent, 0);
        assert.ok(Math.abs(weight - 100) < 0.1, `weights must add up, got ${weight}`);
    });

    it('reads a mutual fund account saved with a display-label sub type (old database)', async () => {
        const account = await prisma.account.create({
            data: {
                userId: user.id,
                name: 'ICICI Value Discovery',
                type: 'ASSET',
                subType: 'Mutual Fund',
            },
        });
        await prisma.transaction.create({
            data: {
                userId: user.id,
                date: new Date(),
                description: 'Opening balance',
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: account.id, amount: 2500000n },
                        { accountId: user.accounts.bank, amount: -2500000n },
                    ],
                },
            },
        });

        const analytics = await api('/api/investments/analytics', { token: user.token });
        assert.equal(analytics.status, 200, JSON.stringify(analytics.body));
        const fund = analytics.body.holdings.find((holding: { name: string }) => holding.name === 'ICICI Value Discovery');
        assert.ok(fund, 'a mutual fund saved as "Mutual Fund" must be part of the allocation');
        assert.equal(fund.subType, 'mutual-fund', 'the display label is canonicalised to the catalog key');
        const keys = analytics.body.classes.map((group: { key: string }) => group.key);
        assert.ok(keys.includes('mutual-fund'), 'allocation lists mutual funds');
    });

    it('reports the realised gain on a sale as proceeds minus the cost of the units sold', async () => {
        const account = await prisma.account.create({
            data: { userId: user.id, name: 'Sula Vineyards', type: 'ASSET', subType: 'stock', symbol: 'SULA' },
        });
        // Buy 10 units for ₹1,000, then sell 5 of them for ₹700: cost 5 × ₹100 = ₹500, so the gain is ₹200.
        await prisma.transaction.create({
            data: {
                userId: user.id,
                date: new Date('2026-01-05'),
                description: 'Buy SULA',
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: account.id, amount: 100000n, units: 10 },
                        { accountId: user.accounts.bank, amount: -100000n },
                    ],
                },
            },
        });
        await prisma.transaction.create({
            data: {
                userId: user.id,
                date: new Date('2026-06-05'),
                description: 'Sell SULA',
                status: 'COMPLETED',
                splits: {
                    create: [
                        { accountId: account.id, amount: -70000n, units: -5 },
                        { accountId: user.accounts.bank, amount: 70000n },
                    ],
                },
            },
        });

        const analytics = await api('/api/investments/analytics', { token: user.token });
        assert.equal(analytics.status, 200, JSON.stringify(analytics.body));
        const holding = analytics.body.holdings.find((row: { name: string }) => row.name === 'Sula Vineyards');
        assert.ok(holding, 'the holding is part of the portfolio');
        assert.equal(holding.units, 5);
        assert.equal(holding.invested, '500.00', 'the remaining cost is half the original buy');
        assert.equal(holding.realised, '200.00', 'proceeds ₹700 minus cost ₹500');
    });
});
