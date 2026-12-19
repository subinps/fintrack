import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import { buildMcpOAuthRouter } from '../src/routes/mcp-oauth';
import { prisma } from '../src/lib/prisma';

const TEST_JWT_SECRET = 'test-mcp-oauth-secret-key';
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';

let server: http.Server;
let baseUrl = '';

const originalEnv: Record<string, string | undefined> = {};
const clients = new Map<string, any>();
const codes = new Map<string, any>();
const pats = new Map<string, any>();
const refreshTokens = new Map<string, any>();
const usersByEmail = new Map<string, any>();
const usersById = new Map<string, any>();

const origClientCreate = prisma.mcpOAuthClient.create;
const origClientUnique = prisma.mcpOAuthClient.findUnique;
const origCodeCreate = prisma.mcpOAuthCode.create;
const origCodeUnique = prisma.mcpOAuthCode.findUnique;
const origCodeUpdateMany = prisma.mcpOAuthCode.updateMany;
const origPatCreate = prisma.personalAccessToken.create;
const origRefreshCreate = prisma.mcpOAuthRefreshToken.create;
const origUserFindFirst = prisma.user.findFirst;
const origUserFindUnique = prisma.user.findUnique;
const origQueryRaw = prisma.$queryRaw;
const origOtpCreate = prisma.otpChallenge.create;

function extractRequestToken(html: string): string {
    const match = html.match(/name="request_token" value="([^"]+)"/);
    assert.ok(match, 'expected request_token hidden input in consent page');
    return match[1];
}

function pkcePair(): { verifier: string; challenge: string } {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    return { verifier, challenge };
}

before(async () => {
    for (const key of ['JWT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
        originalEnv[key] = process.env[key];
    }
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.GOOGLE_CLIENT_ID = 'google-client-test';
    process.env.GOOGLE_CLIENT_SECRET = 'google-secret-test';

    const pwHash = await bcrypt.hash('secret1234', 4);
    const pwUser = {
        id: 'u-pw',
        email: 'pw@example.com',
        name: 'Password User',
        password: pwHash,
        hasPassword: true,
        googleId: null,
        isVerified: true,
        status: 'ACTIVE',
    };
    const googleUser = {
        id: 'u-google',
        email: 'googleonly@gmail.com',
        name: 'Google User',
        password: '',
        hasPassword: false,
        googleId: 'g-sub-123',
        isVerified: true,
        status: 'ACTIVE',
    };
    const unverifiedUser = {
        id: 'u-unverified',
        email: 'unverified@example.com',
        name: 'Unverified User',
        password: pwHash,
        hasPassword: true,
        googleId: null,
        isVerified: false,
        status: 'ACTIVE',
    };
    usersByEmail.set(pwUser.email, pwUser);
    usersById.set(pwUser.id, pwUser);
    usersByEmail.set(googleUser.email, googleUser);
    usersById.set(googleUser.id, googleUser);
    usersByEmail.set(unverifiedUser.email, unverifiedUser);
    usersById.set(unverifiedUser.id, unverifiedUser);

    prisma.mcpOAuthClient.create = (async ({ data }: any) => {
        clients.set(data.clientId, data);
        return data;
    }) as any;
    prisma.mcpOAuthClient.findUnique = (async ({ where }: any) => clients.get(where.clientId) ?? null) as any;

    prisma.mcpOAuthCode.create = (async ({ data }: any) => {
        codes.set(data.codeHash, { ...data, usedAt: null });
        return data;
    }) as any;
    prisma.mcpOAuthCode.findUnique = (async ({ where }: any) => codes.get(where.codeHash) ?? null) as any;
    prisma.mcpOAuthCode.updateMany = (async ({ where, data }: any) => {
        const row = codes.get(where.codeHash);
        if (!row || row.clientId !== where.clientId || row.usedAt !== null || row.expiresAt <= new Date()) {
            return { count: 0 };
        }
        row.usedAt = data.usedAt;
        return { count: 1 };
    }) as any;

    prisma.personalAccessToken.create = (async ({ data }: any) => {
        const created = { id: `pat-${pats.size + 1}`, ...data };
        pats.set(created.id, created);
        return created;
    }) as any;
    prisma.mcpOAuthRefreshToken.create = (async ({ data }: any) => {
        refreshTokens.set(data.tokenHash, data);
        return data;
    }) as any;

    prisma.user.findFirst = (async ({ where }: any) => {
        const email = where?.email?.equals ?? where?.email;
        return (typeof email === 'string' ? usersByEmail.get(email.toLowerCase()) : null) ?? null;
    }) as any;
    prisma.user.findUnique = (async ({ where }: any) => {
        if (where?.id) return usersById.get(where.id) ?? null;
        if (where?.email) return usersByEmail.get(String(where.email).toLowerCase()) ?? null;
        return null;
    }) as any;
    prisma.$queryRaw = (async () => []) as any;
    (prisma as any).otpChallenge.create = async ({ data }: any) => data;

    const app = express();
    app.use(buildMcpOAuthRouter());
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
    }
});

