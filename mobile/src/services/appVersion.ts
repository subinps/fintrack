/**
 * Update-prompt logic for `GET /api/app/versions` (audit docs item 5).
 *
 * The endpoint is public and returns per-platform `{ min, latest, notes }`.
 * This module is pure: it compares the running app's version against that
 * payload and decides whether to prompt. Fetching and rendering live in
 * `src/components/AppVersionPrompt.tsx`.
 */

export interface PlatformVersionInfo {
    min: string;
    latest: string;
    notes?: string;
}

export interface AppVersionsPayload {
    platforms?: Partial<Record<'web' | 'android' | 'ios', PlatformVersionInfo>>;
    fetchedAt?: string;
}

export type UpdateDecision =
    | { kind: 'none' }
    | { kind: 'soft'; latest: string; notes: string }
    | { kind: 'required'; latest: string; min: string; notes: string };

/** Numeric dotted-version compare: -1 when a < b, 0 when equal, 1 when a > b. */
export function compareVersions(a: string, b: string): number {
    const parts = (value: string) =>
        value
            .trim()
            .replace(/^v/i, '')
            .split('.')
            .map((part) => {
                const numeric = Number.parseInt(part, 10);
                return Number.isFinite(numeric) ? numeric : 0;
            });
    const left = parts(a);
    const right = parts(b);
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
        const diff = (left[index] ?? 0) - (right[index] ?? 0);
        if (diff !== 0) return diff < 0 ? -1 : 1;
    }
    return 0;
}

export function platformKey(os: string): 'web' | 'android' | 'ios' {
    if (os === 'ios') return 'ios';
    if (os === 'web') return 'web';
    return 'android';
}

/**
 * Decide what to show for `currentVersion` given the server payload.
 * Below `min` is a required update; below `latest` is a soft prompt the
 * user can dismiss for that version. Anything unparseable or missing
 * decides `none` — a version check must never break startup.
 */
export function evaluateUpdate(
    currentVersion: string | null | undefined,
    payload: AppVersionsPayload | null | undefined,
    os: string,
): UpdateDecision {
    if (!currentVersion || !payload?.platforms) return { kind: 'none' };
    const info = payload.platforms[platformKey(os)];
    if (!info?.latest || !info?.min) return { kind: 'none' };
    const notes = info.notes?.trim() ?? '';
    if (compareVersions(currentVersion, info.min) < 0) {
        return { kind: 'required', latest: info.latest, min: info.min, notes };
    }
    if (compareVersions(currentVersion, info.latest) < 0) {
        return { kind: 'soft', latest: info.latest, notes };
    }
    return { kind: 'none' };
}
