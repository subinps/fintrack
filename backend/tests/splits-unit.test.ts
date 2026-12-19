import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import {
    addExpense,
    applyCrossNetSettlement,
    balancesFor,
    claimPendingSplitInvitesForUser,
    computeCrossNetPlan,
    deleteGroup,
    groupDetail,
    inviteByEmail,
    listInvites,
    postMyShare,
    respondToInvite,
    settlePlan,
} from '../src/services/splits';

describe('splits service unit flows (A+B+C shared ledger effects)', () => {
    const originalGroupFindFirst = prisma.splitGroup.findFirst;
    const originalGroupFindMany = prisma.splitGroup.findMany;
    const originalGroupFindUnique = prisma.splitGroup.findUnique;
    const originalGroupUpdate = prisma.splitGroup.update;
    const originalGroupDelete = prisma.splitGroup.delete;
    const originalMemberFindFirst = prisma.splitMember.findFirst;
    const originalMemberFindMany = prisma.splitMember.findMany;
    const originalMemberFindUnique = prisma.splitMember.findUnique;
    const originalMemberCreate = prisma.splitMember.create;
    const originalMemberUpdate = prisma.splitMember.update;
    const originalExpenseCreate = prisma.splitExpense.create;
    const originalExpenseFindFirst = prisma.splitExpense.findFirst;
    const originalExpenseFindMany = prisma.splitExpense.findMany;
    const originalApprovalUpsert = prisma.splitApproval.upsert;
    const originalShareCount = prisma.splitShare.count;
    const originalSettlementFindMany = prisma.splitSettlement.findMany;
    const originalUserFindFirst = prisma.user.findFirst;
    const originalUserFindUnique = prisma.user.findUnique;
    const originalNotificationCreate = prisma.notification.create;
    const originalPushTokenFindMany = prisma.pushToken.findMany;
    const originalAttachmentFindMany = prisma.attachment.findMany;
    const originalAttachmentDeleteMany = prisma.attachment.deleteMany;
    const originalAttachmentCount = prisma.attachment.count;
    const originalAccountFindFirst = prisma.account.findFirst;
    const originalCounterFindMany = prisma.splitCounterAccount.findMany;
    const originalCounterFindUnique = prisma.splitCounterAccount.findUnique;
    const originalCounterUpsert = prisma.splitCounterAccount.upsert;
    const originalAdjustmentCreate = prisma.splitAdjustment.create;
    const originalAdjustmentEntryFindUnique = prisma.splitAdjustmentEntry.findUnique;
    const originalTxFindMany = prisma.transaction.findMany;
    const originalQueryRaw = prisma.$queryRaw;
    const originalTransaction = prisma.$transaction;

    afterEach(() => {
        prisma.splitAdjustment.create = originalAdjustmentCreate;
        prisma.splitAdjustmentEntry.findUnique = originalAdjustmentEntryFindUnique;
        prisma.transaction.findMany = originalTxFindMany;
        prisma.splitGroup.findFirst = originalGroupFindFirst;
        prisma.splitGroup.findMany = originalGroupFindMany;
        prisma.splitGroup.findUnique = originalGroupFindUnique;
        prisma.splitGroup.update = originalGroupUpdate;
        prisma.splitGroup.delete = originalGroupDelete;
        prisma.attachment.findMany = originalAttachmentFindMany;
        prisma.attachment.deleteMany = originalAttachmentDeleteMany;
        prisma.attachment.count = originalAttachmentCount;
        prisma.splitMember.findFirst = originalMemberFindFirst;
        prisma.splitMember.findMany = originalMemberFindMany;
        prisma.splitMember.findUnique = originalMemberFindUnique;
        prisma.splitMember.create = originalMemberCreate;
        prisma.splitMember.update = originalMemberUpdate;
        prisma.splitExpense.create = originalExpenseCreate;
        prisma.splitExpense.findFirst = originalExpenseFindFirst;
        prisma.splitExpense.findMany = originalExpenseFindMany;
        prisma.splitApproval.upsert = originalApprovalUpsert;
        prisma.splitShare.count = originalShareCount;
        prisma.splitSettlement.findMany = originalSettlementFindMany;
        prisma.user.findFirst = originalUserFindFirst;
        prisma.user.findUnique = originalUserFindUnique;
        prisma.notification.create = originalNotificationCreate;
        prisma.pushToken.findMany = originalPushTokenFindMany;
        prisma.attachment.findMany = originalAttachmentFindMany;
        prisma.account.findFirst = originalAccountFindFirst;
        prisma.splitCounterAccount.findMany = originalCounterFindMany;
        prisma.splitCounterAccount.findUnique = originalCounterFindUnique;
        prisma.splitCounterAccount.upsert = originalCounterUpsert;
        prisma.$queryRaw = originalQueryRaw;
        prisma.$transaction = originalTransaction;
    });

    it('records A books immediately when postMine=true (Expense + B + C Dr to Bank Cr) while keeping B/C unposted', async () => {
        const postedTxArgs: any[] = [];

        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-1',
            userId: 'user-a',
            name: 'Flat',
            postingMode: 'DRAFT',
        })) as any;
        prisma.splitGroup.update = (async () => ({})) as any;
        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-a',
            groupId: 'grp-1',
            userId: 'user-a',
            name: 'Alice',
            isMe: true,
            status: 'ACTIVE',
            postAccountId: null,
        })) as any;
        prisma.splitMember.findMany = (async (args: any) => {
            if (args?.where?.id?.in) {
                return [
                    { id: 'mem-b', name: 'Bob' },
                    { id: 'mem-c', name: 'Charlie' },
                ];
            }
            return [
                { id: 'mem-a', name: 'Alice', userId: 'user-a', isMe: true, status: 'ACTIVE' },
                { id: 'mem-b', name: 'Bob', userId: 'user-b', isMe: false, status: 'ACTIVE' },
                { id: 'mem-c', name: 'Charlie', userId: null, isMe: false, status: 'ACTIVE' },
            ];
        }) as any;
        prisma.splitExpense.findMany = (async () => []) as any;
        prisma.splitSettlement.findMany = (async () => []) as any;
        prisma.splitExpense.create = (async (args: any) => ({
            id: 'exp-1',
            groupId: 'grp-1',
            description: args.data.description,
            amountPaise: 30000n,
            date: new Date('2026-12-08T00:00:00Z'),
            category: null,
            accountId: 10,
            categoryAccountId: 20,
            paidById: 'mem-a',
            transactionId: null,
            status: 'APPROVED',
            shares: args.data.shares.create.map((s: any) => ({
                ...s,
                transactionId: null,
            })),
        })) as any;
        prisma.account.findFirst = (async (args: any) => {
            if (args?.where?.id === 20) return { id: 20, type: 'EXPENSE' };
            if (args?.where?.id === 10) return { id: 10, type: 'ASSET' };
            if (args?.where?.id === 31) return { id: 31, type: 'ASSET' };
            if (args?.where?.id === 32) return { id: 32, type: 'ASSET' };
            if (args?.where?.type === 'EXPENSE') return { id: 20, type: 'EXPENSE' };
            return { id: 10, type: 'ASSET' };
        }) as any;
        prisma.splitCounterAccount.findUnique = (async (args: any) => {
            const mid = args.where.userId_groupId_memberId.memberId;
            if (mid === 'mem-b') return { accountId: 31 };
            if (mid === 'mem-c') return { accountId: 32 };
            return null;
        }) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxArgs.push(args.data);
                        return { id: 901, userId: 'user-a', splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async (args: any) => args?.where?.id?.in?.length ?? 4,
                    findMany: async () => [
                        { id: 10, type: 'ASSET' },
                        { id: 20, type: 'EXPENSE' },
                        { id: 31, type: 'ASSET' },
                        { id: 32, type: 'ASSET' },
                    ],
                },
                splitShare: { updateMany: async () => ({ count: 1 }) },
                splitExpense: { updateMany: async () => ({ count: 1 }) },
                attachment: { findMany: async () => [], update: async () => ({}), create: async () => ({}) },
            };
            return fn(tx);
        }) as any;

        await addExpense('user-a', 'grp-1', {
            description: 'Internet',
            amountPaise: 30000n,
            paidById: 'mem-a',
            memberIds: ['mem-a', 'mem-b', 'mem-c'],
            accountId: 10,
            categoryAccountId: 20,
            postMine: true,
        });

        assert.equal(postedTxArgs.length, 1);
        const splits = postedTxArgs[0].splits.create;
        assert.deepEqual(splits, [
            { accountId: 20, amount: 10000n, units: null },
            { accountId: 31, amount: 10000n, units: null },
            { accountId: 32, amount: 10000n, units: null },
            { accountId: 10, amount: -30000n, units: null },
        ]);
    });

    it('lets B choose expense category & description on postMyShare and posts Expense Dr to A Cr with linked receipt', async () => {
        const postedTxArgs: any[] = [];
        const createdAttachments: any[] = [];
        let upsertedCounter: any = null;

        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-1',
            userId: 'user-a',
            name: 'Flat',
            postingMode: 'DRAFT',
        })) as any;
        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-b',
            groupId: 'grp-1',
            userId: 'user-b',
            name: 'Bob',
            isMe: false,
            status: 'ACTIVE',
            postAccountId: null,
        })) as any;
        prisma.splitExpense.findFirst = (async () => ({
            id: 'exp-1',
            groupId: 'grp-1',
            description: 'Internet',
            amountPaise: 20000n,
            date: new Date('2026-12-08T00:00:00Z'),
            category: null,
            accountId: 10,
            categoryAccountId: 20,
            paidById: 'mem-a',
            transactionId: 901,
            status: 'APPROVED',
            shares: [
                { memberId: 'mem-a', amountPaise: 10000n, transactionId: 901 },
                { memberId: 'mem-b', amountPaise: 10000n, transactionId: null },
            ],
        })) as any;
        prisma.account.findFirst = (async (args: any) => {
            if (args?.where?.id === 250 && args?.where?.userId === 'user-b') {
                return { id: 250, type: 'EXPENSE' };
            }
            if (args?.where?.id === 350 && args?.where?.userId === 'user-b') {
                return { id: 350, type: 'ASSET' };
            }
            return null;
        }) as any;
        prisma.splitMember.findUnique = (async () => ({ id: 'mem-a', name: 'Alice' })) as any;
        prisma.splitCounterAccount.upsert = (async (args: any) => {
            upsertedCounter = args.create;
            return args.create;
        }) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxArgs.push(args.data);
                        return { id: 902, userId: 'user-b', splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async (args: any) => args?.where?.id?.in?.length ?? 2,
                    findMany: async () => [
                        { id: 250, type: 'EXPENSE' },
                        { id: 350, type: 'ASSET' },
                    ],
                },
                splitShare: { updateMany: async () => ({ count: 1 }) },
                attachment: {
                    findMany: async (args: any) => {
                        if (args?.where?.splitExpenseId === 'exp-1') {
                            return [
                                {
                                    id: 'att-1',
                                    userId: 'user-a',
                                    transactionId: 901,
                                    filename: 'wifi-bill.pdf',
                                    mimeType: 'application/pdf',
                                    sizeBytes: 1234,
                                    storageKey: 'user-a/att-1',
                                },
                            ];
                        }
                        return [];
                    },
                    update: async () => ({}),
                    create: async (args: any) => {
                        createdAttachments.push(args.data);
                        return args.data;
                    },
                },
            };
            return fn(tx);
        }) as any;

        const result = await postMyShare('user-b', 'grp-1', 'exp-1', {
            categoryAccountId: 250,
            counterAccountId: 350,
            description: 'Home wifi share',
            date: new Date('2026-12-08T00:00:00Z'),
        });

        assert.equal(result.transactionId, 902);
        assert.equal(result.amountPaise, '10000');
        assert.equal(postedTxArgs[0].description, 'Shared: Home wifi share');
        assert.deepEqual(postedTxArgs[0].splits.create, [
            { accountId: 250, amount: 10000n, units: null },
            { accountId: 350, amount: -10000n, units: null },
        ]);
        assert.deepEqual(upsertedCounter, {
            userId: 'user-b',
            groupId: 'grp-1',
            memberId: 'mem-a',
            accountId: 350,
        });
        assert.equal(createdAttachments.length, 1);
        assert.deepEqual(createdAttachments[0], {
            userId: 'user-b',
            transactionId: 902,
            filename: 'wifi-bill.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 1234,
            storageKey: 'user-a/att-1',
        });
    });

    it('supports shared ASSET purchase: A records Asset + B Dr to Bank Cr, B records Asset Dr to A Cr', async () => {
        const postedTxArgs: any[] = [];

        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-1',
            userId: 'user-a',
            name: 'Flat',
            postingMode: 'DRAFT',
        })) as any;
        prisma.splitGroup.update = (async () => ({})) as any;
        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-a',
            groupId: 'grp-1',
            userId: 'user-a',
            name: 'Alice',
            isMe: true,
            status: 'ACTIVE',
            postAccountId: null,
        })) as any;
        prisma.splitMember.findMany = (async (args: any) => {
            if (args?.where?.id?.in) return [{ id: 'mem-b', name: 'Bob' }];
            return [
                { id: 'mem-a', name: 'Alice', userId: 'user-a', isMe: true, status: 'ACTIVE' },
                { id: 'mem-b', name: 'Bob', userId: 'user-b', isMe: false, status: 'ACTIVE' },
            ];
        }) as any;
        prisma.splitExpense.create = (async (args: any) => ({
            id: 'exp-asset',
            groupId: 'grp-1',
            entryType: args.data.entryType,
            description: args.data.description,
            amountPaise: 200000n,
            date: new Date('2026-12-08T00:00:00Z'),
            category: null,
            accountId: 10,
            categoryAccountId: 60,
            paidById: 'mem-a',
            transactionId: null,
            status: 'APPROVED',
            shares: args.data.shares.create.map((s: any) => ({ ...s, transactionId: null })),
        })) as any;
        prisma.splitExpense.findMany = (async () => []) as any;
        prisma.splitSettlement.findMany = (async () => []) as any;
        prisma.account.findFirst = (async (args: any) => {
            if (args?.where?.id === 60) return { id: 60, type: 'ASSET' };
            if (args?.where?.id === 31) return { id: 31, type: 'ASSET' };
            if (args?.where?.id === 10) return { id: 10, type: 'ASSET' };
            return null;
        }) as any;
        prisma.splitCounterAccount.findUnique = (async () => ({ accountId: 31 })) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxArgs.push(args.data);
                        return { id: 910, userId: 'user-a', splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async () => 3,
                    findMany: async () => [
                        { id: 10, type: 'ASSET' },
                        { id: 60, type: 'ASSET' },
                        { id: 31, type: 'ASSET' },
                    ],
                },
                splitShare: { updateMany: async () => ({ count: 1 }) },
                splitExpense: { updateMany: async () => ({ count: 1 }) },
                attachment: { findMany: async () => [], update: async () => ({}), create: async () => ({}) },
            };
            return fn(tx);
        }) as any;

        await addExpense('user-a', 'grp-1', {
            entryType: 'ASSET',
            description: 'Shared Laptop',
            amountPaise: 200000n,
            paidById: 'mem-a',
            memberIds: ['mem-a', 'mem-b'],
            accountId: 10,
            categoryAccountId: 60,
            postMine: true,
        });

        assert.deepEqual(postedTxArgs[0].splits.create, [
            { accountId: 60, amount: 100000n, units: null },
            { accountId: 31, amount: 100000n, units: null },
            { accountId: 10, amount: -200000n, units: null },
        ]);
    });

    it('supports shared INCOME received by A: Bank Dr to Income & B Cr, and balances show A owes B', async () => {
        const postedTxArgs: any[] = [];

        // Check group balance direction & settlePlan first
        const balances = balancesFor(
            [
                { id: 'mem-a', name: 'Alice', email: null, isMe: true },
                { id: 'mem-b', name: 'Bob', email: null, isMe: false },
            ],
            [
                {
                    paidById: 'mem-a',
                    amountPaise: 200000n,
                    entryType: 'INCOME',
                    shares: [
                        { memberId: 'mem-a', amountPaise: 100000n },
                        { memberId: 'mem-b', amountPaise: 100000n },
                    ],
                },
            ],
            [],
        );
        assert.equal(balances.find((m) => m.id === 'mem-a')?.netPaise, '-100000');
        assert.equal(balances.find((m) => m.id === 'mem-b')?.netPaise, '100000');
        assert.deepEqual(
            settlePlan(balances.map((m) => ({ id: m.id, name: m.name, netPaise: BigInt(m.netPaise) }))),
            [{ fromId: 'mem-a', fromName: 'Alice', toId: 'mem-b', toName: 'Bob', amountPaise: '100000' }],
        );

        // Verify A's ledger on INCOME postMine=true: Bank Dr 200000 / Income Cr 100000 / B Cr 100000
        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-1',
            userId: 'user-a',
            name: 'Flat',
            postingMode: 'DRAFT',
        })) as any;
        prisma.splitGroup.update = (async () => ({})) as any;
        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-a',
            groupId: 'grp-1',
            userId: 'user-a',
            name: 'Alice',
            isMe: true,
            status: 'ACTIVE',
            postAccountId: null,
        })) as any;
        prisma.splitMember.findMany = (async (args: any) => {
            if (args?.where?.id?.in) return [{ id: 'mem-b', name: 'Bob' }];
            return [
                { id: 'mem-a', name: 'Alice', userId: 'user-a', isMe: true, status: 'ACTIVE' },
                { id: 'mem-b', name: 'Bob', userId: 'user-b', isMe: false, status: 'ACTIVE' },
            ];
        }) as any;
        prisma.splitExpense.findMany = (async () => []) as any;
        prisma.splitSettlement.findMany = (async () => []) as any;
        prisma.splitExpense.create = (async (args: any) => ({
            id: 'exp-inc',
            groupId: 'grp-1',
            entryType: 'INCOME',
            description: args.data.description,
            amountPaise: 200000n,
            date: new Date('2026-12-08T00:00:00Z'),
            category: null,
            accountId: 10,
            categoryAccountId: 70,
            paidById: 'mem-a',
            transactionId: null,
            status: 'APPROVED',
            shares: args.data.shares.create.map((s: any) => ({ ...s, transactionId: null })),
        })) as any;
        prisma.account.findFirst = (async (args: any) => {
            if (args?.where?.id === 70) return { id: 70, type: 'INCOME' };
            if (args?.where?.id === 31) return { id: 31, type: 'ASSET' };
            if (args?.where?.id === 10) return { id: 10, type: 'ASSET' };
            return null;
        }) as any;
        prisma.splitCounterAccount.findUnique = (async () => ({ accountId: 31 })) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxArgs.push(args.data);
                        return { id: 920, userId: 'user-a', splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async () => 3,
                    findMany: async () => [
                        { id: 10, type: 'ASSET' },
                        { id: 70, type: 'INCOME' },
                        { id: 31, type: 'ASSET' },
                    ],
                },
                splitShare: { updateMany: async () => ({ count: 1 }) },
                splitExpense: { updateMany: async () => ({ count: 1 }) },
                attachment: { findMany: async () => [], update: async () => ({}), create: async () => ({}) },
            };
            return fn(tx);
        }) as any;

        await addExpense('user-a', 'grp-1', {
            entryType: 'INCOME',
            description: 'Freelance Gig',
            amountPaise: 200000n,
            paidById: 'mem-a',
            memberIds: ['mem-a', 'mem-b'],
            accountId: 10,
            categoryAccountId: 70,
            postMine: true,
        });

        assert.deepEqual(postedTxArgs[0].splits.create, [
            { accountId: 10, amount: 200000n, units: null },
            { accountId: 70, amount: -100000n, units: null },
            { accountId: 31, amount: -100000n, units: null },
        ]);
    });

    it('invites unregistered emails to join fynd.money first, then promotes to group INVITED upon account claim', async () => {
        const createdMembers: any[] = [];
        const updatedMembers: any[] = [];
        const notifications: any[] = [];

        prisma.splitGroup.findFirst = (async (args: any) => {
            if (args?.include) {
                return {
                    id: 'grp-trip',
                    userId: 'user-a',
                    name: 'Goa Trip',
                    emoji: null,
                    postingMode: 'DRAFT',
                    updatedAt: new Date(),
                    user: { name: 'Alice' },
                    members: createdMembers.length
                        ? [
                              {
                                  id: 'mem-new',
                                  name: 'newfriend',
                                  email: 'new.friend@gmail.com',
                                  isMe: false,
                                  userId: null,
                                  status: 'ACTIVE',
                                  postAccountId: null,
                                  accountId: null,
                              },
                          ]
                        : [],
                    expenses: [],
                    settlements: [],
                };
            }
            return { id: 'grp-trip', userId: 'user-a', name: 'Goa Trip' };
        }) as any;
        prisma.splitGroup.findUnique = (async () => ({ id: 'grp-trip', name: 'Goa Trip' })) as any;
        prisma.user.findUnique = (async (args: any) => {
            if (args?.where?.id === 'user-a') return { name: 'Alice', email: 'alice@example.com' };
            if (args?.where?.id === 'user-new') return { email: 'newfriend@gmail.com', name: 'New Friend' };
            return null;
        }) as any;
        prisma.user.findFirst = (async () => null) as any;
        prisma.$queryRaw = (async () => []) as any;
        prisma.splitMember.findFirst = (async () => null) as any;
        prisma.splitMember.findMany = (async () => []) as any;
        prisma.splitMember.create = (async (args: any) => {
            const row = { id: 'mem-new', ...args.data };
            createdMembers.push(row);
            return row;
        }) as any;
        prisma.splitCounterAccount.findMany = (async () => []) as any;
        prisma.attachment.findMany = (async () => []) as any;

        const inviteRes = await inviteByEmail('user-a', 'grp-trip', 'new.friend@gmail.com');
        assert.equal(inviteRes.inviteStatus, 'fynd_invite_sent');
        assert.equal(createdMembers.length, 1);
        assert.equal(createdMembers[0].email, 'new.friend@gmail.com');
        assert.equal(createdMembers[0].userId, undefined);

        prisma.splitMember.findMany = (async () => [
            {
                id: 'mem-new',
                groupId: 'grp-trip',
                email: 'new.friend@gmail.com',
                userId: null,
                group: { id: 'grp-trip', name: 'Goa Trip', user: { name: 'Alice' } },
            },
        ]) as any;
        prisma.splitMember.findFirst = (async () => null) as any;
        prisma.splitMember.update = (async (args: any) => {
            updatedMembers.push(args.data);
            return args.data;
        }) as any;
        prisma.splitShare.count = (async () => 2) as any;
        prisma.notification.create = (async (args: any) => {
            notifications.push(args.data);
            return { id: 1, ...args.data };
        }) as any;
        prisma.pushToken.findMany = (async () => []) as any;

        const claimed = await claimPendingSplitInvitesForUser('user-new', 'newfriend@gmail.com');
        assert.equal(claimed, 1);
        assert.equal(updatedMembers[0].userId, 'user-new');
        assert.equal(updatedMembers[0].status, 'INVITED');
        assert.equal(notifications[0].type, 'split_invite');
        assert.match(notifications[0].body, /2 existing shared expenses/);
    });

    it('AUTO mode posts creator share with explicit categoryAccountId and skips other members without dumping to random account', async () => {
        const postedTxUsers: string[] = [];
        const postedTxArgs: any[] = [];

        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-auto',
            userId: 'user-a',
            name: 'Auto Group',
            postingMode: 'AUTO',
        })) as any;
        prisma.splitGroup.findUnique = (async () => ({ userId: 'user-a' })) as any;
        prisma.splitGroup.update = (async () => ({})) as any;
        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-b',
            groupId: 'grp-auto',
            userId: 'user-b',
            name: 'Bob',
            isMe: false,
            status: 'ACTIVE',
            postAccountId: 201,
        })) as any;
        prisma.splitMember.findMany = (async (args: any) => {
            if (args?.where?.id?.in) return [{ id: 'mem-a', name: 'Alice' }];
            return [
                { id: 'mem-a', groupId: 'grp-auto', name: 'Alice', userId: 'user-a', isMe: true, status: 'ACTIVE', postAccountId: 101 },
                { id: 'mem-b', groupId: 'grp-auto', name: 'Bob', userId: 'user-b', isMe: false, status: 'ACTIVE', postAccountId: 201 },
            ];
        }) as any;
        prisma.splitMember.findUnique = (async () => ({ id: 'mem-b', name: 'Bob' })) as any;

        const createdExpense = {
            id: 'exp-auto-1',
            groupId: 'grp-auto',
            entryType: 'EXPENSE',
            description: 'Dinner out',
            amountPaise: 20000n,
            date: new Date('2026-12-08T00:00:00Z'),
            category: null,
            accountId: 201,
            categoryAccountId: 250,
            paidById: 'mem-b',
            transactionId: null,
            status: 'APPROVED',
            shares: [
                { memberId: 'mem-a', amountPaise: 10000n, transactionId: null },
                { memberId: 'mem-b', amountPaise: 10000n, transactionId: null },
            ],
        };
        prisma.splitExpense.findMany = (async () => []) as any;
        prisma.splitSettlement.findMany = (async () => []) as any;
        prisma.splitExpense.create = (async () => createdExpense) as any;
        prisma.splitExpense.findFirst = (async () => createdExpense) as any;
        prisma.account.findFirst = (async (args: any) => {
            // Only Bob owns category account 250 and bank account 201; Alice owns unrelated expense account 150.
            if (args?.where?.userId === 'user-b' && args?.where?.id === 250) return { id: 250, type: 'EXPENSE' };
            if (args?.where?.userId === 'user-b' && args?.where?.id === 201) return { id: 201, type: 'ASSET' };
            if (args?.where?.userId === 'user-a' && args?.where?.type === 'EXPENSE' && !args?.where?.id) {
                return { id: 150, type: 'EXPENSE' };
            }
            if (args?.where?.id === 301) return { id: 301, type: 'ASSET' };
            return null;
        }) as any;
        const completedShareUpdates: string[] = [];
        prisma.splitCounterAccount.findUnique = (async () => ({ accountId: 301 })) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxUsers.push(args.data.userId);
                        postedTxArgs.push(args.data);
                        return { id: 950, userId: args.data.userId, splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async (args: any) => args?.where?.id?.in?.length ?? 2,
                    findMany: async () => [
                        { id: 250, type: 'EXPENSE' },
                        { id: 301, type: 'ASSET' },
                        { id: 201, type: 'ASSET' },
                    ],
                },
                splitShare: {
                    updateMany: async (args: any) => {
                        completedShareUpdates.push(args?.where?.memberId);
                        return { count: 1 };
                    },
                },
                splitExpense: { updateMany: async () => ({ count: 1 }) },
                attachment: { findMany: async () => [] },
            };
            return fn(tx);
        }) as any;
        const notifications: any[] = [];
        prisma.notification.create = (async (args: any) => {
            notifications.push(args?.data);
            return { id: notifications.length };
        }) as any;
        prisma.pushToken.findMany = (async () => []) as any;

        const result = await addExpense('user-b', 'grp-auto', {
            description: 'Dinner out',
            amountPaise: 20000n,
            paidById: 'mem-b',
            memberIds: ['mem-a', 'mem-b'],
            accountId: 201,
            categoryAccountId: 250,
        });

        // Explicit-category-only posting: Bob posts with his chosen category (250),
        // while Alice stays unposted until she picks her own category and gets notified.
        assert.deepEqual(
            postedTxUsers,
            ['user-b'],
            'Only the creator with an owned explicit category account should auto-post',
        );
        assert.deepEqual(completedShareUpdates, ['mem-b']);
        assert.equal(result.autoPostFailures.length, 1);
        assert.equal(result.autoPostFailures[0]?.memberId, 'mem-a');
        assert.equal(result.autoPostFailures[0]?.code, 'CATEGORY_ACCOUNT_REQUIRED');
        assert.ok(
            notifications.some((n) => n?.userId === 'user-a' && n?.type === 'split_post_failed'),
            'Alice should be notified to choose her category manually',
        );
    });

    it('computes cross-net plan (A owes B 100, B owes C 200 => A pays C 100, B pays C 100) with hops and balanced adjustment legs', () => {
        const members = [
            { id: 'mem-a', name: 'Alice' },
            { id: 'mem-b', name: 'Bob' },
            { id: 'mem-c', name: 'Charlie' },
        ];
        const expenses = [
            // B paid 100 for A -> A owes B 100
            {
                paidById: 'mem-b',
                amountPaise: 10000n,
                entryType: 'EXPENSE',
                shares: [{ memberId: 'mem-a', amountPaise: 10000n }],
            },
            // C paid 200 for B -> B owes C 200
            {
                paidById: 'mem-c',
                amountPaise: 20000n,
                entryType: 'EXPENSE',
                shares: [{ memberId: 'mem-b', amountPaise: 20000n }],
            },
        ];

        const plan = computeCrossNetPlan(members, expenses, []);
        assert.equal(plan.needsAdjustment, true);
        assert.deepEqual(plan.directTransfers, [
            { fromId: 'mem-a', fromName: 'Alice', toId: 'mem-b', toName: 'Bob', amountPaise: '10000' },
            { fromId: 'mem-b', fromName: 'Bob', toId: 'mem-c', toName: 'Charlie', amountPaise: '20000' },
        ]);
        assert.deepEqual(plan.netTransfers, [
            { fromId: 'mem-a', fromName: 'Alice', toId: 'mem-c', toName: 'Charlie', amountPaise: '10000' },
            { fromId: 'mem-b', fromName: 'Bob', toId: 'mem-c', toName: 'Charlie', amountPaise: '10000' },
        ]);
        assert.deepEqual(plan.hops, [
            {
                fromId: 'mem-a',
                fromName: 'Alice',
                viaId: 'mem-b',
                viaName: 'Bob',
                toId: 'mem-c',
                toName: 'Charlie',
                amountPaise: '10000',
            },
        ]);
        assert.ok(plan.explanation.some((line) => line.includes('offsets via Bob')));

        // Every member's bilateral delta legs must sum strictly to 0.
        for (const m of members) {
            const sum = plan.legs.filter((l) => l.memberId === m.id).reduce((acc, l) => acc + l.deltaPaise, 0n);
            assert.equal(sum, 0n);
        }

        // Applying those legs yields directTransfers === netTransfers and needsAdjustment === false.
        const after = computeCrossNetPlan(members, expenses, [], [{ legs: plan.legs }]);
        assert.equal(after.needsAdjustment, false);
        assert.deepEqual(after.directTransfers, after.netTransfers);
    });

    it('applyCrossNetSettlement records SplitAdjustment and posts balanced counterparty GL entry for caller', async () => {
        const postedTxArgs: any[] = [];
        let createdAdjustment: any = null;
        let adjustmentEntryUpdated: any = null;

        const baseGroup = {
            id: 'grp-cn',
            userId: 'user-a',
            name: 'Trip CrossNet',
            emoji: null,
            postingMode: 'DRAFT',
            crossNetEnabled: true,
            user: { name: 'Alice' },
            members: [
                { id: 'mem-a', groupId: 'grp-cn', name: 'Alice', email: null, isMe: true, userId: 'user-a', status: 'ACTIVE', postAccountId: null, accountId: null },
                { id: 'mem-b', groupId: 'grp-cn', name: 'Bob', email: null, isMe: false, userId: 'user-b', status: 'ACTIVE', postAccountId: null, accountId: 301 },
                { id: 'mem-c', groupId: 'grp-cn', name: 'Charlie', email: null, isMe: false, userId: 'user-c', status: 'ACTIVE', postAccountId: null, accountId: 302 },
            ],
            expenses: [
                {
                    id: 'exp-1',
                    entryType: 'EXPENSE',
                    description: 'Coffee',
                    amountPaise: 10000n,
                    date: new Date('2026-12-08T00:00:00Z'),
                    category: null,
                    accountId: null,
                    categoryAccountId: null,
                    paidById: 'mem-b',
                    paidBy: { name: 'Bob' },
                    status: 'APPROVED',
                    transactionId: null,
                    approvals: [],
                    shares: [{ memberId: 'mem-a', amountPaise: 10000n, transactionId: null, shareForBooks: true }],
                },
                {
                    id: 'exp-2',
                    entryType: 'EXPENSE',
                    description: 'Dinner',
                    amountPaise: 20000n,
                    date: new Date('2026-12-08T00:00:00Z'),
                    category: null,
                    accountId: null,
                    categoryAccountId: null,
                    paidById: 'mem-c',
                    paidBy: { name: 'Charlie' },
                    status: 'APPROVED',
                    transactionId: null,
                    approvals: [],
                    shares: [{ memberId: 'mem-b', amountPaise: 20000n, transactionId: null, shareForBooks: true }],
                },
            ],
            settlements: [],
            adjustments: [] as any[],
        };

        prisma.splitGroup.findFirst = (async () => ({
            ...baseGroup,
            adjustments: createdAdjustment ? [createdAdjustment] : [],
        })) as any;
        prisma.splitGroup.update = (async () => ({})) as any;
        prisma.splitAdjustment.create = (async (args: any) => {
            createdAdjustment = {
                id: 'adj-1',
                groupId: 'grp-cn',
                date: new Date('2026-12-08T00:00:00Z'),
                note: args.data.note,
                hopsJson: args.data.hopsJson,
                explanation: args.data.explanation,
                legs: args.data.legs.create,
                entries: args.data.entries.create.map((e: any) => ({ ...e, transactionId: null })),
            };
            return createdAdjustment;
        }) as any;
        prisma.splitCounterAccount.findUnique = (async (args: any) => {
            const mid = args.where.userId_groupId_memberId.memberId;
            if (mid === 'mem-b') return { accountId: 301 };
            if (mid === 'mem-c') return { accountId: 302 };
            return null;
        }) as any;
        prisma.splitCounterAccount.findMany = (async () => [
            { memberId: 'mem-b', accountId: 301 },
            { memberId: 'mem-c', accountId: 302 },
        ]) as any;
        // Mapped counter accounts 301/302 must pass the C3 existence check.
        prisma.account.findFirst = (async (args: any) =>
            args?.where?.id === 301 || args?.where?.id === 302 ? { id: args.where.id, type: 'ASSET' } : null) as any;
        (prisma.splitAdjustmentEntry as any).findUnique = async () => null;
        prisma.attachment.findMany = (async () => []) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                transaction: {
                    create: async (args: any) => {
                        postedTxArgs.push(args.data);
                        if (createdAdjustment) {
                            const entry = createdAdjustment.entries.find((e: any) => e.memberId === 'mem-a');
                            if (entry) entry.transactionId = 990;
                        }
                        return { id: 990, userId: 'user-a', splits: args.data.splits.create };
                    },
                },
                transactionHistory: { create: async () => ({}) },
                transactionSplit: { aggregate: async () => ({ _sum: { amount: 100000000n } }) },
                account: {
                    count: async (args: any) => args?.where?.id?.in?.length ?? 2,
                    findMany: async () => [
                        { id: 301, type: 'ASSET' },
                        { id: 302, type: 'ASSET' },
                    ],
                },
                splitAdjustmentEntry: {
                    upsert: async (args: any) => {
                        adjustmentEntryUpdated = args.update ?? args.create;
                        return adjustmentEntryUpdated;
                    },
                },
            };
            return fn(tx);
        }) as any;
        prisma.transaction.findMany = (async () => [{ id: 990 }]) as any;

        const detail = await applyCrossNetSettlement('user-a', 'grp-cn', { postToBooks: true });
        assert.equal(postedTxArgs.length, 1);
        assert.deepEqual(postedTxArgs[0].splits.create, [
            { accountId: 301, amount: 10000n, units: null },
            { accountId: 302, amount: -10000n, units: null },
        ]);
        assert.equal(adjustmentEntryUpdated.transactionId, 990);
        assert.equal(detail.crossNet?.needsAdjustment, false);
        assert.deepEqual(detail.transfers, [
            { fromId: 'mem-a', fromName: 'Alice', toId: 'mem-c', toName: 'Charlie', amountPaise: '10000' },
            { fromId: 'mem-b', fromName: 'Bob', toId: 'mem-c', toName: 'Charlie', amountPaise: '10000' },
        ]);
        assert.equal(detail.crossNet?.appliedAdjustments[0].myTransactionId, 990);
    });

    it('deleteGroup soft-deletes for the owner (M60) and allows non-owner member to remove group from their list', async () => {
        let softDeleted: { id: string; deletedAt: Date } | null = null;
        let hardDeleted = false;

        prisma.splitGroup.findFirst = (async () => ({ id: 'grp-posted', userId: 'user-a' })) as any;
        prisma.splitGroup.update = (async (args: any) => {
            softDeleted = { id: args.where.id, deletedAt: args.data.deletedAt };
            return { id: args.where.id };
        }) as any;
        prisma.splitGroup.delete = (async () => {
            hardDeleted = true;
            return {};
        }) as any;

        await deleteGroup('user-a', 'grp-posted');
        assert.equal(softDeleted?.id, 'grp-posted');
        assert.ok(softDeleted?.deletedAt instanceof Date, 'owner delete stamps deletedAt instead of hard-deleting');
        assert.equal(hardDeleted, false);

        // Joined non-owner member leaving does not fail or delete owner's group; unlinks self cleanly.
        let unlinkedWhere: any = null;
        let clearedCounterWhere: any = null;
        prisma.splitGroup.findFirst = (async () => ({ id: 'grp-posted', userId: 'user-a' })) as any;
        prisma.$transaction = (async (fn: any) => {
            const tx = {
                splitCounterAccount: {
                    deleteMany: async (args: any) => {
                        clearedCounterWhere = args.where;
                        return { count: 1 };
                    },
                },
                splitMember: {
                    updateMany: async (args: any) => {
                        unlinkedWhere = { where: args.where, data: args.data };
                        return { count: 1 };
                    },
                },
            };
            return fn(tx);
        }) as any;

        await deleteGroup('user-b', 'grp-posted');
        assert.deepEqual(clearedCounterWhere, { userId: 'user-b', groupId: 'grp-posted' });
        assert.deepEqual(unlinkedWhere.where, { groupId: 'grp-posted', userId: 'user-b' });
        assert.equal(unlinkedWhere.data.userId, null);
        assert.equal(unlinkedWhere.data.status, 'DECLINED');
    });

    it('includes all non-declined INVITED members in groupDetail balances and roster regardless of prior activity', async () => {
        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-mix',
            userId: 'user-a',
            name: 'Goa Trip',
            emoji: null,
            postingMode: 'DRAFT',
            crossNetEnabled: true,
            user: { name: 'Alice' },
            members: [
                { id: 'mem-a', groupId: 'grp-mix', name: 'Alice', email: 'alice@example.com', isMe: true, userId: 'user-a', status: 'ACTIVE', postAccountId: null, accountId: null, invitedAt: null },
                { id: 'mem-b', groupId: 'grp-mix', name: 'Bob', email: 'bob@example.com', isMe: false, userId: 'user-b', status: 'INVITED', postAccountId: null, accountId: 301, invitedAt: new Date('2026-12-08T00:00:00Z') },
                { id: 'mem-c', groupId: 'grp-mix', name: 'Charlie', email: 'charlie@example.com', isMe: false, userId: 'user-c', status: 'INVITED', postAccountId: null, accountId: null, invitedAt: new Date('2026-12-08T00:00:00Z') },
            ],
            expenses: [
                {
                    id: 'exp-1',
                    entryType: 'EXPENSE',
                    description: 'Hotel',
                    amountPaise: 20000n,
                    date: new Date('2026-12-08T00:00:00Z'),
                    category: null,
                    accountId: null,
                    categoryAccountId: null,
                    paidById: 'mem-a',
                    paidBy: { name: 'Alice' },
                    status: 'APPROVED',
                    transactionId: null,
                    approvals: [],
                    shares: [
                        { memberId: 'mem-a', amountPaise: 10000n, transactionId: null, shareForBooks: true },
                        { memberId: 'mem-b', amountPaise: 10000n, transactionId: null, shareForBooks: true },
                    ],
                },
            ],
            settlements: [],
            adjustments: [],
        })) as any;
        prisma.splitCounterAccount.findMany = (async () => []) as any;
        prisma.attachment.findMany = (async () => []) as any;

        const detail = await groupDetail('user-a', 'grp-mix');
        // Both invited members (Bob with prior activity and Charlie with 0 activity) appear in members so
        // the owner can record new expenses with either of them before they accept.
        assert.deepEqual(detail.members.map((m) => m.id), ['mem-a', 'mem-b', 'mem-c']);
        assert.equal(detail.members[1].status, 'INVITED');
        assert.equal(detail.members[1].netPaise, '-10000');
        assert.equal(detail.members[2].status, 'INVITED');
        assert.equal(detail.members[2].netPaise, '0');
        assert.deepEqual(detail.invited.map((i) => i.id), ['mem-b', 'mem-c']);
        assert.deepEqual(detail.transfers, [
            { fromId: 'mem-b', fromName: 'Bob', toId: 'mem-a', toName: 'Alice', amountPaise: '10000' },
        ]);
    });

    it('listInvites claims pending unregistered invites (excluding DECLINED) for verified users without re-sending emails', async () => {
        const memberFindManyWheres: any[] = [];
        let updatedMemberData: any = null;
        let notifCreated = false;

        prisma.user.findUnique = (async () => ({
            email: 'newfriend@gmail.com',
            isVerified: true,
        })) as any;
        prisma.splitMember.findMany = (async (args: any) => {
            memberFindManyWheres.push(args.where);
            if (args?.where?.userId === null) {
                return [
                    {
                        id: 'mem-claimed',
                        groupId: 'grp-1',
                        email: 'new.friend@gmail.com',
                        userId: null,
                        group: { id: 'grp-1', name: 'Flatmates', user: { name: 'Alice' } },
                    },
                ];
            }
            return [
                {
                    id: 'mem-claimed',
                    invitedAt: new Date('2026-12-08T00:00:00Z'),
                    createdAt: new Date('2026-12-08T00:00:00Z'),
                    group: {
                        id: 'grp-1',
                        name: 'Flatmates',
                        emoji: null,
                        updatedAt: new Date('2026-12-08T00:00:00Z'),
                        user: { name: 'Alice' },
                    },
                },
            ];
        }) as any;
        prisma.splitMember.findFirst = (async () => null) as any;
        prisma.splitMember.update = (async (args: any) => {
            updatedMemberData = args.data;
            return args.data;
        }) as any;
        prisma.splitShare.count = (async () => 1) as any;
        prisma.notification.create = (async () => {
            notifCreated = true;
            return { id: 1 };
        }) as any;
        prisma.pushToken.findMany = (async () => []) as any;

        const invites = await listInvites('user-new');
        assert.deepEqual(memberFindManyWheres[0].status, { not: 'DECLINED' });
        assert.equal(memberFindManyWheres[1].status, 'INVITED');
        assert.equal(updatedMemberData.userId, 'user-new');
        assert.equal(updatedMemberData.status, 'INVITED');
        assert.equal(notifCreated, true);
        assert.equal(invites.length, 1);
        assert.equal(invites[0].groupId, 'grp-1');
    });

    it('respondToInvite backfills SplitApproval rows for pending APPROVE-mode expenses and returns unpostedSharedCount', async () => {
        const approvalRows: any[] = [];

        prisma.splitMember.findFirst = (async () => ({
            id: 'mem-b',
            groupId: 'grp-app',
            userId: 'user-b',
            status: 'INVITED',
        })) as any;
        prisma.splitMember.update = (async () => ({ id: 'mem-b', status: 'ACTIVE' })) as any;
        prisma.splitExpense.findMany = (async () => [
            { id: 'exp-pending-1' },
            { id: 'exp-pending-2' },
        ]) as any;
        prisma.splitApproval.upsert = (async (args: any) => {
            approvalRows.push(args.create);
            return args.create;
        }) as any;
        prisma.splitGroup.findUnique = (async () => ({ userId: 'user-a', name: 'Shared Flat' })) as any;
        prisma.user.findUnique = (async () => ({ name: 'Bob' })) as any;
        prisma.notification.create = (async () => ({ id: 1 })) as any;
        prisma.pushToken.findMany = (async () => []) as any;
        prisma.splitShare.count = (async () => 3) as any;
        prisma.splitGroup.findFirst = (async () => ({
            id: 'grp-app',
            userId: 'user-a',
            name: 'Shared Flat',
            emoji: null,
            postingMode: 'APPROVE',
            crossNetEnabled: true,
            user: { name: 'Alice' },
            members: [
                { id: 'mem-a', groupId: 'grp-app', name: 'Alice', email: 'alice@example.com', isMe: true, userId: 'user-a', status: 'ACTIVE', postAccountId: null, accountId: null, invitedAt: null },
                { id: 'mem-b', groupId: 'grp-app', name: 'Bob', email: 'bob@example.com', isMe: false, userId: 'user-b', status: 'ACTIVE', postAccountId: null, accountId: null, invitedAt: null },
            ],
            expenses: [],
            settlements: [],
            adjustments: [],
        })) as any;
        prisma.splitCounterAccount.findMany = (async () => []) as any;
        prisma.attachment.findMany = (async () => []) as any;

        const res = await respondToInvite('user-b', 'grp-app', true);
        assert.equal(res.joined, true);
        assert.equal(res.unpostedSharedCount, 3);
        assert.deepEqual(approvalRows, [
            { expenseId: 'exp-pending-1', memberId: 'mem-b', status: 'PENDING' },
            { expenseId: 'exp-pending-2', memberId: 'mem-b', status: 'PENDING' },
        ]);
    });
});

