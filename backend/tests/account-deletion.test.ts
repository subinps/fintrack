import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteUserAccount } from '../src/lib/delete-user-account';

interface MemUser {
    id: string;
    name: string;
    email: string;
}

interface MemGroup {
    id: string;
    userId: string;
    name: string;
}

interface MemMember {
    id: string;
    groupId: string;
    userId: string | null;
    name: string;
    status: 'ACTIVE' | 'INVITED' | 'DECLINED';
    isMe: boolean;
    postAccountId: number | null;
    accountId: number | null;
    respondedAt?: Date | null;
}

interface MemExpense {
    id: string;
    groupId: string;
    accountId: number | null;
    categoryAccountId: number | null;
    transactionId: number | null;
}

interface MemShare {
    id: string;
    expenseId: string;
    memberId: string;
    transactionId: number | null;
}

interface MemSettlement {
    id: string;
    groupId: string;
    fromId: string;
    toId: string;
    accountId: number | null;
    transactionId: number | null;
    counterAccountId: number | null;
    counterTransactionId: number | null;
}

interface MemAdjEntry {
    id: string;
    memberId: string;
    transactionId: number | null;
}

interface MemAttachment {
    id: string;
    userId: string;
    transactionId: number | null;
    splitExpenseId: string | null;
    storageKey: string | null;
}

