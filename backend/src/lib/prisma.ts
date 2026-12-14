import { PrismaClient } from '@prisma/client';

// Singleton pattern to avoid connection pool exhaustion
declare global {
    var prisma: PrismaClient | undefined;
}

/**
 * A bare DATABASE_URL leaves the pool size to Prisma's default, which is sized for a
 * single process. In cluster/multi-instance setups that saturates Postgres' 100
 * connections. Defaults are appended only when the URL does not set them already, so
 * DATABASE_URL keeps working exactly as before when it carries its own pool options.
 */
export function withPoolDefaults(url: string | undefined): string | undefined {
    if (!url) return url;
    try {
        const parsed = new URL(url);
        // Default to 5 connections so API + pg-boss share safely under managed pool caps
        // (e.g. Supabase session pooler's 15-client limit).
        if (!parsed.searchParams.has('connection_limit')) {
            parsed.searchParams.set('connection_limit', process.env.PRISMA_CONNECTION_LIMIT || '5');
        }
        if (!parsed.searchParams.has('pool_timeout')) {
            parsed.searchParams.set('pool_timeout', process.env.PRISMA_POOL_TIMEOUT || '10');
        }
        // Supabase / PgBouncer transaction pooler runs on port 6543 and requires pgbouncer=true
        // so Prisma disables prepared statements that are invalid across pooled transactions.
        if (parsed.port === '6543' && !parsed.searchParams.has('pgbouncer')) {
            parsed.searchParams.set('pgbouncer', 'true');
        }
        return parsed.toString();
    } catch {
        return url;
    }
}

const databaseUrl = withPoolDefaults(process.env.DATABASE_URL);

// Match `pool_timeout=10` (default) instead of Prisma's 2000ms `maxWait` so brief
// request bursts wait cleanly for a pooled connection rather than failing with P2028.
export const PRISMA_TRANSACTION_OPTIONS = {
    maxWait: 10_000,
    timeout: 15_000,
} as const;

export const prisma =
    global.prisma ||
    new PrismaClient({
        ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
        transactionOptions: PRISMA_TRANSACTION_OPTIONS,
    });

if (process.env.NODE_ENV !== 'production') {
    global.prisma = prisma;
}
