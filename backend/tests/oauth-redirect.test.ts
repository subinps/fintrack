import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import authRoutes from '../src/routes/auth';
import { verifyGooglePkceChallenge } from '../src/lib/oauth-redirect';

describe('SEC-07 Google OAuth redirect & PKCE hardening', () => {
    const savedEnv = { ...process.env };
    let server: http.Server;
    let baseUrl = '';

    before(async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || '0123456789abcdef0123456789abcdef';
        process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
        process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
        const app = express();
        app.use(express.json());
        app.use('/api/auth', authRoutes);
        await new Promise<void>((resolve) => {
            server = app.listen(0, '127.0.0.1', () => {
                const addr = server.address();
                if (addr && typeof addr === 'object') {
                    baseUrl = `http://127.0.0.1:${addr.port}`;
                }
                resolve();
            });
        });
    });

    after(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    afterEach(() => {
        for (const key of ['NODE_ENV', 'APP_URL', 'FRONTEND_URL', 'PUBLIC_URL', 'ALLOW_DEV_OAUTH_REDIRECTS', 'ALLOWED_OAUTH_REDIRECTS', 'ALLOWED_HOSTS']) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
        process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
        process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
    });

    const pkce = () => {
        const verifier = crypto.randomBytes(32).toString('base64url');
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
        return `&code_challenge=${challenge}&code_challenge_method=S256`;
    };

    it('rejects exp://, exps://, localhost, and arbitrary fyndmoney:// paths in production unless opted in', async () => {
        process.env.NODE_ENV = 'production';
        process.env.APP_URL = 'https://app.fynd.money';
        process.env.FRONTEND_URL = 'https://app.fynd.money';
        delete process.env.ALLOW_DEV_OAUTH_REDIRECTS;
        delete process.env.ALLOWED_OAUTH_REDIRECTS;

        const blockedTargets = [
            'exp://192.168.1.50:8081/--/auth/google',
            'exps://u.expo.dev/auth/google',
            'http://localhost:8081/auth/google',
            'http://127.0.0.1:5173/auth/google',
            'http://[::1]:5173/auth/google',
            'http://localhost.attacker.example/auth/google',
            'fyndmoney://evil-host/callback',
            'https://evil.attacker.example/auth/google',
        ];

        for (const target of blockedTargets) {
            const res = await fetch(`${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent(target)}${pkce()}`, {
                redirect: 'manual',
            });
            assert.equal(res.status, 400, `Expected 400 in production for ${target}, got ${res.status}`);
        }

        const allowedProdTargets = [
            'fyndmoney://auth/google',
            'https://app.fynd.money/auth/google',
        ];
        for (const target of allowedProdTargets) {
            const res = await fetch(`${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent(target)}${pkce()}`, {
                redirect: 'manual',
            });
            assert.equal(res.status, 302, `Expected 302 in production for ${target}, got ${res.status}`);
        }
    });

    it('permits exp:// and localhost redirects in non-production or when ALLOW_DEV_OAUTH_REDIRECTS=true', async () => {
        process.env.NODE_ENV = 'development';
        for (const target of ['exp://127.0.0.1:8081/--/auth/google', 'http://localhost:5173/auth/google']) {
            const res = await fetch(`${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent(target)}${pkce()}`, {
                redirect: 'manual',
            });
            assert.equal(res.status, 302, `Expected 302 in dev for ${target}, got ${res.status}`);
        }

        process.env.NODE_ENV = 'production';
        process.env.ALLOW_DEV_OAUTH_REDIRECTS = 'true';
        const optInRes = await fetch(`${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent('exp://127.0.0.1:8081/--/auth/google')}${pkce()}`, {
            redirect: 'manual',
        });
        assert.equal(optInRes.status, 302);
    });

    it('rejects malformed or non-S256 PKCE challenges on /google/start', async () => {
        process.env.NODE_ENV = 'production';
        process.env.APP_URL = 'https://app.fynd.money';
        const verifier = crypto.randomBytes(32).toString('base64url');
        const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

        const badMethod = await fetch(
            `${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent('https://app.fynd.money/auth/google')}&code_challenge=${challenge}&code_challenge_method=plain`,
            { redirect: 'manual' },
        );
        assert.equal(badMethod.status, 400);

        const goodPkce = await fetch(
            `${baseUrl}/api/auth/google/start?redirect=${encodeURIComponent('https://app.fynd.money/auth/google')}&code_challenge=${challenge}&code_challenge_method=S256`,
            { redirect: 'manual' },
        );
        assert.equal(goodPkce.status, 302);

        assert.equal(verifyGooglePkceChallenge(challenge, verifier), true);
        assert.equal(verifyGooglePkceChallenge(challenge, 'wrong-verifier-0123456789012345678901234567890123'), false);

        const exchangeToken = jwt.sign(
            { type: 'google_exchange', userId: '00000000-0000-0000-0000-000000000001', codeChallenge: challenge, jti: crypto.randomUUID() },
            process.env.JWT_SECRET!,
            { algorithm: 'HS256', expiresIn: '60s' },
        );
        const badExchangeRes = await fetch(`${baseUrl}/api/auth/google/exchange`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ exchange: exchangeToken, code_verifier: 'wrong-verifier-0123456789012345678901234567890123' }),
        });
        assert.equal(badExchangeRes.status, 401);
    });
});
