import { prisma } from './prisma';
import { logger } from './logger';

/**
 * DB-backed login failure accounting (M3).
 *
 * Failures are keyed by (email, ip): an attacker spraying one victim's email
 * from their own address builds backoff for that pair only, so the legitimate
 * user signing in from elsewhere is not locked out. Backoff is progressive —
 * short delays first, growing with each further failure — rather than a hard
 * account lock. Storage is the LoginAttempt table, so counts survive restarts
 * and are shared across instances; the per-IP express limiter stays as the
 * outer bound.
 *
 * The same accounting backs admin step-up password attempts and MCP OAuth
 * consent password attempts (M9, L18), so guessing anywhere counts everywhere.
 */

export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
/** Failures allowed before backoff starts. */
export const LOGIN_FREE_FAILURES = 5;
/** Backoff per failure beyond the free allowance, capped. */
const BACKOFF_STEP_MS = 30 * 1000;
const BACKOFF_CAP_MS = 15 * 60 * 1000;

/** Pure backoff schedule, exported for tests. */
export function backoffMsForFailures(failures: number): number {
    if (failures < LOGIN_FREE_FAILURES) return 0;
    const over = failures - LOGIN_FREE_FAILURES + 1;
    return Math.min(BACKOFF_CAP_MS, BACKOFF_STEP_MS * 2 ** Math.min(over - 1, 10));
}

export interface LoginGate {
    allowed: boolean;
    retryAfterMs: number;
    failures: number;
}

// NOTE: LoginAttempt was added by migration 20261219000000_auth_hardening;
// casts keep this compiling against a pre-migration generated client.
interface LoginAttemptRow {
    id: string;
    failures: number;
    lockedUntil: Date | null;
    lastFailure: Date;
}
interface LoginAttemptDelegate {
    findUnique(args: unknown): Promise<LoginAttemptRow | null>;
    upsert(args: unknown): Promise<LoginAttemptRow>;
    deleteMany(args: unknown): Promise<{ count: number }>;
    update(args: unknown): Promise<LoginAttemptRow>;
}
const attempts = (): LoginAttemptDelegate =>
    (prisma as unknown as { loginAttempt: LoginAttemptDelegate }).loginAttempt;

const pairKey = (email: string, ip: string) => ({ email_ip: { email, ip } });

export async function checkLoginGate(email: string, ip: string, now = new Date()): Promise<LoginGate> {
    try {
        const row = await attempts().findUnique({ where: pairKey(email, ip) });
        if (!row) return { allowed: true, retryAfterMs: 0, failures: 0 };
        const windowExpired = now.getTime() - new Date(row.lastFailure).getTime() > LOGIN_FAILURE_WINDOW_MS;
        if (windowExpired) return { allowed: true, retryAfterMs: 0, failures: 0 };
        if (row.lockedUntil && new Date(row.lockedUntil).getTime() > now.getTime()) {
            return {
                allowed: false,
                retryAfterMs: new Date(row.lockedUntil).getTime() - now.getTime(),
                failures: row.failures,
            };
        }
        return { allowed: true, retryAfterMs: 0, failures: row.failures };
    } catch (error) {
        // Fail open on storage errors: the per-IP limiter still bounds abuse,
        // and a DB hiccup must not lock every user out.
        logger.warn({ err: error }, 'login gate check failed');
        return { allowed: true, retryAfterMs: 0, failures: 0 };
    }
}

export async function recordLoginFailureDb(email: string, ip: string, now = new Date()): Promise<LoginGate> {
    try {
        const existing = await attempts().findUnique({ where: pairKey(email, ip) });
        const windowExpired =
            !existing || now.getTime() - new Date(existing.lastFailure).getTime() > LOGIN_FAILURE_WINDOW_MS;
        const failures = windowExpired ? 1 : existing.failures + 1;
        const backoff = backoffMsForFailures(failures);
        const lockedUntil = backoff > 0 ? new Date(now.getTime() + backoff) : null;
        await attempts().upsert({
            where: pairKey(email, ip),
            create: { email, ip, failures, lockedUntil, lastFailure: now },
            update: { failures, lockedUntil, lastFailure: now },
        });
        return { allowed: backoff === 0, retryAfterMs: backoff, failures };
    } catch (error) {
        logger.warn({ err: error }, 'login failure record failed');
        return { allowed: true, retryAfterMs: 0, failures: 0 };
    }
}

/** A successful sign-in clears the pair's failure history. */
export async function clearLoginFailures(email: string, ip: string): Promise<void> {
    try {
        await attempts().deleteMany({ where: { email, ip } });
    } catch (error) {
        logger.warn({ err: error }, 'login failure clear failed');
    }
}

/** Housekeeping for the retention sweep. */
export async function pruneLoginAttempts(now = new Date()): Promise<number> {
    try {
        const cutoff = new Date(now.getTime() - LOGIN_FAILURE_WINDOW_MS);
        const result = await attempts().deleteMany({
            where: { lastFailure: { lt: cutoff }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        });
        return result.count;
    } catch (error) {
        logger.warn({ err: error }, 'login attempt prune failed');
        return 0;
    }
}
