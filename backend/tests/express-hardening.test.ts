import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/lib/prisma';
import { globalErrorHandler } from '../src/lib/async-handler';
import budgetsRouter from '../src/routes/budgets';
import authRouter from '../src/routes/auth';

describe('Express async error & auth hardening (SEC-20)', () => {
    const origBudgetFindMany = prisma.budget.findMany;
    const origUserFindUnique = prisma.user.findUnique;
    const origUserUpdate = prisma.user.update;
    const origSessionDeleteMany = prisma.session.deleteMany;
    const origTransaction = prisma.$transaction;

    afterEach(() => {
        (prisma.budget as any).findMany = origBudgetFindMany;
        (prisma.user as any).findUnique = origUserFindUnique;
        (prisma.user as any).update = origUserUpdate;
        (prisma.session as any).deleteMany = origSessionDeleteMany;
        (prisma as any).$transaction = origTransaction;
    });

    it('turns rejected async route promises into HTTP 500 JSON instead of hanging requests', async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';
        const token = jwt.sign({ id: 'u-1', email: 'u@example.com' , type: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256' });

        (prisma.budget as any).findMany = async () => {
            throw new Error('simulated transient DB outage');
        };

        const app = express();
        app.use(express.json());
        app.use('/api/budgets', budgetsRouter);
        app.use(globalErrorHandler);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1500);
        try {
            const res = await fetch(`http://127.0.0.1:${port}/api/budgets`, {
                headers: { authorization: `Bearer ${token}` },
                signal: controller.signal,
            });
            assert.equal(res.status, 500);
            const body = (await res.json()) as { error?: string };
            assert.equal(body.error, 'Something went wrong!');
        } finally {
            clearTimeout(timer);
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it('maps malformed JSON to 400 INVALID_JSON and oversized bodies to 413 PAYLOAD_TOO_LARGE', async () => {
        const app = express();
        app.use(express.json({ limit: '100b' }));
        app.post('/echo', (req, res) => res.json(req.body));
        app.use(globalErrorHandler);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        try {
            const badJsonRes = await fetch(`http://127.0.0.1:${port}/echo`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{invalid-json',
            });
            assert.equal(badJsonRes.status, 400);
            const badJson = (await badJsonRes.json()) as { code?: string };
            assert.equal(badJson.code, 'INVALID_JSON');

            const hugeRes = await fetch(`http://127.0.0.1:${port}/echo`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ pad: 'a'.repeat(500) }),
            });
            assert.equal(hugeRes.status, 413);
            const hugeJson = (await hugeRes.json()) as { code?: string };
            assert.equal(hugeJson.code, 'PAYLOAD_TOO_LARGE');
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it('revokes other sessions when changing an existing password and rate-limits failed attempts', async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';
        const token = jwt.sign({ id: 'u-pwd', email: 'u@example.com' , type: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
        const hashedOld = await bcrypt.hash('OldPassword123!', 4);

        let deletedWhere: Record<string, any> | null = null;
        (prisma.user as any).findUnique = async () => ({
            id: 'u-pwd',
            email: 'u@example.com',
            hasPassword: true,
            password: hashedOld,
        });
        (prisma.user as any).update = async () => ({ id: 'u-pwd' });
        (prisma.session as any).deleteMany = async (args: any) => {
            deletedWhere = args?.where ?? null;
            return { count: 2 };
        };
        (prisma as any).$transaction = async (ops: any) => {
            if (Array.isArray(ops)) return Promise.all(ops);
            return ops(prisma);
        };

        const app = express();
        app.use(express.json());
        app.use('/api/auth', authRouter);

        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        try {
            const okRes = await fetch(`http://127.0.0.1:${port}/api/auth/change-password`, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ currentPassword: 'OldPassword123!', newPassword: 'NewPassword456!' }),
            });
            assert.equal(okRes.status, 200);
            assert.ok(deletedWhere, 'expected session revocation when changing password');
            assert.equal(deletedWhere.userId, 'u-pwd');

            // M2: the change bumped the token version, so the original token
            // is revoked at the auth layer and never reaches the limiter.
            // Re-mint at the new version to exercise the limiter itself.
            const freshToken = jwt.sign({ id: 'u-pwd', email: 'u@example.com', type: 'access', tv: 1 }, process.env.JWT_SECRET, { algorithm: 'HS256' });
            let hitRateLimit = false;
            for (let i = 0; i < 25; i += 1) {
                const res = await fetch(`http://127.0.0.1:${port}/api/auth/change-password`, {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        authorization: `Bearer ${freshToken}`,
                    },
                    body: JSON.stringify({ currentPassword: 'WrongPassword!', newPassword: 'NewPassword456!' }),
                });
                if (res.status === 429) {
                    hitRateLimit = true;
                    break;
                }
            }
            assert.equal(hitRateLimit, true, 'expected authLimiter 429 after repeated failed /change-password attempts');
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });
});
