/**
 * Shared money parsing and formatting (H18, M53, L24).
 *
 * Paise are handled as decimal strings / BigInt through parsing and
 * formatting so values beyond 2^53 paise round-trip exactly. The numeric
 * helpers remain for callers that already work in JS numbers; they are
 * exact for integers up to 2^53 paise (~₹9.0e13), which covers realistic
 * personal ledgers — the string helpers have no such ceiling.
 */

export const LARGE_AMOUNT_THRESHOLD_PAISE = 100_000_000n; // ₹10,00,000

export type ParseRupeesReason =
  | 'empty'
  | 'non-numeric'
  | 'too-many-decimals'
  | 'negative'
  | 'zero'
  | 'too-large';

export type ParseRupeesResult =
  | { ok: true; paise: bigint; paiseString: string }
  | { ok: false; reason: ParseRupeesReason };

export const PARSE_RUPEES_MESSAGES: Record<ParseRupeesReason, string> = {
  empty: 'Enter an amount.',
  'non-numeric': 'Enter a number, like 1,250.50.',
  'too-many-decimals': 'Use at most two decimal places (paise).',
  negative: 'Enter a positive amount.',
  zero: 'Enter an amount above zero.',
  'too-large': 'That amount is too large.',
};

const MAX_PAISE_DIGITS = 24;

/**
 * Strict rupee→paise parse using string arithmetic only (no float).
 * Accepts "500", "1,250.5", "₹1 250", "0.75". Rejects negatives, zero
 * (unless allowZero), >2 decimals, and non-numeric input with a reason.
 */
export function parseRupeesToPaiseDetailed(
  input: string,
  options: { allowZero?: boolean } = {},
): ParseRupeesResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  if (/^-/.test(trimmed.replace(/^[₹\s]+/, ''))) return { ok: false, reason: 'negative' };
  const cleaned = trimmed.replace(/[₹,\s\u00A0]/g, '');
  if (!cleaned) return { ok: false, reason: 'empty' };
  if (cleaned.startsWith('-')) return { ok: false, reason: 'negative' };
  if (/[^0-9.]/.test(cleaned)) return { ok: false, reason: 'non-numeric' };
  const parts = cleaned.split('.');
  if (parts.length > 2) return { ok: false, reason: 'non-numeric' };
  const intPart = parts[0] ?? '';
  const fracPart = parts[1] ?? '';
  if (!intPart && !fracPart) return { ok: false, reason: 'non-numeric' };
  if (fracPart.length > 2) return { ok: false, reason: 'too-many-decimals' };
  const paiseString = `${intPart.replace(/^0+(?=\d)/, '') || '0'}${fracPart.padEnd(2, '0')}`.replace(/^0+(?=\d)/, '');
  if (paiseString.length > MAX_PAISE_DIGITS) return { ok: false, reason: 'too-large' };
  const paise = BigInt(paiseString || '0');
  if (paise === 0n && !options.allowZero) return { ok: false, reason: 'zero' };
  return { ok: true, paise, paiseString: paise.toString() };
}

/** Numeric convenience wrapper: integer paise, or null when unusable. */
export function parseRupeesToPaise(input: string): number | null {
  const result = parseRupeesToPaiseDetailed(input);
  return result.ok ? Number(result.paise) : null;
}

/** Exact paise string for API payloads, or null when unusable. Never "NaN"/"0" for bad input. */
export function parseRupeesToPaiseString(input: string): string | null {
  const result = parseRupeesToPaiseDetailed(input);
  return result.ok ? result.paiseString : null;
}

export function toPaiseBigInt(value: number | bigint | string | null | undefined): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string') {
    const cleaned = value.trim();
    if (/^-?\d+$/.test(cleaned)) {
      try { return BigInt(cleaned); } catch { return 0n; }
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? BigInt(Math.round(n)) : 0n;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.round(value));
  return 0n;
}

function groupIndian(intDigits: string): string {
  // en-IN grouping: last 3 digits, then pairs.
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  let rest = intDigits.slice(0, -3);
  const groups: string[] = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) groups.unshift(rest);
  return [...groups, last3].join(',');
}

function trimZeros(text: string): string {
  return text.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
}

export interface FormatINROptions {
  compact?: boolean;
  signed?: boolean;
  /** Explicit fraction digits. Omit for auto: 2 when the paise part is non-zero, else 0. */
  decimals?: number;
}

/**
 * One shared INR formatter (H18). Accepts paise as number, bigint or
 * integer string. Sign is always preserved; `signed` adds a leading +.
 */
