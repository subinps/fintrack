import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    DeleteOtpError,
    generateDeleteAccountOtpChallenge,
    verifyDeleteAccountOtpChallenge,
} from '../src/lib/delete-otp';
import { sendMailDetailed } from '../src/lib/mailer';
import { signSplitInviteToken, verifySplitInviteToken } from '../src/lib/split-invite-token';
import { renderInviteResultPage } from '../src/lib/email';
import { prisma } from '../src/lib/prisma';
import { updateMember } from '../src/services/splits';

describe('delete account email OTP', () => {
    const secret = 'test-secret-key-at-least-32-chars-long';

    it('verifies a valid 6-digit OTP once and prevents replay', () => {
        const challenge = generateDeleteAccountOtpChallenge('user-1', 'subin@example.com', secret);
        assert.match(challenge.code, /^\d{6}$/);
        assert.equal(challenge.maskedEmail, 'su***@example.com');

        verifyDeleteAccountOtpChallenge('user-1', challenge.code, challenge.challengeToken, secret);

        assert.throws(
            () => verifyDeleteAccountOtpChallenge('user-1', challenge.code, challenge.challengeToken, secret),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_USED',
        );
    });

    it('rejects wrong codes and locks challenge after 5 failed attempts', () => {
        const challenge = generateDeleteAccountOtpChallenge('user-2', 'a@b.com', secret);
        const wrongCode = challenge.code === '000000' ? '111111' : '000000';

        for (let i = 0; i < 5; i += 1) {
            assert.throws(
                () => verifyDeleteAccountOtpChallenge('user-2', wrongCode, challenge.challengeToken, secret),
                (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_MISMATCH',
            );
        }

        assert.throws(
            () => verifyDeleteAccountOtpChallenge('user-2', challenge.code, challenge.challengeToken, secret),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_TOO_MANY_ATTEMPTS',
        );
    });

    it('isolates reset_data OTP challenges from delete_account challenges', () => {
        const resetChallenge = generateDeleteAccountOtpChallenge('user-3', 'reset@example.com', secret, 'reset_data');

        assert.throws(
            () => verifyDeleteAccountOtpChallenge('user-3', resetChallenge.code, resetChallenge.challengeToken, secret, 'delete_account'),
            (err: unknown) => err instanceof DeleteOtpError && err.code === 'OTP_INVALID',
        );

        verifyDeleteAccountOtpChallenge('user-3', resetChallenge.code, resetChallenge.challengeToken, secret, 'reset_data');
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
            webUrl: 'https://fintrack.example.com/?tab=shared',
            mobileAppUrl: 'fintrack://splits/grp-1',
        });
        assert.ok(html.includes('Joined Flat &lt;2026&gt;'));
        assert.ok(html.includes('https://fintrack.example.com/?tab=shared'));
        assert.ok(html.includes('fintrack://splits/grp-1'));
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

    afterEach(() => {
        prisma.splitGroup.findFirst = origGroupFindFirst;
        prisma.splitGroup.findUnique = origGroupFindUnique;
        prisma.splitMember.findFirst = origMemberFindFirst;
        prisma.user.findFirst = origUserFindFirst;
        prisma.user.findUnique = origUserFindUnique;
        prisma.notification.create = origNotificationCreate;
        prisma.pushToken.findMany = origPushTokenFindMany;
        prisma.$transaction = origTransaction;
    });

    it('re-links member to corrected FinTrack user, invites them, and toggles shareForBooks per expense', async () => {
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
                                { id: 'sh-b1', memberId: 'mem-b', transactionId: 500, shareForBooks: true },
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

        // exp-1 unselected -> excluded from new user's books; exp-2 selected -> enabled & reset txId
        assert.deepEqual(updatedShares, [
            { id: 'sh-b1', shareForBooks: false, transactionId: null },
            { id: 'sh-b2', shareForBooks: true, transactionId: null },
        ]);

        assert.equal(createdNotification.userId, 'bob-user');
        assert.equal(createdNotification.type, 'split_invite');
        assert.equal(createdNotification.href, '/splits');
    });
});
