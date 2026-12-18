import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { api, chartOfAccounts, createUser, postTransactionViaApi, prisma, startServer, stopServer, type TestUser } from './harness';
import { zonedClockParts } from '../src/lib/dates';

let user: TestUser;

before(async () => {
    await startServer();
    user = await createUser('tz-user');
    await chartOfAccounts(user);
});

after(async () => {
    await stopServer();
    await prisma.$disconnect();
});

describe('User timezone detection & management API', () => {
    it('saves client timezone on /api/auth/register and falls back on invalid values', async () => {
        const nyEmail = `tz-reg-${randomBytes(6).toString('hex')}@example.test`;
        const nyRes = await api('/api/auth/register', {
            method: 'POST',
            body: {
                name: 'NY User',
                email: nyEmail,
                password: 'StrongPassword123!',
                timezone: 'America/New_York',
            },
        });
        assert.equal(nyRes.status, 201);
        // M4: the register response is uniform (no user object) to prevent
        // account enumeration; assert the stored timezone in the DB instead.
        assert.equal(nyRes.body.user, undefined);
        const nyUser = await prisma.user.findUnique({ where: { email: nyEmail }, select: { timezone: true } });
        assert.equal(nyUser?.timezone, 'America/New_York');

        const badEmail = `tz-bad-${randomBytes(6).toString('hex')}@example.test`;
        const badRes = await api('/api/auth/register', {
            method: 'POST',
            body: {
                name: 'Fallback User',
                email: badEmail,
                password: 'StrongPassword123!',
                timezone: 'Not/A_Zone',
            },
        });
        assert.equal(badRes.status, 201);
        const badUser = await prisma.user.findUnique({ where: { email: badEmail }, select: { timezone: true } });
        assert.equal(badUser?.timezone, 'Asia/Kolkata');

        await prisma.user.deleteMany({
            where: { email: { in: [nyEmail, badEmail] } },
        });
    });

    it('returns timezone from GET /api/auth/me and updates it via PUT /api/auth/me', async () => {
        const initialMe = await api('/api/auth/me', { token: user.token });
        assert.equal(initialMe.status, 200);
        assert.equal(initialMe.body.timezone, 'Asia/Kolkata');

        const invalidPut = await api('/api/auth/me', {
            method: 'PUT',
            token: user.token,
            body: { timezone: 'Mars/Olympus' },
        });
        assert.equal(invalidPut.status, 400);

        const updateTz = await api('/api/auth/me', {
            method: 'PUT',
            token: user.token,
            body: { timezone: 'America/New_York' },
        });
        assert.equal(updateTz.status, 200);
        assert.equal(updateTz.body.timezone, 'America/New_York');

        const updatedMe = await api('/api/auth/me', { token: user.token });
        assert.equal(updatedMe.status, 200);
        assert.equal(updatedMe.body.timezone, 'America/New_York');
    });

    it('uses updated user timezone when resolving date-only transaction timestamps', async () => {
        const updateRes = await api('/api/auth/me', {
            method: 'PUT',
            token: user.token,
            body: { timezone: 'Pacific/Auckland' },
        });
        assert.equal(updateRes.status, 200);

        const beforePost = new Date();
        const txRes = await postTransactionViaApi(user, {
            date: '2026-12-14',
            description: 'Auckland Coffee',
            lines: [
                { accountId: user.accounts.food, amount: '1500' },
                { accountId: user.accounts.cash, amount: '-1500' },
            ],
        });
        const afterPost = new Date();
        assert.equal(txRes.status, 200, JSON.stringify(txRes.body));
        const stored = await prisma.transaction.findUnique({
            where: { id: txRes.body.id },
            select: { date: true },
        });
        assert.ok(stored);
        assert.equal(stored.date.toISOString().slice(0, 10), '2026-12-14');
        const expectedBefore = zonedClockParts(beforePost, 'Pacific/Auckland').hour;
        const expectedAfter = zonedClockParts(afterPost, 'Pacific/Auckland').hour;
        assert.ok(
            stored.date.getUTCHours() === expectedBefore || stored.date.getUTCHours() === expectedAfter,
            `expected stored hour ${stored.date.getUTCHours()} to match Pacific/Auckland wall clock (${expectedBefore}..${expectedAfter})`,
        );
    });
});
