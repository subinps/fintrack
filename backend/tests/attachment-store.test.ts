import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
    attachmentStorageProvider,
    normalizeAttachmentFilename,
    readAttachmentFile,
    removeAttachmentFile,
    resolveAttachmentMimeType,
    storageKeyFor,
    writeAttachmentFile,
} from '../src/lib/attachment-store';
import { PRISMA_TRANSACTION_OPTIONS, withPoolDefaults } from '../src/lib/prisma';

const ENV_KEYS = [
    'UPLOAD_DIR',
    'R2_BUCKET',
    'R2_ACCOUNT_ID',
    'R2_ENDPOINT',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_KEY_PREFIX',
] as const;

const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
    for (const key of ENV_KEYS) {
        const val = savedEnv[key];
        if (val === undefined) delete process.env[key];
        else process.env[key] = val;
    }
});

describe('withPoolDefaults', () => {
    it('adds connection_limit=5, pool_timeout=10, and pgbouncer=true for port 6543', () => {
        const out = withPoolDefaults('postgresql://user:pass@aws-1.pooler.supabase.com:6543/postgres');
        assert.ok(out);
        const parsed = new URL(out);
        assert.equal(parsed.searchParams.get('connection_limit'), '5');
        assert.equal(parsed.searchParams.get('pool_timeout'), '10');
        assert.equal(parsed.searchParams.get('pgbouncer'), 'true');
    });

    it('preserves explicit pool parameters without overwriting them', () => {
        const out = withPoolDefaults('postgresql://user:pass@localhost:5432/fynd_money?connection_limit=3&pool_timeout=20');
        assert.ok(out);
        const parsed = new URL(out);
        assert.equal(parsed.searchParams.get('connection_limit'), '3');
        assert.equal(parsed.searchParams.get('pool_timeout'), '20');
        assert.equal(parsed.searchParams.get('pgbouncer'), null);
    });

    it('configures interactive transaction maxWait to match pool_timeout so bursts do not hit 2000ms P2028', () => {
        assert.ok(PRISMA_TRANSACTION_OPTIONS.maxWait >= 10_000);
        assert.ok(PRISMA_TRANSACTION_OPTIONS.timeout >= 15_000);
    });
});

describe('attachment-store', () => {
    it('defaults to disk storage and detects Cloudflare R2 when credentials are set', () => {
        delete process.env.R2_BUCKET;
        delete process.env.R2_ACCOUNT_ID;
        delete process.env.R2_ENDPOINT;
        delete process.env.R2_ACCESS_KEY_ID;
        delete process.env.R2_SECRET_ACCESS_KEY;
        assert.equal(attachmentStorageProvider(), 'disk');

        process.env.R2_BUCKET = 'fynd-receipts';
        process.env.R2_ACCOUNT_ID = 'acct123';
        process.env.R2_ACCESS_KEY_ID = 'key123';
        process.env.R2_SECRET_ACCESS_KEY = 'secret123';
        assert.equal(attachmentStorageProvider(), 'r2');
    });

    it('writes, reads, and deletes files on local disk fallback and rejects path traversal', async () => {
        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fynd-att-'));
        try {
            delete process.env.R2_BUCKET;
            process.env.UPLOAD_DIR = tmpDir;

            const key = storageKeyFor('user-1', 'att-1');
            const payload = Buffer.from('hello-receipt');
            await writeAttachmentFile(key, payload, 'image/webp');

            const loaded = await readAttachmentFile(key);
            assert.equal(loaded.toString('utf8'), 'hello-receipt');

            await removeAttachmentFile(key);
            await assert.rejects(() => readAttachmentFile(key), { code: 'ENOENT' });

            await assert.rejects(() => writeAttachmentFile('../escape', payload), /Invalid attachment path/);
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });

    it('sanitizes renamed filenames while preserving extension and normalizes pdf mime types', () => {
        assert.equal(normalizeAttachmentFilename('  Electricity Bill Dec ', 'scan_01.pdf'), 'Electricity Bill Dec.pdf');
        assert.equal(normalizeAttachmentFilename('invoice.pdf', 'scan_01.pdf'), 'invoice.pdf');
        assert.equal(normalizeAttachmentFilename('bad/path\\name', 'receipt.jpg'), 'bad path name.jpg');
        assert.throws(() => normalizeAttachmentFilename('   ', 'receipt.jpg'), /empty/);
        assert.equal(resolveAttachmentMimeType('application/x-pdf', 'doc.pdf'), 'application/pdf');
        assert.equal(resolveAttachmentMimeType('application/octet-stream', 'Bill.PDF'), 'application/pdf');
        assert.equal(resolveAttachmentMimeType('image/png', 'photo.png'), 'image/png');
    });
});
