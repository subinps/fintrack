import { prisma } from './prisma';
import { logger } from './logger';

/**
 * In-memory view of who is suspended and who is an admin.
 *
 * The request path must not pay a database round-trip per request just to answer
 * "is this token still good", so both sets are loaded once, refreshed on a timer
 * for multi-instance deployments, and updated synchronously whenever this
 * process changes an account. On a single instance a suspend or demotion is
 * therefore visible on the very next request.
 */

const suspended = new Set<string>();
const admins = new Set<string>();
let timer: NodeJS.Timeout | null = null;
let inflight: Promise<void> | null = null;

export async function refreshAuthCaches(): Promise<void> {
    if (inflight) return inflight;
    inflight = (async () => {
        try {
            const [suspendedRows, adminRows] = await Promise.all([
                prisma.user.findMany({ where: { status: 'SUSPENDED' }, select: { id: true } }),
                prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true } }),
            ]);
            suspended.clear();
            for (const row of suspendedRows) suspended.add(row.id);
            admins.clear();
            for (const row of adminRows) admins.add(row.id);
        } catch (error) {
            logger.warn({ err: error }, 'auth cache refresh failed');
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

export function startAuthCacheSync(intervalMs = 15_000): void {
    if (timer) return;
    void refreshAuthCaches();
    timer = setInterval(() => {
        void refreshAuthCaches();
    }, intervalMs);
    timer.unref?.();
}

export function stopAuthCacheSync(): void {
    if (timer) clearInterval(timer);
    timer = null;
}

export function isSuspendedCached(userId: string): boolean {
    return suspended.has(userId);
}

export function isAdminCached(userId: string): boolean {
    return admins.has(userId);
}

export function markSuspended(userId: string): void {
    suspended.add(userId);
}

export function markReactivated(userId: string): void {
    suspended.delete(userId);
}

export function markRole(userId: string, role: string): void {
    if (role === 'ADMIN') admins.add(userId);
    else admins.delete(userId);
}

export function authCacheSnapshot(): { suspended: number; admins: number } {
    return { suspended: suspended.size, admins: admins.size };
}
