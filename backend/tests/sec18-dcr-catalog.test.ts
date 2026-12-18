import { after, before, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { api, BASE_URL, createUser, startServer, stopServer, type TestUser } from './harness';
import catalogRouter from '../src/routes/catalog';
import { buildMcpOAuthRouter } from '../src/routes/mcp-oauth';

describe('SEC-18 follow-up: OAuth DCR hardening & /catalog production gating', () => {
    const savedEnv = { ...process.env };
    let user: TestUser;

    before(async () => {
        await startServer();
        user = await createUser('sec18-dcr');
    });

    afterEach(() => {
        for (const key of ['NODE_ENV', 'PUBLIC_API_CATALOG', 'MCP_DCR_ENABLED', 'JWT_SECRET']) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    after(async () => {
        await stopServer();
    });

    it('rejects dangerous DCR redirect_uris (javascript:, metadata IP, plaintext non-local http) and caps client_name', async () => {
        const badPayloads = [
            { client_name: 'XSS', redirect_uris: ['javascript:alert(1)'] },
            { client_name: 'IMDS', redirect_uris: ['http://169.254.169.254/latest/meta-data'] },
            { client_name: 'PlainHTTP', redirect_uris: ['http://attacker.example/cb'] },
            { client_name: 'InternalLAN', redirect_uris: ['https://10.0.0.5/cb'] },
            { client_name: 'A'.repeat(125), redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] },
        ];

        for (const payload of badPayloads) {
            const res = await fetch(`${BASE_URL}/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            assert.equal(res.status, 400, `Expected 400 for ${payload.client_name}, got ${res.status}`);
        }

        // Loopback native app HTTP & HTTPS redirects continue to work
        const okRes = await fetch(`${BASE_URL}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_name: 'Local MCP CLI',
                redirect_uris: ['http://127.0.0.1:49152/callback'],
            }),
        });
        assert.equal(okRes.status, 201);
        void user;
    });

    it('supports MCP_DCR_ENABLED=false and gates unauthenticated /api/catalog/routes in production', async () => {
        process.env.JWT_SECRET = 'test-secret-key-at-least-32-chars-long-sec18';
        process.env.NODE_ENV = 'production';
        delete process.env.PUBLIC_API_CATALOG;
        process.env.MCP_DCR_ENABLED = 'false';

        const app = express();
        app.use(express.json());
        app.use(buildMcpOAuthRouter());
        app.use('/api/catalog', catalogRouter);

        const server = await new Promise<http.Server>((resolve) => {
            const s = app.listen(0, '127.0.0.1', () => resolve(s));
        });
        const addr = server.address();
        const url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

        try {
            const dcrRes = await fetch(`${url}/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    client_name: 'Blocked Client',
                    redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
                }),
            });
            assert.equal(dcrRes.status, 403);

            const unauthRoutes = await fetch(`${url}/api/catalog/routes`);
            assert.equal(unauthRoutes.status, 401);

            const tok = jwt.sign({ id: 'u1', email: 'u1@example.com' , type: 'access' }, process.env.JWT_SECRET, { expiresIn: '5m' });
            const authRoutes = await fetch(`${url}/api/catalog/routes`, {
                headers: { Authorization: `Bearer ${tok}` },
            });
            assert.equal(authRoutes.status, 200);
        } finally {
            await new Promise<void>((resolve) => server.close(() => resolve()));
        }

        const testEnvRoutes = await api('/api/catalog/routes');
        assert.equal(testEnvRoutes.status, 200);
    });
});
