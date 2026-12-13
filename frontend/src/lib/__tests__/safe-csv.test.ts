import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsvLine } from '../safe-csv';

describe('safe-csv export helper (SEC-19)', () => {
  it('neutralizes formula prefixes and escapes RFC4180 quotes and commas', () => {
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell('+cmd|"/C calc"!A0')).toBe('"\'+cmd|""/C calc""!A0"');
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');
    expect(escapeCsvCell('\t=evil')).toBe("'\t=evil");
    expect(escapeCsvCell(' =HYPERLINK("a","b")')).toBe('"\' =HYPERLINK(""a"",""b"")"');
    expect(escapeCsvCell(-45.25)).toBe('-45.25');
    expect(toCsvLine(['2026-12-01', '=CMD', 'Coffee, "Small"', 120.5])).toBe(
      '2026-12-01,\'=CMD,"Coffee, ""Small""",120.5',
    );
  });
});
