import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { prisma } from '../src/lib/prisma';
import authRouter from '../src/routes/auth';

describe('registration control (SEC-18)', () => {
    const origAllowSignup = process.env.ALLOW_SIGNUP;
    const origGoogleClientId = process.env.GOOGLE_CLIENT_ID;
    const origFetch = globalThis.fetch;
    const origUserCount = prisma.user.count;
    const origUserFindFirst = prisma.user.findFirst;
    const origUserFindUnique = prisma.user.findUnique;
    const origUserCreate = prisma.user.create;
    const origQueryRaw = prisma.$queryRaw;
    const origSessionCreate = prisma.session.create;

    afterEach(() => {
        if (origAllowSignup === undefined) delete process.env.ALLOW_SIGNUP;
        else process.env.ALLOW_SIGNUP = origAllowSignup;

        if (origGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
        else process.env.GOOGLE_CLIENT_ID = origGoogleClientId;

        globalThis.fetch = origFetch;
        (prisma.user as any).count = origUserCount;
        (prisma.user as any).findFirst = origUserFindFirst;
        (prisma.user as any).findUnique = origUserFindUnique;
        (prisma.user as any).create = origUserCreate;
        (prisma as any).$queryRaw = origQueryRaw;
        (prisma.session as any).create = origSessionCreate;
    });

    async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
        const app = express();
        app.use(express.json());
        app.use('/api/auth', authRouter);
        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };
        try {
            return await fn(`http://127.0.0.1:${port}`);
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    }

    it('defaults to first-user when ALLOW_SIGNUP is unset and blocks second signup', async () => {
        delete process.env.ALLOW_SIGNUP;
        (prisma.user as any).count = async () => 1;
        (prisma.user as any).findFirst = async () => null;
        (prisma.user as any).findUnique = async () => null;
        (prisma as any).$queryRaw = async () => [];

        await withServer(async (baseUrl) => {
            const res = await fetch(`${baseUrl}/api/auth/register`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'Extra User', email: 'extra@example.com', password: 'Password123!' }),
            });
            const body = (await res.json()) as { code?: string };
            assert.equal(res.status, 403);
            assert.equal(body.code, 'SIGNUP_DISABLED');
        });
    });

    it('rejects email registration with 403 SIGNUP_DISABLED when ALLOW_SIGNUP=closed', async () => {
        process.env.ALLOW_SIGNUP = 'closed';
        let created = false;
        (prisma.user as any).count = async () => 0;
        (prisma.user as any).findFirst = async () => null;
        (prisma.user as any).findUnique = async () => null;
        (prisma as any).$queryRaw = async () => [];
        (prisma.user as any).create = async () => {
            created = true;
            return {};
        };

        await withServer(async (baseUrl) => {
            const res = await fetch(`${baseUrl}/api/auth/register`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'Test User', email: 'new@example.com', password: 'Password123!' }),
            });
            const body = (await res.json()) as { code?: string };
            assert.equal(res.status, 403);
            assert.equal(body.code, 'SIGNUP_DISABLED');
            assert.equal(created, false);
        });
    });

    it('rejects email and new-user Google signups once a first user exists under ALLOW_SIGNUP=first-user', async () => {
        process.env.ALLOW_SIGNUP = 'first-user';
        process.env.GOOGLE_CLIENT_ID = 'google-client-id-test';
        let userCreated = false;

        (prisma.user as any).count = async () => 1;
        (prisma.user as any).findFirst = async () => null;
        (prisma.user as any).findUnique = async () => null;
        (prisma as any).$queryRaw = async () => [];
        (prisma.user as any).create = async () => {
            userCreated = true;
            return {};
        };

        globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            if (url.startsWith('http://127.0.0.1:')) return origFetch(input, init);
            return new Response(
                JSON.stringify({
                    sub: 'google-new-sub',
                    aud: 'google-client-id-test',
                    email: 'stranger@example.com',
                    email_verified: 'true',
                    name: 'Stranger',
                }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        }) as typeof fetch;

        await withServer(async (baseUrl) => {
            const regRes = await fetch(`${baseUrl}/api/auth/register`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: 'Second User', email: 'second@example.com', password: 'Password123!' }),
            });
            const regBody = (await regRes.json()) as { code?: string };
            assert.equal(regRes.status, 403);
            assert.equal(regBody.code, 'SIGNUP_DISABLED');

            const googleRes = await fetch(`${baseUrl}/api/auth/google`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ idToken: 'fake-id-token' }),
            });
            const googleBody = (await googleRes.json()) as { code?: string };
            assert.equal(googleRes.status, 403);
            assert.equal(googleBody.code, 'SIGNUP_DISABLED');
            assert.equal(userCreated, false);
        });
    });

    it('still allows existing Google users to sign in when ALLOW_SIGNUP=closed', async () => {
        process.env.ALLOW_SIGNUP = 'closed';
        process.env.GOOGLE_CLIENT_ID = 'google-client-id-test';
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';

        (prisma.user as any).count = async () => 1;
        (prisma.user as any).findUnique = async (args: any) =>
            args?.where?.googleId === 'existing-sub'
                ? { id: 'owner-1', email: 'owner@example.com', name: 'Owner', isVerified: true, hasPassword: false, googleId: 'existing-sub', status: 'ACTIVE' }
                : null;
        (prisma.session as any).create = async () => ({ id: 'sess-1' });

        globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            if (url.startsWith('http://127.0.0.1:')) return origFetch(input, init);
            return new Response(
                JSON.stringify({
                    sub: 'existing-sub',
                    aud: 'google-client-id-test',
                    email: 'owner@example.com',
                    email_verified: 'true',
                    name: 'Owner',
                }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            );
        }) as typeof fetch;

        await withServer(async (baseUrl) => {
            const res = await fetch(`${baseUrl}/api/auth/google`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ idToken: 'valid-owner-token' }),
            });
            assert.equal(res.status, 200);
            const body = (await res.json()) as { accessToken?: string; user?: { id?: string } };
            assert.ok(body.accessToken);
            assert.equal(body.user?.id, 'owner-1');
        });
    });
});
