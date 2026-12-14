import { after, before, describe, it } from 'node:test';
import fs from 'node:fs';
import { api, chartOfAccounts, createUser, PORT, prisma, startServer, stopServer, type TestUser } from './harness';

const OUT = '/vercel/sandbox/audit-out/poc-results.txt';

describe('reaudit POC', () => {
    let user: TestUser;
    const lines: string[] = [];

    before(async () => {
        await startServer();
        user = await createUser('poc');
        await chartOfAccounts(user);
    });

    after(async () => {
        fs.writeFileSync(OUT, lines.join('\n') + '\n');
        await stopServer();
    });

    it('unauthenticated oversized JSON reaches the body parser before auth', async () => {
        const body = JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(17 * 1024 * 1024) }] });
        const started = Date.now();
        const res = await fetch(`http://127.0.0.1:${PORT}/api/ai/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
        });
        const text = await res.text();
        lines.push(`[AI-BODY] unauth 17MB POST /api/ai/chat -> ${res.status} in ${Date.now() - started}ms body=${text.slice(0, 120)}`);
    });

    it('restore of a 20k-transaction backup', async () => {
        const importer = await createUser('poc-import');
        const accounts = [{ id: 1, name: 'Bank', type: 'ASSET' }, { id: 2, name: 'Food', type: 'EXPENSE' }];
        const transactions = Array.from({ length: 20_000 }, (_, i) => ({
            description: `imported ${i}`,
            date: '2025-01-01',
            splits: [{ accountId: 1, amount: -100 }, { accountId: 2, amount: 100 }],
        }));
        const payload = JSON.stringify({ accounts, transactions });
        const form = new FormData();
        form.append('file', new Blob([payload], { type: 'application/json' }), 'backup.json');
        const started = Date.now();
        const res = await fetch(`http://127.0.0.1:${PORT}/api/user/import`, {
            method: 'POST',
            headers: { authorization: `Bearer ${importer.token}` },
            body: form as unknown as BodyInit,
        });
        const text = await res.text();
        lines.push(`[IMPORT] 20000 tx -> ${res.status} in ${Date.now() - started}ms body=${text.slice(0, 200)}`);
        const stored = await prisma.transaction.count({ where: { userId: importer.id } });
        lines.push(`[IMPORT] stored rows after: ${stored}`);
    });

    it('ledger returns the whole history regardless of limit', async () => {
        const count = 10_000;
        await prisma.$executeRawUnsafe(
            `INSERT INTO "Transaction" ("userId", date, description, status, source, tags, "updatedAt")
             SELECT $1, timestamp '2024-01-01' + ((g % 700) * interval '1 day'), 'poc tx ' || g, 'COMPLETED', 'MANUAL', ARRAY[]::text[], now()
             FROM generate_series(1, $2) g`,
            user.id,
            count
        );
        await prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(
                `INSERT INTO "TransactionSplit" ("transactionId", "accountId", amount)
                 SELECT id, $2, 2500 FROM "Transaction" WHERE "userId" = $1`,
                user.id,
                user.accounts.bank
            );
            await tx.$executeRawUnsafe(
                `INSERT INTO "TransactionSplit" ("transactionId", "accountId", amount)
                 SELECT id, $2, -2500 FROM "Transaction" WHERE "userId" = $1`,
                user.id,
                user.accounts.food
            );
        }, { timeout: 120_000 });
        const started = Date.now();
        const res = await fetch(`http://127.0.0.1:${PORT}/api/accounts/${user.accounts.bank}/ledger?limit=50&page=1`, {
            headers: { authorization: `Bearer ${user.token}` },
        });
        const body = await res.text();
        lines.push(`[LEDGER] 10000 tx, limit=50 -> ${res.status} in ${Date.now() - started}ms bytes=${body.length}`);
    });
});
