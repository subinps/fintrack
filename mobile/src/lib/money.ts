/**
 * Money is a BigInt count of minor units (paise for INR) - exactly the unit the API uses
 * (`amountPaise: "123456"` means ₹1,234.56). Keeping every balance, transfer and split remainder in
 * integer minor units means no float drift, ever.
 *
 * Naming: `minor` = API/DB value, `major` = what a person types or reads.
 */

export type Paise = bigint;

const MINOR_DIGITS: Record<string, number> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AED: 2,
  JPY: 0,
  KWD: 3,
};

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

// Intl constructors are not free, and a ledger row calls these once per render.
// One cached formatter per (locale, options) keeps scrolling off the GC's back.
const numberFormats = new Map<string, Intl.NumberFormat>();

function cachedNumberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = numberFormats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options);
    if (numberFormats.size >= 64) numberFormats.clear();
    numberFormats.set(key, formatter);
  }
  return formatter;
}

export function currencySymbol(currency = 'INR', locale = 'en-IN'): string {
  try {
    const parts = cachedNumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    return parts.find((part) => part.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

/** An API value in minor units (`"123456"`, `-4200`, `0`) to BigInt. Never multiplies by 100. */
export function minor(input: string | number | bigint | null | undefined): Paise {
  if (input === null || input === undefined || input === '') return 0n;
  if (typeof input === 'bigint') return input;
  if (typeof input === 'number') return Number.isFinite(input) ? BigInt(Math.trunc(input)) : 0n;
  const trimmed = input.trim();
  if (!/^[-+]?\d+(\.\d+)?$/.test(trimmed)) return 0n;
  const negative = trimmed.startsWith('-');
  const unsigned = trimmed.replace(/^[-+]/, '');
  const whole = unsigned.split('.')[0] || '0';
  const value = BigInt(whole);
  return negative ? -value : value;
}

/** A person typing `"1,234.5"` in major units to exact minor units (`123450n`). */
export function majorToMinor(text: string | number, currency = 'INR'): Paise {
  const digits = minorDigits(currency);
  const raw = typeof text === 'number' ? String(text) : text;
  const cleaned = raw.replace(/[^\d.-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return 0n;
  const negative = cleaned.startsWith('-');
  const unsigned = cleaned.replace(/^-/, '');
  const [wholeText = '0', fractionText = ''] = unsigned.split('.');
  const factor = 10n ** BigInt(digits);
  const fraction = fractionText.padEnd(digits, '0').slice(0, digits);
  const value = BigInt(wholeText || '0') * factor + BigInt(fraction || '0');
  return negative ? -value : value;
}

/**
 * Reports, insights and tax endpoints serialise money as rupee decimals (`"1234.56"`), unlike
 * budgets and transactions which send integer minor units. Parsing those with `minor()` would
 * divide every figure by 100, so `/reports/*`, `/insights*` and `/tax/*` values go through here.
 */
export function decimalToMinor(input: string | number | null | undefined, currency = 'INR'): Paise {
  if (input === null || input === undefined || input === '') return 0n;
  return majorToMinor(input, currency);
}

/** Minor units to the major-unit string a text input shows (`123456n` -> `"1234.56"`). */
export function minorToDecimal(value: Paise, currency = 'INR'): string {
  const digits = minorDigits(currency);
  const factor = 10n ** BigInt(digits);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / factor;
  const fraction = abs % factor;
  const fractionText = digits > 0 ? `.${fraction.toString().padStart(digits, '0')}` : '';
  return `${negative ? '-' : ''}${whole.toString()}${fractionText}`;
}

/** Minor units to the API payload string (`123456n` -> `"123456"`). */
export function minorToString(value: Paise): string {
  return value.toString();
}

export function paiseToMajor(value: Paise, currency = 'INR'): number {
  return Number(value) / Math.pow(10, minorDigits(currency));
}

export function addPaise(...values: Paise[]): Paise {
  return values.reduce((total, value) => total + value, 0n);
}

export function sumPaise(values: readonly Paise[]): Paise {
  return values.reduce((total, value) => total + value, 0n);
}

/** Percentage change from `from` to `to`; null when `from` is zero (no meaningful delta). Capped to +/-999%. */
export function percentChange(from: Paise, to: Paise): number | null {
  if (from === 0n) return null;
  const base = from < 0n ? -from : from;
  const pct = (Number(to - from) / Number(base)) * 100;
  return Math.max(-999, Math.min(999, pct));
}

export function ratio(part: Paise, whole: Paise): number {
  if (whole === 0n) return 0;
  return Number(part) / Number(whole);
}

export type NumberSystem = 'indian' | 'millions';

let activeNumberSystem: NumberSystem | null = null;

/** Called by ThemeProvider so standalone `formatPaise()` calls honor Settings -> Number formatting. */
export function setDefaultNumberSystem(system: NumberSystem | null): void {
  activeNumberSystem = system;
}

export function getDefaultNumberSystem(): NumberSystem | null {
  return activeNumberSystem;
}

export function numberSystemForLocale(locale = 'en-IN'): NumberSystem {
  return locale.toLowerCase().endsWith('-in') || locale.toLowerCase() === 'en-in' ? 'indian' : 'millions';
}

export interface FormatOptions {
  currency?: string;
  locale?: string;
  /** Override comma grouping & compact scale ('indian' = 12,34,567 / L / Cr, 'millions' = 1,234,567 / M / B). */
  numberSystem?: NumberSystem;
  /** Show an explicit `+` on positive values. */
  signed?: boolean;
  /** Hide the currency symbol (tables, chips). */
  bare?: boolean;
  /** Force a fixed decimal count; defaults to the currency's own. */
  decimals?: number;
  /** `compact` gives `1.2L` / `48K` (or `1.2M` / `48K`) - axis labels, hero captions. */
  compact?: boolean;
  /** Replaces the amount while privacy mode is on. */
  privacy?: boolean;
}

export const PRIVATE_AMOUNT = '••••';

const symbolLayoutCache = new Map<string, { symbol: string; spaceAfter: boolean }>();

function resolveSymbolLayout(currency: string, locale: string): { symbol: string; spaceAfter: boolean } {
  const key = `${currency}|${locale}`;
  const hit = symbolLayoutCache.get(key);
  if (hit) return hit;
  let layout = { symbol: currencySymbol(currency, locale), spaceAfter: false };
  try {
    const parts = cachedNumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).formatToParts(0);
    const symbol = parts.find((part) => part.type === 'currency')?.value ?? layout.symbol;
    const integerIndex = parts.findIndex((part) => part.type === 'integer');
    layout = { symbol, spaceAfter: integerIndex === 0 };
  } catch {
    // Keep fallback layout above.
  }
  if (symbolLayoutCache.size >= 32) symbolLayoutCache.clear();
  symbolLayoutCache.set(key, layout);
  return layout;
}

/**
 * Pure string integer grouping so arbitrary-precision BigInt balances never crash on Hermes
 * `Intl.NumberFormat.format(BigInt)` and always match the chosen numbering system cleanly.
 */
export function groupInteger(digits: string, system: NumberSystem = 'indian'): string {
  if (digits.length <= 3) return digits;
  if (system === 'millions') {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const tail = digits.slice(-3);
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${head},${tail}`;
}

/**
 * Formats minor units with the chosen numbering system ('indian' vs 'millions') and currency symbol.
 * Integer grouping goes through BigInt string slicing so huge balances keep every digit.
 */
export function formatPaise(value: Paise, options: FormatOptions = {}): string {
  const {
    currency = 'INR',
    locale = 'en-IN',
    numberSystem,
    signed = false,
    bare = false,
    compact = false,
    privacy = false,
  } = options;
  const resolvedSystem = numberSystem ?? activeNumberSystem ?? numberSystemForLocale(locale);
  const scaleDigits = minorDigits(currency);
  const displayDigits = Math.max(0, options.decimals ?? scaleDigits);
  if (privacy) return PRIVATE_AMOUNT;

  const negative = value < 0n;
  const abs = negative ? -value : value;

  if (compact) {
    const divisor = Math.pow(10, scaleDigits);
    const major = Number(abs) / divisor;
    const sign = negative ? '-' : signed && value > 0n ? '+' : '';
    const symbol = bare ? '' : resolveSymbolLayout(currency, locale).symbol;
    const trim = (val: number) => {
      const rounded = Math.round(val * 10) / 10;
      return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    };
    if (resolvedSystem === 'indian') {
      if (major >= 1e7) return `${sign}${symbol}${trim(major / 1e7)}Cr`;
      if (major >= 1e5) return `${sign}${symbol}${trim(major / 1e5)}L`;
      if (major >= 1e3) return `${sign}${symbol}${trim(major / 1e3)}K`;
      return `${sign}${symbol}${Math.round(major)}`;
    }
    if (major >= 1e9) return `${sign}${symbol}${trim(major / 1e9)}B`;
    if (major >= 1e6) return `${sign}${symbol}${trim(major / 1e6)}M`;
    if (major >= 1e3) return `${sign}${symbol}${trim(major / 1e3)}K`;
    return `${sign}${symbol}${Math.round(major)}`;
  }

  const scaleFactor = 10n ** BigInt(scaleDigits);
  let whole: bigint;
  let fraction: bigint;
  if (displayDigits === scaleDigits) {
    whole = abs / scaleFactor;
    fraction = abs % scaleFactor;
  } else if (displayDigits < scaleDigits) {
    const dropFactor = 10n ** BigInt(scaleDigits - displayDigits);
    const rounded = (abs + dropFactor / 2n) / dropFactor;
    const displayFactor = 10n ** BigInt(displayDigits);
    whole = rounded / displayFactor;
    fraction = rounded % displayFactor;
  } else {
    const padFactor = 10n ** BigInt(displayDigits - scaleDigits);
    whole = abs / scaleFactor;
    fraction = (abs % scaleFactor) * padFactor;
  }

  const nonZero = whole > 0n || fraction > 0n;
  const sign = negative && nonZero ? '-' : signed && value > 0n && nonZero ? '+' : '';
  const wholeText = groupInteger(whole.toString(), resolvedSystem);
  const fractionText = displayDigits > 0 ? `.${fraction.toString().padStart(displayDigits, '0')}` : '';
  const body = `${wholeText}${fractionText}`;
  if (bare) return `${sign}${body}`;

  const { symbol, spaceAfter } = resolveSymbolLayout(currency, locale);
  return spaceAfter ? `${sign}${symbol} ${body}` : `${sign}${symbol}${body}`;
}

/** `12.5` -> `"12.5%"`; null -> an em dash so empty states never show `NaN`. */
export function formatPercent(value: number | null, locale = 'en-IN', digits = 1): string {
  if (value === null || !Number.isFinite(value)) return '-';
  try {
    return cachedNumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    }).format(value / 100);
  } catch {
    return `${value.toFixed(digits)}%`;
  }
}

/** Input helper: `"1,234.5"` -> `"1234.5"` (strips grouping, keeps one dot, 2 decimals max). */
export function sanitizeAmountInput(text: string): string {
  const cleaned = text.replace(/[^\d.]/g, '');
  const [whole, ...rest] = cleaned.split('.');
  const fraction = rest.join('').slice(0, 2);
  const normalizedWhole = whole.replace(/^0+(?=\d)/, '');
  return rest.length > 0 ? `${normalizedWhole || '0'}.${fraction}` : normalizedWhole;
}

/** Splits `total` into `parts` minor units, distributing the remainder so the sum is exact. */
export function splitEvenly(total: Paise, parts: number): Paise[] {
  if (parts <= 0) return [];
  const sign = total < 0n ? -1n : 1n;
  const abs = total < 0n ? -total : total;
  const base = abs / BigInt(parts);
  const remainder = abs % BigInt(parts);
  return Array.from({ length: parts }, (_, index) =>
    sign * (base + (BigInt(index) < remainder ? 1n : 0n)),
  );
}

/** Applies a percentage exactly, in basis points (`12.5%` of a budget stays 12.5%). */
export function applyPercent(value: Paise, percent: number): Paise {
  const basisPoints = BigInt(Math.round(percent * 100));
  return (value * basisPoints) / 10000n;
}
