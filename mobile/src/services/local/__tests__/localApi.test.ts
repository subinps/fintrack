import { handleRequest } from '../router';
import { mutate, nextId, useTestBackend } from '../store';
import { seedLocalData } from '../extra';
import { startLocalSession } from '../session';
import { tickerMatchesFromSearch } from '../ledger';

const call = (method: string, url: string, data?: unknown) => handleRequest(method, url, data);
function ok<T>(response: { status: number; data: unknown }): T {
    if (response.status !== 200) throw new Error(`Expected 200, got ${response.status}: ${JSON.stringify(response.data)}`);
    return response.data as T;
}

async function bootstrap() {
    useTestBackend();
    await seedLocalData();
    const food = ok<{ id: number }>(await call('post', '/accounts', { name: 'Food', type: 'EXPENSE', subType: 'Food' }));
    const salary = ok<{ id: number }>(await call('post', '/accounts', { name: 'Salary', type: 'INCOME', subType: 'Salary' }));
    const bank = ok<{ id: number }>(await call('post', '/accounts', { name: 'HDFC Savings', type: 'ASSET', subType: 'Savings', openingBalance: '5000.00' }));
    return { food, salary, bank };
}

describe('local API: accounts and transactions', () => {
    it('posts an opening balance and keeps the ledger balanced', async () => {
        const { bank } = await bootstrap();
        const petty = ok<{ id: number; balance: string }>(
            await call('post', '/accounts', { name: 'Petty Cash', type: 'ASSET', subType: 'Cash', openingBalance: '100' }),
        );
        expect(petty.balance).toBe('10000');
        const fractional = ok<{ id: number; balance: string }>(
            await call('post', '/accounts', { name: 'Wallet', type: 'ASSET', subType: 'Wallet', openingBalance: '123.45' }),
        );
        expect(fractional.balance).toBe('12345');
        const accounts = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(accounts.find((row) => row.id === bank.id)!.balance).toBe('500000');
        const trial = ok<{ balanced: boolean; totalDebit: string }>(await call('get', '/reports/trial-balance?asOf=2030-01-01'));
        expect(trial.balanced).toBe(true);
        expect(Number(trial.totalDebit)).toBeGreaterThan(0);
    });

    it('keeps one equity account when an older build named it differently', async () => {
        await bootstrap();
        const equityRows = () =>
            mutate((data) =>
                data.accounts.filter((account) => account.type === 'EQUITY').map((account) => ({ ...account })),
            );

        const [opening] = await equityRows();
        expect(await equityRows()).toHaveLength(1);
        expect(opening.name).toBe('Opening Balance Equity');
        expect(opening.subType).toBe('opening-balance');

        // What an older build left behind: another name and no key. The next opening
        // balance has to land on this row instead of creating a second equity account.
        await mutate((data) => {
            const target = data.accounts.find((account) => account.id === opening.id)!;
            target.name = 'Opening Balances';
            target.subType = null;
        });
        ok(await call('post', '/accounts', { name: 'Petty Cash', type: 'ASSET', subType: 'Cash', openingBalance: '250' }));

        const after = await equityRows();
        expect(after).toHaveLength(1);
        expect(after[0].id).toBe(opening.id);
        expect(after[0].subType).toBe('opening-balance');
        const balances = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(balances.find((row) => row.id === opening.id)!.balance).toBe('-525000');
    });

    it('lists a credit card as a card, not as a loan', async () => {
        await bootstrap();
        ok(await call('post', '/accounts', { name: 'HDFC Card', type: 'LIABILITY', subType: 'Credit Card' }));

        const cards = ok<{ name: string }[]>(await call('get', '/loans/cards'));
        expect(cards.map((card) => card.name)).toEqual(['HDFC Card']);
        const loans = ok<{ name: string }[]>(await call('get', '/loans'));
        expect(loans.map((loan) => loan.name)).toEqual([]);
    });

    it('records an expense, voids it and restores it', async () => {
        const { food, bank } = await bootstrap();
        const created = ok<{ id: number }>(
            await call('post', '/transactions', {
                description: 'Coffee',
                date: '2026-11-02',
                splits: [
                    { accountId: food.id, amount: '25000' },
                    { accountId: bank.id, amount: '-25000' },
                ],
            }),
        );
        const afterSpend = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(afterSpend.find((row) => row.id === bank.id)!.balance).toBe('475000');

        ok(await call('delete', `/transactions/${created.id}`));
        const afterVoid = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(afterVoid.find((row) => row.id === bank.id)!.balance).toBe('500000');

        const trash = ok<{ data: { id: number }[] }>(await call('get', '/transactions?status=VOIDED'));
        expect(trash.data.map((row) => row.id)).toContain(created.id);

        ok(await call('post', `/transactions/${created.id}/restore`));
        const afterRestore = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(afterRestore.find((row) => row.id === bank.id)!.balance).toBe('475000');
    });

    it('rejects an unbalanced transaction and lets a draft be approved', async () => {
        const { food, bank } = await bootstrap();
        const unbalanced = await call('post', '/transactions', {
            description: 'Broken',
            date: '2026-11-02',
            splits: [
                { accountId: food.id, amount: '1000' },
                { accountId: bank.id, amount: '-2000' },
            ],
        });
        expect(unbalanced.status).toBe(400);
        // M48: the local engine mirrors the server's machine-readable code.
        expect((unbalanced.data as { code?: string }).code).toBe('UNBALANCED_TRANSACTION');
        expect((unbalanced.data as { error: string }).error).toMatch(/sum to zero/i);

        const draft = ok<{ id: number; status: string }>(
            await call('post', '/transactions', {
                description: 'Pending bill',
                date: '2026-11-02',
                status: 'DRAFT',
                splits: [
                    { accountId: food.id, amount: '1000' },
                    { accountId: bank.id, amount: '-1000' },
                ],
            }),
        );
        expect(draft.status).toBe('DRAFT');
        const approved = ok<{ status: string }>(await call('put', `/transactions/${draft.id}/approve`, {}));
        expect(approved.status).toBe('COMPLETED');
    });

    it('filters by tag and pages with a cursor', async () => {
        const { food, bank } = await bootstrap();
        for (let index = 0; index < 3; index += 1) {
            ok(
                await call('post', '/transactions', {
                    description: `Chai ${index}`,
                    date: `2026-11-0${index + 1}`,
                    tags: index === 0 ? ['morning'] : [],
                    splits: [
                        { accountId: food.id, amount: '1000' },
                        { accountId: bank.id, amount: '-1000' },
                    ],
                }),
            );
        }
        const tagged = ok<{ data: { tags: string[] }[] }>(await call('get', '/transactions?tag=morning'));
        expect(tagged.data).toHaveLength(1);
        expect(tagged.data[0].tags).toEqual(['morning']);

        const first = ok<{ data: { id: number }[]; pagination: { nextCursor: string } }>(await call('get', '/transactions?limit=2'));
        expect(first.data).toHaveLength(2);
        const second = ok<{ data: { id: number }[] }>(await call('get', `/transactions?limit=2&cursor=${first.pagination.nextCursor}`));
        expect(second.data.length).toBeGreaterThan(0);
        expect(second.data.map((row) => row.id)).not.toContain(first.data[0].id);
    });
});

