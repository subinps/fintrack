import { prisma } from './prisma';
import { logger } from './logger';

/**
 * Access-token versioning (M2) and whole-account credential revocation (H4).
 *
 * Access tokens are stateless 15-minute JWTs; the `tv` claim binds each one to
 * the user's tokenVersion at issuance. Bumping the version (password change or
 * reset, suspension, admin session revocation, refresh-token reuse) kills every
 * outstanding access token on its next request instead of at expiry.
 *
 * The version is cached in-process like the suspension set (see
 * lib/admin-access): refreshed on a timer for multi-instance deployments and
 * updated synchronously whenever this process bumps it.
 */

// NOTE: `tokenVersion` was added by migration 20261219000000_auth_hardening.
// The casts below keep this compiling against a Prisma client generated before
// that migration; they become unnecessary after `prisma generate`.
type UserWithVersion = { id: string; tokenVersion: number };

const versions = new Map<string, number>();
let timer: NodeJS.Timeout | null = null;
let inflight: Promise<void> | null = null;

export async function refreshTokenVersionCache(): Promise<void> {
    if (inflight) return inflight;
    inflight = (async () => {
        try {
            const rows = (await prisma.user.findMany({
                select: { id: true, tokenVersion: true } as never,
            })) as unknown as UserWithVersion[];
            versions.clear();
            for (const row of rows) versions.set(row.id, row.tokenVersion ?? 0);
        } catch (error) {
            logger.warn({ err: error }, 'token version cache refresh failed');
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

export function startTokenVersionSync(intervalMs = 15_000): void {
    if (timer) return;
    void refreshTokenVersionCache();
    timer = setInterval(() => {
        void refreshTokenVersionCache();
    }, intervalMs);
    timer.unref?.();
}

export function stopTokenVersionSync(): void {
    if (timer) clearInterval(timer);
    timer = null;
}

/** Cached version, or undefined when this process has never seen the user. */
export function cachedTokenVersion(userId: string): number | undefined {
    return versions.get(userId);
}

export function noteTokenVersion(userId: string, version: number): void {
    versions.set(userId, version);
}

export async function currentTokenVersion(userId: string): Promise<number> {
    const user = (await prisma.user.findUnique({
        where: { id: userId },
        select: { tokenVersion: true } as never,
    })) as unknown as { tokenVersion: number } | null;
    const version = user?.tokenVersion ?? 0;
    versions.set(userId, version);
    return version;
}

/**
 * True when a presented access token's `tv` claim is stale. Tokens minted
 * before versioning shipped carry no claim; they are treated as version 0 so
 * they keep working until their 15-minute expiry, and die on the first bump.
 */
export async function isTokenVersionStale(userId: string, claim: unknown): Promise<boolean> {
    const presented = typeof claim === 'number' && Number.isInteger(claim) && claim >= 0 ? claim : 0;
    const cached = versions.get(userId);
    if (cached !== undefined) return presented !== cached;
    // Cache miss (fresh process, cache not yet warm): one DB read, then cached.
    try {
        return presented !== (await currentTokenVersion(userId));
    } catch {
        return false;
    }
}

/** Increments the user's token version, invalidating every access token. */
export async function bumpTokenVersion(userId: string): Promise<number> {
    const updated = (await prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } } as never,
        select: { tokenVersion: true } as never,
    })) as unknown as { tokenVersion: number };
    versions.set(userId, updated.tokenVersion);
    return updated.tokenVersion;
}

export interface RevokeOptions {
    /** Keep this session row (e.g. the session performing a password change). */
    keepSessionTokenHash?: string | null;
    /** Revoke personal access tokens too (default true). */
    pats?: boolean;
    /** Revoke MCP OAuth refresh tokens too (default true). */
    oauthRefresh?: boolean;
}

/**
 * The one revocation path (H4): sessions, personal access tokens, MCP OAuth
 * refresh tokens and the access-token version, together. Password reset,
 * password change, suspension, admin session revocation and refresh-token
 * reuse detection all funnel through here so no credential store is forgotten.
 */
export async function revokeAllCredentials(userId: string, options: RevokeOptions = {}): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
        await tx.session.deleteMany({
            where: {
                userId,
                ...(options.keepSessionTokenHash ? { token: { not: options.keepSessionTokenHash } } : {}),
            },
        });
        if (options.pats !== false) {
            await tx.personalAccessToken.updateMany({
                where: { userId, revokedAt: null },
                data: { revokedAt: now },
            });
        }
        if (options.oauthRefresh !== false) {
            await tx.mcpOAuthRefreshToken.updateMany({
                where: { userId, revokedAt: null },
                data: { revokedAt: now },
            });
        }
        await tx.user.update({
            where: { id: userId },
            data: { tokenVersion: { increment: 1 } } as never,
        });
    });
    const cached = versions.get(userId);
    if (cached !== undefined) versions.set(userId, cached + 1);
    else void currentTokenVersion(userId).catch(() => undefined);
}
