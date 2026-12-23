import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { ensureDbInvariants } from '../src/lib/db-invariants';

/**
 * Integration harness: a real Express process against a real PostgreSQL test database.
 * Nothing here mocks the API, the ORM or the ledger.
 */
const TEST_DATABASE_URL =
    process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/fynd_test?schema=public';

/**
 * Every test file starts its own server on top of the dev API, so keep each
 * pool small: with the default pool the suite runs Postgres out of connections
 * and suites fail with "too many clients" instead of real errors.
 */
const POOLED_DATABASE_URL = `${TEST_DATABASE_URL}${TEST_DATABASE_URL.includes('?') ? '&' : '?'}connection_limit=2&pool_timeout=20`;

/** The kernel hands back a port nothing is listening on, so a leftover server can never be mistaken for ours. */
async function freePort(): Promise<number> {
    const probe = createServer();
    await new Promise<void>((resolve, reject) => {
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => resolve());
    });
    const address = probe.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    if (!port) throw new Error('Could not reserve a free port for the test server');
    return port;
}

export let PORT = Number(process.env.TEST_PORT ?? 4100 + Math.floor(Math.random() * 800));
export let BASE_URL = `http://127.0.0.1:${PORT}`;

process.env.DATABASE_URL = POOLED_DATABASE_URL;

export const prisma = new PrismaClient({ datasources: { db: { url: POOLED_DATABASE_URL } } });

let server: ChildProcess | null = null;

/** Fresh random signing key per test run; never a real secret and never committed. */
const ephemeralJwtSecret = randomBytes(32).toString('hex');

export const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: POOLED_DATABASE_URL,
    PORT: String(PORT),
    NODE_ENV: 'test',
    RUN_WORKER_INLINE: 'false',
    JWT_SECRET: process.env.TEST_JWT_SECRET ?? ephemeralJwtSecret,
    ENCRYPTION_KEY: process.env.TEST_ENCRYPTION_KEY ?? randomBytes(32).toString('hex'),
    ALLOW_SIGNUP: process.env.ALLOW_SIGNUP ?? 'open',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '2525',
    SMTP_USER: 'test@localhost',
    SMTP_PASS: 'test',
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startServer(): Promise<void> {
    if (server) return;

    if (!process.env.TEST_PORT) {
        PORT = await freePort();
        BASE_URL = `http://127.0.0.1:${PORT}`;
        env.PORT = String(PORT);
    }

    const backendRoot = path.resolve(__dirname, '..');
    const prismaCli = path.join(backendRoot, 'node_modules/prisma/build/index.js');

    execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
        cwd: backendRoot,
        env,
        stdio: 'pipe',
    });
    await ensureDbInvariants(prisma);

    // Spawn Node directly (no npx shim) so Windows/POSIX alike cleanly terminate the child.
    server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
        cwd: backendRoot,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
    });
    const child = server;
    const logs: string[] = [];
    child.stdout?.on('data', (chunk) => logs.push(String(chunk)));
    child.stderr?.on('data', (chunk) => logs.push(String(chunk)));
    child.on('exit', (code, signal) => {
        if (server && (code !== null && code !== 0 || signal)) {
            console.error(`[test-server exited] code=${code} signal=${signal}\n${logs.slice(-40).join('')}`);
        }
    });

    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null || child.signalCode !== null) {
            throw new Error(`Test server exited before answering on ${BASE_URL}. Last logs: ${logs.slice(-30).join('')}`);
        }
        try {
            const response = await fetch(`${BASE_URL}/health`);
            if (response.ok || response.status === 503) return;
        } catch {
            // not up yet
        }
        await wait(250);
    }
    throw new Error(`Test server did not start on ${BASE_URL}. Last logs: ${logs.slice(-30).join('')}`);
}

export async function stopServer(): Promise<void> {
    if (server) {
        const child = server;
        server = null;
        child.removeAllListeners('exit');
        child.stdout?.removeAllListeners('data');
        child.stderr?.removeAllListeners('data');
        child.stdout?.destroy();
        child.stderr?.destroy();
        const killGroup = (signal: NodeJS.Signals) => {
            try {
                if (child.pid) process.kill(-child.pid, signal);
                else child.kill(signal);
            } catch {
                child.kill(signal);
            }
        };
        killGroup('SIGTERM');
        await wait(500);
        if (child.exitCode === null) killGroup('SIGKILL');
        child.unref();
    }
    await prisma.$disconnect();
}

export type ApiResult<T = any> = { status: number; body: T };

let counter = 0;

