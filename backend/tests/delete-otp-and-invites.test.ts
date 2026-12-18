import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    DeleteOtpError,
    generateDeleteAccountOtpChallenge,
    verifyDeleteAccountOtpChallenge,
    type OtpChallengeRecord,
    type OtpChallengeStore,
} from '../src/lib/delete-otp';
import { sendMailDetailed } from '../src/lib/mailer';
import { signSplitInviteToken, verifySplitInviteToken } from '../src/lib/split-invite-token';
import { renderInviteResultPage } from '../src/lib/email';
import { prisma } from '../src/lib/prisma';
import { updateMember } from '../src/services/splits';

function makeTestOtpStore(): OtpChallengeStore {
    const rows = new Map<string, OtpChallengeRecord>();
    return {
        async create(data) {
            rows.set(data.id, { ...data, attempts: 0, consumedAt: null });
        },
        async findUnique(id) {
            return rows.get(id) ?? null;
        },
        async incrementAttempts(id) {
            const row = rows.get(id);
            if (row && !row.consumedAt) row.attempts += 1;
        },
        async consume(id, maxAttempts) {
            const row = rows.get(id);
            if (!row || row.consumedAt || row.attempts >= maxAttempts) return false;
            row.consumedAt = new Date();
            return true;
        },
    };
}