describe('local API: budgets, goals and recurring', () => {
    it('tracks a budget against real spending', async () => {
        const { food, bank } = await bootstrap();
        ok(
            await call('post', '/transactions', {
                description: 'Dinner',
                date: new Date().toISOString(),
                splits: [
                    { accountId: food.id, amount: '25000' },
                    { accountId: bank.id, amount: '-25000' },
                ],
            }),
        );
        ok(await call('post', '/budgets', { name: 'Monthly', period: 'MONTHLY', type: 'FIXED', items: [{ name: 'Food', accountId: food.id, amountPaise: '50000' }] }));
        const budgets = ok<{ data: { id: string; totalSpentPaise: string; totalLimitPaise: string; items: { id: string; spentPaise: string; percentUsed: number }[] }[] }>(await call('get', '/budgets'));
        expect(budgets.data[0].totalLimitPaise).toBe('50000');
        expect(budgets.data[0].totalSpentPaise).toBe('25000');
        expect(budgets.data[0].items[0].percentUsed).toBe(50);
        const edited = ok<{ data: { totalLimitPaise: string; items: { amountPaise: string }[] } }>(
            await call('patch', `/budgets/${budgets.data[0].id}/items/${budgets.data[0].items[0].id}`, { amountPaise: '80000' }),
        );
        expect(edited.data.totalLimitPaise).toBe('80000');
        expect(edited.data.items[0].amountPaise).toBe('80000');
    });

    it('saves towards a goal and reports progress', async () => {
        await bootstrap();
        const savings = ok<{ id: number }>(await call('post', '/accounts', { name: 'Laptop fund', type: 'ASSET', subType: 'Savings', openingBalance: '0' }));
        const goal = ok<{ data: { id: string } }>(await call('post', '/goals', { name: 'Laptop', targetAmountPaise: '100000', linkedAccountId: savings.id }));
        const contributed = ok<{ data: { savedPaise: string; percentComplete: number } }>(await call('post', `/goals/${goal.data.id}/contribute`, { amountPaise: '40000' }));
        expect(contributed.data.savedPaise).toBe('40000');
        expect(contributed.data.percentComplete).toBe(40);
        const goals = ok<{ data: { percentComplete: number }[] }>(await call('get', '/goals'));
        expect(goals.data[0].percentComplete).toBe(40);
        const edited = ok<{ data: { name: string; targetAmount: string } }>(await call('patch', `/goals/${goal.data.id}`, { name: 'New laptop', targetAmountPaise: '200000' }));
        expect(edited.data.name).toBe('New laptop');
        expect(edited.data.targetAmount).toBe('200000');
    });

    it('materialises due recurring rules and forecasts the balance', async () => {
        const { food, bank } = await bootstrap();
        const twoMonthsAgo = new Date();
        twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
        twoMonthsAgo.setDate(1);
        ok(
            await call('post', '/recurring', {
                name: 'Rent',
                rrule: 'FREQ=MONTHLY;BYMONTHDAY=1',
                startDate: twoMonthsAgo.toISOString().slice(0, 10),
                mode: 'AUTO_POST',
                template: {
                    description: 'Rent',
                    lines: [
                        { accountId: bank.id, amountPaise: '-100000' },
                        { accountId: food.id, amountPaise: '100000' },
                    ],
                },
            }),
        );
        const rules = ok<{ data: { runCount: number; isActive: boolean }[] }>(await call('get', '/recurring'));
        expect(rules.data[0].runCount).toBeGreaterThanOrEqual(2);
        const forecast = ok<{ data: { date: string; balance: number }[] }>(
            await call('get', '/recurring/forecast?days=30'),
        ).data;
        expect(forecast).toHaveLength(31);
    });
});

describe('local API: reports and tax', () => {
    it('computes profit and loss and a balance sheet from the ledger', async () => {
        const { salary, food, bank } = await bootstrap();
        ok(
            await call('post', '/transactions', {
                description: 'November salary',
                date: '2026-11-01',
                splits: [
                    { accountId: bank.id, amount: '1000000' },
                    { accountId: salary.id, amount: '-1000000' },
                ],
            }),
        );
        ok(
            await call('post', '/transactions', {
                description: 'Groceries',
                date: '2026-11-03',
                splits: [
                    { accountId: food.id, amount: '150000' },
                    { accountId: bank.id, amount: '-150000' },
                ],
            }),
        );
        const pnl = ok<{ totalIncome: string; totalExpenses: string; netProfit: string }>(await call('get', '/reports/pnl?from=2026-11-01&to=2026-11-30'));
        expect(pnl.totalIncome).toBe('10000.00');
        expect(pnl.totalExpenses).toBe('1500.00');
        expect(pnl.netProfit).toBe('8500.00');

        const now = new Date();
        const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const asOf = todayIso > '2026-11-30' ? todayIso : '2026-11-30';
        const sheet = ok<{ totalAssets: string; balanced: boolean }>(await call('get', `/reports/balance-sheet?asOf=${asOf}`));
        expect(sheet.totalAssets).toBe('13500.00');
        expect(sheet.balanced).toBe(true);
    });

    it('estimates tax from income in the fiscal year', async () => {
        const { salary, bank } = await bootstrap();
        const year = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
        ok(
            await call('post', '/transactions', {
                description: 'Salary',
                date: `${year}-06-01`,
                // ₹15 lakh: above the H1 confirmation threshold.
                confirmLargeAmount: true,
                splits: [
                    { accountId: bank.id, amount: '150000000' },
                    { accountId: salary.id, amount: '-150000000' },
                ],
            }),
        );
        const tax = ok<{ totalIncome: string; estimatedTax: string; fiscalYear: { from: string } }>(await call('get', '/tax/summary'));
        expect(Number(tax.totalIncome)).toBeGreaterThan(0);
        expect(Number(tax.estimatedTax)).toBeGreaterThan(0);
        expect(tax.fiscalYear.from).toMatch(/^20\d\d-04-01$/);
    });

    it('computes FIFO capital gains lots with STCG and LTCG classification', async () => {
        const { bank } = await bootstrap();
        const fund = ok<{ id: number }>(await call('post', '/accounts', { name: 'Nifty 50', type: 'ASSET', subType: 'mutual-fund', units: '0' }));
        ok(
            await call('post', '/transactions', {
                description: 'Buy LTCG lot',
                date: '2024-01-10',
                splits: [
                    { accountId: fund.id, amount: '1000000', units: 10 },
                    { accountId: bank.id, amount: '-1000000' },
                ],
            }),
        );
        ok(
            await call('post', '/transactions', {
                description: 'Buy STCG lot',
                date: '2026-01-10',
                splits: [
                    { accountId: fund.id, amount: '1500000', units: 10 },
                    { accountId: bank.id, amount: '-1500000' },
                ],
            }),
        );
        ok(
            await call('post', '/transactions', {
                description: 'Sell 15 units',
                date: '2026-06-15',
                splits: [
                    { accountId: fund.id, amount: '-3000000', units: -15 },
                    { accountId: bank.id, amount: '3000000' },
                ],
            }),
        );

        const statement = ok<{
            sales: { units: number; cost: string; proceeds: string; gain: string; term: string }[];
            totals: { proceeds: string; cost: string; gain: string; longTerm: string; shortTerm: string };
        }>(await call('get', '/tax/capital-gains?from=2026-04-01&to=2027-03-31'));

        expect(statement.sales).toHaveLength(2);
        expect(statement.sales[0].term).toBe('LTCG');
        expect(statement.sales[0].cost).toBe('10000.00');
        expect(statement.sales[1].term).toBe('STCG');
        expect(statement.sales[1].cost).toBe('7500.00');
        expect(statement.totals.proceeds).toBe('30000.00');
        expect(statement.totals.cost).toBe('17500.00');
        expect(statement.totals.gain).toBe('12500.00');
    });
});