describe('settlement derivation', () => {
    const members = [
        { id: 'a', name: 'Me', email: 'me@example.com', isMe: true },
        { id: 'b', name: 'Rohan', email: null, isMe: false },
    ];

    const dinner = {
        paidById: 'a',
        amountPaise: 100000n,
        shares: [
            { memberId: 'a', amountPaise: 50000n },
            { memberId: 'b', amountPaise: 50000n },
        ],
    };

    it('clears the debt once the whole share is settled', () => {
        const balances = balancesFor(members, [dinner], [{ fromId: 'b', toId: 'a', amountPaise: 50000n }]);
        assert.equal(balances.find((row) => row.id === 'a')!.netPaise, '0');
        assert.equal(balances.find((row) => row.id === 'b')!.netPaise, '0');
        assert.deepEqual(settlePlan(balances.map((row) => ({ id: row.id, name: row.name, netPaise: BigInt(row.netPaise) }))), []);
    });

    it('leaves the remainder after a partial settlement', () => {
        const balances = balancesFor(members, [dinner], [{ fromId: 'b', toId: 'a', amountPaise: 20000n }]);
        assert.equal(balances.find((row) => row.id === 'b')!.settledPaise, '20000');
        const plan = settlePlan(balances.map((row) => ({ id: row.id, name: row.name, netPaise: BigInt(row.netPaise) })));
        assert.equal(plan.length, 1);
        assert.equal(plan[0].fromId, 'b');
        assert.equal(plan[0].toId, 'a');
        assert.equal(plan[0].amountPaise, '30000');
    });
});
