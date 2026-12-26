import {
  buildStarterTemplateCsv,
  GOAL_PRESETS,
  LEDGER_GROUP_OPTIONS,
  MOBILE_BUDGET_PRESETS,
  ONBOARDING_PERSONAS,
  STARTER_TEMPLATES,
  SUBTYPES_BY_LEDGER_GROUP,
  SUGGESTED_LEDGERS,
} from './starterData';

describe('onboarding starterData', () => {
  it('supports all 5 accounting ledger groups with sub-types', () => {
    expect(LEDGER_GROUP_OPTIONS.map((g) => g.value)).toEqual([
      'EXPENSE',
      'INCOME',
      'ASSET',
      'LIABILITY',
      'EQUITY',
    ]);
    for (const group of LEDGER_GROUP_OPTIONS) {
      expect(SUBTYPES_BY_LEDGER_GROUP[group.value].length).toBeGreaterThan(0);
    }
  });
  it('provides starter templates referencing valid suggested ledger ids', () => {
    const validIds = new Set(SUGGESTED_LEDGERS.map((l) => l.id));
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const pack of STARTER_TEMPLATES) {
      expect(pack.accounts.length).toBeGreaterThan(0);
      for (const ledgerId of pack.ledgerIds) {
        expect(validIds.has(ledgerId)).toBe(true);
      }
    }
  });

  it('generates valid CSV header and rows for POST /import/accounts', () => {
    const csv = buildStarterTemplateCsv('salaried');
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Name,Group,Type,Opening balance');
    expect(lines.some((line) => line.startsWith('Primary Savings Bank,Asset,Bank,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Credit Card,Liability,Credit card,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Salary,Income,salary,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Food & Dining,Expense,food,'))).toBe(true);
  });

  it('provides mobile onboarding personas referencing valid ledger ids', () => {
    const validIds = new Set(SUGGESTED_LEDGERS.map((l) => l.id));
    expect(ONBOARDING_PERSONAS.length).toBeGreaterThanOrEqual(4);
    expect(GOAL_PRESETS.length).toBeGreaterThan(0);
    expect(MOBILE_BUDGET_PRESETS.length).toBeGreaterThan(0);
    for (const persona of ONBOARDING_PERSONAS) {
      expect(persona.accounts.length).toBeGreaterThan(0);
      for (const id of persona.ledgerIds) {
        expect(validIds.has(id)).toBe(true);
      }
    }
  });
});
