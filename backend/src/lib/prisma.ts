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
function withPoolDefaults(url: string | undefined): string | undefined {
    if (!url) return url;
    try {
        const parsed = new URL(url);
        if (!parsed.searchParams.has('connection_limit')) {
            parsed.searchParams.set('connection_limit', process.env.PRISMA_CONNECTION_LIMIT || '10');
        }
        if (!parsed.searchParams.has('pool_timeout')) {
            parsed.searchParams.set('pool_timeout', process.env.PRISMA_POOL_TIMEOUT || '10');
        }
        return parsed.toString();
    } catch {
        return url;
    }
}

const databaseUrl = withPoolDefaults(process.env.DATABASE_URL);

export const prisma = global.prisma || new PrismaClient(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);

if (process.env.NODE_ENV !== 'production') {
    global.prisma = prisma;
}
