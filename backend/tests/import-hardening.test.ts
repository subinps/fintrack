import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import { readFile } from '../src/services/statements';
import { api, BASE_URL, createUser, chartOfAccounts, startServer, stopServer, type TestUser } from './harness';

/** Builds a valid single-entry ZIP buffer with optional deflated bomb payload. */
function buildSyntheticZip(entryName: string, uncompressed: Buffer): Buffer {
    const compressed = zlib.deflateRawSync(uncompressed);
    const nameBuf = Buffer.from(entryName, 'utf8');

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header sig
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(8, 8); // method 8 = deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(0, 14); // crc placeholder
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const centralOffset = local.length + compressed.length;
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0); // central dir header sig
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(0, 42); // offset of local header
    nameBuf.copy(central, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length, 12);
    eocd.writeUInt32LE(centralOffset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([local, compressed, central, eocd]);
}

describe('SEC-10 user JSON import & statement zip-bomb hardening', () => {
    let user: TestUser;

    before(async () => {
        await startServer();
        user = await createUser('import-sec10');
        await chartOfAccounts(user);
    });

    after(async () => {
        await stopServer();
    });

    it('rejects non-JSON MIME/extension and malformed/unbalanced /api/user/import payloads', async () => {
        // 1. Non-JSON file upload
        const pngForm = new FormData();
        pngForm.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }), 'evil.png');
        const pngRes = await fetch(`${BASE_URL}/api/user/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: pngForm,
        });
        assert.equal(pngRes.status, 400);

        // 2. Unbalanced double-entry splits
        const unbalanced = JSON.stringify({
            accounts: [
                { id: 1, name: 'Cash Import', type: 'ASSET' },
                { id: 2, name: 'Food Import', type: 'EXPENSE' },
            ],
            transactions: [
                {
                    description: 'Unbalanced fraud',
                    date: '2026-12-01T00:00:00.000Z',
                    status: 'COMPLETED',
                    splits: [
                        { accountId: 1, amount: '5000' },
                        { accountId: 2, amount: '100' },
                    ],
                },
            ],
        });
        const unbForm = new FormData();
        unbForm.append('file', new Blob([unbalanced], { type: 'application/json' }), 'backup.json');
        const unbRes = await fetch(`${BASE_URL}/api/user/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: unbForm,
        });
        assert.equal(unbRes.status, 400);

        // 3. Invalid account type
        const badType = JSON.stringify({
            accounts: [{ id: 1, name: 'Bad', type: 'SUPERADMIN' }],
            transactions: [],
        });
        const badForm = new FormData();
        badForm.append('file', new Blob([badType], { type: 'application/json' }), 'backup.json');
        const badRes = await fetch(`${BASE_URL}/api/user/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: badForm,
        });
        assert.equal(badRes.status, 400);

        // 4. Legitimate export/import roundtrip still succeeds
        const valid = JSON.stringify({
            accounts: [
                { id: 10, name: 'Imported Cash', type: 'ASSET' },
                { id: 20, name: 'Imported Coffee', type: 'EXPENSE' },
            ],
            transactions: [
                {
                    description: 'Morning coffee',
                    date: '2026-12-01T00:00:00.000Z',
                    status: 'COMPLETED',
                    splits: [
                        { accountId: 10, amount: '-15000' },
                        { accountId: 20, amount: '15000' },
                    ],
                },
            ],
        });
        const okForm = new FormData();
        okForm.append('file', new Blob([valid], { type: 'application/json' }), 'backup.json');
        const okRes = await fetch(`${BASE_URL}/api/user/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${user.token}` },
            body: okForm,
        });
        assert.equal(okRes.status, 200, await okRes.text());
    });

    it('rejects oversized XLSX zip bombs and >10k CSV rows while reading normal XLSX cleanly', async () => {
        // 25 MB uncompressed buffer compresses to ~25 KB
        const bombZip = buildSyntheticZip('xl/worksheets/sheet1.xml', Buffer.alloc(25 * 1024 * 1024, 0x41));
        await assert.rejects(
            () => readFile({ buffer: bombZip, originalname: 'bomb.xlsx' }),
            /limit|size|bomb|large|entries/i,
        );

        const hugeCsv = ['Date,Description,Amount', ...Array.from({ length: 10_005 }, (_, i) => `2026-12-01,Row ${i},-10`)].join('\n');
        await assert.rejects(
            () => readFile({ buffer: Buffer.from(hugeCsv, 'utf8'), originalname: 'huge.csv' }),
            /row|limit|10,000|10000/i,
        );

        // Legitimate small XLSX succeeds
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Statement');
        ws.addRow(['Date', 'Description', 'Amount']);
        ws.addRow(['2026-12-01', 'Cafe', '-240.00']);
        const validXlsx = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
        const parsed = await readFile({ buffer: validXlsx, originalname: 'stmt.xlsx' });
        assert.equal(parsed.source, 'XLSX');
        assert.equal(parsed.rows.length, 1);

        // API export endpoint remains callable
        const exp = await api('/api/user/export', { token: user.token });
        assert.equal(exp.status, 200);
    });
});

describe('RPERF-02 backup restore scale', () => {
    before(async () => {
        await startServer();
    });

    after(async () => {
        await stopServer();
    });

    // Regression: the import used a per-row create inside a single interactive transaction, which
    // crossed Prisma's 5 s timeout at ~20k rows — the request answered 500 and stored nothing.
    it('restores a 20 000-transaction backup instead of timing out', async () => {
        const bulkUser = await createUser('import-scale');
        const transactions = Array.from({ length: 20_000 }, (_, index) => ({
            description: `Bulk transaction ${index}`,
            date: '2026-12-01T00:00:00.000Z',
            status: 'COMPLETED',
            splits: [
                { accountId: 10, amount: '-100' },
                { accountId: 20, amount: '100' },
            ],
        }));
        const backup = JSON.stringify({
            accounts: [
                { id: 10, name: 'Bulk Cash', type: 'ASSET' },
                { id: 20, name: 'Bulk Coffee', type: 'EXPENSE' },
            ],
            transactions,
        });

        const form = new FormData();
        form.append('file', new Blob([backup], { type: 'application/json' }), 'backup.json');
        const response = await fetch(`${BASE_URL}/api/user/import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${bulkUser.token}` },
            body: form,
        });
        assert.equal(response.status, 200, await response.text());

        const exported = await api<{ transactions: unknown[] }>('/api/user/export', { token: bulkUser.token });
        assert.equal(exported.status, 200);
        assert.equal(exported.body.transactions.length, transactions.length);
    });
});