function makeFakeDb() {
    const state = {
        users: [
            { id: 'user-a', name: 'Alice', email: 'alice@example.com' },
            { id: 'user-b', name: 'Bob', email: 'bob@example.com' },
        ] as MemUser[],
        splitGroups: [
            { id: 'grp-shared-a', userId: 'user-a', name: 'Goa Trip' },
            { id: 'grp-solo-a', userId: 'user-a', name: 'Solo Notes' },
            { id: 'grp-shared-b', userId: 'user-b', name: 'Flatmates' },
        ] as MemGroup[],
        splitMembers: [
            // grp-shared-a (owned by user-a, includes user-b)
            { id: 'm-a1', groupId: 'grp-shared-a', userId: 'user-a', name: 'You', status: 'ACTIVE', isMe: true, postAccountId: 11, accountId: 12 },
            { id: 'm-b1', groupId: 'grp-shared-a', userId: 'user-b', name: 'Bob', status: 'ACTIVE', isMe: false, postAccountId: 21, accountId: 13 },
            { id: 'm-c1', groupId: 'grp-shared-a', userId: null, name: 'Charlie', status: 'ACTIVE', isMe: false, postAccountId: null, accountId: 14 },
            // grp-solo-a (owned by user-a, no other Fynd Money users)
            { id: 'm-a2', groupId: 'grp-solo-a', userId: 'user-a', name: 'You', status: 'ACTIVE', isMe: true, postAccountId: 11, accountId: 12 },
            { id: 'm-guest', groupId: 'grp-solo-a', userId: null, name: 'Cash Guest', status: 'ACTIVE', isMe: false, postAccountId: null, accountId: null },
            // grp-shared-b (owned by user-b, includes user-a)
            { id: 'm-b2', groupId: 'grp-shared-b', userId: 'user-b', name: 'You', status: 'ACTIVE', isMe: true, postAccountId: 21, accountId: 22 },
            { id: 'm-a3', groupId: 'grp-shared-b', userId: 'user-a', name: 'Alice', status: 'ACTIVE', isMe: false, postAccountId: 11, accountId: 299 },
        ] as MemMember[],
        splitExpenses: [
            { id: 'exp-a1', groupId: 'grp-shared-a', accountId: 11, categoryAccountId: 15, transactionId: 501 },
            { id: 'exp-solo', groupId: 'grp-solo-a', accountId: 11, categoryAccountId: 15, transactionId: 502 },
            { id: 'exp-b1', groupId: 'grp-shared-b', accountId: 21, categoryAccountId: 25, transactionId: 601 },
        ] as MemExpense[],
        splitShares: [
            { id: 'sh-a1', expenseId: 'exp-a1', memberId: 'm-a1', transactionId: 501 },
            { id: 'sh-b1', expenseId: 'exp-a1', memberId: 'm-b1', transactionId: 701 },
            { id: 'sh-a3', expenseId: 'exp-b1', memberId: 'm-a3', transactionId: 503 },
            { id: 'sh-b2', expenseId: 'exp-b1', memberId: 'm-b2', transactionId: 601 },
        ] as MemShare[],
        splitSettlements: [
            { id: 'st-a1', groupId: 'grp-shared-a', fromId: 'm-b1', toId: 'm-a1', accountId: 11, transactionId: 504, counterAccountId: 21, counterTransactionId: 702 },
            { id: 'st-b1', groupId: 'grp-shared-b', fromId: 'm-a3', toId: 'm-b2', accountId: 21, transactionId: 604, counterAccountId: 11, counterTransactionId: 505 },
        ] as MemSettlement[],
        splitAdjustmentEntries: [
            { id: 'adj-a1', memberId: 'm-a1', transactionId: 506 },
            { id: 'adj-b1', memberId: 'm-b1', transactionId: 706 },
            { id: 'adj-a3', memberId: 'm-a3', transactionId: 507 },
        ] as MemAdjEntry[],
        attachments: [
            // Shared receipt uploaded by Alice on grp-shared-a -> must stay for Bob
            { id: 'att-shared-a', userId: 'user-a', transactionId: 501, splitExpenseId: 'exp-a1', storageKey: 'shared/a.jpg' },
            // Shared receipt uploaded by Alice on grp-shared-b -> must stay for Bob
            { id: 'att-shared-b', userId: 'user-a', transactionId: 503, splitExpenseId: 'exp-b1', storageKey: 'shared/b.jpg' },
            // Receipt on solo group uploaded by Alice -> must be removed
            { id: 'att-solo', userId: 'user-a', transactionId: 502, splitExpenseId: 'exp-solo', storageKey: 'solo/c.jpg' },
            // Personal transaction receipt -> must be removed
            { id: 'att-personal', userId: 'user-a', transactionId: 508, splitExpenseId: null, storageKey: 'personal/d.pdf' },
        ] as MemAttachment[],
        mcpAuditLogs: [
            { id: 'log-1', userId: 'user-a' },
            { id: 'log-2', userId: 'user-b' },
        ],
        transactions: [
            { id: 501, userId: 'user-a' },
            { id: 601, userId: 'user-b' },
        ],
        recurringOccurrences: [
            { id: 'occ-1', userId: 'user-a' },
            { id: 'occ-2', userId: 'user-b' },
        ],
    };

    const tx = {
        user: {
            async findUnique({ where }: any) {
                return state.users.find((u) => u.id === where.id) ?? null;
            },
            async delete({ where }: any) {
                const deletedUserId = where.id;
                state.users = state.users.filter((u) => u.id !== deletedUserId);
                // Cascade delete remaining splitGroups owned by deletedUserId
                const droppedGroupIds = new Set(state.splitGroups.filter((g) => g.userId === deletedUserId).map((g) => g.id));
                state.splitGroups = state.splitGroups.filter((g) => !droppedGroupIds.has(g.id));
                state.splitMembers = state.splitMembers.filter((m) => !droppedGroupIds.has(m.groupId));
                state.splitExpenses = state.splitExpenses.filter((e) => !droppedGroupIds.has(e.groupId));
                state.splitSettlements = state.splitSettlements.filter((s) => !droppedGroupIds.has(s.groupId));
                return { id: deletedUserId };
            },
        },
        splitGroup: {
            async findMany({ where }: any) {
                return state.splitGroups
                    .filter((g) => g.userId === where.userId)
                    .map((g) => ({
                        ...g,
                        members: state.splitMembers.filter((m) => m.groupId === g.id),
                    }));
            },
            async update({ where, data }: any) {
                const g = state.splitGroups.find((item) => item.id === where.id);
                if (g) Object.assign(g, data);
                return g;
            },
        },
        splitMember: {
            async findMany({ where }: any) {
                return state.splitMembers
                    .filter((m) => {
                        if (m.userId !== where.userId) return false;
                        const grp = state.splitGroups.find((g) => g.id === m.groupId);
                        if (!grp) return false;
                        if (where.group?.userId?.not && grp.userId === where.group.userId.not) return false;
                        return true;
                    })
                    .map((m) => ({
                        ...m,
                        group: state.splitGroups.find((g) => g.id === m.groupId)!,
                    }));
            },
            async update({ where, data }: any) {
                const m = state.splitMembers.find((item) => item.id === where.id);
                if (m) Object.assign(m, data);
                return m;
            },
        },
        splitExpense: {
            async updateMany({ where, data }: any) {
                let count = 0;
                for (const exp of state.splitExpenses) {
                    if (exp.groupId === where.groupId) {
                        Object.assign(exp, data);
                        count += 1;
                    }
                }
                return { count };
            },
        },
        splitShare: {
            async updateMany({ where, data }: any) {
                const ids = where.memberId?.in ?? (where.memberId ? [where.memberId] : []);
                let count = 0;
                for (const share of state.splitShares) {
                    if (ids.includes(share.memberId)) {
                        Object.assign(share, data);
                        count += 1;
                    }
                }
                return { count };
            },
        },
        splitSettlement: {
            async updateMany({ where, data }: any) {
                let count = 0;
                for (const st of state.splitSettlements) {
                    if (st.groupId !== where.groupId) continue;
                    if (where.OR) {
                        const match = where.OR.some((cond: any) =>
                            (cond.fromId && st.fromId === cond.fromId) || (cond.toId && st.toId === cond.toId)
                        );
                        if (!match) continue;
                    }
                    Object.assign(st, data);
                    count += 1;
                }
                return { count };
            },
        },
        splitAdjustmentEntry: {
            async updateMany({ where, data }: any) {
                const ids = where.memberId?.in ?? (where.memberId ? [where.memberId] : []);
                let count = 0;
                for (const entry of state.splitAdjustmentEntries) {
                    if (ids.includes(entry.memberId)) {
                        Object.assign(entry, data);
                        count += 1;
                    }
                }
                return { count };
            },
        },
        attachment: {
            async findMany({ where }: any) {
                return state.attachments.filter((a) => a.userId === where.userId);
            },
            async updateMany({ where, data }: any) {
                let count = 0;
                for (const att of state.attachments) {
                    if (att.userId !== where.userId) continue;
                    if (where.splitExpense?.groupId) {
                        const exp = state.splitExpenses.find((e) => e.id === att.splitExpenseId);
                        if (!exp || exp.groupId !== where.splitExpense.groupId) continue;
                    }
                    Object.assign(att, data);
                    count += 1;
                }
                return { count };
            },
            async deleteMany({ where }: any) {
                const before = state.attachments.length;
                state.attachments = state.attachments.filter((a) => a.userId !== where.userId);
                return { count: before - state.attachments.length };
            },
        },
        recurringOccurrence: {
            async deleteMany({ where }: any) {
                const targetUser = where.rule?.userId;
                const before = state.recurringOccurrences.length;
                state.recurringOccurrences = state.recurringOccurrences.filter((o) => o.userId !== targetUser);
                return { count: before - state.recurringOccurrences.length };
            },
        },
        mcpAuditLog: {
            async deleteMany({ where }: any) {
                const before = state.mcpAuditLogs.length;
                state.mcpAuditLogs = state.mcpAuditLogs.filter((l) => l.userId !== where.userId);
                return { count: before - state.mcpAuditLogs.length };
            },
        },
        transaction: {
            async deleteMany({ where }: any) {
                const before = state.transactions.length;
                state.transactions = state.transactions.filter((t) => t.userId !== where.userId);
                return { count: before - state.transactions.length };
            },
        },
    };

    const db: any = {
        ...tx,
        async $transaction(fn: (client: any) => Promise<void>) {
            await fn(tx);
        },
    };

    return { db, state };
}

