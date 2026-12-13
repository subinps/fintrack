import {
  buildStarterTemplateCsv,
  STARTER_TEMPLATES,
  SUGGESTED_LEDGERS,
} from './starterData';

describe('onboarding starterData', () => {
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
});
