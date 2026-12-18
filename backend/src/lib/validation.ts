import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

export const readLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 900,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED' },
});

export const writeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    // The suite posts hundreds of transactions from one address; the bucket is for
    // abuse, not for the test runner.
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many changes at once. Please slow down.', code: 'RATE_LIMITED' },
});

export const strictLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many requests for this action. Try again in a few minutes.', code: 'RATE_LIMITED' },
});

/** Uploads cost storage, so they get their own hourly bucket per account (BE-A12). */
export const uploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    keyGenerator: (req) => (req as { user?: { id?: string } }).user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
    message: { error: 'Too many uploads. Try again later.', code: 'RATE_LIMITED' },
});

/**
 * Counts bulk items, not requests (L7): a 100-item bulk call costs 100 units
 * of the caller's budget, so batching cannot amplify past the write limiter.
 */
const bulkBuckets = new Map<string, { count: number; resetAt: number }>();
export function bulkItemLimiter(maxItemsPerWindow = 300, windowMs = 15 * 60 * 1000) {
    return (req: Request, res: Response, next: NextFunction): void => {
        if (process.env.NODE_ENV === 'test') return next();
        const userId = (req as { user?: { id?: string } }).user?.id ?? ipKeyGenerator(req.ip ?? 'unknown');
        const items = Array.isArray((req.body as { ids?: unknown[] })?.ids) ? (req.body as { ids: unknown[] }).ids.length : 1;
        const now = Date.now();
        const bucket = bulkBuckets.get(userId);
        if (!bucket || bucket.resetAt <= now) {
            bulkBuckets.set(userId, { count: items, resetAt: now + windowMs });
            return next();
        }
        if (bucket.count + items > maxItemsPerWindow) {
            res.status(429).json({ error: 'Too many bulk items at once. Please slow down.', code: 'RATE_LIMITED' });
            return;
        }
        bucket.count += items;
        next();
    };
}

/**
 * Validates at the boundary and returns the app's structured error shape:
 * { error, code, details }. Handlers never see unknown fields.
 */
export function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): { ok: true; data: z.infer<T> } | { ok: false; error: { error: string; code: string; details?: unknown } } {
    const result = schema.safeParse(body ?? {});
    if (result.success) return { ok: true, data: result.data };
    const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
    }));
    return {
        ok: false,
        error: {
            error: details[0]?.message ? `${details[0].path ? `${details[0].path}: ` : ''}${details[0].message}` : 'Invalid request',
            code: 'VALIDATION_ERROR',
            details,
        },
    };
}

export function badRequest(res: Response, message: string, code = 'VALIDATION_ERROR', details?: unknown) {
    return res.status(400).json({ error: message, code, ...(details ? { details } : {}) });
}

/** Paise are integers everywhere; accept a string or number, reject anything fractional. */
const INT8_MAX = 9223372036854775807n;
export const paiseSchema = z
    .union([z.string(), z.number()])
    .refine((value) => /^-?\d{1,19}$/.test(String(value).trim()), { message: 'Amounts must be integer paise' })
    .refine((value) => { try { const v = BigInt(String(value).trim()); return v <= INT8_MAX && v >= -INT8_MAX; } catch { return false; } }, { message: 'Amount is too large' })
    .transform((value) => String(value).trim());

/** Non-negative paise (budget amounts/caps, L6). */
export const nonNegativePaiseSchema = paiseSchema.refine((v) => BigInt(v) >= 0n, { message: 'Amount cannot be negative' });

export const isoDateSchema = z
    .string()
    .refine((value) => !Number.isNaN(new Date(value).getTime()), { message: 'Expected an ISO date' });

/**
 * Tags are free text but stay short, lowercase-ish and deduplicated so the
 * filter list and saved views stay readable. Unknown shapes are dropped.
 */
export function sanitizeTags(input: unknown, max = 12): string[] {
    const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
    const seen = new Set<string>();
    for (const value of raw) {
        if (typeof value !== 'string') continue;
        const tag = value.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 24);
        if (!tag) continue;
        seen.add(tag);
        if (seen.size >= max) break;
    }
    return [...seen];
}
