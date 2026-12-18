/**
 * Single currency (INR). Money is BigInt paise in the database and in services;
 * rupees only exist at the edges: HTTP payloads, MCP tool arguments, automation scripts.
 */

export const PAISE_PER_RUPEE = 100;

export class MoneyError extends Error {
    statusCode = 400;
    code = 'INVALID_AMOUNT';
}

/** Exact decimal-string parsing (M17): no float multiplication anywhere.
 * Accepts grouped commas, an optional sign, and any number of decimals;
 * rounds half away from zero at the paise boundary. Numbers are converted
 * via their shortest decimal text (String(n)) before exact parsing. */
export function parseDecimalToPaise(text: string): bigint {
    const cleaned = text.trim().replace(/,/g, '').replace(/\s+/g, '');
    const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(cleaned);
    if (!m || (m[2] === '' && !m[3])) throw new MoneyError(`Not a number: ${text}`);
    const sign = m[1] === '-' ? -1n : 1n;
    const whole = m[2] === '' ? 0n : BigInt(m[2]);
    const frac = m[3] ?? '';
    const cents = frac.length === 0 ? 0n : BigInt((frac + '00').slice(0, 2));
    let paise = whole * 100n + cents;
    // Half away from zero on the third decimal digit.
    if (frac.length > 2 && frac[2] >= '5') paise += 1n;
    return sign * paise;
}

/** 1234.56 -> 123456n, rounding half away from zero so 0.005 never becomes 0.00. */
export function rupeesToPaise(value: number | string): bigint {
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new MoneyError(`Not a number: ${value}`);
        // Exponential notation cannot be parsed exactly; expand via toFixed for sane ranges.
        const text = /[eE]/.test(String(value)) ? value.toFixed(10).replace(/\.?0+$/, '') : String(value);
        return parseDecimalToPaise(text);
    }
    return parseDecimalToPaise(value);
}

/** Exact product of a decimal quantity (units) and a decimal price, in paise (M17). */
export function decimalProductToPaise(units: string | number, priceRupees: string | number): bigint {
    const toScaled = (v: string | number): { neg: boolean; scaled: bigint; scale: number } => {
        const text = (typeof v === 'number' ? String(v) : v.trim()).replace(/,/g, '');
        const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
        if (!m || (m[2] === '' && !m[3])) throw new MoneyError(`Not a number: ${v}`);
        const frac = m[3] ?? '';
        return { neg: m[1] === '-', scaled: BigInt((m[2] || '0') + frac), scale: frac.length };
    };
    const a = toScaled(units); const b = toScaled(priceRupees);
    const product = a.scaled * b.scaled; // rupees * 10^(a.scale+b.scale)
    const scale = a.scale + b.scale;
    // paise = product * 100 / 10^scale, half away from zero.
    let paise: bigint;
    if (scale <= 2) paise = product * 10n ** BigInt(2 - scale);
    else {
        const div = 10n ** BigInt(scale - 2);
        const q = product / div; const r = product % div;
        paise = r * 2n >= div ? q + 1n : q;
    }
    return (a.neg !== b.neg ? -paise : paise);
}

/** 123456n -> 1234.56 */
export function paiseToRupees(paise: bigint): number {
    return Number(paise) / PAISE_PER_RUPEE;
}

/** 123456n -> "1234.56" (stable string for JSON payloads and exports). */
export function formatPaise(paise: bigint): string {
    const sign = paise < 0n ? '-' : '';
    const absolute = paise < 0n ? -paise : paise;
    const whole = absolute / 100n;
    const fraction = (absolute % 100n).toString().padStart(2, '0');
    return `${sign}${whole}.${fraction}`;
}

export function sumPaise(values: bigint[]): bigint {
    return values.reduce((total, value) => total + value, 0n);
}

/** Rounds a rupee number to 2 decimals (automation `round2`). */
export function round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}
