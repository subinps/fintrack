import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, createUser, startServer, stopServer, type TestUser } from './harness';

/**
 * Settling an expense: a payment is stored against the two people, so every
 * later read derives the new balance from it. These cover the directions and
 * partial amounts the "record a payment" sheet can produce.
 */
let user: TestUser;

async function groupWithRohan() {
    const created = await api('/api/splits/groups', {
        token: user.token,
        method: 'POST',
        body: { name: `G${Math.random().toString(36).slice(2, 7)}`, members: [{ name: 'Rohan' }] },
    });
    const detail = await api(`/api/splits/groups/${created.body.data.id}`, { token: user.token });
    const group = detail.body.data;
    const me = group.members.find((member: { isMe: boolean }) => member.isMe);
    const rohan = group.members.find((member: { isMe: boolean }) => !member.isMe);
    return { group, me, rohan };
}

async function addExpense(groupId: string, paidById: string, shares: { memberId: string; amountPaise: string }[]) {
    const amount = shares.reduce((sum, share) => sum + Number(share.amountPaise), 0);
    return api(`/api/splits/groups/${groupId}/expenses`, {
        token: user.token,
        method: 'POST',
        body: { description: 'Dinner', amountPaise: String(amount), paidById, shares },
    });
}

function transferFor(detail: any, fromId: string, toId: string) {
    return (detail.transfers as { fromId: string; toId: string; amountPaise: string }[]).find(
        (transfer) => transfer.fromId === fromId && transfer.toId === toId,
    );
}

