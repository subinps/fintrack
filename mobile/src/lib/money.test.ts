import {
  applyPercent,
  decimalToMinor,
  formatPaise,
  formatPercent,
  majorToMinor,
  minor,
  minorToDecimal,
  paiseToMajor,
  percentChange,
  sanitizeAmountInput,
  splitEvenly,
} from './money';

describe('API decimal strings versus minor units', () => {
  // Reports, insights and tax send rupee decimals while budgets send integer paise. Parsing a
  // decimal with `minor()` divides it by 100; this is the regression guard for that class of bug.
  it('reads an API rupee decimal as minor units', () => {
    expect(decimalToMinor('1234.56')).toBe(123456n);
    expect(decimalToMinor('1234.5')).toBe(123450n);
    expect(decimalToMinor('-99.99')).toBe(-9999n);
    expect(decimalToMinor(0)).toBe(0n);
    expect(decimalToMinor(null)).toBe(0n);
    expect(decimalToMinor(undefined)).toBe(0n);
  });

  it('reads an integer paise string as minor units unchanged', () => {
    expect(minor('123456')).toBe(123456n);
    expect(minor('-5000')).toBe(-5000n);
  });

  it('does not treat a decimal string as paise', () => {
    expect(decimalToMinor('10.00')).toBe(1000n);
    expect(minor('10')).toBe(10n);
  });
});

describe('majorToMinor', () => {
  it('keeps two decimal places exactly', () => {
    expect(majorToMinor('0.1')).toBe(10n);
    expect(majorToMinor('0.01')).toBe(1n);
    expect(majorToMinor('19.99')).toBe(1999n);
    expect(majorToMinor(1234.5)).toBe(123450n);
  });

  it('ignores grouping, spaces and currency marks a person types', () => {
    expect(majorToMinor('₹1,23,456.78')).toBe(12345678n);
    expect(majorToMinor(' 42 ')).toBe(4200n);
  });

  it('handles negatives and empty input', () => {
    expect(majorToMinor('-12.34')).toBe(-1234n);
    expect(majorToMinor('')).toBe(0n);
    expect(majorToMinor('-')).toBe(0n);
    expect(majorToMinor('.')).toBe(0n);
  });

  it('truncates extra precision instead of rounding money silently', () => {
    expect(majorToMinor('1.999')).toBe(199n);
  });
});

describe('minorToDecimal', () => {
  it('round-trips every value through the input form', () => {
    for (const text of ['0.01', '1.00', '1234.56', '-9.99']) {
      expect(minorToDecimal(majorToMinor(text))).toBe(text);
    }
  });
});

describe('formatPaise', () => {
  it('groups Indian style with the rupee symbol', () => {
    expect(formatPaise(123456n)).toBe('₹1,234.56');
    expect(formatPaise(12345678n)).toBe('₹1,23,456.78');
  });

  it('shows a negative balance with the sign before the symbol', () => {
    expect(formatPaise(-123456n)).toBe('-₹1,234.56');
  });

  it('masks amounts when privacy is on', () => {
    expect(formatPaise(123456n, { privacy: true })).not.toContain('1');
  });

  it('supports switching between Indian (lakhs/crores) and Millions (international) grouping and compact scales', () => {
    expect(formatPaise(302024440n, { numberSystem: 'indian' })).toBe('₹30,20,244.40');
    expect(formatPaise(302024440n, { numberSystem: 'millions' })).toBe('₹3,020,244.40');
    expect(formatPaise(125000000n, { numberSystem: 'indian', compact: true })).toBe('₹12.5L');
    expect(formatPaise(125000000n, { numberSystem: 'millions', compact: true })).toBe('₹1.3M');
  });
  it('keeps currency scale intact when decimals override is passed', () => {
    expect(formatPaise(13000n, { decimals: 0 })).toBe('₹130');
    expect(formatPaise(13050n, { decimals: 0 })).toBe('₹131');
    expect(formatPaise(13049n, { decimals: 0 })).toBe('₹130');
    expect(formatPaise(-49n, { decimals: 0 })).toBe('₹0');
    expect(formatPaise(130n, { currency: 'JPY', decimals: 0 })).toBe('¥130');
    expect(formatPaise(130000n, { currency: 'KWD', bare: true, decimals: 0 })).toBe('130');
    expect(formatPaise(13050n, { bare: true, decimals: 1 })).toBe('130.5');
    expect(paiseToMajor(13000n, 'INR')).toBe(130);
    expect(paiseToMajor(130n, 'JPY')).toBe(130);
  });
});

describe('percentChange', () => {
  it('measures growth from a previous value', () => {
    expect(percentChange(1000n, 1500n)).toBe(50);
    expect(percentChange(1000n, 500n)).toBe(-50);
  });

  it('has no answer without a previous value', () => {
    expect(percentChange(0n, 1500n)).toBeNull();
    expect(percentChange(0n, 0n)).toBeNull();
  });
});

describe('formatPercent', () => {
  it('renders one decimal place at most', () => {
    expect(formatPercent(12.34)).toBe('12.3%');
    expect(formatPercent(-3)).toBe('-3%');
  });

  it('renders an em dash for a missing value', () => {
    expect(formatPercent(null)).toBe('—');
  });
});

describe('splitEvenly', () => {
  it('never loses or invents a paisa', () => {
    const parts = splitEvenly(1000n, 3);
    expect(parts).toEqual([334n, 333n, 333n]);
    expect(parts.reduce((sum, part) => sum + part, 0n)).toBe(1000n);
  });

  it('handles a negative total', () => {
    const parts = splitEvenly(-1000n, 3);
    expect(parts.reduce((sum, part) => sum + part, 0n)).toBe(-1000n);
  });

  it('gives everything to one part', () => {
    expect(splitEvenly(499n, 1)).toEqual([499n]);
  });
});

describe('applyPercent', () => {
  it('keeps whole paise and handles fractions', () => {
    expect(applyPercent(10000n, 50)).toBe(5000n);
    expect(applyPercent(1000n, 12.5)).toBe(125n);
    expect(applyPercent(100n, 33.3)).toBe(33n);
  });
});

describe('sanitizeAmountInput', () => {
  it('keeps one decimal point and two digits', () => {
    expect(sanitizeAmountInput('12.345')).toBe('12.34');
    expect(sanitizeAmountInput('1.2.3')).toBe('1.23');
  });

  it('strips letters and stray symbols', () => {
    expect(sanitizeAmountInput('₹1,20a0')).toBe('1200');
  });

  it('keeps a leading decimal point while typing', () => {
    expect(sanitizeAmountInput('.5')).toBe('0.5');
  });
});
