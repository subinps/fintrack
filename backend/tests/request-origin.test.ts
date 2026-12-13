import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type express from 'express';
import { resolveRequestOrigin, resolveApiOrigin, resolveWebOrigin } from '../src/lib/request-origin';
import { requestOrigin as mcpRequestOrigin } from '../src/routes/mcp';

function mockReq(options: {
    headers?: Record<string, string | undefined>;
    protocol?: string;
    host?: string;
    trustProxy?: unknown;
    remoteAddress?: string;
    trustFn?: (ip: string, hop: number) => boolean;
}): express.Request {
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(options.headers ?? {})) {
        headers[k.toLowerCase()] = v;
    }
    if (options.host && !headers.host) {
        headers.host = options.host;
    }
    return {
        headers,
        protocol: options.protocol ?? 'http',
        get(name: string) {
            return headers[name.toLowerCase()];
        },
        socket: { remoteAddress: options.remoteAddress ?? '127.0.0.1' },
        app: {
            get(key: string) {
                if (key === 'trust proxy') return options.trustProxy ?? false;
                if (key === 'trust proxy fn') return options.trustFn;
                return undefined;
            },
        },
    } as unknown as express.Request;
}

describe('SEC-06 request origin & forwarded-host hardening', () => {
    const savedEnv = { ...process.env };

    afterEach(() => {
        for (const key of ['PUBLIC_URL', 'APP_URL', 'FRONTEND_URL', 'GOOGLE_CALLBACK_URL', 'ALLOWED_HOSTS', 'NODE_ENV']) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    it('rejects untrusted X-Forwarded-Host when allowlist/proxy is not configured', () => {
        delete process.env.PUBLIC_URL;
        delete process.env.APP_URL;
        delete process.env.FRONTEND_URL;
        delete process.env.GOOGLE_CALLBACK_URL;
        delete process.env.ALLOWED_HOSTS;

        const req = mockReq({
            headers: { 'x-forwarded-host': 'evil.attacker.example', 'x-forwarded-proto': 'https' },
            host: 'fynd.money',
            trustProxy: 'loopback',
        });

        assert.equal(resolveRequestOrigin(req), null);
        assert.equal(resolveApiOrigin(req), 'http://localhost:3005');
        assert.equal(resolveWebOrigin(req), 'http://localhost:5173');
        assert.equal(mcpRequestOrigin(req), 'http://localhost:3005');
    });

    it('ignores X-Forwarded-Host even for allowlisted hosts when trust proxy is disabled', () => {
        delete process.env.PUBLIC_URL;
        delete process.env.APP_URL;
        process.env.ALLOWED_HOSTS = 'app.fynd.money';

        const req = mockReq({
            headers: { 'x-forwarded-host': 'evil.attacker.example', 'x-forwarded-proto': 'https' },
            host: 'app.fynd.money',
            protocol: 'http',
            trustProxy: false,
        });

        assert.equal(resolveRequestOrigin(req), 'http://app.fynd.money');
    });

    it('ignores X-Forwarded-Host from an untrusted remote socket IP even if trust proxy is loopback', () => {
        delete process.env.PUBLIC_URL;
        delete process.env.APP_URL;
        process.env.ALLOWED_HOSTS = 'evil.attacker.example,app.fynd.money';

        const req = mockReq({
            headers: { 'x-forwarded-host': 'evil.attacker.example', 'x-forwarded-proto': 'https' },
            host: 'app.fynd.money',
            protocol: 'http',
            trustProxy: 'loopback',
            remoteAddress: '203.0.113.99',
            trustFn: (ip) => ip === '127.0.0.1' || ip === '::1',
        });

        assert.equal(resolveRequestOrigin(req), 'http://app.fynd.money');
    });

    it('accepts allowlisted X-Forwarded-Host when behind a trusted proxy', () => {
        delete process.env.PUBLIC_URL;
        delete process.env.APP_URL;
        process.env.ALLOWED_HOSTS = 'ledger.example.com, *.preview.fynd.money';

        const req = mockReq({
            headers: { 'x-forwarded-host': 'ledger.example.com', 'x-forwarded-proto': 'https' },
            host: '127.0.0.1:3005',
            protocol: 'http',
            trustProxy: 'loopback',
            remoteAddress: '127.0.0.1',
            trustFn: (ip) => ip === '127.0.0.1',
        });
        assert.equal(resolveRequestOrigin(req), 'https://ledger.example.com');
        assert.equal(mcpRequestOrigin(req), 'https://ledger.example.com');

        const wildReq = mockReq({
            headers: { 'x-forwarded-host': 'pr-42.preview.fynd.money', 'x-forwarded-proto': 'https' },
            host: '127.0.0.1:3005',
            trustProxy: 1,
            remoteAddress: '10.0.0.5',
            trustFn: () => true,
        });
        assert.equal(resolveRequestOrigin(wildReq), 'https://pr-42.preview.fynd.money');
    });

    it('allows loopback hosts in non-production and blocks unallowlisted localhost in production', () => {
        delete process.env.PUBLIC_URL;
        delete process.env.APP_URL;
        delete process.env.ALLOWED_HOSTS;

        process.env.NODE_ENV = 'development';
        const localReq = mockReq({ host: 'localhost:5173', protocol: 'http' });
        assert.equal(resolveRequestOrigin(localReq), 'http://localhost:5173');

        process.env.NODE_ENV = 'production';
        assert.equal(resolveRequestOrigin(localReq), null);
    });
});