describe('splits: recording a settlement', () => {
    before(async () => {
        await startServer();
        user = await createUser('settle');
    });
    after(stopServer);

    it('leaves a remainder when only part of the share is paid', async () => {
        const { group, me, rohan } = await groupWithRohan();
        await addExpense(group.id, me.id, [
            { memberId: me.id, amountPaise: '5000' },
            { memberId: rohan.id, amountPaise: '5000' },
        ]);

        const settled = await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: rohan.id, toId: me.id, amountPaise: '2000' },
        });
        assert.equal(settled.status, 201);
        assert.equal(settled.body.data.settlements.length, 1);
        assert.equal(settled.body.data.settlements[0].amountPaise, '2000');
        assert.equal(transferFor(settled.body.data, rohan.id, me.id)?.amountPaise, '3000');
    });

    it('clears a debt i owe the other person', async () => {
        const { group, me, rohan } = await groupWithRohan();
        await addExpense(group.id, rohan.id, [
            { memberId: me.id, amountPaise: '7000' },
            { memberId: rohan.id, amountPaise: '3000' },
        ]);

        const settled = await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: me.id, toId: rohan.id, amountPaise: '7000' },
        });
        assert.equal(settled.status, 201);
        assert.equal(settled.body.data.transfers.length, 0);
        assert.equal(settled.body.data.settlements[0].fromId, me.id);
    });

    it('keeps the payment after the group is read again', async () => {
        const { group, me, rohan } = await groupWithRohan();
        await addExpense(group.id, me.id, [
            { memberId: me.id, amountPaise: '5000' },
            { memberId: rohan.id, amountPaise: '5000' },
        ]);
        await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: rohan.id, toId: me.id, amountPaise: '5000' },
        });

        const reopened = await api(`/api/splits/groups/${group.id}`, { token: user.token });
        assert.equal(reopened.body.data.settlements.length, 1);
        assert.equal(reopened.body.data.transfers.length, 0);
        const rohanMember = reopened.body.data.members.find((member: { id: string }) => member.id === rohan.id);
        assert.equal(rohanMember.netPaise, '0');
    });

    it('entries the payment in the chosen account and clears the person', async () => {
        const { group, me, rohan } = await groupWithRohan();
        await addExpense(group.id, me.id, [
            { memberId: me.id, amountPaise: '5000' },
            { memberId: rohan.id, amountPaise: '5000' },
        ]);
        const created = await api('/api/accounts', {
            token: user.token,
            method: 'POST',
            body: { name: 'Settlement Bank', type: 'ASSET', subType: 'Bank', openingBalance: '1000' },
        });
        const bankId = created.body.id;
        assert.ok(bankId, 'the bank account was created');

        const settled = await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: rohan.id, toId: me.id, amountPaise: '2000', post: true, accountId: bankId },
        });
        assert.equal(settled.status, 201);
        const settlement = settled.body.data.settlements[0];
        assert.equal(settlement.amountPaise, '2000');
        assert.ok(settlement.transactionId, 'the payment is in the ledger');
        assert.equal(settlement.accountId, bankId);

        const accounts = await api('/api/accounts', { token: user.token });
        const bank = accounts.body.find((account: { id: number }) => account.id === bankId);
        assert.equal(
            bank.balance,
            (BigInt(created.body.balance) + 2000n).toString(),
            'money received raises the bank by the amount received'
        );

        const ledger = await api<{ data: { description: string; amount: string }[] }>('/api/transactions?limit=50', {
            token: user.token,
        });
        const entry = ledger.body.data.find((row) => row.description === 'Settled with Rohan');
        assert.ok(entry, 'the payment shows up as a transaction');
    });

    it('posts a share someone else paid against that person, with no account asked', async () => {
        const { group, me, rohan } = await groupWithRohan();
        const created = await addExpense(group.id, rohan.id, [
            { memberId: me.id, amountPaise: '7000' },
            { memberId: rohan.id, amountPaise: '3000' },
        ]);
        const expenseId = created.body.data.expenses.find((row: { paidById: string }) => row.paidById === rohan.id).id;
        const food = await api('/api/accounts', {
            token: user.token,
            method: 'POST',
            body: { name: 'Dining', type: 'EXPENSE', subType: 'food-dining' },
        });
        const before = await api('/api/accounts', { token: user.token });
        const bank = before.body.find((account: { type: string; subType: string }) =>
            account.type === 'ASSET' && account.subType !== 'receivable'
        );

        const posted = await api(`/api/splits/groups/${group.id}/expenses/${expenseId}/post`, {
            token: user.token,
            method: 'POST',
            body: {},
        });
        assert.equal(posted.status, 201, `a share fronted by someone else posts without an account: ${JSON.stringify(posted.body)}`);

        const personBefore = before.body.find((account: { name: string; subType?: string }) =>
            account.name === 'Rohan' && account.subType === 'receivable'
        );
        const accounts = await api('/api/accounts', { token: user.token });
        const person = accounts.body.find((account: { name: string; subType?: string }) =>
            account.name === 'Rohan' && account.subType === 'receivable'
        );
        assert.equal(
            BigInt(person.balance) - BigInt(personBefore?.balance ?? '0'),
            -7000n,
            'the person who paid is credited what they fronted'
        );
        assert.equal(
            accounts.body.find((account: { id: number }) => account.id === food.body.id).balance,
            '7000',
            'the share is debited to an expense account'
        );
        assert.equal(
            accounts.body.find((account: { id: number }) => account.id === bank.id).balance,
            bank.balance,
            'no bank account moves for a bill someone else paid'
        );
    });

    it('tracks a person who already has an account under their name', async () => {
        const group = await api('/api/splits/groups', {
            token: user.token,
            method: 'POST',
            body: { name: 'Office lunch', members: [{ name: 'Meera' }] },
        });
        const members = group.body.data.members as { id: string; isMe: boolean; accountId: number | null }[];
        const me = members.find((member) => member.isMe)!;
        const meera = members.find((member) => !member.isMe)!;
        await addExpense(group.body.data.id, me.id, [
            { memberId: me.id, amountPaise: '5000' },
            { memberId: meera.id, amountPaise: '5000' },
        ]);
        const named = await api('/api/accounts', {
            token: user.token,
            method: 'POST',
            body: { name: 'Meera', type: 'ASSET', subType: 'Cash', openingBalance: '0' },
        });
        const bank = await api('/api/accounts', {
            token: user.token,
            method: 'POST',
            body: { name: 'Meera Settlement Bank', type: 'ASSET', subType: 'Bank', openingBalance: '0' },
        });

        const settled = await api(`/api/splits/groups/${group.body.data.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: meera.id, toId: me.id, amountPaise: '5000', post: true, accountId: bank.body.id },
        });
        assert.equal(settled.status, 201, 'a person who already has an account still settles');
        assert.ok(settled.body.data.settlements[0].transactionId);

        const accounts = await api('/api/accounts', { token: user.token });
        const person = accounts.body.find((account: { id: number }) => account.id === named.body.id);
        assert.equal(person.balance, '-5000', 'the existing account clears what they owed');
        const total = accounts.body.filter((account: { name: string }) => account.name === 'Meera').length;
        assert.equal(total, 1, 'no second account is made for the same person');
    });

    it('marks settled without an account when asked to only update the group', async () => {
        const { group, me, rohan } = await groupWithRohan();
        await addExpense(group.id, me.id, [
            { memberId: me.id, amountPaise: '5000' },
            { memberId: rohan.id, amountPaise: '5000' },
        ]);

        const settled = await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: rohan.id, toId: me.id, amountPaise: '5000' },
        });
        assert.equal(settled.status, 201);
        assert.equal(settled.body.data.settlements[0].transactionId, null);
        assert.equal(settled.body.data.transfers.length, 0);
    });

    it('refuses to entry a payment between two other people', async () => {
        const { group, rohan } = await groupWithRohan();
        const second = await api(`/api/splits/groups/${group.id}/members`, {
            token: user.token,
            method: 'POST',
            body: { name: 'Priya' },
        });
        const priya = second.body.data.members.find((member: { name: string }) => member.name === 'Priya');
        const created = await api('/api/accounts', {
            token: user.token,
            method: 'POST',
            body: { name: 'Other Bank', type: 'ASSET', subType: 'Bank' },
        });

        const settled = await api(`/api/splits/groups/${group.id}/settlements`, {
            token: user.token,
            method: 'POST',
            body: { fromId: priya.id, toId: rohan.id, amountPaise: '1000', post: true, accountId: created.body.id },
        });
        assert.equal(settled.status, 400);
        assert.equal(settled.body.code, 'NOT_INVOLVED');
    });
});
