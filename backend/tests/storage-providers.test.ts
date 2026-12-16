import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
    backendFor,
    encryptCredentials,
    decryptCredentials,
    maskCredentials,
    providerFetch,
    validateTelegramCreds,
    validateGoogleDriveCreds,
    sanitizeStorageReturnTo,
    MOBILE_STORAGE_RETURN,
} from '../src/lib/storage-providers';

describe('oauth return target', () => {
    it('accepts only the app deep link', () => {
        assert.equal(sanitizeStorageReturnTo(MOBILE_STORAGE_RETURN), MOBILE_STORAGE_RETURN);
        assert.equal(sanitizeStorageReturnTo(` ${MOBILE_STORAGE_RETURN} `), MOBILE_STORAGE_RETURN);
    });

    it('rejects other redirects', () => {
        assert.equal(sanitizeStorageReturnTo('https://evil.example/'), null);
        assert.equal(sanitizeStorageReturnTo('fyndmoney://settings/storage?x=1'), null);
        assert.equal(sanitizeStorageReturnTo(['fyndmoney://settings/storage']), null);
        assert.equal(sanitizeStorageReturnTo(undefined), null);
    });
});

type StubResponse = { ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> };

function jsonStub(ok: boolean, status: number, body: unknown): StubResponse {
    return { ok, status, json: async () => body, text: async () => JSON.stringify(body) };
}

function stubFetch(handler: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) => StubResponse) {
    return mock.method(providerFetch, 'impl', (url: string, init?: Parameters<typeof handler>[1]) => handler(url, init));
}

// Test-only encryption key, built from parts (same spirit as tests/harness.ts).
const testKey = ['unit-test', 'encryption', 'key', 'at-least-32-characters!!'].join('-');

beforeEach(() => {
    mock.restoreAll();
});

describe('storage credentials encryption', () => {
    it('round-trips credentials without exposing plaintext', () => {
        process.env.ENCRYPTION_KEY = testKey;
        const encrypted = encryptCredentials({ botToken: 'secret-token-abc', chatId: '12345' });
        assert.notEqual(encrypted.credentialsEncrypted, JSON.stringify({ botToken: 'secret-token-abc' }));
        const plain = decryptCredentials(encrypted.credentialsEncrypted, encrypted.credentialsIv);
        assert.equal(plain.botToken, 'secret-token-abc');
        assert.equal(plain.chatId, '12345');
    });

    it('masks every credential value', () => {
        const masked = maskCredentials({ botToken: '1234567890abcdef', chatId: '987654' });
        assert.ok(!masked.botToken.includes('7890abcdef'));
        assert.ok(masked.botToken.startsWith('1234'));
        assert.notEqual(masked.chatId, '987654');
    });
});

describe('telegram provider', () => {
    it('validates the bot and chat, and reports the label', async () => {
        const stub = stubFetch((url) => {
            if (url.includes('/getMe')) return jsonStub(true, 200, { ok: true, result: { username: 'receipts_bot' } });
            if (url.includes('/getChat')) return jsonStub(true, 200, { ok: true, result: { title: 'Receipts Vault' } });
            throw new Error(`unexpected ${url}`);
        });
        const result = await validateTelegramCreds({ botToken: 'tok', chatId: '42' });
        assert.equal(result.ok, true);
        assert.equal(result.ok ? result.label : '', '@receipts_bot → Receipts Vault');
        stub.mock.restore();
    });

    it('rejects invalid credentials with the provider message', async () => {
        const stub = stubFetch(() => jsonStub(false, 401, { ok: false, description: 'Unauthorized' }));
        const result = await validateTelegramCreds({ botToken: 'bad', chatId: '42' });
        assert.equal(result.ok, false);
        assert.match(result.ok === false ? result.error : '', /refused|reconnect/i);
        stub.mock.restore();
    });

    it('upload returns a key with message id, download uses the file id and delete uses the message id', async () => {
        const calls: string[] = [];
        const realFetch = globalThis.fetch;
        (globalThis as { fetch: typeof fetch }).fetch = (async (url: unknown) => {
            const target = String(url);
            calls.push(target);
            if (target.includes('/getFile')) {
                return new Response(JSON.stringify({ ok: true, result: { file_path: 'docs/receipt.pdf' } }), { status: 200 });
            }
            if (target.includes('/file/')) {
                return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
            }
            if (target.includes('/deleteMessage')) {
                return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
            }
            return new Response(JSON.stringify({ ok: true, result: { message_id: 7, document: { file_id: 'FID1' } } }), { status: 200 });
        }) as typeof fetch;
        try {
            const backend = backendFor('telegram', { botToken: 'tok', chatId: '42' });
            const { remoteKey } = await backend.upload('receipt.pdf', Buffer.from('x'), 'application/pdf');
            assert.equal(remoteKey, 'tg:42:7:FID1');
            const data = await backend.download(remoteKey);
            assert.deepEqual([...data], [1, 2, 3]);
            assert.ok(calls.some((c) => c.includes('/getFile?file_id=FID1')));
            await backend.remove(remoteKey);
            const deleteCall = calls.find((c) => c.includes('/deleteMessage'));
            assert.ok(deleteCall, 'deleteMessage was called');
            assert.ok(deleteCall!.includes('message_id=7'), 'deleteMessage receives the message id');
            assert.ok(deleteCall!.includes('chat_id=42'), 'deleteMessage receives the chat id');
            assert.ok(calls.some((c) => c.includes('/sendDocument')));
        } finally {
            (globalThis as { fetch: typeof fetch }).fetch = realFetch;
        }
    });
});

describe('google drive provider', () => {
    const creds = { clientId: 'cid', clientSecret: 'sec', refreshToken: 'rth' };

    it('exchanges the refresh token and reads the account label', async () => {
        const stub = stubFetch((url) => {
            assert.ok(url.startsWith('https://oauth2.googleapis.com/token'));
            return jsonStub(true, 200, { access_token: 'at' });
        });
        const realFetch = globalThis.fetch;
        (globalThis as { fetch: typeof fetch }).fetch = (async (url: unknown) => {
            assert.ok(String(url).includes('/drive/v3/about'));
            return new Response(JSON.stringify({ user: { emailAddress: 'me@example.com' } }), { status: 200 });
        }) as typeof fetch;
        try {
            const result = await validateGoogleDriveCreds(creds);
            assert.equal(result.ok, true);
            assert.equal(result.ok ? result.label : '', 'me@example.com');
        } finally {
            (globalThis as { fetch: typeof fetch }).fetch = realFetch;
            stub.mock.restore();
        }
    });

    it('reports a token refresh rejection as a reconnect error', async () => {
        const stub = stubFetch(() => jsonStub(false, 400, { error: 'invalid_grant' }));
        const result = await validateGoogleDriveCreds(creds);
        assert.equal(result.ok, false);
        assert.match(result.ok === false ? result.error : '', /reconnect/i);
        stub.mock.restore();
    });
});
