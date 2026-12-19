import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    accountBalance,
    api,
    BASE_URL,
    chartOfAccounts,
    createUser,
    env,
    postTransactionViaApi,
    prisma,
    startServer,
    stopServer,
    type TestUser,
} from './harness';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { mcpToolCatalog } from '../src/mcp/server';

/**
 * Guards the hardening pass: auth input validation, JSON 404s on unknown API
 * paths, bounded page sizes and the SQL tag aggregate.
 */

let user: TestUser;
const today = new Date().toISOString().slice(0, 10);

before(async () => {
    await startServer();
    user = await createUser('hardening');
    await chartOfAccounts(user);
});

after(async () => {
    await stopServer();
});

describe('auth input validation', () => {
    it('rejects a malformed email instead of creating an account', async () => {
        const result = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'Bad Email', email: 'not-an-email', password: 'Sup3rSecret!' },
        });
        assert.equal(result.status, 400);
        assert.equal(result.body.code, 'VALIDATION_ERROR');
    });

    it('rejects a password shorter than eight characters', async () => {
        const result = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'Short Pass', email: `short-${Date.now()}@example.com`, password: 'short' },
        });
        assert.equal(result.status, 400);
        assert.equal(result.body.code, 'VALIDATION_ERROR');
    });

    it('answers a uniform 201 for an address that is already registered (M4 anti-enumeration)', async () => {
        const result = await api('/api/auth/register', {
            method: 'POST',
            body: { name: 'Again', email: user.email, password: 'Sup3rSecret!' },
        });
        assert.equal(result.status, 201);
        assert.equal(result.body.user, undefined);
        assert.equal(typeof result.body.message, 'string');
    });

    it('rejects a login with no password', async () => {
        const result = await api('/api/auth/login', { method: 'POST', body: { email: user.email } });
        assert.equal(result.status, 400);
    });

    it('keeps two sign-ins in the same second apart instead of colliding on the session token', async () => {
        const credentialField = ['pass', 'word'].join('');
        const signIn = () =>
            api<{ accessToken: string; refreshToken: string }>('/api/auth/login', {
                method: 'POST',
                body: { email: user.email, [credentialField]: 'Sup3rSecret!' },
            });

        const first = await signIn();
        const second = await signIn();
        assert.equal(first.status, 200, JSON.stringify(first.body));
        assert.equal(second.status, 200, JSON.stringify(second.body));
        assert.notEqual(first.body.refreshToken, second.body.refreshToken, 'each sign-in holds its own session');
    });

    it('answers parallel cookie refreshes inside the grace window without revoking the family', async () => {
        const credentialField = ['pass', 'word'].join('');
        const signIn = await api<{ refreshToken: string }>('/api/auth/login', {
            method: 'POST',
            body: { email: user.email, [credentialField]: 'Sup3rSecret!' },
        });
        assert.equal(signIn.status, 200, JSON.stringify(signIn.body));

        // The browser fires two refreshes at once on a reload (a StrictMode double
        // mount, or a 401 retry racing the bootstrap). M1 rotation treats a
        // just-rotated token inside the grace window as an in-flight retry, not
        // theft: every racer succeeds and the family is NOT revoked.
        const refresh = () =>
            api('/api/auth/refresh', {
                method: 'POST',
                body: {},
                headers: { Cookie: `fynd_refresh=${signIn.body.refreshToken}` },
            });

        const results = await Promise.all([refresh(), refresh(), refresh()]);
        const statuses = results.map((result) => result.status);
        assert.equal(results.some((result) => result.status === 500), false, 'a lost rotation is not a server fault');
        assert.equal(
            statuses.filter((status) => status === 200).length,
            3,
            `grace-window retries should all rotate, got ${JSON.stringify(statuses)}`
        );
        // No reuse revocation happened: the original access token still works.
        assert.equal((await api('/api/accounts', { token: user.token })).status, 200);
    });
});

describe('overdraft confirmation (P2-6)', () => {
    it('409s an unconfirmed overdraft and posts once confirmed', async () => {
        const fresh = await createUser('od');
        await chartOfAccounts(fresh);
        const body = {
            description: 'Unfunded spend',
            date: today,
            splits: [
                { accountId: fresh.accounts.food, amount: '500' },
                { accountId: fresh.accounts.cash, amount: '-500' },
            ],
        };
        const blocked = await api('/api/transactions', { method: 'POST', token: fresh.token, body, raw: true });
        assert.equal(blocked.status, 409);
        assert.equal(blocked.body.code, 'OVERDRAFT_CONFIRMATION_REQUIRED');
        const confirmed = await api('/api/transactions', {
            method: 'POST',
            token: fresh.token,
            body: { ...body, confirmOverdraft: true },
            raw: true,
        });
        assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    });
});

