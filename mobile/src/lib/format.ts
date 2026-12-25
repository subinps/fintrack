import { formatPaise, minor, minorToDecimal, Paise } from './money';

/** Humanize raw account or category subType slugs (`credit-card` -> `Credit card`). */
export function humanizeSubType(subType?: string | null, fallback = ''): string {
  const clean = (subType ?? '').trim();
  if (!clean) return fallback;
  const spaced = clean.replace(/[-_]+/g, ' ').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Format a plan `YYYY-MM` key into a readable month and year (`December 2026`). */
export function formatMonthKey(monthKey: string, locale = 'en-IN'): string {
  const [yr, mo] = monthKey.split('-').map(Number);
  if (Number.isFinite(yr) && Number.isFinite(mo) && mo >= 1 && mo <= 12) {
    return new Date(yr, mo - 1, 1).toLocaleDateString(locale, {
      month: 'long',
      year: 'numeric',
    });
  }
  return monthKey;
}

/**
 * Legacy formatting helpers kept for older screens. All API amounts are minor units (paise), so a
 * value goes straight into the BigInt formatter - no parseFloat, no divide-by-100 drift.
 */
export function formatCurrency(value: number | string | bigint | null | undefined, symbol?: string): string {
  const currency = symbol === '$' ? 'USD' : symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : 'INR';
  return formatPaise(minor(value), { currency });
}

export function formatCurrencyCompact(value: number | string | bigint | null | undefined): string {
  return formatPaise(minor(value), { compact: true });
}

/** Minor units to a plain editable string (`"1234.56"`) for form inputs. */
export function amountToInput(value: number | string | bigint | null | undefined): string {
  return minorToDecimal(minor(value));
}

export function toPaiseBigInt(value: number | string | null | undefined): Paise {
  return minor(value);
}

type Ledgerish = {
  amountPaise?: string | number | null;
  amount?: string | number | null;
  type?: string;
  splits?: { amount: string | number; account?: { type?: string | null } | null }[];
};

/** Net movement of a transaction (or a list) in minor units; transfers net to zero. */
export function transactionTotal(input: Ledgerish | Ledgerish[]): bigint {
  const rows = Array.isArray(input) ? input : [input];
  return rows.reduce((total, row) => {
    if (row.splits?.length) {
      const expenses = row.splits
        .filter((split) => split.account?.type === 'EXPENSE')
        .reduce((sum, split) => sum + minor(split.amount), 0n);
      const income = row.splits
        .filter((split) => split.account?.type === 'INCOME')
        .reduce((sum, split) => sum - minor(split.amount), 0n);
      return total - expenses + income;
    }
    const value = minor(row.amountPaise ?? row.amount ?? 0);
    return total + (row.type === 'INCOME' ? value : row.type === 'EXPENSE' ? -value : value);
  }, 0n);
}

const FALLBACK_DATE = '-';

// Same reason as money.ts: one cached formatter per locale and option set.
const dateFormats = new Map<string, Intl.DateTimeFormat>();

function cachedDateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = dateFormats.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    if (dateFormats.size >= 32) dateFormats.clear();
    dateFormats.set(key, formatter);
  }
  return formatter;
}

export function formatDate(value: string | Date | null | undefined, locale = 'en-IN'): string {
  if (!value) return FALLBACK_DATE;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return cachedDateFormat(locale, { day: '2-digit', month: 'short' }).format(date);
  } catch {
    return `${date.getDate()}/${date.getMonth() + 1}`;
  }
}

export function formatDateLong(value: string | Date | null | undefined, locale = 'en-IN'): string {
  if (!value) return FALLBACK_DATE;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return cachedDateFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(date);
  } catch {
    return date.toDateString();
  }
}

export function formatMonth(value: string | Date | null | undefined, locale = 'en-IN'): string {
  if (!value) return FALLBACK_DATE;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  try {
    return cachedDateFormat(locale, { month: 'long', year: 'numeric' }).format(date);
  } catch {
    return `${date.getMonth() + 1}/${date.getFullYear()}`;
  }
}

export function relativeDay(value: string | Date, locale = 'en-IN'): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return FALLBACK_DATE;
  const today = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(date)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return formatDate(date, locale);
}

/** Kept for older screens: a short, human date label. */
export const formatDateLabel = (value: string | Date | null | undefined): string =>
  value ? relativeDay(value as string | Date) : FALLBACK_DATE;

/** ISO date for an API query param (`YYYY-MM-DD`). */
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000));
}