after(async () => {
    if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    prisma.mcpOAuthClient.create = origClientCreate;
    prisma.mcpOAuthClient.findUnique = origClientUnique;
    prisma.mcpOAuthCode.create = origCodeCreate;
    prisma.mcpOAuthCode.findUnique = origCodeUnique;
    prisma.mcpOAuthCode.updateMany = origCodeUpdateMany;
    prisma.personalAccessToken.create = origPatCreate;
    prisma.mcpOAuthRefreshToken.create = origRefreshCreate;
    prisma.user.findFirst = origUserFindFirst;
    prisma.user.findUnique = origUserFindUnique;
    prisma.$queryRaw = origQueryRaw;
    prisma.otpChallenge.create = origOtpCreate;

    for (const [k, v] of Object.entries(originalEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
});

async function registerTestClient() {
    const reg = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            client_name: 'Claude Desktop Test',
            redirect_uris: [REDIRECT_URI],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'client_secret_post',
        }),
    });
    assert.equal(reg.status, 201, await reg.clone().text());
    return (await reg.json()) as { client_id: string; client_secret: string };
}

describe('MCP OAuth consent, password submit, CSP & Google Sign-In', () => {
    it('serves /authorize with permissive form-action CSP, Google button, and Authorize before Deny in DOM order', async () => {
        const client = await registerTestClient();
        const { challenge } = pkcePair();
        const authUrl = new URL(`${baseUrl}/authorize`);
        authUrl.searchParams.set('client_id', client.client_id);
        authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('scope', 'read write:transactions');
        authUrl.searchParams.set('state', 's-123');

        const res = await fetch(authUrl.href);
        assert.equal(res.status, 200);

        const csp = res.headers.get('content-security-policy') ?? '';
        assert.equal(csp.includes('form-action *'), true, `expected form-action * in CSP, got: ${csp}`);
        assert.equal(csp.includes("form-action 'self'"), false, `CSP must not block external redirect targets: ${csp}`);

        const html = await res.text();
        assert.match(html, /Continue with Google/);
        assert.match(html, /formaction="\/authorize\/google"/);

        const approveIdx = html.indexOf('value="approve"');
        const denyIdx = html.indexOf('value="deny"');
        assert.ok(approveIdx > 0 && denyIdx > 0 && approveIdx < denyIdx, 'Authorize must come before Deny in DOM order');
    });

    it('issues an authorization code on password confirm and exchanges it for tokens', async () => {
        const client = await registerTestClient();
        const { verifier, challenge } = pkcePair();
        const authUrl = new URL(`${baseUrl}/authorize`);
        authUrl.searchParams.set('client_id', client.client_id);
        authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('scope', 'read');
        authUrl.searchParams.set('state', 'pw-state');

        const pageRes = await fetch(authUrl.href);
        const cookieHeader = (pageRes.headers.get('set-cookie') ?? '').split(';')[0];
        const requestToken = extractRequestToken(await pageRes.text());

        const confirmRes = await fetch(`${baseUrl}/authorize/confirm`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
            },
            body: new URLSearchParams({
                request_token: requestToken,
                decision: 'approve',
                access_scope: 'read',
                write_mode: 'DRAFT',
                email: 'pw@example.com',
                password: 'secret1234',
            }).toString(),
        });
        assert.equal(confirmRes.status, 302);
        const redirected = new URL(confirmRes.headers.get('location')!);
        assert.equal(redirected.origin + redirected.pathname, REDIRECT_URI);
        assert.equal(redirected.searchParams.get('state'), 'pw-state');
        const code = redirected.searchParams.get('code');
        assert.ok(code);

        const tokenRes = await fetch(`${baseUrl}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: code!,
                redirect_uri: REDIRECT_URI,
                client_id: client.client_id,
                client_secret: client.client_secret,
                code_verifier: verifier,
            }).toString(),
        });
        assert.equal(tokenRes.status, 200, await tokenRes.clone().text());
        const tokens = (await tokenRes.json()) as { access_token: string; refresh_token: string };
        assert.match(tokens.access_token, /^ft_pat_/);
    });

    it('redirects POST /authorize/google to Google OAuth start and completes passwordless user auth at /authorize/google/complete', async () => {
        const client = await registerTestClient();
        const { verifier, challenge } = pkcePair();
        const authUrl = new URL(`${baseUrl}/authorize`);
        authUrl.searchParams.set('client_id', client.client_id);
        authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('scope', 'write:transactions');
        authUrl.searchParams.set('state', 'g-state');

        const pageRes = await fetch(authUrl.href);
        const cookieHeader = (pageRes.headers.get('set-cookie') ?? '').split(';')[0];
        const requestToken = extractRequestToken(await pageRes.text());

        // Password confirm for passwordless Google user points clearly to Continue with Google.
        const pwFail = await fetch(`${baseUrl}/authorize/confirm`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
            },
            body: new URLSearchParams({
                request_token: requestToken,
                decision: 'approve',
                access_scope: 'write:transactions',
                write_mode: 'DIRECT',
                email: 'googleonly@gmail.com',
                password: '',
            }).toString(),
        });
        assert.equal(pwFail.status, 401);
        assert.match(await pwFail.text(), /Continue with Google/i);

        // Clicking Continue with Google preserves scope + writeMode and redirects into fynd.money Google OAuth
        const googleStart = await fetch(`${baseUrl}/authorize/google`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
            },
            body: new URLSearchParams({
                request_token: requestToken,
                access_scope: 'write:transactions',
                write_mode: 'DIRECT',
            }).toString(),
        });
        assert.equal(googleStart.status, 302);
        const startLoc = new URL(googleStart.headers.get('location')!);
        assert.equal(startLoc.pathname, '/api/auth/google/start');
        const completeCallback = new URL(startLoc.searchParams.get('redirect')!);
        assert.equal(completeCallback.pathname, '/authorize/google/complete');
        const ctxToken = completeCallback.searchParams.get('ctx')!;
        assert.ok(ctxToken);

        const exchangeToken = jwt.sign(
            {
                type: 'google_exchange',
                userId: 'u-google',
                email: 'googleonly@gmail.com',
                jti: 'test-exchange-jti-1',
                codeChallenge: startLoc.searchParams.get('code_challenge'),
            },
            TEST_JWT_SECRET,
            { algorithm: 'HS256', expiresIn: '60s' },
        );

        // Callback without CSRF cookie must be rejected 403
        const completeNoCookie = await fetch(
            `${baseUrl}/authorize/google/complete?ctx=${encodeURIComponent(ctxToken)}&exchange=${encodeURIComponent(exchangeToken)}`,
            { redirect: 'manual' },
        );
        assert.equal(completeNoCookie.status, 403);

        const completeRes = await fetch(
            `${baseUrl}/authorize/google/complete?ctx=${encodeURIComponent(ctxToken)}&exchange=${encodeURIComponent(exchangeToken)}`,
            {
                redirect: 'manual',
                headers: cookieHeader ? { cookie: cookieHeader } : undefined,
            },
        );
        assert.equal(completeRes.status, 302);
        const finalTarget = new URL(completeRes.headers.get('location')!);
        assert.equal(finalTarget.origin + finalTarget.pathname, REDIRECT_URI);
        assert.equal(finalTarget.searchParams.get('state'), 'g-state');
        const code = finalTarget.searchParams.get('code');
        assert.ok(code);

        const tokenRes = await fetch(`${baseUrl}/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: code!,
                redirect_uri: REDIRECT_URI,
                client_id: client.client_id,
                client_secret: client.client_secret,
                code_verifier: verifier,
            }).toString(),
        });
        assert.equal(tokenRes.status, 200, await tokenRes.clone().text());
        const tokens = (await tokenRes.json()) as { access_token: string; scope: string };
        assert.match(tokens.access_token, /^ft_pat_/);
        assert.equal(tokens.scope, 'read write:transactions');
        const issuedPat = Array.from(pats.values()).pop();
        assert.equal(issuedPat?.writeMode, 'DIRECT');
        assert.equal(issuedPat?.userId, 'u-google');
    });

    it('rejects cross-site CSRF submissions without matching fynd_oauth_csrf cookie and blocks unverified users (SEC-05)', async () => {
        const client = await registerTestClient();
        const { challenge } = pkcePair();
        const authUrl = new URL(`${baseUrl}/authorize`);
        authUrl.searchParams.set('client_id', client.client_id);
        authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        authUrl.searchParams.set('scope', 'read write:transactions');
        authUrl.searchParams.set('state', 'csrf-state');

        const pageRes = await fetch(authUrl.href);
        const cookieHeader = (pageRes.headers.get('set-cookie') ?? '').split(';')[0];
        const requestToken = extractRequestToken(await pageRes.text());

        // Cross-site POST to /authorize/google without CSRF cookie must be rejected 403
        const csrfGoogleRes = await fetch(`${baseUrl}/authorize/google`, {
            method: 'POST',
            redirect: 'manual',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                request_token: requestToken,
                access_scope: 'write:transactions',
                write_mode: 'DIRECT',
            }).toString(),
        });
        assert.equal(csrfGoogleRes.status, 403);

        // Cross-site POST to /authorize/confirm without CSRF cookie must be rejected 403
        const csrfConfirmRes = await fetch(`${baseUrl}/authorize/confirm`, {
            method: 'POST',
            redirect: 'manual',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                request_token: requestToken,
                decision: 'approve',
                access_scope: 'read',
                write_mode: 'DRAFT',
                email: 'pw@example.com',
                password: 'secret1234',
            }).toString(),
        });
        assert.equal(csrfConfirmRes.status, 403);

        // Unverified account with valid password & valid CSRF cookie must still be denied
        const unverifiedRes = await fetch(`${baseUrl}/authorize/confirm`, {
            method: 'POST',
            redirect: 'manual',
            headers: {
                'content-type': 'application/x-www-form-urlencoded',
                ...(cookieHeader ? { cookie: cookieHeader } : {}),
            },
            body: new URLSearchParams({
                request_token: requestToken,
                decision: 'approve',
                access_scope: 'read',
                write_mode: 'DRAFT',
                email: 'unverified@example.com',
                password: 'secret1234',
            }).toString(),
        });
        assert.equal(unverifiedRes.status, 403);
        assert.match(await unverifiedRes.text(), /verify/i);
    });
});
