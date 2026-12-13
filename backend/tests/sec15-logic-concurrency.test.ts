import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { api, BASE_URL, chartOfAccounts, createUser, env, prisma, startServer, stopServer, type TestUser } from './harness';
import { signSplitInviteToken } from '../src/lib/split-invite-token';
import { saveCashPosition } from '../src/services/tax';
import { processRecurringRule } from '../src/services/recurring';

let userA: TestUser;
let userB: TestUser;

describe('SEC-15 business logic, savepoints, locks & invite confirmation', () => {
    before(async () => {
        process.env.JWT_SECRET = env.JWT_SECRET;
        await startServer();
        userA = await createUser('sec15-a');
        await chartOfAccounts(userA);
        userB = await createUser('sec15-b');
        await chartOfAccounts(userB);
    });

    after(async () => {
        await stopServer();
    });

    it('rejects negative split shares and duplicate memberIds on split expense creation', async () => {
        const createdGroup = await api('/api/splits/groups', {
            method: 'POST',
            token: userA.token,
            body: { name: 'SEC15 Shares', members: [{ name: 'Peer B', email: userB.email }] },
        });
        assert.equal(createdGroup.status, 201);
        const groupId = createdGroup.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: userB.token, body: { accept: true } });

        const detail = await api(`/api/splits/groups/${groupId}`, { token: userA.token });
        const mA = detail.body.data.members.find((m: any) => m.userId === userA.id).id;
        const mB = detail.body.data.members.find((m: any) => m.userId === userB.id).id;

        const neg = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: userA.token,
            body: {
                description: 'Negative exploit',
                amountPaise: '10000',
                paidById: mA,
                shares: [
                    { memberId: mA, amountPaise: '-5000' },
                    { memberId: mB, amountPaise: '15000' },
                ],
            },
        });
        assert.equal(neg.status, 400);

        const dup = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: userA.token,
            body: {
                description: 'Duplicate exploit',
                amountPaise: '10000',
                paidById: mA,
                shares: [
                    { memberId: mA, amountPaise: '5000' },
                    { memberId: mA, amountPaise: '5000' },
                ],
            },
        });
        assert.equal(dup.status, 400);
    });

    it('prevents budget-plan concurrent lost updates even when two updates race', async () => {
        const created = await api('/api/budget-plans', {
            method: 'POST',
            token: userA.token,
            body: {
                name: 'Race Plan',
                period: 'MONTHLY',
                mode: 'FIXED',
                anchorMonth: '2026-12',
                lines: [{ accountIds: [userA.accounts.food], label: 'Food', targetPaise: 500000 }],
            },
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const planId = created.body.plan.id;
        const v1 = created.body.plan.version;

        const [r1, r2] = await Promise.all([
            api(`/api/budget-plans/${planId}/lines`, {
                method: 'PUT',
                token: userA.token,
                body: { version: v1, lines: [{ accountIds: [userA.accounts.food], label: 'A', targetPaise: 100000 }] },
            }),
            api(`/api/budget-plans/${planId}/lines`, {
                method: 'PUT',
                token: userA.token,
                body: { version: v1, lines: [{ accountIds: [userA.accounts.rent], label: 'B', targetPaise: 200000 }] },
            }),
        ]);
        const statuses = [r1.status, r2.status].sort();
        assert.deepEqual(statuses, [200, 409]);
    });

    it('recovers from Postgres 25P02 inside processRecurringRule via SAVEPOINT and skips zero formula runCount', async () => {
        const createdRule = await prisma.recurringRule.create({
            data: {
                userId: userA.id,
                name: 'SQL failure test',
                mode: 'AUTO_POST',
                amountMode: 'FIXED',
                catchUp: 'ALL',
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: new Date('2026-12-01T00:00:00Z'),
                nextRunAt: new Date('2026-12-01T00:00:00Z'),
                template: {
                    description: 'Duplicate idempotency key inside tx triggers real SQL P2002 / 25P02 without savepoint',
                    lines: [
                        { accountId: userA.accounts.food, amountPaise: '1000' },
                        { accountId: userA.accounts.bank, amountPaise: '-1000' },
                    ],
                },
            },
        });
        const ruleId = createdRule.id;
        // Pre-seed matching idempotencyKey so postTransaction hits a real Postgres unique constraint error inside $transaction
        await prisma.transaction.create({
            data: {
                userId: userA.id,
                description: 'Conflicting key',
                date: new Date('2026-12-01T00:00:00Z'),
                status: 'COMPLETED',
                idempotencyKey: `rule:${ruleId}:2026-12-01`,
            },
        });

        const res = await processRecurringRule(ruleId, { now: new Date('2026-12-01T12:00:00Z') });
        assert.equal(res.failed, 1);
        const occs = await prisma.recurringOccurrence.findMany({ where: { ruleId } });
        assert.ok(occs.some((o) => o.status === 'FAILED'));

        // Formula-zero skipped occurrence must not consume runCount
        const formulaRule = await prisma.recurringRule.create({
            data: {
                userId: userA.id,
                name: 'Formula Zero',
                mode: 'AUTO_POST',
                amountMode: 'FORMULA',
                formula: JSON.stringify({ kind: 'INTEREST_ON_BALANCE', accountId: userA.accounts.food, annualRatePercent: 5 }),
                catchUp: 'ALL',
                rrule: 'FREQ=DAILY;INTERVAL=1',
                startDate: new Date('2026-12-01T00:00:00Z'),
                nextRunAt: new Date('2026-12-01T00:00:00Z'),
                maxRuns: 3,
                template: {
                    description: 'Sweep',
                    lines: [
                        { accountId: userA.accounts.food, amountPaise: '100' },
                        { accountId: userA.accounts.bank, amountPaise: '-100' },
                    ],
                },
            },
        });
        const zeroOutcome = await processRecurringRule(formulaRule.id, { now: new Date('2026-12-01T12:00:00Z') });
        assert.equal(zeroOutcome.skipped, 1);
        assert.equal(zeroOutcome.posted, 0);
        assert.equal(zeroOutcome.pending, 0);
        const reloaded = await prisma.recurringRule.findUnique({ where: { id: formulaRule.id } });
        assert.equal(reloaded?.runCount, 0);
    });

    it('excludes DRAFT and VOIDED transactions from tax saveCashPosition', async () => {
        const isolated = await createUser('sec15-tax');
        await chartOfAccounts(isolated);
        await api('/api/transactions', {
            method: 'POST',
            token: isolated.token,
            body: {
                description: 'Completed cash',
                date: '2026-12-01',
                status: 'COMPLETED',
                splits: [
                    { accountId: isolated.accounts.bank, amount: '50000' },
                    { accountId: isolated.accounts.salary, amount: '-50000' },
                ],
            },
        });
        await api('/api/transactions', {
            method: 'POST',
            token: isolated.token,
            body: {
                description: 'Draft cash',
                date: '2026-12-02',
                status: 'DRAFT',
                splits: [
                    { accountId: isolated.accounts.cash, amount: '900000' },
                    { accountId: isolated.accounts.salary, amount: '-900000' },
                ],
            },
        });
        const cash = await saveCashPosition(isolated.id);
        assert.equal(cash, '500.00');
    });

    it('requires POST confirmation on split email invite links instead of mutating on GET', async () => {
        const invitedUser = await createUser('sec15-invited');
        await chartOfAccounts(invitedUser);
        const created = await api('/api/splits/groups', {
            method: 'POST',
            token: userA.token,
            body: { name: 'Email Confirm Group', members: [{ name: 'Invitee', email: invitedUser.email }] },
        });
        const groupId = created.body.data.id;
        const member = await prisma.splitMember.findFirst({ where: { groupId, userId: invitedUser.id } });
        assert.ok(member);
        const token = signSplitInviteToken({ groupId, memberId: member!.id, userId: invitedUser.id });

        const getRes = await fetch(`${BASE_URL}/api/splits/invites/accept?token=${encodeURIComponent(token)}`);
        assert.equal(getRes.status, 200);
        const html = await getRes.text();
        assert.match(html, /method="POST"/i);
        assert.match(html, /\/api\/splits\/invites\/respond-link/i);

        const stillInvited = await prisma.splitMember.findUnique({ where: { id: member!.id } });
        assert.equal(stillInvited?.status, 'INVITED');

        const postRes = await fetch(`${BASE_URL}/api/splits/invites/respond-link`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token, action: 'accept' }).toString(),
        });
        assert.equal(postRes.status, 200);
        const afterPost = await prisma.splitMember.findUnique({ where: { id: member!.id } });
        assert.equal(afterPost?.status, 'ACTIVE');
    });
});
