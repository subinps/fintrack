export const ONBOARDED_STORAGE_KEY = 'fintrack:onboarded';

export function readWebOnboarded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ONBOARDED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeWebOnboarded(value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (value) window.localStorage.setItem(ONBOARDED_STORAGE_KEY, '1');
    else window.localStorage.removeItem(ONBOARDED_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export type LedgerCategoryType = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY';

export interface SuggestedLedgerItem {
  id: string;
  name: string;
  type: LedgerCategoryType;
  subType: string;
  group: 'Income' | 'Food & Daily' | 'Bills & Life' | 'Custom';
}

export const SUGGESTED_LEDGERS: SuggestedLedgerItem[] = [
  // Income
  { id: 'inc-salary', name: 'Salary', type: 'INCOME', subType: 'salary', group: 'Income' },
  { id: 'inc-freelance', name: 'Freelance', type: 'INCOME', subType: 'freelance', group: 'Income' },
  { id: 'inc-interest', name: 'Interest', type: 'INCOME', subType: 'interest', group: 'Income' },
  { id: 'inc-bonus', name: 'Bonus', type: 'INCOME', subType: 'bonus', group: 'Income' },
  { id: 'inc-dividend', name: 'Dividend', type: 'INCOME', subType: 'dividend', group: 'Income' },
  { id: 'inc-rental', name: 'Rental Income', type: 'INCOME', subType: 'rental', group: 'Income' },
  { id: 'inc-refund', name: 'Cashback & Refunds', type: 'INCOME', subType: 'refund', group: 'Income' },
  // Food & Daily
  { id: 'exp-food', name: 'Food & Dining', type: 'EXPENSE', subType: 'food', group: 'Food & Daily' },
  { id: 'exp-groceries', name: 'Groceries', type: 'EXPENSE', subType: 'groceries', group: 'Food & Daily' },
  { id: 'exp-coffee', name: 'Coffee & Cafes', type: 'EXPENSE', subType: 'food', group: 'Food & Daily' },
  { id: 'exp-transport', name: 'Transport & Fuel', type: 'EXPENSE', subType: 'transportation', group: 'Food & Daily' },
  { id: 'exp-shopping', name: 'Shopping', type: 'EXPENSE', subType: 'shopping', group: 'Food & Daily' },
  // Bills & Life
  { id: 'exp-rent', name: 'Rent', type: 'EXPENSE', subType: 'rent', group: 'Bills & Life' },
  { id: 'exp-utilities', name: 'Utilities', type: 'EXPENSE', subType: 'utilities', group: 'Bills & Life' },
  { id: 'exp-subscriptions', name: 'Subscriptions', type: 'EXPENSE', subType: 'subscriptions', group: 'Bills & Life' },
  { id: 'exp-health', name: 'Health & Pharmacy', type: 'EXPENSE', subType: 'health', group: 'Bills & Life' },
  { id: 'exp-entertainment', name: 'Entertainment', type: 'EXPENSE', subType: 'entertainment', group: 'Bills & Life' },
  { id: 'exp-travel', name: 'Travel', type: 'EXPENSE', subType: 'travel', group: 'Bills & Life' },
  { id: 'exp-insurance', name: 'Insurance', type: 'EXPENSE', subType: 'insurance', group: 'Bills & Life' },
  { id: 'exp-education', name: 'Education', type: 'EXPENSE', subType: 'education', group: 'Bills & Life' },
];

export interface OnboardingBankDraft {
  key: string;
  name: string;
  subType: 'savings' | 'current' | 'wallet' | 'cash' | 'credit-card';
  balance: string;
}

export interface OnboardingInvestmentDraft {
  key: string;
  name: string;
  subType: 'stock' | 'mutual-fund' | 'etf' | 'crypto' | 'bond' | 'gold' | 'other-investment';
  symbol: string;
  units: string;
  pricePerUnit: string;
}

export interface StarterTemplatePack {
  id: 'salaried' | 'freelancer' | 'household' | 'minimalist';
  name: string;
  tagline: string;
  accounts: Omit<OnboardingBankDraft, 'key'>[];
  ledgerIds: string[];
  investments: Omit<OnboardingInvestmentDraft, 'key'>[];
}

export const STARTER_TEMPLATES: StarterTemplatePack[] = [
  {
    id: 'salaried',
    name: 'Salaried Essentials',
    tagline: 'Primary bank, cash wallet, credit card & monthly salary/living ledgers',
    accounts: [
      { name: 'Primary Savings Bank', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'wallet', balance: '' },
      { name: 'Credit Card', subType: 'credit-card', balance: '' },
    ],
    ledgerIds: [
      'inc-salary', 'inc-interest', 'inc-refund',
      'exp-food', 'exp-groceries', 'exp-transport', 'exp-shopping',
      'exp-rent', 'exp-utilities', 'exp-subscriptions', 'exp-health',
    ],
    investments: [],
  },
  {
    id: 'freelancer',
    name: 'Freelancer / Solo',
    tagline: 'Client current account, personal savings, freelance income & ops costs',
    accounts: [
      { name: 'Business Current Account', subType: 'current', balance: '' },
      { name: 'Personal Savings', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'wallet', balance: '' },
    ],
    ledgerIds: [
      'inc-freelance', 'inc-interest', 'inc-dividend',
      'exp-food', 'exp-transport', 'exp-utilities', 'exp-subscriptions', 'exp-travel',
    ],
    investments: [],
  },
  {
    id: 'household',
    name: 'Family & Household',
    tagline: 'Shared household bank, groceries, utilities, health, education & insurance',
    accounts: [
      { name: 'Household Savings', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'cash', balance: '' },
    ],
    ledgerIds: [
      'inc-salary', 'inc-bonus', 'inc-interest',
      'exp-food', 'exp-groceries', 'exp-rent', 'exp-utilities', 'exp-health', 'exp-insurance', 'exp-education',
    ],
    investments: [],
  },
  {
    id: 'minimalist',
    name: 'Minimalist Basics',
    tagline: 'Just 2 accounts and the 5 most-used daily ledgers to start fast',
    accounts: [
      { name: 'Main Bank Account', subType: 'savings', balance: '' },
      { name: 'Cash', subType: 'cash', balance: '' },
    ],
    ledgerIds: ['inc-salary', 'exp-food', 'exp-groceries', 'exp-rent', 'exp-transport'],
    investments: [],
  },
];

export const BANK_SUGGESTIONS: { label: string; subType: OnboardingBankDraft['subType'] }[] = [
  { label: 'HDFC Savings', subType: 'savings' },
  { label: 'SBI Savings', subType: 'savings' },
  { label: 'ICICI Savings', subType: 'savings' },
  { label: 'Cash Wallet', subType: 'wallet' },
  { label: 'Credit Card', subType: 'credit-card' },
];

export const INVESTMENT_SUGGESTIONS: {
  name: string;
  subType: OnboardingInvestmentDraft['subType'];
  symbol: string;
}[] = [
  { name: 'Nifty 50 Index Fund', subType: 'mutual-fund', symbol: '' },
  { name: 'Emergency FD / Bond', subType: 'bond', symbol: '' },
  { name: 'Sovereign Gold', subType: 'gold', symbol: '' },
  { name: 'Reliance Industries', subType: 'stock', symbol: 'RELIANCE.NS' },
];

/**
 * Generates a CSV formatted strictly for POST /api/import/accounts (`Name,Group,Type,Opening balance`).
 */
export function buildStarterTemplateCsv(templateId: StarterTemplatePack['id']): string {
  const pack = STARTER_TEMPLATES.find((t) => t.id === templateId) ?? STARTER_TEMPLATES[0];
  const lines: string[] = ['Name,Group,Type,Opening balance'];
  const esc = (s: string) => (/[,"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

  for (const acc of pack.accounts) {
    const group = acc.subType === 'credit-card' ? 'Liability' : 'Asset';
    const kind =
      acc.subType === 'credit-card'
        ? 'Credit card'
        : acc.subType === 'wallet'
          ? 'Wallet'
          : acc.subType === 'cash'
            ? 'Cash'
            : 'Bank';
    lines.push(`${esc(acc.name)},${group},${kind},${acc.balance || '0'}`);
  }
  for (const ledgerId of pack.ledgerIds) {
    const item = SUGGESTED_LEDGERS.find((l) => l.id === ledgerId);
    if (!item) continue;
    const group = item.type === 'INCOME' ? 'Income' : 'Expense';
    lines.push(`${esc(item.name)},${group},${esc(item.subType)},0`);
  }
  return lines.join('\n');
}
