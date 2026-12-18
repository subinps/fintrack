/**
 * Shared positive-integer id parsing for route boundaries (L3, L7).
 *
 * `parseInt('12abc')` silently yields 12 and `parseInt('abc')` yields NaN,
 * which used to fall through to Prisma and surface as a 500. Every id that
 * arrives from a client goes through here instead: strict digits, positive,
 * safe integer — anything else is a 400 at the boundary.
 */

const STRICT_ID = /^\d{1,15}$/;

export function parsePositiveIntId(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0 ? value : null;
    }
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!STRICT_ID.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Parses a bulk id list strictly, preserving per-item rejection (L7). */
export function parseBulkIds(values: unknown[]): { valid: number[]; invalid: unknown[] } {
    const valid: number[] = [];
    const invalid: unknown[] = [];
    const seen = new Set<number>();
    for (const value of values) {
        const parsed = parsePositiveIntId(value);
        if (parsed === null) {
            invalid.push(value);
            continue;
        }
        if (!seen.has(parsed)) {
            seen.add(parsed);
            valid.push(parsed);
        }
    }
    return { valid, invalid };
}
