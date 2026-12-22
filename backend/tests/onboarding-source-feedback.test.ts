import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { api, chartOfAccounts, createUser, postTransactionViaApi, prisma, startServer, stopServer, type TestUser } from './harness';

let user: TestUser;

before(async () => {
    await startServer();
    user = await createUser('onboarding-user');
    await chartOfAccounts(user);
});

after(async () => {
    await stopServer();
    await prisma.$disconnect();
});

describe('Signup source and first-success feedback prompt', () => {
    it('stores a valid signup source and rejects values outside the allowed set', async () => {
        const email = `source-${randomBytes(6).toString('hex')}@example.test`;
        const res = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'Source User', email, password: 'Sup3rSecret!', signupSource: 'REDDIT' },
        });
        assert.equal(res.status, 201);
        const stored = await prisma.user.findUnique({ where: { email }, select: { signupSource: true } });
        assert.equal(stored?.signupSource, 'REDDIT');

        const bad = await api('/api/auth/register', {
            method: 'POST',
            body: {
                name: 'Bad Source',
                email: `bad-${randomBytes(6).toString('hex')}@example.test`,
                password: 'Sup3rSecret!',
                signupSource: 'TELEVISION',
            },
        });
        assert.equal(bad.status, 400);
    });

    it('keeps the feedback prompt hidden until the first completed transaction', async () => {
        const before = await api<{ eligible: boolean }>('/api/auth/feedback-prompt', { token: user.token });
        assert.equal(before.status, 200);
        assert.equal(before.body.eligible, false);

        await postTransactionViaApi(user, {
            description: 'First expense',
            date: '2026-12-22',
            lines: [
                { accountId: user.accounts.food, amount: '45000' },
                { accountId: user.accounts.bank, amount: '-45000' },
            ],
        });

        const after = await api<{ eligible: boolean }>('/api/auth/feedback-prompt', { token: user.token });
        assert.equal(after.body.eligible, true);
    });

    it('records feedback once and never offers the prompt again', async () => {
        const submit = await api<{ recorded: boolean }>('/api/auth/feedback-prompt', {
            method: 'POST',
            token: user.token,
            body: { action: 'submit', rating: 5, text: 'Clean and fast.' },
        });
        assert.equal(submit.status, 200);
        assert.equal(submit.body.recorded, true);

        const stored = await prisma.user.findUnique({
            where: { id: user.id },
            select: { feedbackPromptState: true, feedbackRating: true, feedbackText: true, feedbackAt: true },
        });
        assert.equal(stored?.feedbackPromptState, 'SUBMITTED');
        assert.equal(stored?.feedbackRating, 5);
        assert.equal(stored?.feedbackText, 'Clean and fast.');
        assert.ok(stored?.feedbackAt);

        const again = await api<{ eligible: boolean }>('/api/auth/feedback-prompt', { token: user.token });
        assert.equal(again.body.eligible, false);

        // A repeat answer is a no-op and cannot overwrite the stored feedback.
        const repeat = await api<{ recorded: boolean }>('/api/auth/feedback-prompt', {
            method: 'POST',
            token: user.token,
            body: { action: 'dismiss' },
        });
        assert.equal(repeat.body.recorded, false);
        const after = await prisma.user.findUnique({
            where: { id: user.id },
            select: { feedbackPromptState: true, feedbackRating: true },
        });
        assert.equal(after?.feedbackPromptState, 'SUBMITTED');
        assert.equal(after?.feedbackRating, 5);
    });

    it('rejects an empty submission and out-of-range ratings', async () => {
        const empty = await api('/api/auth/feedback-prompt', {
            method: 'POST',
            token: user.token,
            body: { action: 'submit' },
        });
        assert.equal(empty.status, 400);

        const badRating = await api('/api/auth/feedback-prompt', {
            method: 'POST',
            token: user.token,
            body: { action: 'submit', rating: 9 },
        });
        assert.equal(badRating.status, 400);
    });
});
