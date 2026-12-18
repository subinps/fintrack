import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { logger } from './logger';

/**
 * Runtime settings owned by the admin panel.
 *
 * Values live in SystemSetting as JSON so each key owns its own shape. Nothing
 * here is a secret; secrets stay in env. Reads are cached for a few seconds and a
 * write through this module clears the cache immediately, so on a single
 * instance a change applies on the next request.
 */

export const SIGNUP_MODE_KEY = 'signup_mode';
export const MAINTENANCE_MODE_KEY = 'maintenance_mode';
export const APP_VERSIONS_KEY = 'app_versions';
export const RETENTION_KEY = 'retention';

export type SignupMode = 'open' | 'first-user' | 'closed';

export const SIGNUP_MODES: readonly SignupMode[] = ['open', 'first-user', 'closed'];

export interface PlatformVersion {
    min: string;
    latest: string;
    notes: string;
}

export interface AppVersions {
    web: PlatformVersion;
    android: PlatformVersion;
    ios: PlatformVersion;
}

export interface RetentionPolicy {
    /** Days of RequestMetricMinute rollups to keep */
    metricsDays: number;
    /** Days of AdminAuditLog rows to keep */
    auditDays: number;
}

export const RETENTION_LIMITS = {
    metricsDays: { min: 1, max: 365 },
    auditDays: { min: 365, max: 3650 },
} as const;

const emptyVersion = (): PlatformVersion => ({ min: '1.0.0', latest: '1.0.0', notes: '' });

export const DEFAULT_APP_VERSIONS: AppVersions = {
    web: emptyVersion(),
    android: emptyVersion(),
    ios: emptyVersion(),
};

export const DEFAULT_RETENTION: RetentionPolicy = { metricsDays: 30, auditDays: 365 };

const CACHE_TTL_MS = 10_000;

interface CacheEntry {
    value: unknown;
    at: number;
}

const cache = new Map<string, CacheEntry>();

async function readSetting<T>(key: string): Promise<T | null> {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as T | null;
    try {
        const row = await prisma.systemSetting.findUnique({ where: { key } });
        const value = row ? (row.value as T) : null;
        cache.set(key, { value, at: Date.now() });
        return value;
    } catch (error) {
        // A settings read must never take down the feature that consults it: fall
        // back to the caller's default (env value, strictest limit, off) and log.
        logger.warn({ err: error, key }, 'Could not read runtime setting; using default');
        return null;
    }
}

export async function setSetting(key: string, value: Prisma.InputJsonValue, updatedById?: string | null): Promise<void> {
    await prisma.systemSetting.upsert({
        where: { key },
        create: { key, value, updatedById: updatedById ?? null },
        update: { value, updatedById: updatedById ?? null },
    });
    // Keep the hot-path cache truthful: a maintenance toggle must bite at once.
    cache.set(key, { value, at: Date.now() });
}

/** Drop every cached settings value. Used by tests and after bulk changes. */
export function invalidateSettingsCache(): void {
    cache.clear();
}

export async function getSignupModeSetting(): Promise<SignupMode | null> {
    const value = await readSetting<unknown>(SIGNUP_MODE_KEY);
    if (typeof value === 'string' && (SIGNUP_MODES as readonly string[]).includes(value)) {
        return value as SignupMode;
    }
    return null;
}

export async function getMaintenanceMode(): Promise<boolean> {
    const value = await readSetting<unknown>(MAINTENANCE_MODE_KEY);
    return value === true;
}

export function getCachedMaintenanceMode(): boolean {
    const hit = cache.get(MAINTENANCE_MODE_KEY);
    return hit?.value === true;
}

export async function getAppVersions(): Promise<AppVersions> {
    const value = await readSetting<Partial<AppVersions>>(APP_VERSIONS_KEY);
    if (!value) return DEFAULT_APP_VERSIONS;
    return {
        web: { ...emptyVersion(), ...(value.web ?? {}) },
        android: { ...emptyVersion(), ...(value.android ?? {}) },
        ios: { ...emptyVersion(), ...(value.ios ?? {}) },
    };
}

export async function getRetention(): Promise<RetentionPolicy> {
    const value = await readSetting<Partial<RetentionPolicy>>(RETENTION_KEY);
    const merged = { ...DEFAULT_RETENTION, ...(value ?? {}) };
    // Floors apply even to values stored before the floor existed (M5, L14).
    return {
        metricsDays: Math.min(RETENTION_LIMITS.metricsDays.max, Math.max(RETENTION_LIMITS.metricsDays.min, merged.metricsDays)),
        auditDays: Math.min(RETENTION_LIMITS.auditDays.max, Math.max(RETENTION_LIMITS.auditDays.min, merged.auditDays)),
    };
}

/**
 * Warm the cache for the values the request path needs. Called once at boot and
 * again on a timer so a maintenance toggle made by another instance lands here.
 */
export async function warmSettingsCache(): Promise<void> {
    try {
        const rows = await prisma.systemSetting.findMany({
            where: { key: { in: [MAINTENANCE_MODE_KEY, SIGNUP_MODE_KEY, APP_VERSIONS_KEY, RETENTION_KEY] } },
            select: { key: true, value: true },
        });
        for (const row of rows) cache.set(row.key, { value: row.value, at: Date.now() });
        for (const key of [MAINTENANCE_MODE_KEY, SIGNUP_MODE_KEY, APP_VERSIONS_KEY, RETENTION_KEY]) {
            if (!rows.some((row) => row.key === key)) cache.set(key, { value: null, at: Date.now() });
        }
    } catch (error) {
        logger.warn({ err: error }, 'admin settings cache warm failed');
    }
}

/** Start the periodic cache warm so another instance's toggle reaches this one. */
export function startSettingsSync(intervalMs = 15_000): NodeJS.Timeout {
    void warmSettingsCache();
    const timer = setInterval(() => {
        void warmSettingsCache();
    }, intervalMs);
    timer.unref?.();
    return timer;
}
