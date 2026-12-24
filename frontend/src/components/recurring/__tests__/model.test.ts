import { describe, expect, it } from 'vitest';
import { parseSignedIssue, toSignedPaise } from '../model';

describe('recurring signed line amounts (M10)', () => {
  it('parses +100 and -100 (and Unicode minus) so balanced entries sum to zero', () => {
    expect(toSignedPaise('+100')).toBe('10000');
    expect(toSignedPaise('-100')).toBe('-10000');
    expect(toSignedPaise('\u2212100')).toBe('-10000');
    expect(toSignedPaise('100.50')).toBe('10050');
    expect(Number(toSignedPaise('+100')) + Number(toSignedPaise('-100'))).toBe(0);
    expect(Number(toSignedPaise('+100')) + Number(toSignedPaise('\u2212100'))).toBe(0);
  });

  it('validates signed inputs clearly', () => {
    expect(parseSignedIssue('+100')).toBeNull();
    expect(parseSignedIssue('-100')).toBeNull();
    expect(parseSignedIssue('\u2212100')).toBeNull();
    expect(parseSignedIssue('-')).toBeTruthy();
  });
});