test('deleteUserAccount wipes personal data while keeping shared groups and receipts intact for others', async () => {
    const { db, state } = makeFakeDb();
    const removedKeys: string[] = [];

    const summary = await deleteUserAccount('user-a', db, async (key) => {
        removedKeys.push(key);
    });

    assert.equal(summary.transferredGroupCount, 1);
    assert.equal(summary.disconnectedMembershipCount, 1);
    assert.equal(summary.deletedAttachmentFiles, 2);

    // 1. Deleted user & personal-only data are completely removed.
    assert.deepEqual(state.users.map((u) => u.id), ['user-b']);
    assert.deepEqual(state.transactions.map((t) => t.userId), ['user-b']);
    assert.deepEqual(state.mcpAuditLogs.map((l) => l.userId), ['user-b']);
    assert.deepEqual(state.recurringOccurrences.map((o) => o.userId), ['user-b']);
    assert.equal(state.splitGroups.some((g) => g.id === 'grp-solo-a'), false);
    assert.deepEqual(removedKeys.sort(), ['personal/d.pdf', 'solo/c.jpg']);

    // 2. Group created by user-a with user-b was transferred cleanly to user-b.
    const grpA = state.splitGroups.find((g) => g.id === 'grp-shared-a');
    assert.equal(grpA?.userId, 'user-b');

    const bobInA = state.splitMembers.find((m) => m.id === 'm-b1')!;
    assert.equal(bobInA.isMe, true);

    const aliceInA = state.splitMembers.find((m) => m.id === 'm-a1')!;
    assert.equal(aliceInA.userId, null);
    assert.equal(aliceInA.isMe, false);
    assert.equal(aliceInA.name, 'Alice');
    assert.equal(aliceInA.postAccountId, null);
    assert.equal(aliceInA.accountId, null);

    // Old owner's expense/settlement ledger IDs in grp-shared-a were cleared, while Bob's share transaction stays.
    const expA1 = state.splitExpenses.find((e) => e.id === 'exp-a1')!;
    assert.equal(expA1.transactionId, null);
    assert.equal(expA1.accountId, null);
    assert.equal(state.splitShares.find((s) => s.id === 'sh-a1')?.transactionId, null);
    assert.equal(state.splitShares.find((s) => s.id === 'sh-b1')?.transactionId, 701);
    assert.equal(state.splitAdjustmentEntries.find((e) => e.id === 'adj-a1')?.transactionId, null);
    assert.equal(state.splitAdjustmentEntries.find((e) => e.id === 'adj-b1')?.transactionId, 706);
    const stA1 = state.splitSettlements.find((s) => s.id === 'st-a1')!;
    assert.equal(stA1.transactionId, null);
    assert.equal(stA1.counterTransactionId, 702);

    // 3. Group owned by user-b kept user-a as an unconnected member & kept Bob's receivable accountId (299) and settlements!
    const aliceInB = state.splitMembers.find((m) => m.id === 'm-a3')!;
    assert.equal(aliceInB.userId, null);
    assert.equal(aliceInB.postAccountId, null);
    assert.equal(aliceInB.accountId, 299);
    assert.equal(state.splitShares.find((s) => s.id === 'sh-a3')?.transactionId, null);
    assert.equal(state.splitShares.find((s) => s.id === 'sh-b2')?.transactionId, 601);
    const stB1 = state.splitSettlements.find((s) => s.id === 'st-b1')!;
    assert.equal(stB1.transactionId, 604);
    assert.equal(stB1.counterTransactionId, null);

    // 4. Shared receipts survived under user-b while Alice's personal attachment link was nulled.
    const attA = state.attachments.find((a) => a.id === 'att-shared-a')!;
    const attB = state.attachments.find((a) => a.id === 'att-shared-b')!;
    assert.equal(attA.userId, 'user-b');
    assert.equal(attA.transactionId, null);
    assert.equal(attB.userId, 'user-b');
    assert.equal(attB.transactionId, null);
});