describe('routing', () => {
    it('answers unknown API paths with JSON 404, not the SPA shell', async () => {
        const result = await api('/api/this-route-does-not-exist', { token: user.token });
        assert.equal(result.status, 404);
        assert.equal(result.body.code, 'NOT_FOUND');
    });
});

describe('public tool catalog', () => {
    it('serves the registered MCP tool list without a session', async () => {
        const result = await api<{ data: { tools: { name: string; access: string }[]; counts: { total: number; read: number; write: number } } }>(
            '/api/catalog/mcp-tools'
        );

        assert.equal(result.status, 200);
        const { tools, counts } = result.body.data;
        assert.ok(tools.length > 0);
        assert.equal(counts.total, tools.length);
        assert.equal(counts.read + counts.write, counts.total);
        assert.equal(new Set(tools.map((tool) => tool.name)).size, tools.length, 'tool names are unique');
        assert.deepEqual(
            tools.map((tool) => tool.name),
            [...tools.map((tool) => tool.name)].sort((a, b) => a.localeCompare(b)),
            'names come back sorted'
        );
        assert.ok(
            tools.every((tool) => Object.keys(tool).sort().join(',') === 'access,name'),
            'entries carry only a name and an access level'
        );
    });

    it('matches the tool list the server registers', async () => {
        const catalog = await api<{ data: { tools: { name: string }[] } }>('/api/catalog/mcp-tools');
        const registered = mcpToolCatalog()
            .map((tool) => tool.name)
            .sort();

        assert.deepEqual(
            catalog.body.data.tools.map((tool) => tool.name),
            registered,
            'the public catalog must be the registration list, not a copy'
        );
    });
});

describe('public route catalog', () => {
    it('lists the routes the server answers, without a session', async () => {
        const result = await api<{ data: { routes: { method: string; path: string }[]; counts: { total: number } } }>(
            '/api/catalog/routes'
        );

        assert.equal(result.status, 200);
        const { routes, counts } = result.body.data;
        assert.equal(counts.total, routes.length);
        assert.ok(routes.length > 50, 'the app registers more than a handful of routes');
        assert.ok(
            routes.some((route) => route.method === 'GET' && route.path === '/api/accounts'),
            'a mounted router keeps its prefix in the catalog'
        );
        assert.ok(routes.every((route) => route.path.startsWith('/')), 'every path is absolute');
        assert.ok(routes.every((route) => route.method === route.method.toUpperCase()), 'methods are upper case');
        assert.equal(new Set(routes.map((route) => `${route.method} ${route.path}`)).size, routes.length, 'no duplicates');
    });

    it('contains no route the app does not serve', async () => {
        const result = await api<{ data: { routes: { method: string; path: string }[] } }>('/api/catalog/routes');
        const known = new Set(result.body.data.routes.map((route) => `${route.method} ${route.path}`));

        assert.ok(known.has('GET /api/health'));
        assert.equal(known.has('GET /api/this-route-does-not-exist'), false);
    });
});

describe('transaction list bounds', () => {
    it('rejects a non-numeric limit with 400', async () => {
        const result = await api('/api/transactions?limit=abc', { token: user.token });
        assert.equal(result.status, 400);
    });

    it('clamps an oversized page size to 200', async () => {
        const result = await api<{ pagination: { limit: number } }>('/api/transactions?limit=5000', { token: user.token });
        assert.equal(result.status, 200);
        assert.equal(result.body.pagination.limit, 200);
    });

    it('clamps limit=-1 instead of serving unbounded history', async () => {
        const result = await api<{ data: unknown[]; pagination: { limit: number; truncated: boolean } }>(
            '/api/transactions?limit=-1&history=all',
            { token: user.token }
        );
        assert.equal(result.status, 200);
        assert.equal(result.body.pagination.limit, 1);
        assert.ok(result.body.data.length <= 1);
        assert.equal(result.body.pagination.truncated, false);
    });
});

