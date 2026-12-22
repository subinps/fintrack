import { describe, expect, it } from 'vitest';
import { planLineIssues, toPlanLinesPayload, type EditableBudgetLine } from '../budget-lines';

const line = (patch: Partial<EditableBudgetLine> = {}): EditableBudgetLine => ({
  accountIds: [1],
  label: 'Food',
  percent: '',
  target: '',
  rollover: false,
  cap: '',
  parentId: null,
  ...patch,
});

describe('planLineIssues (M53)', () => {
  it('accepts valid percent, target and cap values', () => {
    expect(planLineIssues([line({ percent: '25.5', target: '1,250.50', cap: '500' })])).toEqual([]);
  });

  it('reports distinct reasons for unparseable amounts', () => {
    const issues = planLineIssues([line({ target: '1.005', cap: 'abc' })]);
    expect(issues).toContainEqual({
      index: 0,
      field: 'target',
      message: 'Use at most two decimal places (paise).',
    });
    expect(issues).toContainEqual({ index: 0, field: 'cap', message: 'Enter a number, like 1,250.50.' });
  });

  it('rejects percent shares outside 0-100', () => {
    expect(planLineIssues([line({ percent: '120' })])).toEqual([
      { index: 0, field: 'percent', message: 'Percent shares need a share between 0 and 100.' },
    ]);
  });
});

describe('toPlanLinesPayload', () => {
  it('converts rupee fields to exact paise strings', () => {
    const payload = toPlanLinesPayload([line({ target: '499.50', cap: '10.05' })], 'FIXED');
    expect(payload[0].targetPaise).toBe('49950');
    expect(payload[0].rolloverCapPaise).toBe('1005');
  });

  it('keeps dynamic category lines without pinned accountIds', () => {
    const payload = toPlanLinesPayload(
      [line({ accountIds: [], categoryKeys: ['food', 'groceries'], label: '', target: '2500' })],
      'FIXED',
    );
    expect(payload).toHaveLength(1);
    expect(payload[0].accountIds).toEqual([]);
    expect(payload[0].categoryKeys).toEqual(['food', 'groceries']);
    expect(payload[0].targetPaise).toBe('250000');
  });
});
