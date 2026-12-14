import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, chartOfAccounts, createUser, postTransactionViaApi, prisma, startServer, stopServer, type TestUser } from './harness';

const PROBES: Array<{
    name: string;
    method: string;
    path: (ids: Record<string, string | number>) => string;
    body?: unknown;
    okStatuses: number[];
}> = [
    { name: 'account ledger', method: 'GET', path: (i) => `/api/accounts/${i.account}/ledger`, okStatuses: [200] },
    { name: 'account export csv', method: 'GET', path: (i) => `/api/accounts/${i.account}/export`, okStatuses: [200] },
    { name: 'account rename', method: 'PUT', path: (i) => `/api/accounts/${i.account}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'account delete', method: 'DELETE', path: (i) => `/api/accounts/${i.account}`, okStatuses: [200] },
    { name: 'transaction read', method: 'GET', path: (i) => `/api/transactions/${i.transaction}`, okStatuses: [200] },
    { name: 'transaction history', method: 'GET', path: (i) => `/api/transactions/${i.transaction}/history`, okStatuses: [200] },
    { name: 'transaction update', method: 'PUT', path: (i) => `/api/transactions/${i.transaction}`, body: { description: 'hacked' }, okStatuses: [200] },
    { name: 'transaction delete', method: 'DELETE', path: (i) => `/api/transactions/${i.transaction}`, okStatuses: [200] },
    { name: 'goal read', method: 'GET', path: (i) => `/api/goals/${i.goal}`, okStatuses: [200] },
    { name: 'goal update', method: 'PATCH', path: (i) => `/api/goals/${i.goal}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'goal delete', method: 'DELETE', path: (i) => `/api/goals/${i.goal}`, okStatuses: [200] },
    { name: 'goal contribute', method: 'POST', path: (i) => `/api/goals/${i.goal}/contribute`, body: { amountPaise: '100' }, okStatuses: [200] },
    { name: 'budget read', method: 'GET', path: (i) => `/api/budgets/${i.budget}`, okStatuses: [200] },
    { name: 'budget update', method: 'PATCH', path: (i) => `/api/budgets/${i.budget}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'budget delete', method: 'DELETE', path: (i) => `/api/budgets/${i.budget}`, okStatuses: [200] },
    { name: 'budget item add', method: 'POST', path: (i) => `/api/budgets/${i.budget}/items`, body: { name: 'x', amountPaise: '100' }, okStatuses: [200, 201] },
    { name: 'recurring read', method: 'GET', path: (i) => `/api/recurring/${i.recurring}`, okStatuses: [200] },
    { name: 'recurring update', method: 'PATCH', path: (i) => `/api/recurring/${i.recurring}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'recurring delete', method: 'DELETE', path: (i) => `/api/recurring/${i.recurring}`, okStatuses: [200] },
    { name: 'recurring run-now', method: 'POST', path: (i) => `/api/recurring/${i.recurring}/run-now`, okStatuses: [200, 201] },
    { name: 'split group read', method: 'GET', path: (i) => `/api/splits/groups/${i.splitGroup}`, okStatuses: [200] },
    { name: 'split group update', method: 'PATCH', path: (i) => `/api/splits/groups/${i.splitGroup}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'split group delete', method: 'DELETE', path: (i) => `/api/splits/groups/${i.splitGroup}`, okStatuses: [200] },
    { name: 'mcp token patch', method: 'PATCH', path: (i) => `/api/mcp/tokens/${i.pat}`, body: { name: 'hacked' }, okStatuses: [200] },
    { name: 'mcp token delete', method: 'DELETE', path: (i) => `/api/mcp/tokens/${i.pat}`, okStatuses: [200] },
    { name: 'notification read', method: 'POST', path: (i) => `/api/notifications/${i.notification}/read`, okStatuses: [200] },
    { name: 'notification delete', method: 'DELETE', path: (i) => `/api/notifications/${i.notification}`, okStatuses: [200] },
    { name: 'attachment read', method: 'GET', path: (i) => `/api/attachments/${i.attachment}/file`, okStatuses: [200] },
    { name: 'attachment delete', method: 'DELETE', path: (i) => `/api/attachments/${i.attachment}`, okStatuses: [200] },
    { name: 'session delete', method: 'DELETE', path: (i) => `/api/auth/sessions/${i.session}`, body: { confirm: true }, okStatuses: [200] },
];

describe('cross-tenant probe', () => {
    let a: TestUser;
    let b: TestUser;
    const ids: Record<string, string | number> = {};

    before(async () => {
        await startServer();
        a = await createUser('probe-a');
        b = await createUser('probe-b');
        await chartOfAccounts(a);
        await chartOfAccounts(b);

        const tx = await postTransactionViaApi(a, {
            description: 'probe purchase',
            date: '2026-02-01',
            lines: [
                { accountId: a.accounts.food, amount: '2500' },
                { accountId: a.accounts.bank, amount: '-2500' },
            ],
        });
        assert.equal(tx.status, 200, JSON.stringify(tx.body));
        ids.transaction = tx.body.id;
        ids.account = a.accounts.bank;

        const goal = await prisma.goal.create({ data: { userId: a.id, name: 'probe goal', targetAmount: 10000n } });
        ids.goal = goal.id;
        const budget = await prisma.budget.create({ data: { userId: a.id, name: 'probe budget', startDate: new Date('2026-02-01') } });
        ids.budget = budget.id;
        const recurring = await prisma.recurringRule.create({
            data: {
                userId: a.id,
                name: 'probe rule',
                template: { description: 'x', lines: [{ accountId: a.accounts.rent, amountPaise: 1000 }, { accountId: a.accounts.bank, amountPaise: -1000 }] },
                rrule: 'FREQ=MONTHLY;BYMONTHDAY=1',
                startDate: new Date('2026-01-01'),
                nextRunAt: new Date('2099-01-01'),
            },
        });
        ids.recurring = recurring.id;
        const group = await prisma.splitGroup.create({ data: { userId: a.id, name: 'probe group' } });
        ids.splitGroup = group.id;
        const pat = await prisma.personalAccessToken.create({
            data: { userId: a.id, name: 'probe token', prefix: 'ft_pat_probe', tokenHash: `probe-${Date.now()}`, scopes: ['read'] },
        });
        ids.pat = pat.id;
        const notification = await prisma.notification.create({ data: { userId: a.id, type: 'SYNC', title: 'probe', body: 'probe' } });
        ids.notification = notification.id;
        const attachment = await prisma.attachment.create({
            data: { userId: a.id, transactionId: tx.body.id, filename: 'probe.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `probe-${Date.now()}.pdf` },
        });
        ids.attachment = attachment.id;
        const session = await prisma.session.create({ data: { userId: a.id, token: `probe-session-${Date.now()}` } });
        ids.session = session.id;
    });

    after(async () => {
        await stopServer();
    });

    for (const probe of PROBES) {
        it(`foreign ${probe.name} is denied`, async () => {
            const result = await api(probe.path(ids), { method: probe.method, body: probe.body, token: b.token });
            assert.ok(
                !probe.okStatuses.includes(result.status),
                `${probe.name} leaked: ${result.status} ${JSON.stringify(result.body).slice(0, 200)}`
            );
        });
    }
});
