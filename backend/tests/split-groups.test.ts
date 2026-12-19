import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { api, chartOfAccounts, createUser, prisma, startServer, stopServer, type TestUser } from './harness';

/**
 * Groups shared between fynd.money users: email invites, accept/decline, and the three
 * posting modes. Every member posts into their own ledger, so each assertion checks
 * the ledger of the person whose share it is.
 */

let owner: TestUser;
let guest: TestUser;

const today = new Date().toISOString().slice(0, 10);

async function createGroup(token: string, body: Record<string, unknown>) {
    return api('/api/splits/groups', { method: 'POST', token, body });
}

async function memberIdFor(groupId: string, token: string, userId: string) {
    const detail = await api(`/api/splits/groups/${groupId}`, { token });
    const member = detail.body.data.members.find((entry: any) => entry.userId === userId);
    assert.ok(member, 'expected the linked member in the group');
    return member.id as string;
}

/** Transaction ids the user's own ledger holds for a group expense (tagged "split"). */
async function splitTransactions(userId: string) {
    return prisma.transaction.findMany({
        where: { userId, tags: { has: 'split' } },
        select: { id: true, description: true },
        orderBy: { id: 'asc' },
    });
}

before(async () => {
    await startServer();
    owner = await createUser('group-owner');
    await chartOfAccounts(owner);
    guest = await createUser('group-guest');
    await chartOfAccounts(guest);
});

after(async () => {
    await stopServer();
});

