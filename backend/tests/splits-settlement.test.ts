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
});
