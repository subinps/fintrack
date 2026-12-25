import { describe, expect, it } from 'vitest';
import {
  annualisedReturnPct,
  changePctOrNull,
  formatChangePct,
  formatPaiseINR,
  formatPctCapped,
  formatRatioPct,
  formatRupeeAmount,
  isLargeAmountPaise,
  parseRupeesToPaise,
  parseRupeesToPaiseDetailed,
  parseRupeesToPaiseString,
  rupeesDecimalToPaise,
} from '../money';
import { formatINR } from '../finance';

describe('formatPaiseINR (H18)', () => {
  it('shows paise only when the paise part is non-zero', () => {
    expect(formatPaiseINR(49950)).toBe('₹499.50');
    expect(formatPaiseINR(50000)).toBe('₹500');
    expect(formatPaiseINR(-1050)).toBe('−₹10.50');
    expect(formatPaiseINR(0)).toBe('₹0');
    expect(formatPaiseINR(75)).toBe('₹0.75');
  });

  it('uses Indian grouping at and above ₹10 lakh (P2-5)', () => {
    expect(formatPaiseINR(100038800)).toBe('₹10,00,388');
    expect(formatPaiseINR(123456789)).toBe('₹12,34,567.89');
    expect(formatPaiseINR('100000000')).toBe('₹10,00,000');
  });

  it('preserves sign and supports signed mode', () => {
    expect(formatPaiseINR(-99989900)).toBe('−₹9,99,899');
    expect(formatPaiseINR(50000, { signed: true })).toBe('+₹500');
    expect(formatPaiseINR(-50000, { signed: true })).toBe('−₹500');
  });

  it('compact keeps paise below ₹1,000 and one decimal for k', () => {
    expect(formatPaiseINR(1629, { compact: true })).toBe('₹16.29');
    expect(formatPaiseINR(251300, { compact: true })).toBe('₹2.5k');
    expect(formatPaiseINR(15000000, { compact: true })).toBe('₹1.5L');
    expect(formatPaiseINR(-249600, { compact: true, signed: true })).toBe('−₹2.5k');
  });

  it('formats bigint/string paise beyond 2^53 exactly (L24)', () => {
    expect(formatPaiseINR(9007199254740993n)).toBe('₹9,00,71,99,25,47,409.93');
    expect(formatINR('49950')).toBe('₹499.50');
  });

  it('explicit decimals still round half-up at 0', () => {
    expect(formatPaiseINR(49950, { decimals: 0 })).toBe('₹500');
    expect(formatPaiseINR(49949, { decimals: 0 })).toBe('₹499');
    expect(formatPaiseINR(50000, { decimals: 2 })).toBe('₹500.00');
  });
});

describe('parseRupeesToPaiseDetailed (M53/L24)', () => {
  it('parses plain, grouped and prefixed rupees exactly', () => {
    expect(parseRupeesToPaise('500')).toBe(50000);
    expect(parseRupeesToPaise('1,250.5')).toBe(125050);
    expect(parseRupeesToPaise('₹1 250')).toBe(125000);
    expect(parseRupeesToPaise('0.75')).toBe(75);
    expect(parseRupeesToPaiseString('1,250.50')).toBe('125050');
  });

  it('distinguishes rejection reasons', () => {
    expect(parseRupeesToPaiseDetailed('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseRupeesToPaiseDetailed('0')).toEqual({ ok: false, reason: 'zero' });
    expect(parseRupeesToPaiseDetailed('-50')).toEqual({ ok: false, reason: 'negative' });
    expect(parseRupeesToPaiseDetailed('1.005')).toEqual({ ok: false, reason: 'too-many-decimals' });
    expect(parseRupeesToPaiseDetailed('12abc')).toEqual({ ok: false, reason: 'non-numeric' });
    expect(parseRupeesToPaiseDetailed('1.2.3')).toEqual({ ok: false, reason: 'non-numeric' });
    expect(parseRupeesToPaiseDetailed('abc')).toEqual({ ok: false, reason: 'non-numeric' });
  });

  it('never yields NaN or a silent 0 for unparseable input', () => {
    expect(parseRupeesToPaiseString('abc')).toBeNull();
    expect(parseRupeesToPaiseString('1.2.3')).toBeNull();
    expect(parseRupeesToPaise('NaN')).toBeNull();
  });

  it('round-trips beyond float precision via strings', () => {
    const result = parseRupeesToPaiseDetailed('90071992547409.93');
    expect(result.ok && result.paiseString).toBe('9007199254740993');
    expect(formatPaiseINR(result.ok ? result.paise : 0n)).toBe('₹9,00,71,99,25,47,409.93');
  });

  it('allowZero permits an explicit zero', () => {
    expect(parseRupeesToPaiseDetailed('0', { allowZero: true })).toEqual({ ok: true, paise: 0n, paiseString: '0' });
  });
});

describe('rupee-string formatting (P1-4)', () => {
  it('preserves the sign of API rupee strings', () => {
    expect(formatRupeeAmount('-999899.00')).toBe('−₹9,99,899');
    expect(formatRupeeAmount('499.50')).toBe('₹499.50');
    expect(rupeesDecimalToPaise('-0.75')).toBe(-75n);
    expect(formatRupeeAmount(null)).toBe('₹0');
  });
});

describe('percentages (P3)', () => {
  it('zero base is "new", never a fake 100%', () => {
    expect(changePctOrNull(100, 0)).toBeNull();
    expect(changePctOrNull(0, 0)).toBe(0);
    expect(formatChangePct(100, 0)).toBe('new');
    expect(formatChangePct(150, 100)).toBe('+50.0%');
  });

  it('caps absurd percentages with the exact figure retained', () => {
    expect(formatPctCapped(-15325)).toEqual({ text: '<−999%', exact: '−15325.0%' });
    expect(formatPctCapped(12.34).text).toBe('+12.3%');
    expect(formatRatioPct(-100, 0)).toBe('-');
    expect(formatRatioPct(25, 100)).toBe('+25.0%');
  });
});

describe('large amount threshold (H1)', () => {
  it('fires at ₹10,00,000 exactly', () => {
    expect(isLargeAmountPaise(100_000_000)).toBe(true);
    expect(isLargeAmountPaise(99_999_999)).toBe(false);
    expect(isLargeAmountPaise(-100_000_000)).toBe(true);
  });
});

describe('annualisedReturnPct (P3 XIRR fallback)', () => {
  const asOf = new Date('2026-12-18T00:00:00Z');

  it('annualises a doubling over two years', () => {
    const value = annualisedReturnPct(10000, 20000, '2024-12-18', asOf);
    expect(value).not.toBeNull();
    expect(value!).toBeGreaterThan(40);
    expect(value!).toBeLessThan(43);
  });

  it('returns -100 for a total loss and null when uncomputable', () => {
    expect(annualisedReturnPct(10000, 0, '2024-12-18', asOf)).toBe(-100);
    expect(annualisedReturnPct(0, 100, '2024-12-18', asOf)).toBeNull();
    expect(annualisedReturnPct(10000, 11000, null, asOf)).toBeNull();
    expect(annualisedReturnPct(10000, 11000, '2026-12-18', asOf)).toBeNull();
    expect(annualisedReturnPct(10000, 11000, 'not-a-date', asOf)).toBeNull();
  });
});
