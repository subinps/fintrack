import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { prisma } from '../src/lib/prisma';
import { resolveAndPinExternalHost, safeExternalFetch } from '../src/lib/ssrf';
import { validateProviderBaseUrl } from '../src/services/llm-providers';
import budgetPlansRouter from '../src/routes/budget-plans';

describe('SSRF protection (SEC-04)', () => {
    const origAllowLocal = process.env.ALLOW_LOCAL_LLM;
    const origNodeEnv = process.env.NODE_ENV;
    const origWebhookFindUnique = prisma.webhookEndpoint.findUnique;
    const origWebhookCreate = prisma.webhookEndpoint.create;

    afterEach(() => {
        if (origAllowLocal === undefined) delete process.env.ALLOW_LOCAL_LLM;
        else process.env.ALLOW_LOCAL_LLM = origAllowLocal;
        if (origNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = origNodeEnv;
        (prisma.webhookEndpoint as any).findUnique = origWebhookFindUnique;
        (prisma.webhookEndpoint as any).create = origWebhookCreate;
    });

    it('blocks RFC1918, link-local IMDS, IPv4-mapped IPv6, and production localhost in validateProviderBaseUrl', () => {
        for (const payload of [
            'http://10.0.0.5:8080/v1',
            'http://172.16.0.10/v1',
            'http://192.168.1.50/v1',
            'http://169.254.170.2/v2/credentials',
            'http://[::ffff:a9fe:a9fe]/latest/meta-data',
            'http://[::ffff:10.0.0.1]/v1',
            'http://100.64.0.1/v1',
            'http://user:pass@openrouter.ai/api/v1',
        ]) {
            assert.throws(() => validateProviderBaseUrl(payload), `expected SSRF payload rejected: ${payload}`);
        }

        process.env.NODE_ENV = 'production';
        delete process.env.ALLOW_LOCAL_LLM;
        assert.throws(() => validateProviderBaseUrl('http://127.0.0.1:5432/v1'));
        assert.throws(() => validateProviderBaseUrl('http://localhost:11434/v1'));

        process.env.ALLOW_LOCAL_LLM = 'true';
        assert.equal(validateProviderBaseUrl('http://localhost:11434/v1'), 'http://localhost:11434/v1');
    });

    it('blocks private IP ranges, metadata hosts, and IPv4-mapped IPv6 on budget-plan webhook registration', async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';
        const { noteTokenVersion } = await import('../src/lib/token-version');
        noteTokenVersion('u-1', 0);
        const token = jwt.sign({ id: 'u-1', email: 'u@example.com' , type: 'access' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
        (prisma.webhookEndpoint as any).findUnique = async () => null;
        (prisma.webhookEndpoint as any).create = async () => ({ id: 'wh-1', url: 'x', events: [] });

        const app = express();
        app.use(express.json());
        app.use('/api/budget-plans', budgetPlansRouter);
        const server = http.createServer(app);
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as { port: number };

        try {
            for (const url of [
                'http://10.0.0.5:8080/hook',
                'http://192.168.1.1/hook',
                'https://169.254.169.254/latest/meta-data',
                'http://169.254.170.2/v2/credentials',
                'http://[::ffff:a9fe:a9fe]/hook',
            ]) {
                const res = await fetch(`http://127.0.0.1:${port}/api/budget-plans/webhooks`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
                    body: JSON.stringify({ url, events: ['budget.threshold'] }),
                });
                assert.equal(res.status, 400, `expected 400 rejecting SSRF webhook ${url}, got ${res.status}`);
            }
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }
    });

    it('rejects DNS rebinding to private IPs and blocks HTTP 3xx redirects', async () => {
        await assert.rejects(
            () =>
                resolveAndPinExternalHost('evil.example.com', {
                    allowLoopback: false,
                    lookupFn: async () => [
                        { address: '93.184.216.34', family: 4 },
                        { address: '169.254.169.254', family: 4 },
                    ],
                }),
            /restricted or private IP/,
        );

        await assert.rejects(
            () =>
                safeExternalFetch('https://api.example.com/v1/models', {
                    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
                }),
            /disallowed redirect/,
        );
    });
});