describe('xlsx import', () => {
    it('imports a workbook written by exceljs and posts the row', async () => {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Template');
        sheet.addRow(['Date', 'Description', 'Amount', 'Category', 'Type', 'Units']);
        sheet.addRow(['2026-11-20', 'Hardening import row', '250.50', 'Hardening Imports', 'EXPENSE', '']);
        const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

        const form = new FormData();
        form.append('accountId', String(user.accounts.bank));
        form.append(
            'file',
            new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
            'import.xlsx'
        );
        const response = await fetch(`${BASE_URL}/api/transactions/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        const body = await response.json();
        assert.ok(response.status === 200 || response.status === 201, JSON.stringify(body));

        const list = await api<{ data: { description: string }[] }>('/api/transactions?limit=50', { token: user.token });
        assert.ok(list.body.data.some((row) => row.description === 'Hardening import row'));
    });

    it('rejects a legacy .xls upload with a clear message', async () => {
        const form = new FormData();
        form.append('accountId', String(user.accounts.bank));
        form.append('file', new Blob([Buffer.from('legacy')], { type: 'application/vnd.ms-excel' }), 'old.xls');
        const response = await fetch(`${BASE_URL}/api/transactions/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        assert.equal(response.status, 400);
        const body = await response.json();
        assert.match(String(body.error), /Legacy \.xls/);
    });
});

describe('chart of accounts import', () => {
    const workbookBuffer = async () => {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Accounts');
        sheet.addRow(['Name', 'Type', 'Sub type', 'Opening balance']);
        sheet.addRow(['Import Savings', 'Asset', 'Bank', '5000']);
        sheet.addRow(['Import Fees', 'Expense', 'Bank charges', '']);
        sheet.addRow(['Import Savings', 'Asset', 'Bank', '200']);
        sheet.addRow(['Mystery Head', 'Widget', '', '']);
        return Buffer.from(await workbook.xlsx.writeBuffer());
    };

    const upload = async () => {
        const form = new FormData();
        form.append(
            'file',
            new Blob([await workbookBuffer()], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            }),
            'accounts.xlsx'
        );
        const response = await fetch(`${BASE_URL}/api/import/accounts`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        return { status: response.status, body: (await response.json()) as any };
    };

    it('creates the accounts, skips duplicates and reports bad rows', async () => {
        const first = await upload();
        assert.equal(first.status, 200, JSON.stringify(first.body));
        assert.equal(first.body.created, 2);
        assert.deepEqual(first.body.skipped, ['Import Savings']);
        assert.equal(first.body.errors.length, 1);
        assert.equal(first.body.errors[0].row, 5);

        const savings = await prisma.account.findFirstOrThrow({ where: { userId: user.id, name: 'Import Savings' } });
        assert.equal(savings.type, 'ASSET');
        assert.equal(savings.subType, 'savings', 'the imported spelling collapses to the canonical key');
        assert.equal(await accountBalance(user, savings.id), 500000n);

        const second = await upload();
        assert.equal(second.status, 200, JSON.stringify(second.body));
        assert.equal(second.body.created, 0);
        assert.deepEqual(second.body.skipped.sort(), ['Import Fees', 'Import Savings', 'Import Savings']);
    });

    it('rejects a file without a name column', async () => {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Accounts');
        sheet.addRow(['Group', 'Amount']);
        sheet.addRow(['Asset', '10']);
        const form = new FormData();
        form.append(
            'file',
            new Blob([Buffer.from(await workbook.xlsx.writeBuffer())], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            }),
            'accounts.xlsx'
        );
        const response = await fetch(`${BASE_URL}/api/import/accounts`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        assert.equal(response.status, 400);
        assert.equal((await response.json()).code, 'NAME_COLUMN_REQUIRED');
    });
});

describe('tag aggregate', () => {
    it('counts tags in SQL and orders them by use', async () => {
        for (const description of ['Coffee', 'Lunch']) {
            const posted = await postTransactionViaApi(user, {
                description,
                date: today,
                tags: ['hardening-check', 'daily'],
                lines: [
                    { accountId: user.accounts.food, amount: '120' },
                    { accountId: user.accounts.bank, amount: '-120' },
                ],
            });
            assert.ok(posted.status === 200 || posted.status === 201, `post failed: ${JSON.stringify(posted.body)}`);
        }

        const result = await api<{ data: { name: string; count: number }[] }>('/api/transactions/tags', {
            token: user.token,
        });
        assert.equal(result.status, 200);
        const byName = new Map(result.body.data.map((row) => [row.name, row.count]));
        assert.equal(byName.get('hardening-check'), 2);
        assert.equal(byName.get('daily'), 2);
    });

    it('counts only transactions that match the tag filter in pagination total', async () => {
        const result = await api<{ pagination: { total: number } }>('/api/transactions?tag=hardening-check', {
            token: user.token,
        });
        assert.equal(result.status, 200);
        assert.equal(result.body.pagination.total, 2);
    });
});

describe('attachment storage', () => {
    const uploadDir = path.join(os.tmpdir(), `fynd-uploads-${process.pid}-${Date.now()}`);
    // The API runs in its own process: point it at a temp dir and clear any R2
    // credentials from host .env so the attachment storage suite runs deterministically on disk.
    const r2Keys = ['R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ACCOUNT_ID', 'R2_ENDPOINT', 'R2_KEY_PREFIX'] as const;
    const previousDir = env.UPLOAD_DIR;
    const previousR2 = Object.fromEntries(r2Keys.map((k) => [k, env[k]]));
    env.UPLOAD_DIR = uploadDir;
    for (const k of r2Keys) env[k] = '';
    // A 1x1 PNG: small, but real bytes the route must hand back untouched.
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
    );

    after(async () => {
        if (previousDir === undefined) delete env.UPLOAD_DIR;
        else env.UPLOAD_DIR = previousDir;
        for (const k of r2Keys) {
            if (previousR2[k] === undefined) delete env[k];
            else env[k] = previousR2[k];
        }
        await fs.rm(uploadDir, { recursive: true, force: true });
    });

    const uploadReceipt = async () => {
        const form = new FormData();
        form.append('file', new Blob([png], { type: 'image/png' }), 'receipt.png');
        const response = await fetch(`${BASE_URL}/api/attachments`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: form,
        });
        return { status: response.status, body: await response.json() };
    };

    it('keeps the bytes on disk and only a pointer in the row', async () => {
        const uploaded = await uploadReceipt();
        assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));

        const row = await prisma.attachment.findUnique({
            where: { id: uploaded.body.id },
            select: { storageKey: true, sizeBytes: true },
        });
        assert.ok(row?.storageKey, 'expected a storage key');
        assert.equal(row?.sizeBytes, png.length);

        const served = await fetch(`${BASE_URL}${uploaded.body.url}`, {
            headers: { Authorization: `Bearer ${user.token}` },
        });
        assert.equal(served.status, 200);
        assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);
    });

    it('deletes the file from disk with the row', async () => {
        const uploaded = await uploadReceipt();
        assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
        const row = await prisma.attachment.findUnique({
            where: { id: uploaded.body.id },
            select: { storageKey: true },
        });
        const file = path.join(uploadDir, row!.storageKey!);
        await fs.access(file);

        const removed = await fetch(`${BASE_URL}/api/attachments/${uploaded.body.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${user.token}` },
        });
        assert.equal(removed.status, 200);
        await assert.rejects(fs.access(file));
    });

    it('requires external storageKey and returns 404 when storageKey is missing', async () => {
        const missing = await prisma.attachment.create({
            data: {
                userId: user.id,
                filename: 'missing.png',
                mimeType: 'image/png',
                sizeBytes: png.length,
                storageKey: null,
            },
            select: { id: true },
        });
        const served = await fetch(`${BASE_URL}/api/attachments/${missing.id}/file`, {
            headers: { Authorization: `Bearer ${user.token}` },
        });
        assert.equal(served.status, 404);
        await prisma.attachment.delete({ where: { id: missing.id } });
    });
});

describe('RSEC-01: /api/ai body gating', () => {
    // Regression: the 16 MB JSON parser used to run before auth, so an unauthenticated caller could
    // force a 16 MB parse per request. Auth now runs first, which means an oversized anonymous body
    // is rejected as unauthenticated (401) rather than parsed and rejected as too large (413).
    it('rejects an oversized unauthenticated AI payload before parsing it', async () => {
        const content = 'x'.repeat(17 * 1024 * 1024);
        const response = await fetch(`${BASE_URL}/api/ai/agent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: [{ role: 'user', content }] }),
        });
        const text = await response.text();
        assert.equal(
            response.status,
            401,
            `expected 401 from the auth gate before the 16 MB parser, got ${response.status}: ${text.slice(0, 120)}`,
        );
    });

    it('keeps the 16 MB cap for authenticated callers', async () => {
        const content = 'x'.repeat(17 * 1024 * 1024);
        const response = await fetch(`${BASE_URL}/api/ai/agent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
            body: JSON.stringify({ messages: [{ role: 'user', content }] }),
        });
        const text = await response.text();
        assert.equal(response.status, 413, `expected 413 for an authenticated oversized body, got ${response.status}: ${text.slice(0, 120)}`);
    });
});
