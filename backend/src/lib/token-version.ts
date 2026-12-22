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
type CachedVersion = { version: number; fetchedAt: number };

const ENTRY_TTL_MS = 15_000;
const MAX_CACHED_USERS = 10_000;
const versions = new Map<string, CachedVersion>();
let timer: NodeJS.Timeout | null = null;

function setCachedVersion(userId: string, version: number, now = Date.now()): void {
    versions.delete(userId);
    if (versions.size >= MAX_CACHED_USERS) {
        for (const [key, entry] of versions) {
            if (now - entry.fetchedAt > ENTRY_TTL_MS) versions.delete(key);
        }
        while (versions.size >= MAX_CACHED_USERS) {
            const oldest = versions.keys().next().value;
            if (oldest === undefined) break;
            versions.delete(oldest);
        }
    }
    versions.set(userId, { version, fetchedAt: now });
}

export async function refreshTokenVersionCache(): Promise<void> {
    const now = Date.now();
    for (const [key, entry] of versions) {
        if (now - entry.fetchedAt > ENTRY_TTL_MS) versions.delete(key);
    }
}

export function startTokenVersionSync(intervalMs = 15_000): void {
    if (timer) return;
    timer = setInterval(() => {
        void refreshTokenVersionCache();
    }, intervalMs);
    timer.unref?.();
}

export function stopTokenVersionSync(): void {
    if (timer) clearInterval(timer);
    timer = null;
}

/** Cached version, or undefined when missing or expired. */
export function cachedTokenVersion(userId: string): number | undefined {
    const entry = versions.get(userId);
    if (!entry) return undefined;
    if (Date.now() - entry.fetchedAt > ENTRY_TTL_MS) {
        versions.delete(userId);
        return undefined;
    }
    return entry.version;
}

export function noteTokenVersion(userId: string, version: number): void {
    setCachedVersion(userId, version);
}

export async function currentTokenVersion(userId: string): Promise<number> {
    const user = (await prisma.user.findUnique({
        where: { id: userId },
        select: { tokenVersion: true } as never,
    })) as unknown as { tokenVersion: number } | null;
    const version = user?.tokenVersion ?? 0;
    setCachedVersion(userId, version);
    return version;
}

export class TokenVersionUnavailableError extends Error {
    constructor(cause?: unknown) {
        super('Unable to verify session token right now.');
        this.name = 'TokenVersionUnavailableError';
        if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
    }
}

/**
 * True when a presented access token's `tv` claim is stale. Tokens minted
 * before versioning shipped carry no claim; they are treated as version 0 so
 * they keep working until their 15-minute expiry, and die on the first bump.
 * Throws TokenVersionUnavailableError on DB outage so callers return 503
 * instead of falsely logging users out with 401 TOKEN_REVOKED.
 */
export async function isTokenVersionStale(userId: string, claim: unknown): Promise<boolean> {
    const presented = typeof claim === 'number' && Number.isInteger(claim) && claim >= 0 ? claim : 0;
    const cached = cachedTokenVersion(userId);
    if (cached !== undefined) return presented !== cached;
    // Cache miss or TTL expired: one point DB lookup, then cached.
    try {
        return presented !== (await currentTokenVersion(userId));
    } catch (error) {
        throw new TokenVersionUnavailableError(error);
    }
}

/** Increments the user's token version, invalidating every access token. */
export async function bumpTokenVersion(userId: string): Promise<number> {
    const updated = (await prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } } as never,
        select: { tokenVersion: true } as never,
    })) as unknown as { tokenVersion: number };
    setCachedVersion(userId, updated.tokenVersion);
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
    const cached = cachedTokenVersion(userId);
    if (cached !== undefined) setCachedVersion(userId, cached + 1);
    else void currentTokenVersion(userId).catch(() => undefined);
}
