import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { accountBalance, api, chartOfAccounts, createUser, env as harnessEnv, prisma, postTransactionViaApi, startServer, stopServer, type TestUser, BASE_URL } from './harness';

let user: TestUser;
let other: TestUser;

interface McpHandle {
    client: Client;
    close: () => Promise<void>;
}

async function connect(token: string): Promise<McpHandle> {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: 'fynd-test', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);
    return {
        client,
        close: async () => {
            await client.close().catch(() => undefined);
        },
    };
}

function textOf(result: any): Record<string, any> {
    const content = result?.content ?? [];
    const text = content.find((part: any) => part.type === 'text')?.text ?? '{}';
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`Tool answered non-JSON (isError=${result?.isError}): ${text}`);
    }
}


async function stepUpHeaders(owner: TestUser, action: string, targetId?: string): Promise<Record<string, string>> {
    const res = await api<{ stepUpToken: string }>('/api/auth/step-up', {
        method: 'POST',
        token: owner.token,
        body: { password: owner.password, action, targetId },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return { 'x-step-up': res.body.stepUpToken };
}

async function createToken(body: Record<string, unknown> = {}): Promise<{ token: string; id: string; response: any }> {
    const response = await api('/api/mcp/tokens', {
        method: 'POST',
        token: user.token,
        headers: await stepUpHeaders(user, 'mcp.token_create'),
        body: { name: 'Claude test', scopes: ['read', 'write:transactions'], writeMode: 'DRAFT', ...body },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return { token: response.body.data.token, id: response.body.data.id, response };
}

before(async () => {
    harnessEnv.PUBLIC_URL = '';
    harnessEnv.ALLOWED_HOSTS = 'ledger.example.com,mcp.example.com';
    await startServer();
    user = await createUser('mcp');
    await chartOfAccounts(user);
    other = await createUser('mcp-other');
    await chartOfAccounts(other);
});

after(async () => {
    delete harnessEnv.PUBLIC_URL;
    delete harnessEnv.ALLOWED_HOSTS;
    await stopServer();
});

describe('mcp tokens', () => {
    it('issues a token once, stores only its hash and lists it without the secret', async () => {
        const issued = await createToken();
        assert.match(issued.token, /^ft_pat_/);
        assert.equal(issued.response.body.data.setup.url.endsWith('/mcp'), true);

        const stored = await prisma.personalAccessToken.findUnique({ where: { id: issued.id } });
        assert.ok(stored);
        assert.notEqual(stored!.tokenHash, issued.token);
        assert.equal(stored!.tokenHash.length, 64);

        const list = await api('/api/mcp/tokens', { token: user.token });
        const entry = list.body.data.find((row: any) => row.id === issued.id);
        assert.ok(entry);
        assert.equal(entry.token, undefined);
        assert.equal(entry.prefix, issued.response.body.data.prefix);
    });

    it('reports the endpoint on the host the key was created from, not the internal one', async () => {
        const response = await api('/api/mcp/tokens', {
            method: 'POST',
            token: user.token,
            headers: { 'x-forwarded-host': 'ledger.example.com', 'x-forwarded-proto': 'https', ...(await stepUpHeaders(user, 'mcp.token_create')) },
            body: { name: 'Proxied host', scopes: ['read'], writeMode: 'DRAFT' },
        });
        assert.equal(response.status, 201, JSON.stringify(response.body));

        const setup = response.body.data.setup;
        assert.equal(setup.url, 'https://ledger.example.com/mcp');
        assert.equal(setup.claudeDesktop.mcpServers.fynd.url, 'https://ledger.example.com/mcp');
        assert.match(setup.claudeCode, /https:\/\/ledger\.example\.com\/mcp/);
        assert.equal(JSON.stringify(setup).includes('localhost'), false);
    });

    it('advertises exactly the tools the server registers, each with its scope', async () => {
        const { token } = await createToken();
        const handle = await connect(token);
        try {
            const { tools } = await handle.client.listTools();
            const setup = await api('/api/mcp/setup', { token: user.token });
            assert.equal(setup.status, 200, JSON.stringify(setup.body));
            const advertised = setup.body.data.tools as { name: string; access: string }[];

            assert.deepEqual(
                advertised.map((tool) => tool.name).sort(),
                tools.map((tool) => tool.name).sort()
            );
            assert.equal(new Set(advertised.map((tool) => tool.name)).size, advertised.length, 'a tool is listed twice');
            assert.equal(advertised.find((tool) => tool.name === 'create_transaction')?.access, 'write:transactions');
            assert.equal(advertised.find((tool) => tool.name === 'list_accounts')?.access, 'read');
            assert.equal(advertised.some((tool) => tool.name === 'net_worth_summary'), false);
        } finally {
            await handle.close();
        }
    });

    it('rejects requests without a valid token', async () => {
        const response = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(response.status, 401);

        const bogus = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ft_pat_not-a-real-token' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(bogus.status, 401);
    });
});

describe('mcp tools', () => {
    it('advertises the read and write tool surface', async () => {
        const { token } = await createToken();
        const handle = await connect(token);
        try {
            const tools = await handle.client.listTools();
            const names = tools.tools.map((tool) => tool.name);
            for (const expected of [
                'list_accounts',
                'search_transactions',
                'profit_loss',
                'budget_status',
                'safe_to_spend',
                'quick_add_expense',
                'create_transaction',
                'create_recurring',
                'list_drafts',
            ]) {
                assert.equal(names.includes(expected), true, `missing tool ${expected}`);
            }
            assert.equal(tools.tools.length >= 20, true);
        } finally {
            await handle.close();
        }
    });

    it('reads accounts and a balanced trial balance', async () => {
        const { token } = await createToken();
        const handle = await connect(token);
        try {
            const accounts = textOf(await handle.client.callTool({ name: 'list_accounts', arguments: {} }));
            assert.equal(accounts.accounts.length > 0, true);
            const food = accounts.accounts.find((account: any) => account.name === 'Food');
            assert.ok(food);

            const trial = textOf(await handle.client.callTool({ name: 'trial_balance', arguments: {} }));
            assert.equal(trial.balanced, true);
            assert.equal(trial.totalDebitPaise, trial.totalCreditPaise);

            const worth = textOf(await handle.client.callTool({ name: 'get_net_worth', arguments: {} }));
            assert.equal(typeof worth.netWorthPaise, 'string');
        } finally {
            await handle.close();
        }
    });

    it('creates a draft spend that appears in list_drafts and the audit log', async () => {
        const { token } = await createToken();
        const handle = await connect(token);
        try {
            const created = textOf(
                await handle.client.callTool({
                    name: 'quick_add_expense',
                    arguments: { amount: 450.5, category: 'Food', paid_from: 'HDFC Bank', description: 'Team lunch' },
                })
            );
            assert.ok(created.id, JSON.stringify(created));
            assert.equal(created.status, 'DRAFT');

            const drafts = textOf(await handle.client.callTool({ name: 'list_drafts', arguments: {} }));
            assert.equal(drafts.drafts.some((draft: any) => draft.id === created.id), true);

            const stored = await prisma.transaction.findUnique({ where: { id: created.id }, include: { splits: true } });
            assert.equal(stored!.status, 'DRAFT');
            assert.equal(stored!.source, 'MCP');
            const total = stored!.splits.reduce((sum, split) => sum + split.amount, 0n);
            assert.equal(total, 0n);
            assert.equal(stored!.splits.some((split) => split.amount === 45050n), true);

            const audit = await api('/api/mcp/audit', { token: user.token });
            const entry = audit.body.data.find((row: any) => row.tool === 'quick_add_expense' && row.summary?.includes('45050'));
            assert.ok(entry, 'expected an audit row for the write');
            assert.equal(entry.status, 'OK');
        } finally {
            await handle.close();
        }
    });

    it('honours dry runs without writing anything', async () => {
        const { token } = await createToken();
        const handle = await connect(token);
        const before = await prisma.transaction.count({ where: { userId: user.id } });
        try {
            const preview = textOf(
                await handle.client.callTool({
                    name: 'quick_add_expense',
                    arguments: { amount: 99, category: 'Food', dry_run: true },
                })
            );
            assert.equal(preview.dryRun, true);
            assert.equal(preview.wouldCreate.status, 'DRAFT');
            const after = await prisma.transaction.count({ where: { userId: user.id } });
            assert.equal(after, before);
        } finally {
            await handle.close();
        }
    });

    it('blocks writes from a read-only token and records the denial', async () => {
        const { token } = await createToken({ name: 'Read only', scopes: ['read'] });
        const handle = await connect(token);
        try {
            const result: any = await handle.client.callTool({
                name: 'quick_add_expense',
                arguments: { amount: 100, category: 'Food' },
            });
            assert.equal(result.isError, true);
            const parsed = textOf(result);
            assert.equal(parsed.code, 'SCOPE_DENIED');

            const audit = await api('/api/mcp/audit', { token: user.token });
            assert.equal(audit.body.data.some((row: any) => row.status === 'DENIED'), true);
        } finally {
            await handle.close();
        }
    });

    it('posts directly when the token is allowed to', async () => {
        const { token } = await createToken({ name: 'Direct', writeMode: 'DIRECT' });
        const handle = await connect(token);
        try {
            const created = textOf(
                await handle.client.callTool({
                    name: 'quick_add_expense',
                    arguments: { amount: 120, category: 'Food', description: 'Direct coffee', confirm_overdraft: true },
                })
            );
            assert.equal(created.status, 'COMPLETED');
            const stored = await prisma.transaction.findUnique({ where: { id: created.id } });
            assert.equal(stored!.status, 'COMPLETED');
        } finally {
            await handle.close();
        }
    });

    it('stops working after the token is revoked', async () => {
        const { token, id } = await createToken({ name: 'Short lived' });
        const handle = await connect(token);
        await handle.close();

        const revoked = await api(`/api/mcp/tokens/${id}`, { method: 'DELETE', token: user.token });
        assert.equal(revoked.status, 200);

        const response = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(response.status, 401);
    });

    it('cannot read another user’s transaction', async () => {
        const otherSpend = await postTransactionViaApi(other, {
            description: 'Other user lunch',
            date: new Date().toISOString().slice(0, 10),
            lines: [
                { accountId: other.accounts.food, amount: '5000' },
                { accountId: other.accounts.bank, amount: '-5000' },
            ],
        });
        assert.equal(otherSpend.status, 200, JSON.stringify(otherSpend.body));
        const otherTx = await prisma.transaction.findFirst({
            where: { userId: other.id },
            orderBy: { id: 'desc' },
            select: { id: true },
        });
        assert.ok(otherTx);

        const { token } = await createToken();
        const handle = await connect(token);
        try {
            const result: any = await handle.client.callTool({
                name: 'get_transaction',
                arguments: { id: otherTx.id },
            });
            assert.equal(result.isError, true);
            assert.match(textOf(result).error, /not found/i);
        } finally {
            await handle.close();
        }
    });
});

interface GoldenCase {
    question: string;
    tool: string;
    args: Record<string, unknown>;
    check: (payload: any) => string | null | Promise<string | null>;
}

async function issueToken(owner: TestUser, name: string): Promise<string> {
    const response = await api('/api/mcp/tokens', {
        method: 'POST',
        token: owner.token,
        headers: await stepUpHeaders(owner, 'mcp.token_create'),
        body: { name, scopes: ['read', 'write:transactions'], writeMode: 'DRAFT' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data.token;
}

describe('mcp evaluation', () => {
    it('answers a golden set of ledger questions with the right tool and the right figures', async () => {
        const evalUser = await createUser('mcp-eval');
        await chartOfAccounts(evalUser);

        const today = new Date().toISOString().slice(0, 10);
        const month = today.slice(0, 7);
        const seeds = [
            { description: 'Team lunch', lines: [{ accountId: evalUser.accounts.food, amount: '120000' }, { accountId: evalUser.accounts.bank, amount: '-120000' }] },
            { description: 'Petrol top-up', lines: [{ accountId: evalUser.accounts.food, amount: '30000' }, { accountId: evalUser.accounts.bank, amount: '-30000' }] },
            { description: 'November rent', lines: [{ accountId: evalUser.accounts.rent, amount: '800000' }, { accountId: evalUser.accounts.bank, amount: '-800000' }] },
            { description: 'Salary credit', lines: [{ accountId: evalUser.accounts.salary, amount: '-5000000' }, { accountId: evalUser.accounts.bank, amount: '5000000' }] },
        ];
        for (const seed of seeds) {
            const posted = await postTransactionViaApi(evalUser, { description: seed.description, date: today, lines: seed.lines });
            assert.equal(posted.status, 200, JSON.stringify(posted.body));
        }

        // Expected answers come from the postings themselves, not from the MCP tools.
        const expectedFood = await accountBalance(evalUser, evalUser.accounts.food);
        const expectedRent = await accountBalance(evalUser, evalUser.accounts.rent);
        const expectedIncome = -(await accountBalance(evalUser, evalUser.accounts.salary));
        const expectedBank = await accountBalance(evalUser, evalUser.accounts.bank);
        const expectedNetWorth = expectedBank + (await accountBalance(evalUser, evalUser.accounts.cash));
        const expectedExpense = expectedFood + expectedRent;

        let handle: McpHandle;

        const cases: GoldenCase[] = [
            {
                question: 'How much did I spend on food this month?',
                tool: 'spending_by_category',
                args: { month },
                check: (payload) => {
                    const food = payload.categories?.find((row: any) => row.name === 'Food');
                    if (!food) return 'Food is missing from the category breakdown';
                    if (food.spentPaise !== expectedFood.toString()) return `Food spent ${food.spentPaise}, expected ${expectedFood.toString()}`;
                    if (payload.totalPaise !== expectedExpense.toString()) return `total ${payload.totalPaise}, expected ${expectedExpense.toString()}`;
                    return null;
                },
            },
            {
                question: 'What did I spend on rent?',
                tool: 'search_transactions',
                args: { category: 'Rent' },
                check: (payload) => {
                    if (payload.count !== 1) return `found ${payload.count} rent transactions, expected 1`;
                    const row = payload.transactions[0];
                    if (row.description !== 'November rent') return `wrong row: ${row.description}`;
                    if (row.amountPaise !== expectedRent.toString()) return `rent amount ${row.amountPaise}, expected ${expectedRent.toString()}`;
                    return null;
                },
            },
            {
                question: 'What is my net worth today?',
                tool: 'get_net_worth',
                args: {},
                check: (payload) =>
                    payload.netWorthPaise === expectedNetWorth.toString()
                        ? null
                        : `net worth ${payload.netWorthPaise}, expected ${expectedNetWorth.toString()}`,
            },
            {
                question: 'What did I earn this month?',
                tool: 'monthly_summary',
                args: {},
                check: (payload) => {
                    if (payload.incomePaise !== expectedIncome.toString()) return `income ${payload.incomePaise}, expected ${expectedIncome.toString()}`;
                    if (payload.expensePaise !== expectedExpense.toString()) return `expense ${payload.expensePaise}, expected ${expectedExpense.toString()}`;
                    return null;
                },
            },
            {
                question: 'How much is in my HDFC Bank account?',
                tool: 'get_account_balance',
                args: { account: 'HDFC Bank' },
                check: (payload) => {
                    const expected = expectedBank.toString();
                    return payload.balancePaise === expected ? null : `balance ${payload.balancePaise}, expected ${expected}`;
                },
            },
            {
                question: 'Give me my profit and loss for this month.',
                tool: 'profit_loss',
                args: { month },
                check: (payload) => {
                    if (payload.totalIncomePaise !== expectedIncome.toString()) return `income ${payload.totalIncomePaise}`;
                    if (payload.totalExpensePaise !== expectedExpense.toString()) return `expense ${payload.totalExpensePaise}`;
                    if (payload.netPaise !== (expectedIncome - expectedExpense).toString()) return `net ${payload.netPaise}`;
                    return null;
                },
            },
            {
                question: 'Am I within my budget?',
                tool: 'budget_status',
                args: {},
                check: (payload) => (Array.isArray(payload.plans) ? null : 'plans is not a list'),
            },
            {
                question: 'Show my recurring bills.',
                tool: 'list_recurring',
                args: {},
                check: (payload) => (Array.isArray(payload.rules) ? null : 'rules is not a list'),
            },
            {
                question: 'Log ₹450 for petrol.',
                tool: 'quick_add_expense',
                args: { amount: 450, category: 'Food', description: 'Petrol' },
                check: async (payload) => {
                    if (payload.status !== 'DRAFT') return `status ${payload.status}, expected DRAFT`;
                    const stored = await prisma.transaction.findUnique({ where: { id: payload.id }, include: { splits: true } });
                    if (!stored) return 'the draft was not stored';
                    if (stored.source !== 'MCP') return `source ${stored.source}, expected MCP`;
                    if (!stored.splits.some((split) => split.amount === 45000n)) return 'the draft is missing its 450.00 split';
                    const drafts = textOf(await handle.client.callTool({ name: 'list_drafts', arguments: {} }));
                    return drafts.drafts.some((draft: any) => draft.id === payload.id) ? null : 'the draft is not listed by list_drafts';
                },
            },
        ];

        handle = await connect(await issueToken(evalUser, 'Evaluation'));
        const results: { question: string; tool: string; ok: boolean; ms: number; reason?: string }[] = [];
        try {
            for (const item of cases) {
                const started = performance.now();
                let reason: string | null;
                try {
                    const result: any = await handle.client.callTool({ name: item.tool, arguments: item.args });
                    reason = result.isError ? `tool error: ${textOf(result).error ?? 'unknown'}` : await item.check(textOf(result));
                } catch (error: any) {
                    reason = error?.message ?? 'the call failed';
                }
                results.push({ question: item.question, tool: item.tool, ok: reason === null, ms: Math.round(performance.now() - started), reason: reason ?? undefined });
            }
        } finally {
            await handle.close();
        }

        const latencies = results.map((row) => row.ms).sort((a, b) => a - b);
        const passed = results.filter((row) => row.ok).length;
        console.log(
            `mcp eval: ${passed}/${results.length} passed (${Math.round((passed / results.length) * 100)}%) · p50 ${latencies[Math.floor(latencies.length / 2)]}ms · max ${latencies[latencies.length - 1]}ms`
        );
        for (const failure of results.filter((row) => !row.ok)) console.log(`  fail: ${failure.question} -> ${failure.tool}: ${failure.reason}`);
        assert.deepEqual(results.filter((row) => !row.ok), [], 'every golden question should be answered correctly');

        const audit = await api('/api/mcp/audit', { token: evalUser.token });
        for (const tool of new Set(cases.map((item) => item.tool))) {
            assert.equal(
                audit.body.data.some((row: any) => row.tool === tool && row.status === 'OK'),
                true,
                `no OK audit trace recorded for ${tool}`
            );
        }
    });
});

describe('mcp feature tools', () => {
    it('sets up a budget plan, reads its progress and adjusts one line', async () => {
        const { token } = await createToken({ writeMode: 'DIRECT' });
        const handle = await connect(token);
        try {
            const created = textOf(await handle.client.callTool({
                name: 'create_budget',
                arguments: {
                    name: 'Household plan',
                    mode: 'PERCENT',
                    lines: [
                        { account: 'Food', percent: 40, rollover: true },
                        { account: 'Rent', percent: 30 },
                    ],
                },
            }));
            assert.equal(created.name, 'Household plan');
            assert.equal(created.lines.length, 2);
            assert.equal(created.lines.some((line: any) => line.percent === 40), true);

            const read = textOf(await handle.client.callTool({ name: 'get_budget', arguments: { budget: created.id } }));
            assert.equal(read.name, 'Household plan');
            const food = read.lines.find((line: any) => line.accountIds.includes(user.accounts.food));
            assert.ok(food, 'the food line should be on the plan');

            const limited = textOf(await handle.client.callTool({
                name: 'set_budget_limit',
                arguments: { budget: created.id, category: 'Food', percent: 55 },
            }));
            assert.equal(limited.line.percent, 55);

            const listed = textOf(await handle.client.callTool({ name: 'list_budgets', arguments: {} }));
            const plan = listed.find((row: any) => row.id === created.id);
            assert.equal(plan.lines.find((line: any) => line.accountIds.includes(user.accounts.food)).percent, 55);

            const removed = textOf(await handle.client.callTool({ name: 'delete_budget', arguments: { budget: created.id } }));
            assert.equal(removed.deleted, 'Household plan');
            const after = textOf(await handle.client.callTool({ name: 'list_budgets', arguments: {} }));
            assert.equal(after.some((row: any) => row.id === created.id), false);
        } finally {
            await handle.close();
        }
    });

    it('creates a goal, moves real money into it and schedules a contribution', async () => {
        const { token } = await createToken({ writeMode: 'DIRECT' });
        const handle = await connect(token);
        const bankBefore = await accountBalance(user, user.accounts.bank);
        try {
            const goal = textOf(await handle.client.callTool({
                name: 'create_goal',
                arguments: { name: 'New laptop', target_amount: 50000, account: 'HDFC Bank', target_date: '2027-06-30' },
            }));
            assert.equal(goal.name, 'New laptop');

            const contributed = textOf(await handle.client.callTool({
                name: 'contribute_to_goal',
                arguments: { goal: 'New laptop', amount: 2500, from_account: 'Cash', date: '2026-12-05', confirm_overdraft: true },
            }));
            assert.equal(contributed.progressPaise, '250000');
            const bankAfter = await accountBalance(user, user.accounts.bank);
            assert.equal(bankAfter - bankBefore, 250000n);

            const detail = textOf(await handle.client.callTool({ name: 'get_goal', arguments: { goal: 'New laptop' } }));
            assert.equal(detail.targetAmount, '5000000');
            assert.equal(detail.history.length > 0, true);

            const scheduled = textOf(await handle.client.callTool({
                name: 'schedule_goal_contribution',
                arguments: { goal: 'New laptop', amount: 1000, day_of_month: 5, from_account: 'Cash' },
            }));
            assert.match(scheduled.rule.rrule, /FREQ=MONTHLY/);
            const stored = await prisma.goal.findFirst({ where: { userId: user.id, name: 'New laptop' } });
            assert.equal(stored?.recurringRuleId, scheduled.rule.id);

            const updated = textOf(await handle.client.callTool({
                name: 'update_goal',
                arguments: { goal: 'New laptop', target_amount: 60000, name: 'New laptop and dock' },
            }));
            assert.equal(updated.name, 'New laptop and dock');
            assert.equal(updated.targetAmount, '6000000');

            const listed = textOf(await handle.client.callTool({ name: 'list_goals', arguments: {} }));
            assert.equal(listed.some((row: any) => row.name === 'New laptop and dock'), true);

            const archived = textOf(await handle.client.callTool({ name: 'delete_goal', arguments: { goal: 'New laptop and dock' } }));
            assert.equal(archived.archived, 'New laptop and dock');
            const after = textOf(await handle.client.callTool({ name: 'list_goals', arguments: {} }));
            assert.equal(after.some((row: any) => row.name === 'New laptop and dock'), false);
        } finally {
            await handle.close();
        }
    });

    it('moves money between accounts and records an investment trade', async () => {
        const { token } = await createToken({ writeMode: 'DIRECT' });
        const handle = await connect(token);
        const bankBefore = await accountBalance(user, user.accounts.bank);
        const cashBefore = await accountBalance(user, user.accounts.cash);
        try {
            const transfer = textOf(await handle.client.callTool({
                name: 'transfer_between_accounts',
                arguments: { from: 'HDFC Bank', to: 'Cash', amount: 300, date: '2026-12-05', confirm_overdraft: true },
            }));
            assert.equal(transfer.from, 'HDFC Bank');
            assert.equal(await accountBalance(user, user.accounts.bank), bankBefore - 30000n);
            assert.equal(await accountBalance(user, user.accounts.cash), cashBefore + 30000n);

            const holding = textOf(await handle.client.callTool({
                name: 'create_account',
                arguments: { name: 'Nifty index fund', type: 'ASSET', subtype: 'Mutual Fund', units: 0, market_price: 100 },
            }));
            assert.equal(holding.type, 'ASSET');

            const trade = textOf(await handle.client.callTool({
                name: 'record_investment_trade',
                arguments: { account: 'Nifty index fund', units: 10, price: 100, side: 'BUY', cash_account: 'HDFC Bank', date: '2026-12-05', confirmOverdraft: true },
            }));
            assert.equal(trade.value, '1000.00');
            assert.equal(trade.unitsAfter, 10);
            assert.equal(await accountBalance(user, user.accounts.bank), bankBefore - 30000n - 100000n);

            const priced = textOf(await handle.client.callTool({
                name: 'set_investment_price',
                arguments: { account: 'Nifty index fund', price: 120 },
            }));
            assert.equal(priced.lastMarketPrice, '120');

            const portfolio = textOf(await handle.client.callTool({ name: 'investment_portfolio', arguments: {} }));
            assert.equal(JSON.stringify(portfolio).includes('Nifty index fund'), true);
        } finally {
            await handle.close();
        }
    });

    it('lists debts with a repayment schedule and reports net worth', async () => {
        const { token } = await createToken({ writeMode: 'DIRECT' });
        const handle = await connect(token);
        try {
            await handle.client.callTool({
                name: 'create_account',
                arguments: { name: 'Car loan', type: 'LIABILITY', subtype: 'Loan', opening_balance: 100000, interest_rate: 12, due_date: '2028-12-31' },
            });

            const debts = textOf(await handle.client.callTool({ name: 'list_debts', arguments: {} }));
            assert.equal(debts.loans.some((loan: any) => JSON.stringify(loan).includes('Car loan')), true);

            const schedule = textOf(await handle.client.callTool({
                name: 'loan_schedule',
                arguments: { account: 'Car loan', months: 12 },
            }));
            assert.equal(schedule.schedule.length > 0, true);
            assert.equal(schedule.months > 0, true);

            const worth = textOf(await handle.client.callTool({ name: 'net_worth_breakdown', arguments: {} }));
            assert.equal(typeof worth.netWorth.formatted, 'string');
            assert.match(worth.netWorth.formatted, /^₹/);
            assert.equal(typeof worth.netWorth.paise, 'string');
            assert.equal(worth.accounts.some((row: any) => row.name === 'Car loan'), true);

            const history = textOf(await handle.client.callTool({
                name: 'account_history',
                arguments: { account: 'HDFC Bank', period: 'month' },
            }));
            assert.equal(history.points.length > 0, true);

            const insights = textOf(await handle.client.callTool({ name: 'financial_insights', arguments: {} }));
            assert.equal(Array.isArray(insights.insights), true);
        } finally {
            await handle.close();
        }
    });

    it('records a shared expense and settles it between members', async () => {
        const { token } = await createToken({ writeMode: 'DIRECT' });
        const handle = await connect(token);
        try {
            const group = textOf(await handle.client.callTool({
                name: 'create_shared_group',
                arguments: { name: 'Flatmates', members: ['Ravi'] },
            }));
            assert.equal(group.name, 'Flatmates');

            const expense = textOf(await handle.client.callTool({
                name: 'add_shared_expense',
                arguments: { group: 'Flatmates', description: 'Pizza night', amount: 1000, paid_by: 'mcp', split_with: ['mcp', 'Ravi'], date: '2026-12-05' },
            }));
            assert.equal(expense.amount, '1000.00');

            const detail = textOf(await handle.client.callTool({ name: 'get_shared_group', arguments: { group: 'Flatmates' } }));
            const ravi = detail.members.find((member: any) => member.name === 'Ravi');
            assert.equal(ravi.net, '-500.00');
            assert.equal(detail.settlePlan.length, 1);
            assert.equal(detail.settlePlan[0].amount, '500.00');

            const settled = textOf(await handle.client.callTool({
                name: 'record_split_settlement',
                arguments: { group: 'Flatmates', from: 'Ravi', to: 'mcp', amount: 500 },
            }));
            assert.equal(settled.amount, '500.00');

            const after = textOf(await handle.client.callTool({ name: 'get_shared_group', arguments: { group: 'Flatmates' } }));
            assert.equal(after.members.find((member: any) => member.name === 'Ravi').net, '0.00');

            const people = textOf(await handle.client.callTool({ name: 'list_split_people', arguments: {} }));
            assert.equal(Array.isArray(people), true);
        } finally {
            await handle.close();
        }
    });
});

describe('mcp key editing, deletion, and audit log controls', () => {
    it('edits permissions of an issued key and applies them on the next call', async () => {
        const { token, id } = await createToken({
            name: 'Initially read-only',
            scopes: ['read'],
            writeMode: 'DRAFT',
            expiresInDays: 30,
        });

        const handle1 = await connect(token);
        try {
            const denied: any = await handle1.client.callTool({
                name: 'quick_add_expense',
                arguments: { amount: 100, category: 'Food' },
            });
            assert.equal(denied.isError, true);
            assert.equal(textOf(denied).code, 'SCOPE_DENIED');
        } finally {
            await handle1.close();
        }

        const patched = await api(`/api/mcp/tokens/${id}`, {
            method: 'PATCH',
            token: user.token,
            headers: await stepUpHeaders(user, 'mcp.token_escalate', id),
            body: {
                name: 'Upgraded direct key',
                scopes: ['read', 'write:transactions'],
                writeMode: 'DIRECT',
                accountAllowList: [user.accounts.bank],
                expiresInDays: null,
            },
        });
        assert.equal(patched.status, 200, JSON.stringify(patched.body));
        assert.equal(patched.body.data.name, 'Upgraded direct key');
        assert.deepEqual(patched.body.data.scopes, ['read', 'write:transactions']);
        assert.equal(patched.body.data.writeMode, 'DIRECT');
        assert.deepEqual(patched.body.data.accountAllowList, [user.accounts.bank]);
        assert.notEqual(patched.body.data.expiresAt, null, 'expiry can be extended but never removed (M6)');

        const foreignPatch = await api(`/api/mcp/tokens/${id}`, {
            method: 'PATCH',
            token: user.token,
            headers: await stepUpHeaders(user, 'mcp.token_escalate', id),
            body: { accountAllowList: [other.accounts.bank] },
        });
        assert.equal(foreignPatch.status, 400);

        const handle2 = await connect(token);
        try {
            const direct: any = await handle2.client.callTool({
                name: 'quick_add_expense',
                arguments: { amount: 250, category: 'Food', paid_from: 'HDFC Bank' },
            });
            assert.equal(direct.isError, undefined);
            assert.equal(textOf(direct).status, 'COMPLETED');
        } finally {
            await handle2.close();
        }

        await api(`/api/mcp/tokens/${id}`, { method: 'DELETE', token: user.token });
        const revokedPatch = await api(`/api/mcp/tokens/${id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: 'Should fail' },
        });
        assert.equal(revokedPatch.status, 400);
    });

    it('permanently deletes a key from the database when permanent=true', async () => {
        const { token, id } = await createToken({ name: 'Disposable key' });
        const del = await api(`/api/mcp/tokens/${id}?permanent=true`, {
            method: 'DELETE',
            token: user.token,
            headers: await stepUpHeaders(user, 'mcp.token_delete', id),
        });
        assert.equal(del.status, 200);
        assert.equal(del.body.data.deleted, true);

        const row = await prisma.personalAccessToken.findUnique({ where: { id } });
        assert.equal(row, null);

        const list = await api('/api/mcp/tokens', { token: user.token });
        assert.equal(list.body.data.some((entry: any) => entry.id === id), false);

        const mcpCall = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(mcpCall.status, 401);
    });

    it('toggles audit logging and clears audit logs for the current user only', async () => {
        const { token } = await createToken({ name: 'Logged key' });
        const otherTokenRes = await api('/api/mcp/tokens', {
            method: 'POST',
            token: other.token,
            headers: await stepUpHeaders(other, 'mcp.token_create'),
            body: { name: 'Other user key', scopes: ['read'], writeMode: 'DRAFT' },
        });
        const otherHandle = await connect(otherTokenRes.body.data.token);
        try {
            await otherHandle.client.callTool({ name: 'list_accounts', arguments: {} });
        } finally {
            await otherHandle.close();
        }

        const otherLogsBefore = await prisma.mcpAuditLog.count({ where: { userId: other.id } });
        assert.equal(otherLogsBefore > 0, true);

        const cleared = await api('/api/mcp/audit', { method: 'DELETE', token: user.token });
        assert.equal(cleared.status, 200);
        // M5: clearing tombstones — payloads are wiped but rows (and the
        // tombstone record itself) remain as evidence.
        const visible = await prisma.mcpAuditLog.count({ where: { userId: user.id, deletedAt: null } });
        assert.equal(visible, 1, 'only the audit.tombstone record stays visible');
        const tombstoned = await prisma.mcpAuditLog.findMany({ where: { userId: user.id, deletedAt: { not: null } } });
        assert.ok(tombstoned.length > 0);
        assert.ok(tombstoned.every((row) => JSON.stringify(row.args) === '{}'));
        assert.equal(await prisma.mcpAuditLog.count({ where: { userId: other.id } }), otherLogsBefore);

        const disabled = await api('/api/mcp/settings', {
            method: 'PATCH',
            token: user.token,
            body: { auditEnabled: false },
        });
        assert.equal(disabled.status, 200);
        assert.equal(disabled.body.data.auditEnabled, false);

        const handle = await connect(token);
        try {
            await handle.client.callTool({ name: 'list_accounts', arguments: {} });
            // The toggle itself is audited (M5); reads are not while disabled.
            assert.equal(await prisma.mcpAuditLog.count({ where: { userId: user.id, deletedAt: null } }), 2);

            const reenabled = await api('/api/mcp/settings', {
                method: 'PATCH',
                token: user.token,
                body: { auditEnabled: true },
            });
            assert.equal(reenabled.status, 200);
            assert.equal(reenabled.body.data.auditEnabled, true);

            await handle.client.callTool({ name: 'list_accounts', arguments: {} });
            assert.equal(await prisma.mcpAuditLog.count({ where: { userId: user.id, deletedAt: null } }), 4);
        } finally {
            await handle.close();
        }
    });

    it('creates a key with the default expiry when expiresInDays is null (M6: keys always expire)', async () => {
        const res = await api('/api/mcp/tokens', {
            method: 'POST',
            token: user.token,
            headers: await stepUpHeaders(user, 'mcp.token_create'),
            body: { name: 'Never expires', scopes: ['read'], writeMode: 'DRAFT', expiresInDays: null },
        });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.ok(res.body.data.expiresAt, 'a key never gets a null expiry');
        assert.ok(new Date(res.body.data.expiresAt).getTime() > Date.now(), 'expiry lands in the future');
    });

    it('supports MCP OAuth 2.1 discovery, DCR, PKCE authorize, token exchange, refresh and revoke', async () => {
        const unauth = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
        });
        assert.equal(unauth.status, 401);
        assert.match(unauth.headers.get('www-authenticate') ?? '', /resource_metadata=/);

        const prm = await fetch(`${BASE_URL}/.well-known/oauth-protected-resource/mcp`);
        assert.equal(prm.status, 200);
        const prmBody = (await prm.json()) as { resource: string; authorization_servers: string[] };
        assert.equal(prmBody.resource.endsWith('/mcp'), true);

        const asMeta = await fetch(`${BASE_URL}/.well-known/oauth-authorization-server`);
        assert.equal(asMeta.status, 200);
        const asBody = (await asMeta.json()) as { registration_endpoint: string; authorization_endpoint: string; token_endpoint: string };
        assert.equal(asBody.registration_endpoint.endsWith('/register'), true);

        const reg = await fetch(`${BASE_URL}/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                client_name: 'ChatGPT Test',
                redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'none',
            }),
        });
        assert.equal(reg.status, 201);
        const client = (await reg.json()) as { client_id: string };

        const verifier = crypto.randomBytes(32).toString('base64url');
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

        const authPage = await fetch(
            `${BASE_URL}/authorize?response_type=code&client_id=${encodeURIComponent(client.client_id)}&redirect_uri=${encodeURIComponent('https://chatgpt.com/connector_platform_oauth_redirect')}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&scope=read&state=abc123`
        );
        assert.equal(authPage.status, 200);
        const csrfCookie = (authPage.headers.get('set-cookie') ?? '').split(';')[0];
        assert.ok(csrfCookie.startsWith('fynd_oauth_csrf='), 'expected fynd_oauth_csrf cookie on /authorize');
        const html = await authPage.text();
        const tokenMatch = html.match(/name="request_token"\s+value="([^"]+)"/);
        assert.ok(tokenMatch, 'expected hidden request_token input on consent page');

        const confirm = await fetch(`${BASE_URL}/authorize/confirm`, {
            method: 'POST',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                cookie: csrfCookie,
            },
            redirect: 'manual',
            body: new URLSearchParams({
                request_token: tokenMatch[1],
                decision: 'approve',
                email: user.email,
                password: user.password,
                access_scope: 'read',
                write_mode: 'DRAFT',
            }),
        });
        assert.equal(confirm.status, 302);
        const location = new URL(confirm.headers.get('location')!);
        assert.equal(location.searchParams.get('state'), 'abc123');
        const code = location.searchParams.get('code')!;
        assert.ok(code);

        const tokenRes = await fetch(`${BASE_URL}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                client_id: client.client_id,
                code,
                code_verifier: verifier,
                redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
            }),
        });
        assert.equal(tokenRes.status, 200);
        const tokens = (await tokenRes.json()) as { access_token: string; refresh_token: string; token_type: string };
        assert.equal(tokens.token_type, 'Bearer');
        assert.match(tokens.access_token, /^ft_pat_/);
        assert.ok(tokens.refresh_token);

        const handle = await connect(tokens.access_token);
        try {
            const accountsRes = await handle.client.callTool({ name: 'list_accounts', arguments: {} });
            assert.equal(Boolean(accountsRes.isError), false);
        } finally {
            await handle.close();
        }

        const refreshedRes = await fetch(`${BASE_URL}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                client_id: client.client_id,
                refresh_token: tokens.refresh_token,
            }),
        });
        assert.equal(refreshedRes.status, 200);
        const refreshed = (await refreshedRes.json()) as { access_token: string };
        assert.match(refreshed.access_token, /^ft_pat_/);

        const revokeRes = await fetch(`${BASE_URL}/revoke`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: client.client_id,
                token: refreshed.access_token,
            }),
        });
        assert.equal(revokeRes.status, 200);
    });

    it('advertises https discovery URLs under proxy headers, sanitizes empty metadata on DCR, and supports pre-registered OAuth clients', async () => {
        for (const path of [
            '/.well-known/oauth-authorization-server',
            '/.well-known/oauth-authorization-server/mcp',
            '/.well-known/openid-configuration',
            '/.well-known/openid-configuration/mcp',
        ]) {
            const metaRes = await fetch(`${BASE_URL}${path}`, {
                headers: { 'x-forwarded-host': 'mcp.example.com', 'x-forwarded-proto': 'https', ...(await stepUpHeaders(user, 'mcp.oauth_client_create')) },
            });
            assert.equal(metaRes.status, 200, `${path} returned ${metaRes.status}`);
            const meta = (await metaRes.json()) as { registration_endpoint: string; authorization_endpoint: string };
            assert.equal(meta.registration_endpoint, 'https://mcp.example.com/register');
            assert.equal(meta.authorization_endpoint, 'https://mcp.example.com/authorize');
        }

        const sanitizedDcr = await fetch(`${BASE_URL}/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
            body: JSON.stringify({
                client_name: 'ChatGPT Connector',
                redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
                client_uri: '',
                logo_uri: '',
                scope: '',
            }),
        });
        assert.equal(sanitizedDcr.status, 201, JSON.stringify(await sanitizedDcr.clone().text()));

        const preReg = await api('/api/mcp/oauth-clients', {
            method: 'POST',
            token: user.token,
            headers: { 'x-forwarded-host': 'mcp.example.com', 'x-forwarded-proto': 'https', ...(await stepUpHeaders(user, 'mcp.oauth_client_create')) },
            body: { name: 'Manual ChatGPT' },
        });
        assert.equal(preReg.status, 201, JSON.stringify(preReg.body));
        assert.ok(preReg.body.data.clientId);
        assert.ok(preReg.body.data.clientSecret);
        assert.equal(preReg.body.data.authorizationUrl, 'https://mcp.example.com/authorize');
    });
});