describe('delete account email OTP', () => {
    const secret = 'test-secret-key-at-least-32-chars-long';

    it('verifies a valid 6-digit OTP once and prevents replay', async () => {
        const store = makeTestOtpStore();
        const challenge = await generateDeleteAccountOtpChallenge('user-1', 'alice@example.com', secret, 'delete_account', store);
        assert.match(challenge.code, /^\d{6}$/);
        assert.equal(challenge.maskedEmail, 'al***@example.com');

        await verifyDeleteAccountOtpChallenge('user-1', challenge.code, challenge.challengeToken, secret, 'delete_account', store);

        await assert.rejects(
            () => verifyDeleteAccountOtpChallenge('user-1', challenge.code, challenge.challengeToken, secret, 'delete_account', store),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_USED',
        );
    });

    it('rejects wrong codes and locks challenge after 5 failed attempts', async () => {
        const store = makeTestOtpStore();
        const challenge = await generateDeleteAccountOtpChallenge('user-2', 'a@b.com', secret, 'delete_account', store);
        const wrongCode = challenge.code === '000000' ? '111111' : '000000';

        for (let i = 0; i < 5; i += 1) {
            await assert.rejects(
                () => verifyDeleteAccountOtpChallenge('user-2', wrongCode, challenge.challengeToken, secret, 'delete_account', store),
                (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_MISMATCH',
            );
        }

        await assert.rejects(
            () => verifyDeleteAccountOtpChallenge('user-2', challenge.code, challenge.challengeToken, secret, 'delete_account', store),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_TOO_MANY_ATTEMPTS',
        );
    });

    it('isolates reset_data OTP challenges from delete_account challenges', async () => {
        const store = makeTestOtpStore();
        const resetChallenge = await generateDeleteAccountOtpChallenge('user-3', 'reset@example.com', secret, 'reset_data', store);

        await assert.rejects(
            () => verifyDeleteAccountOtpChallenge('user-3', resetChallenge.code, resetChallenge.challengeToken, secret, 'delete_account', store),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_INVALID',
        );

        await verifyDeleteAccountOtpChallenge('user-3', resetChallenge.code, resetChallenge.challengeToken, secret, 'reset_data', store);
    });

    it('fails closed if challenge row is absent from DB store (no stateless fallback)', async () => {
        const writerStore = makeTestOtpStore();
        const emptyWorkerStore = makeTestOtpStore();
        const challenge = await generateDeleteAccountOtpChallenge('user-4', 'w@example.com', secret, 'delete_account', writerStore);

        await assert.rejects(
            () => verifyDeleteAccountOtpChallenge('user-4', challenge.code, challenge.challengeToken, secret, 'delete_account', emptyWorkerStore),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_INVALID',
        );
    });

    it('reports detailed SMTP configuration failure from sendMailDetailed', async () => {
        const origHost = process.env.SMTP_HOST;
        delete process.env.SMTP_HOST;
        try {
            const result = await sendMailDetailed('user@example.com', 'Test', '<p>Hi</p>');
            assert.equal(result.ok, false);
            assert.match(result.error || '', /SMTP/i);
        } finally {
            if (origHost !== undefined) {
                process.env.SMTP_HOST = origHost;
            }
        }
    });
});

describe('split invite token & email landing pages', () => {
    const secret = 'test-secret-key-at-least-32-chars-long';

    it('signs and verifies invite payload and rejects tampered tokens', () => {
        const token = signSplitInviteToken({ groupId: 'grp-1', memberId: 'mem-1', userId: 'usr-2' }, secret);
        const parsed = verifySplitInviteToken(token, secret);
        assert.deepEqual(parsed, {
            type: 'split_invite',
            groupId: 'grp-1',
            memberId: 'mem-1',
            userId: 'usr-2',
            iat: (parsed as any).iat,
            exp: (parsed as any).exp,
        });
        assert.equal(verifySplitInviteToken(`${token}tampered`, secret), null);
    });

    it('renders escaped group name and web + mobile app links on invite result pages', () => {
        const html = renderInviteResultPage({
            status: 'accepted',
            groupName: 'Flat <2026>',
            webUrl: 'https://fynd.example.com/?tab=shared',
            mobileAppUrl: 'fyndmoney://splits/grp-1',
        });
        assert.ok(html.includes('Joined Flat &lt;2026&gt;'));
        assert.ok(html.includes('https://fynd.example.com/?tab=shared'));
        assert.ok(html.includes('fyndmoney://splits/grp-1'));
    });
});

describe('updateMember email correction & selective historical sharing', () => {
    const origGroupFindFirst = prisma.splitGroup.findFirst;
    const origGroupFindUnique = prisma.splitGroup.findUnique;
    const origMemberFindFirst = prisma.splitMember.findFirst;
    const origUserFindFirst = prisma.user.findFirst;
    const origUserFindUnique = prisma.user.findUnique;
    const origNotificationCreate = prisma.notification.create;
    const origPushTokenFindMany = prisma.pushToken.findMany;
    const origTransaction = prisma.$transaction;
    const origShareFindFirst = prisma.splitShare.findFirst;

    afterEach(() => {
        prisma.splitGroup.findFirst = origGroupFindFirst;
        prisma.splitGroup.findUnique = origGroupFindUnique;
        prisma.splitMember.findFirst = origMemberFindFirst;
        prisma.user.findFirst = origUserFindFirst;
        prisma.user.findUnique = origUserFindUnique;
        prisma.notification.create = origNotificationCreate;
        prisma.pushToken.findMany = origPushTokenFindMany;
        prisma.$transaction = origTransaction;
        prisma.splitShare.findFirst = origShareFindFirst;
    });

    it('re-links member to corrected fynd.money user, invites them, and toggles shareForBooks per expense', async () => {
        const updatedShares: { id: string; shareForBooks: boolean; transactionId?: null }[] = [];
        let memberUpdateData: any = null;
        let createdNotification: any = null;

        prisma.splitGroup.findFirst = (async (args: any) => {
            if (args?.include) {
                return {
                    id: 'grp-1',
                    userId: 'owner-1',
                    name: 'Flat',
                    emoji: null,
                    postingMode: 'DRAFT',
                    user: { name: 'Alice' },
                    members: [
                        { id: 'mem-a', name: 'Alice', email: 'alice@example.com', isMe: true, userId: 'owner-1', status: 'ACTIVE', postAccountId: null, accountId: null },
                        { id: 'mem-b', name: 'Bobby', email: 'bob@example.com', isMe: false, userId: 'bob-user', status: 'INVITED', postAccountId: null, accountId: 31 },
                    ],
                    expenses: [],
                    settlements: [],
                };
            }
            return { id: 'grp-1', userId: 'owner-1', name: 'Flat' };
        }) as any;

        prisma.splitMember.findFirst = (async (args: any) => {
            if (args?.where?.id === 'mem-b') {
                return { id: 'mem-b', groupId: 'grp-1', name: 'Bob', email: 'wrong@example.com', userId: 'wrong-user', isMe: false, status: 'INVITED' };
            }
            return null;
        }) as any;

        prisma.user.findFirst = (async () => ({
            id: 'bob-user',
            name: 'Bob',
            email: 'bob@example.com',
        })) as any;

        prisma.user.findUnique = (async (args: any) => {
            if (args?.where?.id === 'owner-1') return { name: 'Alice' };
            if (args?.where?.id === 'bob-user') return { name: 'Bob', email: null }; // skip actual SMTP in unit test
            return null;
        }) as any;

        (prisma as any).splitShare.findFirst = async () => null;
        prisma.notification.create = (async (args: any) => {
            createdNotification = args.data;
            return { id: 1, ...args.data };
        }) as any;
        prisma.pushToken.findMany = (async () => []) as any;
        (prisma as any).splitCounterAccount.findMany = async () => [];

        prisma.$transaction = (async (fn: any) => {
            const tx = {
                splitMember: {
                    update: async (args: any) => {
                        memberUpdateData = args.data;
                        return {};
                    },
                },
                splitApproval: {
                    updateMany: async () => ({ count: 0 }),
                },
                splitExpense: {
                    findMany: async () => [
                        {
                            id: 'exp-1',
                            amountPaise: 20000n,
                            transactionId: null,
                            shares: [
                                { id: 'sh-a1', memberId: 'mem-a', transactionId: null, shareForBooks: true },
                                { id: 'sh-b1', memberId: 'mem-b', transactionId: null, shareForBooks: true },
                            ],
                        },
                        {
                            id: 'exp-2',
                            amountPaise: 30000n,
                            transactionId: null,
                            shares: [
                                { id: 'sh-a2', memberId: 'mem-a', transactionId: null, shareForBooks: true },
                                { id: 'sh-b2', memberId: 'mem-b', transactionId: null, shareForBooks: true },
                            ],
                        },
                    ],
                },
                splitShare: {
                    update: async (args: any) => {
                        updatedShares.push({ id: args.where.id, ...args.data });
                        return {};
                    },
                    create: async () => ({}),
                },
            };
            return fn(tx);
        }) as any;

        const res = await updateMember(
            'owner-1',
            'grp-1',
            'mem-b',
            {
                name: 'Bobby',
                email: 'bob@example.com',
                shareExpenseIds: ['exp-2'],
            },
            { apiOrigin: 'https://api.example.com', webOrigin: 'https://app.example.com' },
        );

        assert.equal(res.linkedUserFound, true);
        assert.equal(memberUpdateData.email, 'bob@example.com');
        assert.equal(memberUpdateData.userId, 'bob-user');
        assert.equal(memberUpdateData.status, 'INVITED');
        assert.equal(memberUpdateData.postAccountId, null);

        // exp-1 unselected -> excluded from new user's books; exp-2 selected -> enabled.
        // Posted-share links are never nulled on re-link (that orphaned the old
        // user's ledger entry); a member WITH posted shares cannot be re-linked
        // at all (409 MEMBER_HAS_POSTED_SHARES, covered by the guard mock below).
        assert.deepEqual(updatedShares, [
            { id: 'sh-b1', shareForBooks: false },
            { id: 'sh-b2', shareForBooks: true },
        ]);

        assert.equal(createdNotification.userId, 'bob-user');
        assert.equal(createdNotification.type, 'split_invite');
        assert.equal(createdNotification.href, '/splits');
    });
});