describe('linked split groups', () => {
    it('invites a registered email and hides the group until it is accepted', async () => {
        const created = await createGroup(owner.token, { name: 'Goa trip', members: [{ email: guest.email }] });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const groupId = created.body.data.id;

        assert.equal(created.body.data.invited.length, 1);
        assert.equal(created.body.data.invited[0].email, guest.email);
        // Invited members appear in the owner's group roster immediately so bills can be split
        // before they join, while the group itself remains hidden from the invitee until accept.
        assert.equal(created.body.data.members.length, 2);
        const invitedRow = created.body.data.members.find((m: any) => m.email === guest.email);
        assert.equal(invitedRow.status, 'INVITED');

        const inviteeView = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(inviteeView.status, 404);

        const invites = await api('/api/splits/invites', { token: guest.token });
        assert.equal(invites.status, 200);
        assert.equal(invites.body.data.length, 1);
        assert.equal(invites.body.data[0].groupId, groupId);
        assert.equal(invites.body.data[0].invitedByName, 'group-owner');

        const accepted = await api(`/api/splits/invites/${groupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: true },
        });
        assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
        assert.equal(accepted.body.data.joined, true);

        const joined = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(joined.status, 200);
        assert.equal(joined.body.data.isOwner, false);
        assert.equal(joined.body.data.members.length, 2);

        // Both sides are notified: mail for the invite, an in-app note for the answer.
        const notified = await prisma.notification.findFirst({
            where: { userId: owner.id, type: 'split_invite_accepted' },
        });
        assert.ok(notified, 'the owner should learn the invite was accepted');
        const inviteNotification = await prisma.notification.findFirst({
            where: { userId: guest.id, type: 'split_invite' },
        });
        assert.ok(inviteNotification, 'the invitee should see the invitation in the app');
    });

    it('keeps the group hidden when an invite is declined and sends signup invite for unknown emails', async () => {
        const created = await createGroup(owner.token, { name: 'Office lunch', members: [{ email: guest.email }] });
        const groupId = created.body.data.id;
        const declined = await api(`/api/splits/invites/${groupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: false },
        });
        assert.equal(declined.status, 200);
        assert.equal(declined.body.data.joined, false);

        const hidden = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(hidden.status, 404);

        const unknown = await api(`/api/splits/groups/${groupId}/invites`, {
            method: 'POST',
            token: owner.token,
            body: { email: 'nobody-here@example.com' },
        });
        assert.equal(unknown.status, 201);
        assert.equal(unknown.body.data.inviteStatus, 'fynd_invite_sent');
    });

    it('AUTO posts creator share with explicit category account and asks other members to choose theirs', async () => {
        const created = await createGroup(owner.token, {
            name: 'Electricity',
            postingMode: 'AUTO',
            members: [{ email: guest.email }],
        });
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });

        // Each member configures their bank/posting account (personal/bank accounts can be fixed).
        for (const [token, account] of [
            [owner.token, owner.accounts.bank],
            [guest.token, guest.accounts.bank],
        ] as const) {
            const saved = await api(`/api/splits/groups/${groupId}/post-account`, {
                method: 'POST',
                token,
                body: { accountId: account },
            });
            assert.equal(saved.status, 200, JSON.stringify(saved.body));
        }

        const ownerMemberId = created.body.data.members[0].id;
        const guestMemberId = await memberIdFor(groupId, guest.token, guest.id);
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Power bill',
                amountPaise: 200000,
                date: today,
                paidById: ownerMemberId,
                categoryAccountId: owner.accounts.food,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));

        const detailBefore = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        const expenseBefore = detailBefore.body.data.expenses[0];
        assert.equal(expenseBefore.status, 'APPROVED');
        const ownerShareBefore = expenseBefore.shares.find((s: any) => s.memberId === ownerMemberId);
        const guestShareBefore = expenseBefore.shares.find((s: any) => s.memberId === guestMemberId);
        assert.ok(ownerShareBefore?.transactionId, 'creator share with chosen category account auto-posts');
        assert.equal(guestShareBefore?.transactionId, null, 'other member must choose their own expense/asset/liability/income account');

        // Guest explicitly chooses which Expense/Asset/Liability/Income account to book their share under.
        const postedGuest = await api(`/api/splits/groups/${groupId}/expenses/${expenseBefore.id}/post`, {
            method: 'POST',
            token: guest.token,
            body: { categoryAccountId: guest.accounts.food },
        });
        assert.equal(postedGuest.status, 201, JSON.stringify(postedGuest.body));

        const detailAfter = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.ok(
            detailAfter.body.data.expenses[0].shares.every((share: any) => share.transactionId),
            'both shares are now linked in ledgers'
        );
        assert.equal(detailAfter.body.data.totalPaise, '200000');

        // Each ledger holds its own half, tagged as shared spending.
        const mine = await splitTransactions(owner.id);
        const theirs = await splitTransactions(guest.id);
        assert.ok(mine.some((entry) => entry.description === 'Shared: Power bill'));
        assert.ok(theirs.some((entry) => entry.description === 'Shared: Power bill'));
    });

    it('APPROVE holds an expense until the invited member signs off', async () => {
        const created = await createGroup(owner.token, {
            name: 'Weekend house',
            postingMode: 'APPROVE',
            members: [{ email: guest.email }],
        });
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });
        for (const [token, account] of [
            [owner.token, owner.accounts.bank],
            [guest.token, guest.accounts.bank],
        ] as const) {
            await api(`/api/splits/groups/${groupId}/post-account`, { method: 'POST', token, body: { accountId: account } });
        }

        const ownerMemberId = created.body.data.members[0].id;
        const guestMemberId = await memberIdFor(groupId, guest.token, guest.id);
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Firewood',
                amountPaise: 100000,
                date: today,
                paidById: ownerMemberId,
                categoryAccountId: owner.accounts.food,
            },
        });
        assert.equal(added.status, 201);

        const pending = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        const expense = pending.body.data.expenses[0];
        assert.equal(expense.status, 'PENDING');
        // Nothing is owed and nothing is posted while the group is undecided.
        assert.equal(pending.body.data.totalPaise, '0');
        assert.ok(expense.shares.every((share: any) => share.transactionId === null));

        const posted = await api(`/api/splits/groups/${groupId}/expenses/${expense.id}/post`, {
            method: 'POST',
            token: owner.token,
            body: {},
        });
        assert.equal(posted.status, 409);
        assert.equal(posted.body.code, 'NOT_APPROVED');

        const approved = await api(`/api/splits/groups/${groupId}/expenses/${expense.id}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { decision: 'APPROVE' },
        });
        assert.equal(approved.status, 200, JSON.stringify(approved.body));
        const decided = approved.body.data.expenses[0];
        assert.equal(decided.status, 'PENDING', 'the owner still has to sign off too');

        await api(`/api/splits/groups/${groupId}/expenses/${expense.id}/respond`, {
            method: 'POST',
            token: owner.token,
            body: { decision: 'APPROVE' },
        });
        const final = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        const settled = final.body.data.expenses.find((entry: any) => entry.id === expense.id);
        assert.equal(settled.status, 'APPROVED');
        assert.equal(final.body.data.totalPaise, '100000');
        // Unanimous approval auto-posts the creator's explicit category share; guest chooses their own category via post-share.
        const ownerShareAfterApprove = settled.shares.find((s: any) => s.memberId === ownerMemberId);
        const guestShareAfterApprove = settled.shares.find((s: any) => s.memberId === guestMemberId);
        assert.ok(ownerShareAfterApprove?.transactionId, 'approval auto-posts creator share with explicit category');
        assert.equal(guestShareAfterApprove?.transactionId, null, 'invited member still picks their own category account');

        const guestPosted = await api(`/api/splits/groups/${groupId}/expenses/${expense.id}/post`, {
            method: 'POST',
            token: guest.token,
            body: { categoryAccountId: guest.accounts.food },
        });
        assert.equal(guestPosted.status, 201, JSON.stringify(guestPosted.body));

        const afterGuestPost = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        const settledFinal = afterGuestPost.body.data.expenses.find((entry: any) => entry.id === expense.id);
        assert.ok(settledFinal.shares.every((share: any) => share.transactionId), 'both shares posted after approval and category choice');
    });

    it('rejects an expense outright when one member declines it', async () => {
        const created = await createGroup(owner.token, {
            name: 'Camping',
            postingMode: 'APPROVE',
            members: [{ email: guest.email }],
        });
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });
        const ownerMemberId = created.body.data.members[0].id;
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: { description: 'Tents', amountPaise: 300000, date: today, paidById: ownerMemberId },
        });
        const expenseId = added.body.expenseId;

        const rejected = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { decision: 'REJECT' },
        });
        assert.equal(rejected.status, 200);
        assert.equal(rejected.body.data.expenses[0].status, 'REJECTED');
        assert.equal(rejected.body.data.totalPaise, '0');
    });

    it('DRAFT leaves shares unposted until each member posts their own', async () => {
        const created = await createGroup(owner.token, { name: 'Groceries', members: [{ email: guest.email }] });
        const groupId = created.body.data.id;
        assert.equal(created.body.data.postingMode, 'DRAFT');
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });
        const ownerMemberId = created.body.data.members[0].id;
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: { description: 'Weekly shop', amountPaise: 80000, date: today, paidById: ownerMemberId },
        });
        const expenseId = added.body.expenseId;

        const before = await splitTransactions(guest.id);
        const posted = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/post`, {
            method: 'POST',
            token: guest.token,
            body: { accountId: guest.accounts.cash },
        });
        assert.equal(posted.status, 201, JSON.stringify(posted.body));
        const afterPost = await splitTransactions(guest.id);
        assert.equal(afterPost.length, before.length + 1);

        const again = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/post`, {
            method: 'POST',
            token: guest.token,
            body: { accountId: guest.accounts.cash },
        });
        assert.equal(again.status, 409);
        assert.equal(again.body.code, 'ALREADY_POSTED');
    });

    it('lets only the owner change the posting mode', async () => {
        const created = await createGroup(owner.token, { name: 'Mode', members: [{ email: guest.email }] });
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });

        const foreign = await api(`/api/splits/groups/${groupId}`, {
            method: 'PATCH',
            token: guest.token,
            body: { postingMode: 'AUTO' },
        });
        assert.equal(foreign.status, 404);

        const changed = await api(`/api/splits/groups/${groupId}`, {
            method: 'PATCH',
            token: owner.token,
            body: { postingMode: 'AUTO' },
        });
        assert.equal(changed.status, 200);
        assert.equal(changed.body.data.postingMode, 'AUTO');
    });

    it('books a paid shared bill as expense + receivables against the paying account', async () => {
        const created = await createGroup(owner.token, {
            name: 'Flat 4B',
            members: [{ name: 'Aditi', createAccount: true }],
        });
        const groupId = created.body.data.id;
        const aditi = created.body.data.members.find((member: any) => member.name === 'Aditi');
        assert.ok(aditi.accountId, 'a created person account must be linked to the member');

        const account = await prisma.account.findUnique({ where: { id: aditi.accountId } });
        assert.equal(account?.type, 'ASSET');
        assert.equal(account?.subType, 'receivable');

        const me = created.body.data.members.find((member: any) => member.isMe);
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Groceries',
                amountPaise: '20000',
                paidById: me.id,
                memberIds: [me.id, aditi.id],
                accountId: owner.accounts.bank,
                categoryAccountId: owner.accounts.food,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));

        // Draft groups post when clicked: one entry, 100 expense + 100 receivable - 200 bank.
        const expenseId = added.body.data.expenses[0].id;
        const posted = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/post`, {
            method: 'POST',
            token: owner.token,
            body: { accountId: owner.accounts.bank },
        });
        assert.equal(posted.status, 201, JSON.stringify(posted.body));

        const entry = await prisma.transaction.findFirst({
            where: { id: posted.body.data.transactionId, userId: owner.id },
            include: { splits: true },
        });
        const lines = entry?.splits ?? [];
        assert.deepEqual(
            lines.map((line) => [line.accountId, line.amount]).sort((a, b) => (a[0] as number) - (b[0] as number)),
            [
                [owner.accounts.bank, -20000n],
                [owner.accounts.food, 10000n],
                [aditi.accountId, 10000n],
            ].sort((a, b) => (a[0] as number) - (b[0] as number))
        );

        const people = await api('/api/splits/people', { token: owner.token });
        assert.equal(people.status, 200);
        const person = people.body.data.find((row: any) => row.accountId === aditi.accountId);
        assert.equal(person.balancePaise, '10000');
        assert.equal(person.nature, 'RECEIVABLE');
    });

    it('reads a person account as payable once the owner owes them', async () => {
        const created = await createGroup(owner.token, {
            name: 'Trip',
            members: [{ name: 'Rohan', createAccount: true }],
        });
        const groupId = created.body.data.id;
        const rohan = created.body.data.members.find((member: any) => member.name === 'Rohan');
        const me = created.body.data.members.find((member: any) => member.isMe);

        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Cab',
                amountPaise: '40000',
                paidById: rohan.id,
                memberIds: [me.id, rohan.id],
                accountId: owner.accounts.cash,
                categoryAccountId: owner.accounts.transport,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));

        // The owner posts their own share: expense 200 debited, Rohan's person account credited 200.
        const expenseId = added.body.data.expenses[0].id;
        const posted = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/post`, {
            method: 'POST',
            token: owner.token,
            body: { accountId: owner.accounts.cash },
        });
        assert.equal(posted.status, 201, JSON.stringify(posted.body));

        const people = await api('/api/splits/people', { token: owner.token });
        const person = people.body.data.find((row: any) => row.accountId === rohan.accountId);
        assert.equal(person.balancePaise, '-20000');
        assert.equal(person.nature, 'PAYABLE');
    });

    it('refuses a person account that is not in the owner books', async () => {
        const created = await createGroup(owner.token, {
            name: 'Bad link',
            members: [{ name: 'Zoya', accountId: guest.accounts.bank }],
        });
        assert.equal(created.status, 404);
        assert.equal(created.body.code, 'ACCOUNT_NOT_FOUND');
    });

    it('syncs both ledgers symmetrically when a non-owner member pays in AUTO mode and settles up', async () => {
        const created = await createGroup(owner.token, {
            name: 'Guest-paid trip',
            postingMode: 'AUTO',
            members: [{ email: guest.email }],
        });
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, { method: 'POST', token: guest.token, body: { accept: true } });

        for (const [token, account] of [
            [owner.token, owner.accounts.bank],
            [guest.token, guest.accounts.bank],
        ] as const) {
            const saved = await api(`/api/splits/groups/${groupId}/post-account`, {
                method: 'POST',
                token,
                body: { accountId: account },
            });
            assert.equal(saved.status, 200);
        }

        const ownerMemberId = await memberIdFor(groupId, owner.token, owner.id);
        const guestMemberId = await memberIdFor(groupId, guest.token, guest.id);

        // Guest pays 40000 paise (400 INR) split equally: guest bank -400, guest expense +200, owner receivable +200.
        // Owner does NOT get dumped into a random expense account; owner chooses their own category account when adding to books.
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: guest.token,
            body: {
                description: 'Hotel cab',
                amountPaise: '40000',
                paidById: guestMemberId,
                memberIds: [ownerMemberId, guestMemberId],
                accountId: guest.accounts.bank,
                categoryAccountId: guest.accounts.food,
                date: today,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));

        const guestExpense = added.body.data.expenses[0];
        assert.ok(guestExpense.myShareTransactionId, 'payer creator should have their full transaction posted');
        assert.equal(guestExpense.transactionId, null, 'owner share should wait until owner chooses their expense account');

        const ownerPost = await api(`/api/splits/groups/${groupId}/expenses/${guestExpense.id}/post`, {
            method: 'POST',
            token: owner.token,
            body: { categoryAccountId: owner.accounts.food },
        });
        assert.equal(ownerPost.status, 201, JSON.stringify(ownerPost.body));

        const guestLedgerEntry = await prisma.transaction.findUnique({
            where: { id: guestExpense.myShareTransactionId },
            include: { splits: true },
        });
        assert.equal(guestLedgerEntry?.splits.some((s) => s.accountId === guest.accounts.bank && s.amount === -40000n), true);

        const guestPeople = await api('/api/splits/people', { token: guest.token });
        assert.equal(guestPeople.status, 200);
        const ownerInGuestBooks = guestPeople.body.data.find((p: any) => p.groupId === groupId);
        assert.equal(ownerInGuestBooks?.balancePaise, '20000');
        assert.equal(ownerInGuestBooks?.nature, 'RECEIVABLE');

        // Settling in AUTO mode syncs both owner's paying account AND guest's receiving account.
        const settled = await api(`/api/splits/groups/${groupId}/settlements`, {
            method: 'POST',
            token: owner.token,
            body: {
                fromId: ownerMemberId,
                toId: guestMemberId,
                amountPaise: '20000',
                post: true,
                accountId: owner.accounts.bank,
            },
        });
        assert.equal(settled.status, 201, JSON.stringify(settled.body));
        assert.ok(settled.body.data.settlements[0].myTransactionId, 'owner gets settlement tx');

        const guestView = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.ok(guestView.body.data.settlements[0].myTransactionId, 'guest automatically gets mirror settlement tx');
        assert.equal(guestView.body.data.settlements[0].canPostToBooks, false);

        // Voiding a split transaction clears its link so the group does not stay wedged.
        const voided = await api(`/api/transactions/${guestView.body.data.settlements[0].myTransactionId}`, {
            method: 'DELETE',
            token: guest.token,
        });
        assert.equal(voided.status, 200);
        const afterVoid = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(afterVoid.body.data.settlements[0].myTransactionId, null);
        assert.equal(afterVoid.body.data.settlements[0].canPostToBooks, true);
    });

    it('records payer immediately with postMine while other members add to books with custom category and settle both sides', async () => {
        const created = await createGroup(owner.token, {
            name: 'Shared Flat 3-Way',
            postingMode: 'DRAFT',
            members: [
                { email: guest.email, createAccount: true },
                { name: 'Charlie', createAccount: true },
            ],
        });
        assert.equal(created.status, 201);
        const groupId = created.body.data.id;
        await api(`/api/splits/invites/${groupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: true },
        });

        const ownerView0 = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        const ownerMember = ownerView0.body.data.members.find((m: any) => m.userId === owner.id);
        const guestMember = ownerView0.body.data.members.find((m: any) => m.userId === guest.id);
        const charlieMember = ownerView0.body.data.members.find((m: any) => m.name === 'Charlie');

        // A pays 30000 paise (300 INR) split equally across A, B, Charlie (10000 each) with postMine: true.
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Wifi bill',
                amountPaise: '30000',
                paidById: ownerMember.id,
                memberIds: [ownerMember.id, guestMember.id, charlieMember.id],
                accountId: owner.accounts.bank,
                categoryAccountId: owner.accounts.food,
                postMine: true,
                date: today,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));
        const expenseId = added.body.expenseId;

        // A's books have Expense Dr 100, B Dr 100, Charlie Dr 100, Bank Cr 300 immediately.
        const ownerExp = added.body.data.expenses.find((e: any) => e.id === expenseId);
        assert.ok(ownerExp.myShareTransactionId, 'payer entry recorded immediately');
        const ownerTx = await prisma.transaction.findUnique({
            where: { id: ownerExp.myShareTransactionId },
            include: { splits: true },
        });
        assert.equal(ownerTx?.splits.length, 4);
        assert.equal(ownerTx?.splits.find((s) => s.accountId === owner.accounts.bank)?.amount, -30000n);
        assert.equal(ownerTx?.splits.find((s) => s.accountId === owner.accounts.food)?.amount, 10000n);
        assert.equal(ownerTx?.splits.find((s) => s.accountId === guestMember.accountId)?.amount, 10000n);
        assert.equal(ownerTx?.splits.find((s) => s.accountId === charlieMember.accountId)?.amount, 10000n);

        // B sees it still unposted in B's books, chooses B's Transport expense account + custom description.
        const guestBefore = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        const guestExp = guestBefore.body.data.expenses.find((e: any) => e.id === expenseId);
        assert.equal(guestExp.myShareTransactionId, null);
        assert.equal(guestExp.mySharePaise, '10000');

        const postedB = await api(`/api/splits/groups/${groupId}/expenses/${expenseId}/post`, {
            method: 'POST',
            token: guest.token,
            body: {
                categoryAccountId: guest.accounts.transport,
                description: 'Shared internet bill',
                date: today,
            },
        });
        assert.equal(postedB.status, 201, JSON.stringify(postedB.body));

        const guestTx = await prisma.transaction.findUnique({
            where: { id: postedB.body.data.transactionId },
            include: { splits: true },
        });
        assert.equal(guestTx?.description, 'Shared: Shared internet bill');
        assert.equal(guestTx?.splits.find((s) => s.accountId === guest.accounts.transport)?.amount, 10000n);
        const ownerCreditedLine = guestTx?.splits.find((s) => s.accountId !== guest.accounts.transport);
        assert.equal(ownerCreditedLine?.amount, -10000n);

        // B's /splits/people reports B owes A 10000 paise (PAYABLE) with myMemberId populated.
        const guestPeople = await api('/api/splits/people', { token: guest.token });
        const aInB = guestPeople.body.data.find((p: any) => p.groupId === groupId && p.memberId === ownerMember.id);
        assert.equal(aInB?.nature, 'PAYABLE');
        assert.equal(aInB?.balancePaise, '-10000');
        assert.equal(aInB?.myMemberId, guestMember.id);

        // B settles 10000 from B's bank account -> A's account in B's books clears to 0 (SETTLED).
        const settledB = await api(`/api/splits/groups/${groupId}/settlements`, {
            method: 'POST',
            token: guest.token,
            body: {
                fromId: guestMember.id,
                toId: ownerMember.id,
                amountPaise: '10000',
                post: true,
                accountId: guest.accounts.bank,
            },
        });
        assert.equal(settledB.status, 201);
        const guestPeopleAfter = await api('/api/splits/people', { token: guest.token });
        const aInBAfter = guestPeopleAfter.body.data.find((p: any) => p.groupId === groupId && p.memberId === ownerMember.id);
        assert.equal(aInBAfter?.balancePaise, '0');
        assert.equal(aInBAfter?.nature, 'SETTLED');

        // A can also record B's settlement receipt into A's bank account, clearing A's receivable from B.
        const settlementId = settledB.body.data.settlements[0].id;
        const postedA = await api(`/api/splits/groups/${groupId}/settlements/${settlementId}/post`, {
            method: 'POST',
            token: owner.token,
            body: { accountId: owner.accounts.bank },
        });
        assert.equal(postedA.status, 201);
        const ownerPeopleAfter = await api('/api/splits/people', { token: owner.token });
        const bInAAfter = ownerPeopleAfter.body.data.find((p: any) => p.groupId === groupId && p.memberId === guestMember.id);
        assert.equal(bInAAfter?.balancePaise, '0');
        assert.equal(bInAAfter?.nature, 'SETTLED');
    });

    it('marks isMe for the viewing user (not the owner) and shows A owes B when B pays', async () => {
        const created = await createGroup(owner.token, {
            name: 'Viewer identity test',
            postingMode: 'DRAFT',
            members: [{ name: 'Guest B', email: guest.email }],
        });
        assert.equal(created.status, 201);
        const groupId = created.body.data.id;

        const accepted = await api(`/api/splits/invites/${groupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: true },
        });
        assert.equal(accepted.status, 200);

        const guestView = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(guestView.status, 200);
        const aInGuestView = guestView.body.data.members.find((m: any) => m.userId === owner.id);
        const bInGuestView = guestView.body.data.members.find((m: any) => m.userId === guest.id);
        assert.ok(aInGuestView && bInGuestView);
        assert.equal(guestView.body.data.myMemberId, bInGuestView.id);
        assert.equal(aInGuestView.isMe, false, 'owner must NOT be marked isMe in guest view');
        assert.equal(bInGuestView.isMe, true, 'guest MUST be marked isMe in guest view');

        const ownerView = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        assert.equal(ownerView.status, 200);
        const aInOwnerView = ownerView.body.data.members.find((m: any) => m.userId === owner.id);
        const bInOwnerView = ownerView.body.data.members.find((m: any) => m.userId === guest.id);
        assert.equal(ownerView.body.data.myMemberId, aInOwnerView.id);
        assert.equal(aInOwnerView.isMe, true);
        assert.equal(bInOwnerView.isMe, false);

        // Guest B adds a ₹100 expense saying B paid, split equally between A and B.
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: guest.token,
            body: {
                description: 'Groceries paid by B',
                amountPaise: '10000',
                paidById: bInGuestView.id,
                memberIds: [aInGuestView.id, bInGuestView.id],
                date: today,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));

        const afterExpenseGuest = await api(`/api/splits/groups/${groupId}`, { token: guest.token });
        assert.equal(afterExpenseGuest.status, 200);
        const aBal = afterExpenseGuest.body.data.members.find((m: any) => m.id === aInGuestView.id);
        const bBal = afterExpenseGuest.body.data.members.find((m: any) => m.id === bInGuestView.id);
        assert.equal(bBal.netPaise, '5000');
        assert.equal(aBal.netPaise, '-5000');
        assert.deepEqual(
            afterExpenseGuest.body.data.transfers.map((t: any) => ({
                fromId: t.fromId,
                toId: t.toId,
                amountPaise: t.amountPaise,
            })),
            [{ fromId: aInGuestView.id, toId: bInGuestView.id, amountPaise: '5000' }],
        );
    });

    it('lets the owner add expenses with invited members before they join and post to owner books immediately', async () => {
        const created = await createGroup(owner.token, {
            name: 'Pre-join Split',
            postingMode: 'DRAFT',
            members: [{ name: 'Guest', email: guest.email, createAccount: true }],
        });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const groupId = created.body.data.id;
        assert.equal(created.body.data.members.length, 2);

        const listRes = await api('/api/splits/groups', { token: owner.token });
        const listedGroup = listRes.body.data.find((g: any) => g.id === groupId);
        assert.equal(listedGroup.memberCount, 2);

        const ownerMember = created.body.data.members.find((m: any) => m.isMe);
        const guestMember = created.body.data.members.find((m: any) => !m.isMe);
        assert.equal(guestMember.status, 'INVITED');

        const guestBeforeCount = (await splitTransactions(guest.id)).length;
        const added = await api(`/api/splits/groups/${groupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Cab before guest joined',
                amountPaise: '60000',
                paidById: ownerMember.id,
                memberIds: [ownerMember.id, guestMember.id],
                accountId: owner.accounts.bank,
                categoryAccountId: owner.accounts.transport,
                postMine: true,
                date: today,
            },
        });
        assert.equal(added.status, 201, JSON.stringify(added.body));
        const guestAfterOwnerPost = (await splitTransactions(guest.id)).length;
        assert.equal(guestAfterOwnerPost, guestBeforeCount, 'invitee books must stay untouched until they accept');

        const ownerDetail = await api(`/api/splits/groups/${groupId}`, { token: owner.token });
        assert.equal(ownerDetail.body.data.totalPaise, '60000');
        assert.ok(ownerDetail.body.data.expenses[0].myShareTransactionId, 'owner books recorded immediately');

        // Guest accepts later and sees 1 waiting expense to add to their own books.
        const accepted = await api(`/api/splits/invites/${groupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: true },
        });
        assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
        assert.equal(accepted.body.data.unpostedSharedCount, 1);
    });

    it('rejects non-fynd users in APPROVE mode on create, switch, and member add, and handles declined approver cleanly', async () => {
        const offlineCreate = await createGroup(owner.token, {
            name: 'Invalid Approve',
            postingMode: 'APPROVE',
            members: [{ name: 'Offline Friend' }],
        });
        assert.equal(offlineCreate.status, 400);
        assert.equal(offlineCreate.body.code, 'APPROVE_REQUIRES_FYND_USERS');

        const unknownEmailCreate = await createGroup(owner.token, {
            name: 'Unknown Approve',
            postingMode: 'APPROVE',
            members: [{ name: 'Unregistered', email: 'not-on-fynd@example.test' }],
        });
        assert.equal(unknownEmailCreate.status, 400);
        assert.equal(unknownEmailCreate.body.code, 'APPROVE_REQUIRES_FYND_USERS');

        // Switching an existing group that has an offline member to APPROVE is rejected.
        const draftGroup = await createGroup(owner.token, {
            name: 'Draft With Offline',
            postingMode: 'DRAFT',
            members: [{ name: 'Offline Buddy' }],
        });
        assert.equal(draftGroup.status, 201);
        const switchToApprove = await api(`/api/splits/groups/${draftGroup.body.data.id}`, {
            method: 'PATCH',
            token: owner.token,
            body: { postingMode: 'APPROVE' },
        });
        assert.equal(switchToApprove.status, 400);
        assert.equal(switchToApprove.body.code, 'APPROVE_REQUIRES_FYND_USERS');

        // Registered fynd.money user in APPROVE mode: if they decline after a pending expense is created,
        // the owner's approval alone can finalize it without deadlocking.
        const validApprove = await createGroup(owner.token, {
            name: 'Registered Approve',
            postingMode: 'APPROVE',
            members: [{ name: 'Guest', email: guest.email }],
        });
        assert.equal(validApprove.status, 201, JSON.stringify(validApprove.body));
        const appGroupId = validApprove.body.data.id;

        const addOffline = await api(`/api/splits/groups/${appGroupId}/members`, {
            method: 'POST',
            token: owner.token,
            body: { name: 'Offline Extra' },
        });
        assert.equal(addOffline.status, 400);
        assert.equal(addOffline.body.code, 'APPROVE_REQUIRES_FYND_USERS');

        const ownerMem = validApprove.body.data.members.find((m: any) => m.isMe);
        const guestMem = validApprove.body.data.members.find((m: any) => !m.isMe);
        const pendingAdd = await api(`/api/splits/groups/${appGroupId}/expenses`, {
            method: 'POST',
            token: owner.token,
            body: {
                description: 'Approve Check',
                amountPaise: '40000',
                paidById: ownerMem.id,
                memberIds: [ownerMem.id, guestMem.id],
                date: today,
            },
        });
        assert.equal(pendingAdd.status, 201);

        const ownerApprove = await api(`/api/splits/groups/${appGroupId}/expenses/${pendingAdd.body.expenseId}/respond`, {
            method: 'POST',
            token: owner.token,
            body: { decision: 'APPROVE' },
        });
        assert.equal(ownerApprove.status, 200);
        assert.equal(ownerApprove.body.data.expenses[0].status, 'PENDING');

        // Guest declines group invite -> pending approval cleans up and expense finalizes as APPROVED.
        const guestDecline = await api(`/api/splits/invites/${appGroupId}/respond`, {
            method: 'POST',
            token: guest.token,
            body: { accept: false },
        });
        assert.equal(guestDecline.status, 200);
        const afterDecline = await api(`/api/splits/groups/${appGroupId}`, { token: owner.token });
        assert.equal(afterDecline.body.data.expenses[0].status, 'APPROVED');
    });
});
