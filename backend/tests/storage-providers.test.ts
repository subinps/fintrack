import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
    backendFor,
    encryptCredentials,
    decryptCredentials,
    maskCredentials,
    providerFetch,
    safeLogUrl,
    validateTelegramCreds,
    validateGoogleDriveCreds,
    getGoogleDriveQuota,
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
        // L8: only the last two characters are ever revealed.
        assert.equal(masked.botToken, '••••ef');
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

    it('redacts Telegram bot tokens and query secrets in logged URLs', () => {
        const redacted = safeLogUrl('https://api.telegram.org/bot123456:SECRET_TOKEN/getMe?access_token=abc');
        assert.ok(!redacted.includes('123456:SECRET_TOKEN'));
        assert.ok(!redacted.includes('abc'));
        assert.ok(redacted.includes('/bot[REDACTED]/getMe'));
        assert.ok(redacted.includes('access_token=[REDACTED]'));

        const fileRedacted = safeLogUrl('https://api.telegram.org/file/bot123456:SECRET_TOKEN/docs/receipt.pdf');
        assert.ok(!fileRedacted.includes('123456:SECRET_TOKEN'));
        assert.equal(fileRedacted, 'https://api.telegram.org/file/bot[REDACTED]/docs/receipt.pdf');
    });

    it('upload returns a key with message id, download uses the Telegram /file/bot<token> URL, and delete uses message id', async () => {
        const calls: string[] = [];
        const stub = stubFetch((url) => {
            const target = String(url);
            calls.push(target);
            if (target.includes('/getFile')) {
                return jsonStub(true, 200, { ok: true, result: { file_path: 'docs/receipt.pdf' } });
            }
            if (target.includes('/file/bot')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({}),
                    text: async () => '',
                    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
                } as StubResponse & { arrayBuffer: () => Promise<ArrayBuffer> };
            }
            if (target.includes('/deleteMessage')) {
                return jsonStub(true, 200, { ok: true, result: true });
            }
            return jsonStub(true, 200, { ok: true, result: { message_id: 7, document: { file_id: 'FID1' } } });
        });
        try {
            const backend = backendFor('telegram', { botToken: '123456:tok_ABC', chatId: '42' });
            const { remoteKey } = await backend.upload('receipt.pdf', Buffer.from('x'), 'application/pdf');
            assert.equal(remoteKey, 'tg:42:7:FID1');
            const data = await backend.download(remoteKey);
            assert.deepEqual([...data], [1, 2, 3]);
            assert.ok(calls.some((c) => c === 'https://api.telegram.org/bot123456:tok_ABC/getFile?file_id=FID1'));
            assert.ok(calls.some((c) => c === 'https://api.telegram.org/file/bot123456:tok_ABC/docs/receipt.pdf'));
            await backend.remove(remoteKey);
            const deleteCall = calls.find((c) => c.includes('/deleteMessage'));
            assert.ok(deleteCall, 'deleteMessage was called');
            assert.ok(deleteCall!.includes('message_id=7'), 'deleteMessage receives the message id');
            assert.ok(deleteCall!.includes('chat_id=42'), 'deleteMessage receives the chat id');
            assert.ok(calls.some((c) => c === 'https://api.telegram.org/bot123456:tok_ABC/sendDocument'));
        } finally {
            stub.mock.restore();
        }
    });

    it('rejects path-traversal file paths returned by Telegram getFile', async () => {
        const stub = stubFetch(() => jsonStub(true, 200, { ok: true, result: { file_path: '../etc/passwd' } }));
        try {
            const backend = backendFor('telegram', { botToken: 'tok', chatId: '42' });
            await assert.rejects(() => backend.download('tg:42:7:FID1'), /locate/i);
        } finally {
            stub.mock.restore();
        }
    });
});

