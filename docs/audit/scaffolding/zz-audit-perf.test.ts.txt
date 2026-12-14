import { after, before, describe, it } from 'node:test';
import { api, chartOfAccounts, createUser, prisma, startServer, stopServer, type TestUser } from './harness';

const ENDPOINTS: Array<{ name: string; path: (i: BenchIds) => string }> = [
    { name: 'transactions list (50)', path: () => '/api/transactions?limit=50' },
    { name: 'transactions search', path: () => '/api/transactions?limit=50&search=perf' },
    { name: 'account ledger (50)', path: (i) => `/api/accounts/${i.bank}/ledger?limit=50` },
    { name: 'accounts list', path: () => '/api/accounts' },
    { name: 'analytics overview', path: () => '/api/analytics/overview?months=12' },
    { name: 'analytics income-expense', path: () => '/api/analytics/income-expense' },
    { name: 'analytics bank-cashflow', path: () => '/api/analytics/bank-cashflow?months=6' },
    { name: 'analytics liability-cycles', path: () => '/api/analytics/liability-cycles' },
    { name: 'report pnl (all time)', path: () => '/api/reports/pnl?from=2020-01-01&to=2026-12-31' },
    { name: 'report balance-sheet', path: () => '/api/reports/balance-sheet' },
    { name: 'report trial-balance', path: () => '/api/reports/trial-balance' },
    { name: 'networth history', path: () => '/api/networth' },
    { name: 'tax summary', path: () => '/api/tax/summary?year=2026' },
];

type BenchIds = { bank: number; food: number };

const SIZES = [1000, 10_000, 100_000];

async function seed(user: TestUser, ids: BenchIds, count: number): Promise<void> {
    await prisma.$executeRawUnsafe(
        `INSERT INTO "Transaction" ("userId", date, description, status, source, tags, "updatedAt")
         SELECT $1, timestamp '2020-01-01' + ((g % 2500) * interval '1 day'), 'perf tx ' || g, 'COMPLETED', 'MANUAL', ARRAY[]::text[], now()
         FROM generate_series(1, $2) g`,
        user.id,
        count
    );
    await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
            `INSERT INTO "TransactionSplit" ("transactionId", "accountId", amount)
             SELECT id, $2, 2500 FROM "Transaction" WHERE "userId" = $1`,
            user.id,
            ids.bank
        );
        await tx.$executeRawUnsafe(
            `INSERT INTO "TransactionSplit" ("transactionId", "accountId", amount)
             SELECT id, $2, -2500 FROM "Transaction" WHERE "userId" = $1`,
            user.id,
            ids.food
        );
    }, { timeout: 120_000 });
}

async function timeEndpoint(token: string, path: string, runs = 3): Promise<{ ms: number; status: number; bytes: number }> {
    const samples: number[] = [];
    let status = 0;
    let bytes = 0;
    for (let i = 0; i < runs; i += 1) {
        const started = process.hrtime.bigint();
        const result = await api(path, { token });
        const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
        samples.push(elapsed);
        status = result.status;
        bytes = JSON.stringify(result.body ?? '').length;
    }
    samples.sort((a, b) => a - b);
    return { ms: Math.round(samples[Math.floor(samples.length / 2)]), status, bytes };
}

describe('reaudit performance bench', () => {
    const rows: Array<{ size: number; endpoint: string; ms: number; status: number; bytes: number }> = [];

    before(async () => {
        await startServer();
    });

    after(async () => {
        console.log('\nSIZE\tENDPOINT\tMEDIAN_MS\tSTATUS\tBYTES');
        for (const row of rows) console.log(`${row.size}\t${row.endpoint}\t${row.ms}\t${row.status}\t${row.bytes}`);
        await stopServer();
    });

    it('measures endpoints across data sizes', async () => {
        for (const size of SIZES) {
            const user = await createUser(`perf-${size}`);
            await chartOfAccounts(user);
            const ids: BenchIds = { bank: user.accounts.bank, food: user.accounts.food };
            await seed(user, ids, size);
            for (const endpoint of ENDPOINTS) {
                const result = await timeEndpoint(user.token, endpoint.path(ids));
                rows.push({ size, endpoint: endpoint.name, ...result });
            }
        }
    });
});