export function formatPaiseINR(
  paise: number | bigint | string,
  options: FormatINROptions = {},
): string {
  const { compact = false, signed = false, decimals } = options;
  const value = toPaiseBigInt(paise);
  const negative = value < 0n;
  const absPaise = negative ? -value : value;
  const sign = signed ? (value > 0n ? '+' : negative ? '−' : '') : negative ? '−' : '';

  if (compact) {
    const absRupees = Number(absPaise) / 100;
    if (absPaise >= 1_000_000_000n) return `${sign}₹${trimZeros((absRupees / 1e7).toFixed(2))}Cr`;
    if (absPaise >= 10_000_000n) return `${sign}₹${trimZeros((absRupees / 1e5).toFixed(2))}L`;
    if (absPaise >= 100_000n) return `${sign}₹${trimZeros((absRupees / 1e3).toFixed(1))}k`;
    // Below ₹1,000 compact must not drop paise (₹16.29 stays ₹16.29).
  }

  const rupeesInt = (absPaise / 100n).toString();
  const paisePart = Number(absPaise % 100n);
  const fractionDigits = decimals ?? (paisePart !== 0 ? 2 : 0);
  const grouped = groupIndian(rupeesInt);
  if (fractionDigits === 0) {
    // Explicit 0-decimal requests round half-up on the paise part.
    if (decimals === 0 && paisePart >= 50) {
      return `${sign}₹${groupIndian((absPaise / 100n + 1n).toString())}`;
    }
    return `${sign}₹${grouped}`;
  }
  const frac = String(paisePart).padStart(2, '0').slice(0, fractionDigits).padEnd(fractionDigits, '0');
  return `${sign}₹${grouped}.${frac}`;
}

/** Decimal rupees (API `formatPaise` strings like "-1234.50", or numbers) → exact paise bigint. */
export function rupeesDecimalToPaise(value: string | number | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'number') return Number.isFinite(value) ? BigInt(Math.round(value * 100)) : 0n;
  const cleaned = value.trim().replace(/[₹,\s]/g, '');
  const match = cleaned.match(/^(-?)(\d*)(?:\.(\d{0,2}))?$/);
  if (!match || (!match[2] && !match[3])) {
    const n = Number(cleaned);
    return Number.isFinite(n) ? BigInt(Math.round(n * 100)) : 0n;
  }
  const paise = BigInt(`${match[2] || '0'}${(match[3] ?? '').padEnd(2, '0')}`.replace(/^0+(?=\d)/, '') || '0');
  return match[1] === '-' ? -paise : paise;
}

/** Format a rupee-denominated API value with the shared formatter (sign preserved, paise shown). */
export function formatRupeeAmount(
  value: string | number | null | undefined,
  options: FormatINROptions = {},
): string {
  return formatPaiseINR(rupeesDecimalToPaise(value), options);
}

/** True when any line reaches the ₹10 lakh confirmation threshold (H1). */
export function isLargeAmountPaise(paise: number | bigint | string): boolean {
  const value = toPaiseBigInt(paise);
  return (value < 0n ? -value : value) >= LARGE_AMOUNT_THRESHOLD_PAISE;
}

export function maxAbsPaise(values: Array<number | bigint | string>): bigint {
  let max = 0n;
  for (const v of values) {
    const b = toPaiseBigInt(v);
    const abs = b < 0n ? -b : b;
    if (abs > max) max = abs;
  }
  return max;
}

/** Percentage change, or null when the base is zero (display "new"/"—", never a fake 100%). */
export function changePctOrNull(current: number, previous: number): number | null {
  if (!previous) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function formatChangePct(current: number, previous: number, decimals = 1): string {
  const pct = changePctOrNull(current, previous);
  if (pct === null) return 'new';
  return formatPctValue(pct, decimals);
}

export function formatPctValue(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(decimals)}%`;
}

/**
 * Display cap for absurd ratios (P3): values beyond ±999.9% render as
 * ">999%" / "<−999%" with the exact figure available via title text.
 */
export function formatPctCapped(value: number, decimals = 1): { text: string; exact: string } {
  const exact = formatPctValue(value, decimals);
  if (Math.abs(value) > 999.9) {
    return { text: value > 0 ? '>+999%' : '<−999%', exact };
  }
  return { text: exact, exact };
}

/** Ratio as a percent string, or "—" when the denominator is not positive. */
/**
 * Simple annualised return (%) from invested/current rupee amounts and the
 * first-buy date. Used only when the server XIRR is null but the holding
 * plainly has a computable return; null when it truly is not computable
 * (no cost, no elapsed time, unparseable dates).
 */
export function annualisedReturnPct(
  investedRupees: number,
  marketValueRupees: number,
  firstBuyIso: string | null | undefined,
  asOf: Date = new Date(),
): number | null {
  if (!firstBuyIso || !Number.isFinite(investedRupees) || investedRupees <= 0) return null;
  if (!Number.isFinite(marketValueRupees) || marketValueRupees < 0) return null;
  const start = new Date(`${firstBuyIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  const days = (asOf.getTime() - start.getTime()) / 86_400_000;
  if (days < 1) return null;
  if (marketValueRupees === 0) return -100;
  return (Math.pow(marketValueRupees / investedRupees, 365.25 / days) - 1) * 100;
}

export function formatRatioPct(numerator: number, denominator: number, decimals = 1): string {
  if (!denominator || denominator <= 0 || !Number.isFinite(numerator)) return '—';
  return formatPctValue((numerator / denominator) * 100, decimals);
}
