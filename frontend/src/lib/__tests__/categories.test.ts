import { describe, expect, it } from 'vitest';
import { categoryLabel } from '../categories';

describe('categoryLabel (P3)', () => {
  it('uses catalog names for system categories', () => {
    expect(categoryLabel('mutual-fund')).toBe('Mutual Fund');
    expect(categoryLabel('food')).toBe('Food');
  });

  it('displays custom categories as entered, never title-cased', () => {
    expect(categoryLabel('QA-20261218-cat')).toBe('QA-20261218-cat');
    expect(categoryLabel('qa-20261218-cat')).toBe('qa-20261218-cat');
    expect(categoryLabel('Side Hustle & Co')).toBe('Side Hustle & Co');
  });

  it('falls back to Uncategorised for empty values', () => {
    expect(categoryLabel('')).toBe('Uncategorised');
    expect(categoryLabel(null)).toBe('Uncategorised');
    expect(categoryLabel('category')).toBe('Uncategorised');
  });
});
