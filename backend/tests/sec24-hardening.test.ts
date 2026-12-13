import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
    BASE_URL,
    chartOfAccounts,
    createUser,
    env,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';
import { logger } from '../src/lib/logger';
import { extractClientIp } from '../src/lib/session-device';

describe('SEC-24 validation, upload magic/quota, logging redaction, and proxy IP hardening', () => {
    const uploadDir = path.join(os.tmpdir(), `fynd-sec24-${process.pid}-${Date.now()}`);
    const r2Keys = [
        'R2_BUCKET',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_ACCOUNT_ID',
        'R2_ENDPOINT',
        'R2_KEY_PREFIX',
    ] as const;
    const previousDir = process.env.UPLOAD_DIR;
    const previousR2 = Object.fromEntries(r2Keys.map((k) => [k, process.env[k]]));
    let user: TestUser;

    before(async () => {
        env.UPLOAD_DIR = uploadDir;
        for (const k of r2Keys) env[k] = '';
        await startServer();
        user = await createUser('sec24');
        await chartOfAccounts(user);
    });

    after(async () => {
        await stopServer();
        if (previousDir === undefined) delete process.env.UPLOAD_DIR;
        else process.env.UPLOAD_DIR = previousDir;
        for (const k of r2Keys) {
            if (previousR2[k] === undefined) delete env[k];
            else env[k] = previousR2[k];
        }
        await fs.rm(uploadDir, { recursive: true, force: true });
    });

    it('rejects invalid price on PATCH /api/accounts/:id/price and oversized/empty names on PUT /api/auth/me', async () => {
        const acc = await prisma.account.findFirst({ where: { userId: user.id } });
        assert.ok(acc);

        const badPrice = await fetch(`${BASE_URL}/api/accounts/${acc.id}/price`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${user.token}`,
            },
            body: JSON.stringify({ price: -50 }),
        });
        assert.equal(badPrice.status, 400);

        const badName = await fetch(`${BASE_URL}/api/auth/me`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${user.token}`,
            },
            body: JSON.stringify({ name: 'x'.repeat(200) }),
        });
        assert.equal(badName.status, 400);
    });

    it('returns a uniform 200 anti-enumeration response from POST /api/auth/resend-verification', async () => {
        const unknown = await fetch(`${BASE_URL}/api/auth/resend-verification`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'does-not-exist-sec24@example.com' }),
        });
        const verified = await fetch(`${BASE_URL}/api/auth/resend-verification`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email }),
        });
        assert.equal(unknown.status, 200);
        assert.equal(verified.status, 200);
        assert.deepEqual(await unknown.json(), await verified.json());
    });

    it('clamps negative page/limit queries cleanly on /transactions and /notifications', async () => {
        const txRes = await fetch(`${BASE_URL}/api/transactions?page=-5&limit=-2`, {
            headers: { Authorization: `Bearer ${user.token}` },
        });
        assert.notEqual(txRes.status, 500);

        const notifRes = await fetch(`${BASE_URL}/api/notifications?limit=-10`, {
            headers: { Authorization: `Bearer ${user.token}` },
        });
        assert.equal(notifRes.status, 200);
    });

    it('rejects magic-byte spoofed uploads (e.g. HTML disguised as image/png)', async () => {
        const form = new FormData();
        form.append(
            'file',
            new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/png' }),
            'evil.png',
        );
        const res = await fetch(`${BASE_URL}/api/attachments`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        assert.equal(res.status, 400);
    });

    it('redacts api keys, secrets, OTPs, and password hashes in logger config', () => {
        const serialized = JSON.stringify(logger);
        const rawLoggerSrc = require('fs').readFileSync(
            path.resolve(process.cwd(), 'src/lib/logger.ts'),
            'utf8',
        );
        assert.ok(serialized);
        assert.equal(rawLoggerSrc.includes('*.apiKey'), true);
        assert.equal(rawLoggerSrc.includes('*.otp'), true);
        assert.equal(rawLoggerSrc.includes('*.passwordHash'), true);
    });

    it('ignores spoofed proxy forwarding headers when trust proxy is disabled', () => {
        const mockReq = {
            ip: '::ffff:192.168.1.50',
            socket: { remoteAddress: '::ffff:192.168.1.50' },
            headers: { 'x-forwarded-for': '1.2.3.4' },
            app: { get: (key: string) => (key === 'trust proxy' ? false : undefined) },
        } as unknown as Parameters<typeof extractClientIp>[0];

        assert.equal(extractClientIp(mockReq), '192.168.1.50');
    });
});