describe('local API: split groups', () => {
    it('answers splits routes with the same { data } envelope as the server', async () => {
        await bootstrap();
        const created = await call('post', '/splits/groups', { name: 'Goa trip', members: [{ name: 'Ravi' }] });
        expect(created.status).toBe(200);
        const body = created.data as { data?: { id: string } };
        expect(body.data?.id).toBeTruthy();
    });

    it('splits an expense evenly and records a settlement', async () => {
        await bootstrap();
        const group = ok<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>(
            await call('post', '/splits/groups', { name: 'Goa trip', members: [{ name: 'Ravi' }] }),
        ).data;
        const me = group.members.find((member) => member.isMe)!;
        const ravi = group.members.find((member) => !member.isMe)!;
        const detail = ok<{ data: { members: { id: string; netPaise: string }[]; transfers: unknown[] } }>(
            await call('post', `/splits/groups/${group.id}/expenses`, {
                description: 'Cab',
                amountPaise: '100000',
                paidById: me.id,
                memberIds: [me.id, ravi.id],
            }),
        ).data;
        expect(detail.members.find((member) => member.id === me.id)!.netPaise).toBe('50000');
        expect(detail.members.find((member) => member.id === ravi.id)!.netPaise).toBe('-50000');
        expect(detail.transfers).toHaveLength(1);

        const settled = ok<{ data: { transfers: unknown[]; settlements: { amountPaise: string }[] } }>(
            await call('post', `/splits/groups/${group.id}/settlements`, { fromId: ravi.id, toId: me.id, amountPaise: '50000' }),
        ).data;
        expect(settled.settlements).toHaveLength(1);
        expect(settled.settlements[0].amountPaise).toBe('50000');
        expect(settled.transfers).toHaveLength(0);

        const reopened = ok<{ data: { transfers: unknown[]; settlements: unknown[] } }>(
            await call('get', `/splits/groups/${group.id}`),
        ).data;
        expect(reopened.settlements).toHaveLength(1);
        expect(reopened.transfers).toHaveLength(0);
    });

    it('enters a settle-up payment in the books, in the account it landed in', async () => {
        const { bank } = await bootstrap();
        const group = ok<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>(
            await call('post', '/splits/groups', { name: 'Goa trip', members: [{ name: 'Ravi' }] }),
        ).data;
        const me = group.members.find((member) => member.isMe)!;
        const ravi = group.members.find((member) => !member.isMe)!;
        await call('post', `/splits/groups/${group.id}/expenses`, {
            description: 'Cab',
            amountPaise: '100000',
            paidById: me.id,
            memberIds: [me.id, ravi.id],
        });

        const settled = ok<{
            data: {
                settlements: { amountPaise: string; accountId: number | null; transactionId: number | null }[];
                transfers: unknown[];
            };
        }>(
            await call('post', `/splits/groups/${group.id}/settlements`, {
                fromId: ravi.id,
                toId: me.id,
                amountPaise: '50000',
                post: true,
                accountId: bank.id,
            }),
        ).data;
        expect(settled.settlements[0].amountPaise).toBe('50000');
        expect(settled.settlements[0].accountId).toBe(bank.id);
        expect(settled.settlements[0].transactionId).toBeTruthy();
        expect(settled.transfers).toHaveLength(0);

        const accounts = ok<{ id: number; balance: string }[]>(await call('get', '/accounts'));
        expect(accounts.find((row) => row.id === bank.id)!.balance).toBe('550000');
        const transactions = ok<{ data: { description: string }[] }>(await call('get', '/transactions')).data;
        expect(transactions.some((row) => row.description === 'Split settled: received from Ravi')).toBe(true);

        const marked = ok<{ data: { settlements: { amountPaise: string; transactionId: number | null }[] } }>(
            await call('post', `/splits/groups/${group.id}/settlements`, {
                fromId: me.id,
                toId: ravi.id,
                amountPaise: '1000',
            }),
        ).data;
        expect(marked.settlements.find((settlement) => settlement.amountPaise === '1000')?.transactionId).toBeNull();
    });

    it('links person accounts, posts custom shares into books, and reports /splits/people balances', async () => {
        const { bank, food } = await bootstrap();
        const group = ok<{ data: { id: string; members: { id: string; isMe: boolean; accountId: number | null }[] } }>(
            await call('post', '/splits/groups', {
                name: 'Flatmates',
                postingMode: 'AUTO',
                members: [{ name: 'Asha', createAccount: true }],
            }),
        ).data;
        const me = group.members.find((m) => m.isMe)!;
        const asha = group.members.find((m) => !m.isMe)!;
        expect(asha.accountId).toBeTruthy();

        await call('post', `/splits/groups/${group.id}/expenses`, {
            description: 'Groceries',
            amountPaise: '100000',
            paidById: me.id,
            accountId: bank.id,
            categoryAccountId: food.id,
            shares: [
                { memberId: me.id, amountPaise: '40000' },
                { memberId: asha.id, amountPaise: '60000' },
            ],
        });

        const people = ok<{ data: { name: string; balancePaise: string; nature: string; myMemberId?: string | null }[] }>(await call('get', '/splits/people')).data;
        expect(people).toHaveLength(1);
        expect(people[0].name).toBe('Asha');
        expect(people[0].balancePaise).toBe('60000');
        expect(people[0].nature).toBe('RECEIVABLE');
        expect(people[0].myMemberId).toBe(me.id);
    });

    it('supports DRAFT postMine on addExpense and custom expense category/description on post share', async () => {
        const { bank, food } = await bootstrap();
        const rent = ok<{ id: number }>(
            await call('post', '/accounts', { name: 'Rent', type: 'EXPENSE', subType: 'category' }),
        );
        const group = ok<{ data: { id: string; members: { id: string; isMe: boolean; name: string }[] } }>(
            await call('post', '/splits/groups', {
                name: 'Dinner Club',
                postingMode: 'DRAFT',
                members: [{ name: 'Asha', createAccount: true }],
            }),
        ).data;
        const me = group.members.find((m) => m.isMe)!;
        const asha = group.members.find((m) => !m.isMe)!;

        // First: creator pays with postMine: true -> immediately recorded in ledger
        const postedImmediate = ok<{ data: { expenses: { id: string; transactionId: number | null }[] } }>(
            await call('post', `/splits/groups/${group.id}/expenses`, {
                description: 'Pizza',
                amountPaise: '20000',
                paidById: me.id,
                memberIds: [me.id, asha.id],
                accountId: bank.id,
                categoryAccountId: food.id,
                postMine: true,
            }),
        ).data;
        expect(postedImmediate.expenses[0].transactionId).toBeTruthy();

        // Second: other member paid -> DRAFT waits until "Add to books" is submitted with category & description
        const pendingOtherPaid = ok<{ data: { expenses: { id: string; description: string; transactionId: number | null }[] } }>(
            await call('post', `/splits/groups/${group.id}/expenses`, {
                description: 'Utility share',
                amountPaise: '40000',
                paidById: asha.id,
                memberIds: [me.id, asha.id],
            }),
        ).data;
        const utilityExp = pendingOtherPaid.expenses.find((e) => e.description === 'Utility share')!;
        expect(utilityExp.transactionId).toBeNull();

        const postRes = ok<{ data: { transactionId: number; amountPaise: string } }>(
            await call('post', `/splits/groups/${group.id}/expenses/${utilityExp.id}/post`, {
                categoryAccountId: rent.id,
                description: 'Electricity portion',
            }),
        ).data;
        expect(postRes.amountPaise).toBe('20000');

        const txDetail = ok<{ description: string; splits: { accountId: number; amount: string }[] }>(
            await call('get', `/transactions/${postRes.transactionId}`),
        );
        expect(txDetail.description).toBe('Shared: Electricity portion');
        expect(txDetail.splits.some((s) => s.accountId === rent.id && s.amount === '20000')).toBe(true);

        const editedGroup = ok<{ data: { name: string; postingMode: string; members: { id: string; name: string; email: string | null }[] } }>(
            await call('patch', `/splits/groups/${group.id}`, { name: 'Flat 2026', postingMode: 'AUTO' }),
        ).data;
        expect(editedGroup.name).toBe('Flat 2026');
        expect(editedGroup.postingMode).toBe('AUTO');

        const editedMemberRes = ok<{ data: { members: { id: string; name: string; email: string | null }[] } }>(
            await call('patch', `/splits/groups/${group.id}/members/${asha.id}`, {
                name: 'Asha M',
                email: 'asha@example.com',
            }),
        ).data;
        expect(editedMemberRes.members.find((m) => m.id === asha.id)).toMatchObject({
            name: 'Asha M',
            email: 'asha@example.com',
        });
    });

    it('supports shared ASSET purchase and shared INCOME in local split groups', async () => {
        const { bank, salary } = await bootstrap();
        const sharedMac = ok<{ id: number }>(
            await call('post', '/accounts', { name: 'Shared Laptop', type: 'ASSET', subType: 'Equipment' }),
        );
        const group = ok<{ data: { id: string; members: { id: string; isMe: boolean }[] } }>(
            await call('post', '/splits/groups', {
                name: 'Co-ownership',
                postingMode: 'AUTO',
                members: [{ name: 'Ravi', createAccount: true }],
            }),
        ).data;
        const me = group.members.find((m) => m.isMe)!;
        const ravi = group.members.find((m) => !m.isMe)!;

        // Shared ASSET: I paid 1000 from bank for Laptop (500 my asset, 500 Ravi owes me)
        const afterAsset = ok<{
            data: {
                members: { id: string; netPaise: string }[];
                expenses: { entryType: string; transactionId: number | null }[];
            };
        }>(
            await call('post', `/splits/groups/${group.id}/expenses`, {
                entryType: 'ASSET',
                description: 'Desk monitor',
                amountPaise: '100000',
                paidById: me.id,
                memberIds: [me.id, ravi.id],
                accountId: bank.id,
                categoryAccountId: sharedMac.id,
            }),
        ).data;
        expect(afterAsset.expenses[0].entryType).toBe('ASSET');
        expect(afterAsset.expenses[0].transactionId).toBeTruthy();
        expect(afterAsset.members.find((m) => m.id === me.id)?.netPaise).toBe('50000');

        // Shared INCOME: I received 1000 into bank -> reverses net back to 0 (I owe Ravi 500)
        const afterIncome = ok<{
            data: {
                members: { id: string; netPaise: string }[];
                expenses: { entryType: string; transactionId: number | null }[];
            };
        }>(
            await call('post', `/splits/groups/${group.id}/expenses`, {
                entryType: 'INCOME',
                description: 'Project cashback',
                amountPaise: '100000',
                paidById: me.id,
                memberIds: [me.id, ravi.id],
                accountId: bank.id,
                categoryAccountId: salary.id,
            }),
        ).data;
        const incExp = afterIncome.expenses.find((e) => e.entryType === 'INCOME')!;
        expect(incExp.transactionId).toBeTruthy();
        expect(afterIncome.members.find((m) => m.id === me.id)?.netPaise).toBe('0');
    });
});

