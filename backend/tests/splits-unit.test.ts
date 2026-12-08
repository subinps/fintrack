import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { addExpense, postMyShare } from '../src/services/splits';

describe('splits service unit flows (A+B+C shared ledger effects)', () => {
    const originalGroupFindFirst = prisma.splitGroup.findFirst;
    const originalGroupUpdate = prisma.splitGroup.update;
    const originalMemberFindFirst = prisma.splitMember.findFirst;
    const originalMemberFindMany = prisma.splitMember.findMany;
    const originalMemberFindUnique = prisma.splitMember.findUnique;
    const originalMemberUpdate = prisma.splitMember.update;
    const originalExpenseCreate = prisma.splitExpense.create;
    const originalExpenseFindFirst = prisma.splitExpense.findFirst;
    const originalAccountFindFirst = prisma.account.findFirst;
    const originalCounterFindUnique = prisma.splitCounterAccount.findUnique;
    const originalCounterUpsert = prisma.splitCounterAccount.upsert;
    const originalTransaction = prisma.$transaction;

    afterEach(() => {
        prisma.splitGroup.findFirst = originalGroupFindFirst;
        prisma.splitGroup.update = originalGroupUpdate;
        prisma.splitMember.findFirst = originalMemberFindFirst;
        prisma.splitMember.findMany = originalMemberFindMany;
        prisma.splitMember.findUnique = originalMemberFindUnique;
        prisma.splitMember.update = originalMemberUpdate;
        prisma.splitExpense.create = originalExpenseCreate;
        prisma.splitExpense.findFirst = originalExpenseFindFirst;
        prisma.account.findFirst = originalAccountFindFirst;
        prisma.splitCounterAccount.findUnique = originalCounterFindUnique;
        prisma.splitCounterAccount.upsert = originalCounterUpsert;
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
            if (args.where.type === 'EXPENSE') return { id: 20 };
            return { id: 10 };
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

    it('lets B choose expense category & description on postMyShare and posts Expense Dr to A Cr', async () => {
        const postedTxArgs: any[] = [];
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
            if (args.where.id === 250 && args.where.userId === 'user-b' && args.where.type === 'EXPENSE') {
                return { id: 250 };
            }
            if (args.where.id === 350 && args.where.userId === 'user-b') {
                return { id: 350 };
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
                account: {
                    count: async (args: any) => args?.where?.id?.in?.length ?? 2,
                    findMany: async () => [
                        { id: 250, type: 'EXPENSE' },
                        { id: 350, type: 'ASSET' },
                    ],
                },
                splitShare: { updateMany: async () => ({ count: 1 }) },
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
    });
});