export async function api<T = any>(
    route: string,
    options: { method?: string; body?: unknown; token?: string; headers?: Record<string, string>; raw?: boolean } = {}
): Promise<ApiResult<T>> {
    const doFetch = async (body: unknown): Promise<ApiResult<T>> => {
        const response = await fetch(`${BASE_URL}${route}`, {
            method: options.method ?? 'GET',
            headers: {
                'Content-Type': 'application/json',
                ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
                ...(options.headers ?? {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        let parsed: unknown = null;
        const text = await response.text();
        try {
            parsed = text ? JSON.parse(text) : null;
        } catch {
            parsed = text;
        }
        return { status: response.status, body: parsed as T };
    };
    const result = await doFetch(options.body);
    // P2-6: posting from a zero-balance fixture account now needs an explicit
    // overdraft confirmation. Fixtures represent confirmed postings, so retry
    // once with the confirmation; tests that assert the 409 itself pass raw.
    const code = (result.body as { code?: string } | null)?.code;
    if (
        !options.raw &&
        result.status === 409 &&
        code === 'OVERDRAFT_CONFIRMATION_REQUIRED' &&
        options.body !== null &&
        typeof options.body === 'object' &&
        !Array.isArray(options.body) &&
        (options.body as Record<string, unknown>).confirmOverdraft === undefined
    ) {
        return doFetch({ ...(options.body as Record<string, unknown>), confirmOverdraft: true });
    }
    return result;
}

export interface TestUser {
    id: string;
    email: string;
    password: string;
    token: string;
    accounts: { bank: number; cash: number; salary: number; food: number; rent: number; transport: number };
}

/** Registers, verifies and signs in a user, then creates the chart of accounts the tests need. */
export async function createUser(label = 'main'): Promise<TestUser> {
    counter += 1;
    const email = `${label}-${counter}-${Date.now()}@example.com`;
    const password = 'Sup3rSecret!';

    const registration = await api('/api/auth/register', { method: 'POST', body: { name: label, email, password } });
    if (registration.status !== 201) throw new Error(`register failed: ${JSON.stringify(registration.body)}`);

    await prisma.user.update({ where: { email }, data: { isVerified: true } });
    const login = await api<{ accessToken: string; user: { id: string } }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
    });
    if (login.status !== 200) throw new Error(`login failed: ${JSON.stringify(login.body)}`);

    return {
        id: login.body.user.id,
        email,
        token: login.body.accessToken,
        password,
        accounts: { bank: 0, cash: 0, salary: 0, food: 0, rent: 0, transport: 0 },
    };
}

export async function createAccount(user: TestUser, name: string, type: string, subType?: string): Promise<number> {
    const created = await prisma.account.create({
        data: { userId: user.id, name, type, subType: subType ?? null },
        select: { id: true },
    });
    return created.id;
}

export async function chartOfAccounts(user: TestUser): Promise<void> {
    user.accounts.bank = await createAccount(user, 'HDFC Bank', 'ASSET', 'Bank');
    user.accounts.cash = await createAccount(user, 'Cash', 'ASSET', 'Cash');
    user.accounts.salary = await createAccount(user, 'Salary', 'INCOME', 'Salary');
    user.accounts.food = await createAccount(user, 'Food', 'EXPENSE', 'Food');
    user.accounts.rent = await createAccount(user, 'Rent', 'EXPENSE', 'Rent');
    user.accounts.transport = await createAccount(user, 'Transport', 'EXPENSE', 'Transport');
}

/** Posts a transaction straight through the API (the same path the UI uses). */
export async function postTransactionViaApi(
    user: TestUser,
    input: { description: string; date: string; lines: { accountId: number; amount: string }[]; status?: string; tags?: string[] }
): Promise<ApiResult<{ id: number }>> {
    const result = await api<{ id: number }>('/api/transactions', {
        method: 'POST',
        token: user.token,
        body: {
            description: input.description,
            date: input.date,
            status: input.status ?? 'COMPLETED',
            tags: input.tags,
            splits: input.lines,
        },
    });
    // Seed helper: a silent non-200 here once masked a whole cluster of
    // fixture failures behind downstream assertions. Fail at the source.
    if (result.status !== 200) {
        throw new Error(`postTransactionViaApi failed (${result.status}): ${JSON.stringify(result.body)}`);
    }
    return result;
}

export async function accountBalance(user: TestUser, accountId: number): Promise<bigint> {
    const aggregate = await prisma.transactionSplit.aggregate({
        where: { accountId, transaction: { userId: user.id, status: 'COMPLETED' } },
        _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0n;
}
