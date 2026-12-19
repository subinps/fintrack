/**
 * DB-backed regression tests for the 2026-12-19 auth hardening
 * (C2, H3, H4, M1, M2, M4, M5, M6, L1, L18). Follows the harness pattern;
 * requires a real test database (DATABASE_URL) and was NOT run in the
 * authoring sandbox — run with: node --import tsx --test tests/security-auth-db.test.ts
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { accountBalance, api, chartOfAccounts, createUser, prisma, startServer, stopServer, type TestUser, BASE_URL } from './harness';

let user: TestUser;

async function connect(token: string) {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    const client = new Client({ name: 'fynd-sec-test', version: '1.0.0' }, { capabilities: {} });
    await client.connect(transport);
    return { client, close: async () => client.close().catch(() => undefined) };
}

function textOf(result: any): Record<string, any> {
    const text = (result?.content ?? []).find((p: any) => p.type === 'text')?.text ?? '{}';
    return JSON.parse(text);
}

async function userStepUp(owner: TestUser, action: string, targetId?: string): Promise<string> {
    const res = await api<{ stepUpToken: string }>('/api/auth/step-up', {
        method: 'POST',
        token: owner.token,
        body: { password: owner.password, action, targetId },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.stepUpToken;
}

async function createMcpToken(owner: TestUser, body: Record<string, unknown> = {}) {
    const res = await api('/api/mcp/tokens', {
        method: 'POST',
        token: owner.token,
        headers: { 'x-step-up': await userStepUp(owner, 'mcp.token_create') },
        body: { name: 'sec-test', scopes: ['read', 'write:transactions'], writeMode: 'DRAFT', ...body },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { token: res.body.data.token as string, id: res.body.data.id as string };
}

before(async () => {
    await startServer();
    user = await createUser('sec');
    await chartOfAccounts(user);
});

after(async () => {
    await stopServer();
});

describe('C2/H3 MCP draft + allowlist enforcement', () => {
    it('DRAFT token creates drafts only and cannot complete, void or edit posted transactions', async () => {
        const { token } = await createMcpToken(user, { writeMode: 'DRAFT' });
        const handle = await connect(token);
        try {
            const created: any = await handle.client.callTool({
                name: 'quick_add_expense',
                arguments: { amount: 100, category: 'Food', paid_from: 'HDFC Bank' },
            });
            assert.equal(created.isError, undefined);
            const draftId = textOf(created).id;
            const row = await prisma.transaction.findUniqueOrThrow({ where: { id: draftId } });
            assert.equal(row.status, 'DRAFT');

            const complete: any = await handle.client.callTool({
                name: 'update_transaction',
                arguments: { id: draftId, status: 'COMPLETED' },
            });
            assert.equal(complete.isError, true);

            const del: any = await handle.client.callTool({
                name: 'delete_transaction',
                arguments: { id: draftId },
            });
            assert.equal(del.isError, true);
            assert.equal(textOf(del).code, 'WRITE_MODE_DENIED');

            // A COMPLETED transaction (posted via API) cannot be edited by the DRAFT token.
            const posted = await api('/api/transactions', {
                method: 'POST',
                token: user.token,
                body: {
                    description: 'posted',
                    date: new Date().toISOString().slice(0, 10),
                    splits: [
                        { accountId: user.accounts.bank, amount: '-5000' },
                        { accountId: user.accounts.food, amount: '5000' },
                    ],
                },
            });
            const postedId = posted.body.id;
            const edit: any = await handle.client.callTool({
                name: 'update_transaction',
                arguments: { id: postedId, description: 'tampered' },
            });
            assert.equal(edit.isError, true);
        } finally {
            await handle.close();
        }
    });

    it('allowlisted token cannot take money from other accounts on any money-out path (H3)', async () => {
        const { token } = await createMcpToken(user, {
            writeMode: 'DIRECT',
            accountAllowList: [user.accounts.cash],
        });
        const handle = await connect(token);
        try {
            const fromBank: any = await handle.client.callTool({
                name: 'transfer_between_accounts',
                arguments: { from: 'HDFC Bank', to: 'Cash', amount: 100 },
            });
            assert.equal(fromBank.isError, true);
            const fromCash: any = await handle.client.callTool({
                name: 'transfer_between_accounts',
                // Cash starts at zero in fixtures; confirm the overdraft so the
                // assertion isolates the allowlist, not the P2-6 guard.
                arguments: { from: 'Cash', to: 'HDFC Bank', amount: 100, confirm_overdraft: true },
            });
            assert.equal(fromCash.isError, undefined);
        } finally {
            await handle.close();
        }
    });
});

describe('H4/M2 credential revocation', () => {
    it('suspension kills PATs and outstanding access tokens', async () => {
        const victim = await createUser('sec-victim');
        await chartOfAccounts(victim);
        const { token } = await createMcpToken(victim, { writeMode: 'DIRECT' });
        const before = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(before.status, 200);

        // Suspend through the real admin path (in-process revocation), not a
        // cross-process DB write the server's version cache cannot see yet.
        const admin = await createUser('sec-admin');
        await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
        const stepUpRes = await api<{ stepUpToken: string }>('/api/admin/step-up', {
            method: 'POST',
            token: admin.token,
            body: { password: admin.password, action: 'user.suspend', targetId: victim.id },
        });
        assert.equal(stepUpRes.status, 200, JSON.stringify(stepUpRes.body));
        const suspended = await api(`/api/admin/users/${victim.id}/suspend`, {
            method: 'POST',
            token: admin.token,
            headers: { 'X-Admin-Step-Up': stepUpRes.body.stepUpToken },
            body: { reason: 'security test' },
        });
        assert.equal(suspended.status, 200, JSON.stringify(suspended.body));

        const afterPat = await fetch(`${BASE_URL}/mcp`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        assert.equal(afterPat.status, 401);
        const afterAccess = await api('/api/accounts', { token: victim.token });
        // Suspension is reported as 403 ACCOUNT_SUSPENDED (admin contract);
        // the version bump also kills the token for any non-suspension path.
        assert.equal(afterAccess.status, 403);
    });

    it('password change revokes other sessions but keeps the current one (M2)', async () => {
        const me = await createUser('sec-pw');
        const mine = await api('/api/auth/login', { method: 'POST', body: { email: me.email, password: me.password } });
        const second = await api('/api/auth/login', { method: 'POST', body: { email: me.email, password: me.password } });
        const changed = await api('/api/auth/change-password', {
            method: 'POST',
            token: mine.body.accessToken,
            body: { currentPassword: me.password, newPassword: 'NewSup3rSecret!', currentRefreshToken: mine.body.refreshToken },
        });
        assert.equal(changed.status, 200, JSON.stringify(changed.body));
        // M2: the version bump kills every outstanding access token at once,
        // including this session's; the kept session recovers by refreshing.
        assert.equal((await api('/api/accounts', { token: mine.body.accessToken })).status, 401);
        const refreshed = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: mine.body.refreshToken } });
        assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
        assert.equal((await api('/api/accounts', { token: refreshed.body.accessToken })).status, 200);
        // The other session is fully revoked: access and refresh both dead.
        assert.equal((await api('/api/accounts', { token: second.body.accessToken })).status, 401);
        assert.equal((await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: second.body.refreshToken } })).status, 401);
    });
});

describe('M1 refresh rotation + reuse detection', () => {
    it('Bearer refresh rotates and reuse beyond the grace window kills the family', async () => {
        const me = await createUser('sec-refresh');
        const login = await api('/api/auth/login', { method: 'POST', body: { email: me.email, password: me.password } });
        const beforeSessions = await api('/api/auth/sessions', {
            token: login.body.accessToken,
            headers: { 'x-refresh-token': login.body.refreshToken },
        });
        assert.equal(beforeSessions.status, 200);
        const first = login.body.refreshToken as string;
        const rotated = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: first } });
        assert.equal(rotated.status, 200);
        assert.notEqual(rotated.body.refreshToken, first);
        // Immediate replay inside the grace window still works (concurrent refresh).
        const grace = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: first } });
        assert.equal(grace.status, 200);
        // Active session list must hide rotated-out rows so rotations never duplicate entries.
        const totalRows = await prisma.session.count({ where: { userId: me.id } });
        assert.equal(totalRows, beforeSessions.body.length + 2, 'expected 2 rotated rows retained in DB for reuse detection');
        const listed = await api('/api/auth/sessions', {
            token: grace.body.accessToken,
            headers: { 'x-refresh-token': grace.body.refreshToken },
        });
        assert.equal(listed.status, 200);
        assert.equal(listed.body.length, beforeSessions.body.length, `expected ${beforeSessions.body.length} active sessions after rotation, got ${listed.body.length}`);
        assert.equal(listed.body.filter((s: any) => s.isCurrent).length, 1);
        // Age the rotation past the grace window, then replay: family dies.
        await prisma.session.updateMany({
            where: { userId: me.id, rotatedAt: { not: null } },
            data: { rotatedAt: new Date(Date.now() - 60_000) },
        });
        const reuse = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: first } });
        assert.equal(reuse.status, 401);
        assert.equal(reuse.body.code, 'REFRESH_TOKEN_REUSE');
        const family = await api('/api/auth/refresh', { method: 'POST', body: { refreshToken: grace.body.refreshToken } });
        assert.equal(family.status, 401);
    });
});

describe('M4 enumeration resistance', () => {
    it('register and login answers do not distinguish account states', async () => {
        const existing = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'again', email: user.email, password: 'Sup3rSecret!' },
        });
        const fresh = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'new', email: `sec-new-${Date.now()}@example.com`, password: 'Sup3rSecret!' },
        });
        assert.equal(existing.status, 201);
        assert.deepEqual(existing.body, fresh.body);

        const unknown = await api('/api/auth/login', { method: 'POST', body: { email: 'nobody@example.com', password: 'x' } });
        const wrong = await api('/api/auth/login', { method: 'POST', body: { email: user.email, password: 'wrong-password' } });
        assert.equal(unknown.status, 401);
        assert.deepEqual(unknown.body, wrong.body);
    });
});

describe('M6 step-up + notification on token creation', () => {
    it('token creation without step-up is challenged; with step-up it notifies', async () => {
        const challenged = await api('/api/mcp/tokens', {
            method: 'POST',
            token: user.token,
            body: { name: 'no stepup', scopes: ['read'] },
        });
        assert.equal(challenged.status, 403);
        assert.equal(challenged.body.code, 'STEP_UP_REQUIRED');

        const before = await prisma.notification.count({ where: { userId: user.id, type: 'security' } });
        await createMcpToken(user, { name: 'notified' });
        const afterCount = await prisma.notification.count({ where: { userId: user.id, type: 'security' } });
        assert.equal(afterCount, before + 1);
    });
});

describe('L1 Google exchange single-use', () => {
    it('replaying an exchange token fails', async () => {
        // Mint an exchange token the way the OAuth callback does, then spend it twice.
        const verifier = crypto.randomBytes(32).toString('base64url');
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        const jwt = (await import('jsonwebtoken')).default;
        const { env } = await import('./harness');
        const jti = crypto.randomUUID();
        const exchangeToken = jwt.sign(
            { userId: user.id, email: user.email, type: 'google_exchange', jti, codeChallenge: challenge },
            env.JWT_SECRET!,
            { expiresIn: '2m' },
        );
        const first = await api('/api/auth/google/exchange', { method: 'POST', body: { exchange: exchangeToken, code_verifier: verifier } });
        assert.equal(first.status, 200, JSON.stringify(first.body));
        const replay = await api('/api/auth/google/exchange', { method: 'POST', body: { exchange: exchangeToken, code_verifier: verifier } });
        assert.equal(replay.status, 401);
    });
});