describe('google drive provider', () => {
    const creds = { clientId: 'cid', clientSecret: 'sec', refreshToken: 'rth' };

    it('exchanges the refresh token and reads the account label', async () => {
        const stub = stubFetch((url) => {
            if (url.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'at' });
            }
            assert.ok(String(url).includes('/drive/v3/about'));
            return jsonStub(true, 200, { user: { emailAddress: 'me@example.com' } });
        });
        try {
            const result = await validateGoogleDriveCreds(creds);
            assert.equal(result.ok, true);
            assert.equal(result.ok ? result.label : '', 'me@example.com');
        } finally {
            stub.mock.restore();
        }
    });

    it('reports a token refresh rejection as a reconnect error', async () => {
        const stub = stubFetch(() => jsonStub(false, 400, { error: 'invalid_grant' }));
        try {
            const result = await validateGoogleDriveCreds(creds);
            assert.equal(result.ok, false);
            assert.match(result.ok === false ? result.error : '', /reconnect/i);
        } finally {
            stub.mock.restore();
        }
    });

    it('reads Google Drive storageQuota usage and limit bytes', async () => {
        const stub = stubFetch((url) => {
            if (url.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'at' });
            }
            assert.ok(String(url).includes('/drive/v3/about?fields=storageQuota'));
            return jsonStub(true, 200, {
                storageQuota: {
                    usage: '4294967296',
                    limit: '16106127360',
                },
            });
        });
        try {
            const direct = await getGoogleDriveQuota(creds);
            assert.deepEqual(direct, { usedBytes: 4294967296, limitBytes: 16106127360 });
            const viaBackend = await backendFor('google_drive', creds).quota!();
            assert.deepEqual(viaBackend, { usedBytes: 4294967296, limitBytes: 16106127360 });
        } finally {
            stub.mock.restore();
        }
    });

    it('returns null limitBytes when Workspace Google Drive omits storageQuota.limit', async () => {
        const stub = stubFetch((url) => {
            if (url.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'at' });
            }
            return jsonStub(true, 200, {
                storageQuota: {
                    usage: '104857600',
                },
            });
        });
        try {
            const quota = await getGoogleDriveQuota(creds);
            assert.deepEqual(quota, { usedBytes: 104857600, limitBytes: null });
        } finally {
            stub.mock.restore();
        }
    });

    it('uploads files using RFC 2387 multipart/related (required by Drive v3)', async () => {
        let capturedContentType = '';
        let capturedAuth = '';
        let capturedBody: Buffer | null = null;
        const stub = stubFetch((url, init) => {
            if (url.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'drive-at' });
            }
            assert.ok(String(url).includes('/upload/drive/v3/files?uploadType=multipart&fields=id'));
            capturedContentType = init?.headers?.['Content-Type'] ?? '';
            capturedAuth = init?.headers?.Authorization ?? '';
            capturedBody = Buffer.isBuffer(init?.body) ? init.body : null;
            return jsonStub(true, 200, { id: 'file_123' });
        });
        try {
            const backend = backendFor('google_drive', { ...creds, folderId: 'folder_9' });
            const { remoteKey } = await backend.upload('receipt.pdf', Buffer.from('PDFDATA'), 'application/pdf');
            assert.equal(remoteKey, 'gdrive:file_123');
            assert.equal(capturedAuth, 'Bearer drive-at');
            assert.match(capturedContentType, /^multipart\/related; boundary=fynd_[a-f0-9]+$/);
            assert.ok(capturedBody, 'upload body should be a Buffer');
            const boundary = capturedContentType.split('boundary=')[1];
            const text = capturedBody!.toString('utf8');
            assert.ok(text.includes(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`));
            assert.ok(text.includes('"name":"receipt.pdf"'));
            assert.ok(text.includes('"parents":["folder_9"]'));
            assert.ok(text.includes(`--${boundary}\r\nContent-Type: application/pdf\r\n\r\nPDFDATA\r\n--${boundary}--\r\n`));
        } finally {
            stub.mock.restore();
        }
    });

    it('auto-creates "fynd.money Receipts" folder when folderId is absent and caches it', async () => {
        const calls: string[] = [];
        let uploadedMeta = '';
        const stub = stubFetch((url, init) => {
            const target = String(url);
            calls.push(`${init?.method ?? 'GET'} ${target}`);
            if (target.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'drive-at-2' });
            }
            if (target.includes('/drive/v3/files?q=')) {
                return jsonStub(true, 200, { files: [] });
            }
            if (target.endsWith('/drive/v3/files?fields=id') && init?.method === 'POST') {
                return jsonStub(true, 200, { id: 'auto_folder_1' });
            }
            if (target.includes('/upload/drive/v3/files?uploadType=multipart&fields=id')) {
                uploadedMeta = Buffer.isBuffer(init?.body) ? init.body.toString('utf8') : '';
                return jsonStub(true, 200, { id: 'file_auto_1' });
            }
            throw new Error(`unexpected ${target}`);
        });
        try {
            const backend = backendFor('google_drive', { ...creds, refreshToken: 'rth-auto-create' });
            const first = await backend.upload('one.png', Buffer.from('PNG1'), 'image/png');
            assert.equal(first.remoteKey, 'gdrive:file_auto_1');
            assert.ok(uploadedMeta.includes('"parents":["auto_folder_1"]'));
            assert.equal(calls.filter((c) => c.includes('/drive/v3/files?q=')).length, 1);
            assert.equal(calls.filter((c) => c.endsWith('/drive/v3/files?fields=id')).length, 1);

            // Second upload reuses the cached folder ID without searching or creating again.
            await backend.upload('two.png', Buffer.from('PNG2'), 'image/png');
            assert.equal(calls.filter((c) => c.includes('/drive/v3/files?q=')).length, 1);
            assert.equal(calls.filter((c) => c.endsWith('/drive/v3/files?fields=id')).length, 1);
        } finally {
            stub.mock.restore();
        }
    });

    it('reuses an existing "fynd.money Receipts" folder without creating a duplicate', async () => {
        const calls: string[] = [];
        let uploadedMeta = '';
        const stub = stubFetch((url, init) => {
            const target = String(url);
            calls.push(`${init?.method ?? 'GET'} ${target}`);
            if (target.startsWith('https://oauth2.googleapis.com/token')) {
                return jsonStub(true, 200, { access_token: 'drive-at-3' });
            }
            if (target.includes('/drive/v3/files?q=')) {
                return jsonStub(true, 200, { files: [{ id: 'existing_folder_7', name: 'fynd.money Receipts' }] });
            }
            if (target.includes('/upload/drive/v3/files?uploadType=multipart&fields=id')) {
                uploadedMeta = Buffer.isBuffer(init?.body) ? init.body.toString('utf8') : '';
                return jsonStub(true, 200, { id: 'file_existing_1' });
            }
            throw new Error(`unexpected ${target}`);
        });
        try {
            const backend = backendFor('google_drive', { ...creds, refreshToken: 'rth-existing' });
            const res = await backend.upload('bill.jpg', Buffer.from('JPG1'), 'image/jpeg');
            assert.equal(res.remoteKey, 'gdrive:file_existing_1');
            assert.ok(uploadedMeta.includes('"parents":["existing_folder_7"]'));
            assert.equal(calls.filter((c) => c.endsWith('/drive/v3/files?fields=id')).length, 0);
        } finally {
            stub.mock.restore();
        }
    });
});