describe('local API: import and backup', () => {
    it('previews a CSV statement and imports it without duplicates', async () => {
        const { bank } = await bootstrap();
        const csv = 'Date,Description,Amount\n2026-11-05,Swiggy order,-450.00\n2026-11-06,Salary credit,25000.00\n';
        const preview = ok<{ rows: { amount: string }[]; summary: { count: number } }>(
            await call('post', '/import/preview', { accountId: bank.id, file: { content: csv, filename: 'statement.csv' } }),
        );
        expect(preview.summary.count).toBe(2);
        expect(preview.rows[0].amount).toBe('-450.00');

        const committed = ok<{ imported: number; skipped: number }>(
            await call('post', '/import/commit', {
                accountId: bank.id,
                rows: [
                    { date: '2026-11-05', description: 'Swiggy order', amount: '-450.00' },
                    { date: '2026-11-06', description: 'Salary credit', amount: '25000.00' },
                ],
            }),
        );
        expect(committed.imported).toBe(2);

        const again = ok<{ skipped: number; imported: number }>(
            await call('post', '/import/commit', {
                accountId: bank.id,
                rows: [{ date: '2026-11-05', description: 'Swiggy order', amount: '-450.00' }],
            }),
        );
        expect(again.skipped).toBe(1);
        expect(again.imported).toBe(0);
    });

    it('round-trips an export through import', async () => {
        const { food, bank } = await bootstrap();
        ok(
            await call('post', '/transactions', {
                description: 'Snack',
                date: '2026-11-04',
                splits: [
                    { accountId: food.id, amount: '2000' },
                    { accountId: bank.id, amount: '-2000' },
                ],
            }),
        );
        const exported = ok<{ data: { accounts: unknown[]; transactions: unknown[] } }>(await call('get', '/user/export'));
        expect(exported.data.accounts.length).toBeGreaterThan(0);
        expect(exported.data.transactions.length).toBeGreaterThan(0);
        const restored = await call('post', '/user/import', exported);
        expect(restored.status).toBe(200);
        const invalid = await call('post', '/user/import', { data: { accounts: [{ id: 1 }] } });
        expect(invalid.status).toBe(400);
    });
});

