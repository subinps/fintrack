import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { DEFAULT_USER_TIMEZONE, normalizeTimeZone, zonedMonthKey } from '../lib/dates';
import { formatPaise } from '../lib/money';
import { resolveAccount } from '../services/account-resolver';
import { liquidSubTypes } from '../lib/categories';
import { rangeForMonth, type DateRange } from '../services/reports';
import { startOfUtcDay } from '../services/recurring';

export const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export const jsonSafe = (_key: string, value: unknown) => {
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'string') return value.replace(CONTROL_CHARS, '');
    return value;
};

export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

export const json = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value, jsonSafe, 2) }] });

export const fail = (message: string, code = 'TOOL_ERROR'): ToolResult => json({ error: message, code });

// Money inputs reach the ledger as integer paise. A float rupee amount is parsed
// from its decimal text (never multiplied as a float) and bounded, so a huge or
// over-precise value is rejected instead of silently drifting.
export const MAX_RUPEES = 1_000_000_000;

export const moneyInput = z
    .union([
        z.number().finite(),
        z.string().trim().regex(/^[+-]?\d{1,10}(?:\.\d{1,2})?$/, 'Use a decimal amount such as 450.50'),
    ])
    .describe('Amount in rupees, e.g. 450.50 (at most two decimals)');

export const rupeesToPaise = (amount: number | string): bigint => {
    const text = typeof amount === 'number' ? String(amount) : amount.trim();
    const match = /^([+-]?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text);
    if (!match) throw new Error(`Amount "${text}" is not a valid rupee amount; use at most two decimals`);
    const [, sign, whole, fraction = ''] = match;
    const paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    const signed = sign === '-' ? -paise : paise;
    const limit = BigInt(MAX_RUPEES) * 100n;
    if (signed > limit || signed < -limit) throw new Error(`Amount must be at most ${MAX_RUPEES} rupees`);
    return signed;
};

/** Rupee decimal text for a paise amount, so tool output reads like the app. */
export const rupees = (paise: bigint | null | undefined): string => formatPaise(paise ?? 0n);

export const isoDay = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .describe('Calendar date YYYY-MM-DD');

export const monthInput = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM')
    .describe('Month YYYY-MM');

export const accountRef = z
    .union([z.number().int().positive(), z.string().trim().min(1)])
    .describe('Account name (matched loosely) or account id');

export const categoryRef = z
    .union([z.number().int().positive(), z.string().trim().min(1)])
    .describe('Category name or id');

export function parseDate(value: string | undefined): Date | null {
    if (!value) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : startOfUtcDay(date);
}

export async function getUserTimeZone(userId: string): Promise<string> {
    if (!userId || userId === 'catalog') return DEFAULT_USER_TIMEZONE;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    return normalizeTimeZone(user?.timezone);
}

export interface ResolvedRange {
    range: DateRange;
    /** Inclusive YYYY-MM-DD bounds actually used, echoed back to callers. */
    from: string;
    to: string;
    /** True when the caller gave no bounds and the current month was assumed. */
    defaulted: boolean;
}

const dayText = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Resolves report bounds without silently discarding a lone `from`/`to`:
 * one-sided bounds expand to that month, and the resolved bounds are echoed so
 * callers (and users) can see exactly what was queried.
 */
export function resolveRangeBounds(
    input: { month?: string; from?: string; to?: string },
    timeZone: string = DEFAULT_USER_TIMEZONE
): ResolvedRange {
    const wrap = (range: DateRange, defaulted: boolean): ResolvedRange => ({
        range,
        from: dayText(range.from),
        to: dayText(new Date(range.to.getTime() - 86_400_000)),
        defaulted,
    });
    if (input.month) return wrap(rangeForMonth(input.month), false);
    const from = parseDate(input.from);
    const to = parseDate(input.to);
    if (from && to) {
        if (to.getTime() < from.getTime()) throw new Error('`to` must be on or after `from`');
        return wrap({ from, to: new Date(to.getTime() + 86_400_000) }, false);
    }
    if (from) return wrap({ from, to: rangeForMonth(zonedMonthKey(from, timeZone)).to }, false);
    if (to) return wrap({ from: rangeForMonth(zonedMonthKey(to, timeZone)).from, to: new Date(to.getTime() + 86_400_000) }, false);
    return wrap(rangeForMonth(zonedMonthKey(new Date(), timeZone)), true);
}

export function resolveRange(input: { month?: string; from?: string; to?: string }, timeZone: string = DEFAULT_USER_TIMEZONE): DateRange {
    return resolveRangeBounds(input, timeZone).range;
}

export async function resolveOrThrow(
    userId: string,
    query: string,
    type?: string | string[],
    options: { write?: boolean; includeArchived?: boolean } = {}
) {
    const result = await resolveAccount(userId, query, { ...(type ? { type } : {}), ...options });
    if (result.kind === 'found') return result.account;
    if (result.kind === 'ambiguous') {
        throw new Error(
            `"${query}" matches several accounts: ${result.candidates.map((candidate) => candidate.name).join(', ')}. Use a more specific name.`
        );
    }
    const known = result.candidates.length
        ? options.write
            ? ` Closest accounts: ${result.candidates.slice(0, 6).map((candidate) => candidate.name).join(', ')}. Writes need the exact account name.`
            : ` Known accounts include ${result.candidates.slice(0, 6).map((candidate) => candidate.name).join(', ')}.`
        : '';
    throw new Error(`No account matches "${query}".${known}`);
}

/** Write-path resolution: exact/alias names only, never a fuzzy guess (L21). */
export async function resolveForWriteOrThrow(userId: string, query: string, type?: string | string[]) {
    return resolveOrThrow(userId, query, type, { write: true });
}

/** Accepts an account id or a name; either way the row is checked against the token's user. */
export async function accountFromRef(
    userId: string,
    ref: number | string,
    type?: string | string[],
    options: { write?: boolean } = {}
) {
    const id = typeof ref === 'number' ? ref : (await resolveOrThrow(userId, ref, type, options)).id;
    const account = await prisma.account.findFirst({
        where: { id, userId, ...(options.write ? { deletedAt: null } : {}) },
    });
    if (!account) throw new Error(`Account ${String(ref)} was not found`);
    if (type) {
        const allowed = Array.isArray(type) ? type : [type];
        if (!allowed.includes(account.type)) throw new Error(`${account.name} is a ${account.type} account, not ${allowed.join(' or ')}`);
    }
    return account;
}

export async function defaultCashAccount(userId: string) {
    const account = await prisma.account.findFirst({
        where: { userId, type: 'ASSET', subType: { in: liquidSubTypes() } },
        orderBy: { name: 'asc' },
    });
    if (!account) throw new Error('No bank or cash account exists yet. Create one in fynd.money first.');
    return account;
}

export const idempotencyKeyInput = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('Retry-safe key: repeating the same call with the same key returns the original result instead of posting twice');

export const confirmLargeAmountInput = z
    .boolean()
    .optional()
    .describe('Set true to confirm an amount of Rs 10 lakh or more after a LARGE_AMOUNT_CONFIRMATION_REQUIRED error');

export const confirmOverdraftInput = z
    .boolean()
    .optional()
    .describe('Set true to confirm posting even though a cash/wallet account goes negative (OVERDRAFT_CONFIRMATION_REQUIRED)');

export type ToolHandler = (args: any) => Promise<unknown>;
export type Register = (name: string, description: string, inputSchema: Record<string, z.ZodType>, handler: ToolHandler) => void;

/** What a tool module needs from the server: the user, and the audited registrars. */
export interface ToolContext {
    userId: string;
    read: Register;
    write: Register;
}