describe('local API: server-only surfaces', () => {
    it('explains that MCP needs a server instead of failing silently', async () => {
        await bootstrap();
        const response = await call('get', '/mcp/setup');
        expect(response.status).toBe(501);
        expect((response.data as { error: string }).error).toMatch(/needs a fynd.money server/i);
    });

    it('refuses MCP tokens and the call log instead of returning empty lists', async () => {
        await bootstrap();
        for (const [method, url] of [
            ['get', '/mcp/tokens'],
            ['get', '/mcp/audit'],
            ['delete', '/mcp/audit'],
            ['get', '/mcp/settings'],
            ['patch', '/mcp/settings'],
            ['post', '/mcp/tokens'],
            ['patch', '/mcp/tokens/1'],
            ['delete', '/mcp/tokens/1'],
        ]) {
            const response = await call(method, url, { name: 'Claude', scopes: ['read'] });
            expect(response.status).toBe(501);
            expect((response.data as { error: string }).error).toMatch(/needs a fynd.money server/i);
        }
    });

    it('serves FinScript automations locally with sandbox eval and kill switch', async () => {
        await bootstrap();
        const templates = await call('get', '/automations/templates');
        expect(templates.status).toBe(200);
        expect((templates.data as { data: unknown[] }).data.length).toBeGreaterThan(0);

        const evalRes = await call('post', '/automations/finscript/eval', {
            script: '#finScript\nlog("hello local")',
        });
        expect(evalRes.status).toBe(200);
        expect((evalRes.data as { data: { logs: string[]; error: string | null } }).data).toMatchObject({
            logs: ['hello local'],
            error: null,
        });

        const created = await call('post', '/automations', {
            name: 'Smoke rule',
            triggerType: 'MANUAL',
            triggerConfig: {},
            script: '#finScript\nlog("ran")',
            variables: {},
            isActive: true,
        });
        expect(created.status).toBe(200);
        const id = (created.data as { data: { id: string } }).data.id;

        const runRes = await call('post', `/automations/${id}/run`, { dryRun: false });
        expect(runRes.status).toBe(200);
        expect((runRes.data as { data: { status: string; logs: string[] } }).data).toMatchObject({
            status: 'OK',
            logs: ['ran'],
        });

        const pauseRes = await call('patch', '/automations/settings', { paused: true });
        expect(pauseRes.status).toBe(200);
        const listRes = await call('get', '/automations');
        expect((listRes.data as { data: { paused: boolean } }).data.paused).toBe(true);
        await call('patch', '/automations/settings', { paused: false });

        const webhookRotate = await call('post', `/automations/${id}/webhook-secret/rotate`, {});
        expect(webhookRotate.status).toBe(501);

        const delRes = await call('delete', `/automations/${id}`);
        expect(delRes.status).toBe(200);
    });

    it('does not pretend to change a password or sign other devices out', async () => {
        await bootstrap();
        for (const url of ['/auth/change-password', '/auth/forgot-password', '/auth/resend-verification']) {
            const response = await call('post', url, { currentPassword: 'a', newPassword: 'b' });
            expect(response.status).toBe(501);
            expect((response.data as { error: string }).error).toMatch(/server|device/i);
        }
        for (const url of ['/auth/sessions/2', '/auth/sessions/others']) {
            const response = await call('delete', url, { password: 'x' });
            expect(response.status).toBe(501);
            expect((response.data as { error: string }).error).toMatch(/server|device/i);
        }
    });

    it('keeps one row per catalog category and refuses to delete a locked one', async () => {
        await bootstrap();

        for (const name of ['Mutual Fund', 'mutual fund', 'MF']) {
            const duplicate = await call('post', '/categories', { name, type: 'ASSET' });
            expect(duplicate.status).toBe(409);
        }

        const rows = ok<{ id: number; key: string; type: string; isSystem: boolean }[]>(await call('get', '/categories'));
        const funds = rows.filter((row) => row.type === 'ASSET' && row.key === 'mutual-fund');
        expect(funds).toHaveLength(1);
        expect(funds[0].isSystem).toBe(true);

        const fund = ok<{ id: number; subType: string }>(
            await call('post', '/accounts', { name: 'Parag Parikh Flexi', type: 'ASSET', subType: 'Mutual Fund', openingBalance: '0' }),
        );
        expect(fund.subType).toBe('mutual-fund');

        const removed = await call('delete', `/categories/${funds[0].id}`);
        expect(removed.status).toBe(409);
        expect((removed.data as { error: string }).error).toMatch(/investments/i);

        const custom = ok<{ id: number }>(await call('post', '/categories', { name: 'Coffee Runs', type: 'EXPENSE' }));
        expect((await call('delete', `/categories/${custom.id}`)).status).toBe(200);
    });

    it('reports this device as the one current session, in the shape the screen reads', async () => {
        await bootstrap();
        const sessions = ok<{ id: string; device: string; ip: string; lastActive: string; isCurrent: boolean }[]>(
            await call('get', '/auth/sessions'),
        );
        expect(sessions).toHaveLength(1);
        expect(sessions[0].isCurrent).toBe(true);
        expect(sessions[0].device).toBe('This device');
        expect(Number.isNaN(Date.parse(sessions[0].lastActive))).toBe(false);
        expect(sessions[0].ip.length).toBeGreaterThan(0);
    });

    it('tracks mid-month calendar budgets, budget plans, safe-to-spend, and server parity routes', async () => {
        const { food, salary, bank } = await bootstrap();
        const now = new Date();
        const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const earlierDay = `${monthPrefix}-01`;

        ok(
            await call('post', '/transactions', {
                description: 'Salary credit',
                date: earlierDay,
                splits: [
                    { accountId: bank.id, amount: '500000' },
                    { accountId: salary.id, amount: '-500000' },
                ],
            }),
        );
        ok(
            await call('post', '/transactions', {
                description: 'Lunch earlier this month',
                date: earlierDay,
                splits: [
                    { accountId: food.id, amount: '60000' },
                    { accountId: bank.id, amount: '-60000' },
                ],
            }),
        );
        ok(
            await call('post', '/transactions', {
                description: 'Draft expense should not count',
                date: earlierDay,
                status: 'DRAFT',
                splits: [
                    { accountId: food.id, amount: '90000' },
                    { accountId: bank.id, amount: '-90000' },
                ],
            }),
        );

        const futureDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-20`;
        ok(
            await call('post', '/budgets', {
                name: 'Monthly Food',
                period: 'MONTHLY',
                type: 'FIXED',
                startDate: futureDate,
                items: [{ accountId: food.id, amountPaise: '100000' }],
            }),
        );
        const budgets = ok<{ data: { totalSpentPaise: string; items: { name: string; spentPaise: string }[] }[] }>(
            await call('get', '/budgets'),
        );
        expect(budgets.data[0].items[0].name).toBe('Food');
        expect(budgets.data[0].totalSpentPaise).toBe('60000');

        const createdPlan = ok<{ plan: { id: string; version: number } }>(
            await call('post', '/budget-plans', {
                name: 'Monthly Plan',
                period: 'MONTHLY',
                mode: 'PERCENT',
                anchorMonth: monthPrefix,
            }),
        );
        const savedPlan = ok<{ plan: { totalTargetPaise: string; totalSpentPaise: string; warnings: { level: string }[] } }>(
            await call('put', `/budget-plans/${createdPlan.plan.id}/lines`, {
                version: createdPlan.plan.version,
                lines: [{ accountIds: [food.id], label: 'Food', percent: 10 }],
            }),
        );
        expect(savedPlan.plan.totalTargetPaise).toBe('50000');
        expect(savedPlan.plan.totalSpentPaise).toBe('60000');
        expect(savedPlan.plan.warnings.some((w) => w.level === 'HARD')).toBe(true);

        const exported = ok<{ data: { budgetPlans: unknown[] } }>(await call('get', '/user/export'));
        expect(exported.data.budgetPlans).toHaveLength(1);

        const health = ok<{ ok: boolean }>(await call('get', '/health'));
        expect(health.ok).toBe(true);
        const dates = ok<string[]>(await call('get', '/transactions/dates'));
        expect(dates).toContain(earlierDay);
        const profile = ok<{ fiscalYearStartMonth: number }>(await call('get', '/tax/profile'));
        expect(profile.fiscalYearStartMonth).toBe(4);
        const unread = ok<{ count: number }>(await call('get', '/notifications/unread-count'));
        expect(typeof unread.count).toBe('number');
    });

    it('serves net worth timeline, breakdown, goal detail history, expanded portfolio analytics, and cached symbol lookup', async () => {
        const { bank } = await bootstrap();
        const fund = ok<{ id: number }>(
            await call('post', '/accounts', {
                name: 'Parag Parikh',
                type: 'ASSET',
                subType: 'mutual-fund',
                symbol: 'PPFAS.BO',
                units: 10,
                openingBalance: '1000',
            }),
        );
        ok(await call('post', `/investments/${fund.id}/price`, { price: 120 }));

        const timeline = ok<{ points: { month: string; netWorth: number }[]; liveValuation: boolean; firstMonth: string | null }>(
            await call('get', '/networth/timeline?months=3'),
        );
        expect(timeline.liveValuation).toBe(true);
        expect(timeline.firstMonth).toBeTruthy();
        expect(timeline.points.length).toBeGreaterThanOrEqual(1);

        const breakdown = ok<{ assets: number; liabilities: number; netWorth: number; accounts: { id: number; balance: number }[] }>(
            await call('get', '/networth/breakdown'),
        );
        expect(breakdown.accounts.some((a) => a.id === fund.id && a.balance === 120000)).toBe(true);

        const analytics = ok<{
            totals: { count: number };
            classes: { key: string; holdings: number }[];
            risk: { level: string; topHolding: { name: string } | null };
        }>(await call('get', '/investments/analytics'));
        expect(analytics.totals.count).toBe(1);
        expect(analytics.classes[0]?.key).toBe('mutual-fund');
        expect(analytics.risk.level).toBe('high');
        expect(analytics.risk.topHolding?.name).toBe('Parag Parikh');

        const lookup = ok<{ symbol: string; price: number | null }>(await call('get', '/price/lookup/PPFAS.BO'));
        expect(lookup.symbol).toBe('PPFAS.BO');
        expect(lookup.price).toBe(120);

        const goalSavings = ok<{ id: number }>(
            await call('post', '/accounts', {
                name: 'Emergency Vault',
                type: 'ASSET',
                subType: 'bank',
                openingBalance: '0',
            }),
        );
        const goal = ok<{ data: { id: string } }>(
            await call('post', '/goals', {
                name: 'Emergency',
                targetAmountPaise: '500000',
                linkedAccountId: goalSavings.id,
            }),
        ).data;
        ok(await call('post', `/goals/${goal.id}/contribute`, { amountPaise: '100000', fromAccountId: bank.id }));
        const detail = ok<{ data: { history: { amountPaise: string }[]; series: { cumulativePaise: string }[]; untrackedPaise: string } }>(
            await call('get', `/goals/${goal.id}`),
        ).data;
        expect(detail.history.length).toBe(1);
        expect(detail.history[0]?.amountPaise).toBe('100000');
        expect(detail.series.length).toBeGreaterThanOrEqual(1);
        expect(detail.untrackedPaise).toBe('0');
    });
});

describe('local API: ticker search', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('maps Yahoo rows to the picker shape and drops news, duplicates and codeless rows', () => {
        expect(
            tickerMatchesFromSearch({
                quotes: [
                    { symbol: 'hdfcbank.ns', longname: 'HDFC Bank Limited', exchDisp: 'NSE', quoteType: 'EQUITY' },
                    { title: 'HDFC Bank beats estimates', quoteType: 'NEWS' },
                    { shortname: 'No ticker', quoteType: 'EQUITY' },
                    { symbol: 'hdfcbank.ns', shortname: 'Duplicate', quoteType: 'EQUITY' },
                    { symbol: 'BTC-USD', shortname: 'Bitcoin USD', exchDisp: 'CCC', quoteType: 'CRYPTOCURRENCY' },
                ],
            }),
        ).toEqual([
            { symbol: 'HDFCBANK.NS', name: 'HDFC Bank Limited', exchange: 'NSE', instrumentType: 'EQUITY' },
            { symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', instrumentType: 'CRYPTOCURRENCY' },
        ]);
    });

    it('serves /price/search from Yahoo and asks for text when the query is empty', async () => {
        await bootstrap();

        const empty = await call('get', '/price/search?q=');
        expect(empty.status).toBe(400);
        expect((empty.data as { error: string }).error).toMatch(/at least one letter/i);

        const requested: string[] = [];
        globalThis.fetch = (async (url: string) => {
            requested.push(String(url));
            return {
                ok: true,
                json: async () => ({
                    quotes: [
                        { symbol: 'RELIANCE.NS', longname: 'Reliance Industries Limited', exchDisp: 'NSE', quoteType: 'EQUITY' },
                        { symbol: 'RELIANCE.BO', longname: 'Reliance Industries Limited', exchDisp: 'Bombay', quoteType: 'EQUITY' },
                    ],
                }),
            };
        }) as unknown as typeof fetch;

        const found = ok<{ query: string; results: { symbol: string; exchange: string }[] }>(
            await call('get', '/price/search?q=reliance%20industries'),
        );
        expect(found.results.map((row) => row.symbol)).toEqual(['RELIANCE.NS', 'RELIANCE.BO']);
        expect(found.results[0]?.exchange).toBe('NSE');
        expect(requested[0]).toContain('query1.finance.yahoo.com/v1/finance/search?q=reliance%20industries');
    });

    it('answers 502 when Yahoo is unreachable, so the screen can fall back to typing', async () => {
        await bootstrap();
        globalThis.fetch = (async () => {
            throw new Error('offline');
        }) as unknown as typeof fetch;

        const failed = await call('get', '/price/search?q=reliance');
        expect(failed.status).toBe(502);
        expect((failed.data as { error: string }).error).toMatch(/type the ticker/i);
    });

    it('tracks transaction sources, filters by source, and groups pending drafts by source', async () => {
        const { food, bank } = await bootstrap();

        const manual = ok<{ id: number; source: string }>(
            await call('post', '/transactions', {
                description: 'Street coffee',
                date: '2026-12-01',
                splits: [
                    { accountId: food.id, amount: '5000' },
                    { accountId: bank.id, amount: '-5000' },
                ],
            }),
        );
        expect(manual.source).toBe('MANUAL');

        const draft = ok<{ id: number; source: string; status: string }>(
            await call('post', '/transactions', {
                description: 'HDFC SMS alert',
                date: '2026-12-02',
                status: 'DRAFT',
                source: 'AUTOMATION',
                splits: [
                    { accountId: food.id, amount: '24000' },
                    { accountId: bank.id, amount: '-24000' },
                ],
            }),
        );
        expect(draft.source).toBe('AUTOMATION');
        expect(draft.status).toBe('DRAFT');

        const openingBank = ok<{ id: number }>(
            await call('post', '/accounts', {
                name: 'Reserve Cash',
                type: 'ASSET',
                subType: 'cash',
                openingBalance: '1000',
            }),
        );
        expect(openingBank.id).toBeGreaterThan(0);

        const sources = ok<{ data: { source: string; label: string; count: number }[] }>(
            await call('get', '/transactions/sources'),
        );
        expect(sources.data.some((entry) => entry.source === 'OPENING' && entry.label === 'Opening balance')).toBe(true);
        expect(sources.data.some((entry) => entry.source === 'AUTOMATION' && entry.label === 'Automation')).toBe(true);

        const filtered = ok<{ data: { id: number; source: string }[] }>(
            await call('get', '/transactions?status=ALL&source=AUTOMATION'),
        );
        expect(filtered.data.map((row) => row.id)).toEqual([draft.id]);

        const draftsInbox = ok<{ data: { id: number }[]; total: number; bySource: { source: string; count: number }[] }>(
            await call('get', '/transactions/drafts'),
        );
        expect(draftsInbox.total).toBe(1);
        expect(draftsInbox.data[0]?.id).toBe(draft.id);
        expect(draftsInbox.bySource).toEqual([{ source: 'AUTOMATION', label: 'Automation', count: 1 }]);
    });

    it('stores loan, credit-card, and investment terms at account creation and derives EMI and due dates', async () => {
        await bootstrap();

        const homeLoan = ok<{ id: number; subType: string; loanPrincipalPaise: string; tenureMonths: number; dueDay: number }>(
            await call('post', '/accounts', {
                name: 'Home Loan',
                type: 'LIABILITY',
                subType: 'Loan',
                openingBalance: '100000',
                loanPrincipal: '100000',
                interestRate: 12,
                tenureMonths: 12,
                dueDay: 10,
            }),
        );
        expect(homeLoan.subType).toBe('loan');
        expect(homeLoan.loanPrincipalPaise).toBe('10000000');
        expect(homeLoan.tenureMonths).toBe(12);
        expect(homeLoan.dueDay).toBe(10);

        const loans = ok<{ accountId: number; emi: string; nextDue: string | null }[]>(await call('get', '/loans'));
        const summary = loans.find((row) => row.accountId === homeLoan.id);
        expect(summary).toBeTruthy();
        // 100000 at 12% p.a. over 12 months => ~8884.88
        expect(Number(summary?.emi)).toBeCloseTo(8884.88, 1);
        expect(summary?.nextDue).toMatch(/^\d{4}-\d{2}-\d{2}$/);

        const card = ok<{ id: number; subType: string; creditLimitPaise: string; statementDay: number; dueDay: number }>(
            await call('post', '/accounts', {
                name: 'Millennia Card',
                type: 'LIABILITY',
                subType: 'Credit Card',
                openingBalance: '15000',
                creditLimit: '150000',
                interestRate: 36,
                statementDay: 20,
                dueDay: 5,
            }),
        );
        expect(card.subType).toBe('credit-card');
        expect(card.creditLimitPaise).toBe('15000000');
        expect(card.statementDay).toBe(20);
        expect(card.dueDay).toBe(5);

        const cards = ok<{ accountId: number; creditLimit: string | null; statementDay: number | null; dueDay: number | null }[]>(
            await call('get', '/loans/cards'),
        );
        const cardSummary = cards.find((row) => row.accountId === card.id);
        expect(cardSummary?.creditLimit).toBe('150000.00');
        expect(cardSummary?.statementDay).toBe(20);
        expect(cardSummary?.dueDay).toBe(5);

        const holding = ok<{ id: number; symbol: string; units: number }>(
            await call('post', '/accounts', {
                name: 'Reliance',
                type: 'ASSET',
                subType: 'Stock',
                symbol: 'reliance.ns',
                units: 10,
                lastMarketPrice: 2500,
                openingBalance: '25000',
            }),
        );
        expect(holding.symbol).toBe('RELIANCE.NS');
        expect(holding.units).toBe(10);

        const nw = ok<{ netWorth: number; assets: number }[]>(await call('get', '/analytics/net-worth-history'));
        expect(nw[nw.length - 1]?.assets).toBe(3000000);
        const bs = ok<{ assets: { accountId: number; amount: string }[] }>(
            await call('get', '/reports/balance-sheet'),
        );
        const relianceRow = bs.assets.find((row) => row.accountId === holding.id);
        expect(relianceRow?.amount).toBe('25000.00');
    });

    it('seeds everyday starter accounts when initializing a fresh local session', async () => {
        useTestBackend();
        await startLocalSession('Alex');
        const accounts = ok<{ name: string }[]>(await call('get', '/accounts'));
        expect(accounts.map((a) => a.name)).toEqual([
            'Bank Account',
            'Cash',
            'Food & Dining',
            'Salary',
            'Shopping & Bills',
        ]);
    });

    it('starts empty for guided ledger setup when seedStarterAccounts is false', async () => {
        useTestBackend();
        const { hasLocalAccounts } = require('../session');
        await startLocalSession('Alex', { seedStarterAccounts: false });
        expect(await hasLocalAccounts()).toBe(false);
        const accounts = ok<{ name: string }[]>(await call('get', '/accounts'));
        expect(accounts).toEqual([]);
    });

    it('rejects negative and duplicate member shares in local split expenses (SEC-15)', async () => {
        useTestBackend();
        await startLocalSession('Alex');
        const created = ok<{ data: { id: string; members: { id: string }[] } }>(
            await call('post', '/splits/groups', {
                name: 'Trip',
                members: [{ name: 'Sam' }],
            }),
        );
        const [m1, m2] = created.data.members;
        const negRes = await call('post', `/splits/groups/${created.data.id}/expenses`, {
            description: 'Exploit',
            amountPaise: '10000',
            paidById: m1.id,
            shares: [
                { memberId: m1.id, amountPaise: '-5000' },
                { memberId: m2.id, amountPaise: '15000' },
            ],
        });
        expect(negRes.status).toBe(400);

        const dupRes = await call('post', `/splits/groups/${created.data.id}/expenses`, {
            description: 'Dup Exploit',
            amountPaise: '10000',
            paidById: m1.id,
            shares: [
                { memberId: m1.id, amountPaise: '5000' },
                { memberId: m1.id, amountPaise: '5000' },
            ],
        });
        expect(dupRes.status).toBe(400);
    });

    it('serializes 1,000 transactions, accounts, and reports in O(T) without quadratic split scans (PERF-09)', async () => {
        const { food, bank } = await bootstrap();
        const extraAccounts: number[] = [food.id];
        for (let a = 0; a < 18; a += 1) {
            const acc = ok<{ id: number }>(await call('post', '/accounts', { name: `Cat ${a}`, type: 'EXPENSE', subType: 'Food' }));
            extraAccounts.push(acc.id);
        }
        await mutate((data) => {
            for (let i = 0; i < 1000; i += 1) {
                const id = nextId(data, 'transaction');
                const iso = new Date(Date.UTC(2026, 0, 1 + (i % 90))).toISOString();
                const catId = extraAccounts[i % extraAccounts.length];
                data.transactions.push({
                    id,
                    description: `Entry ${i}`,
                    notes: null,
                    date: iso,
                    status: 'COMPLETED',
                    tags: [],
                    source: 'MANUAL',
                    sourceId: null,
                    createdAt: iso,
                    updatedAt: iso,
                });
                data.splits.push(
                    { id: nextId(data, 'split'), transactionId: id, accountId: catId, amount: 10000 },
                    { id: nextId(data, 'split'), transactionId: id, accountId: bank.id, amount: -10000 },
                );
            }
        });

        const t0 = performance.now();
        const txPage = ok<{ data: unknown[] }>(await call('get', '/transactions?limit=200'));
        const accounts = ok<unknown[]>(await call('get', '/accounts'));
        const balanceSheet = ok<{ balanced: boolean }>(await call('get', '/reports/balance-sheet?asOf=2026-12-31'));
        const cashFlow = ok<{ net: string }>(await call('get', '/reports/cash-flow?from=2026-01-01&to=2026-12-31'));
        const trial = ok<{ balanced: boolean }>(await call('get', '/reports/trial-balance?asOf=2026-12-31'));
        const pnl = ok<{ totalExpenses: string }>(await call('get', '/reports/pnl?from=2026-01-01&to=2026-12-31'));
        const elapsedMs = performance.now() - t0;
        console.info(`PERF-09 local serialization (20 acc, 1000 tx): ${elapsedMs.toFixed(2)}ms`);

        expect(txPage.data).toHaveLength(200);
        expect(accounts.length).toBeGreaterThanOrEqual(20);
        expect(balanceSheet.balanced).toBe(true);
        expect(Number(cashFlow.net)).toBeLessThan(0);
        expect(trial.balanced).toBe(true);
        expect(Number(pnl.totalExpenses)).toBeGreaterThan(0);
    });
});
