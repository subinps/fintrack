import * as SecureStore from 'expo-secure-store';
import type { EnabledModules } from '../../lib/modulesLayout';

export const LEDGER_ONBOARDED_KEY = 'fynd.ledger_onboarded';

export async function readLedgerOnboarded(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(LEDGER_ONBOARDED_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function writeLedgerOnboarded(value: boolean): Promise<void> {
  try {
    if (value) {
      await SecureStore.setItemAsync(LEDGER_ONBOARDED_KEY, '1');
    } else {
      await SecureStore.deleteItemAsync(LEDGER_ONBOARDED_KEY);
    }
  } catch {
    // Ignore storage errors in sandboxed tests.
  }
}

export type LedgerCategoryType = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY';

export interface SuggestedLedgerItem {
  id: string;
  name: string;
  type: LedgerCategoryType;
  subType: string;
  group: 'Income' | 'Food & Daily' | 'Bills & Life' | 'Custom';
  openingBalance?: string;
}

export const LEDGER_GROUP_OPTIONS: { value: LedgerCategoryType; label: string; hint: string }[] = [
  { value: 'EXPENSE', label: 'Expense', hint: 'Day-to-day spending categories' },
  { value: 'INCOME', label: 'Income', hint: 'Salary, freelance, interest & receipts' },
  { value: 'ASSET', label: 'Asset', hint: 'Receivables, property, deposits & pots' },
  { value: 'LIABILITY', label: 'Liability', hint: 'Loans, payable dues & overdrafts' },
  { value: 'EQUITY', label: 'Equity', hint: 'Opening balances, capital & reserves' },
];

export const SUBTYPES_BY_LEDGER_GROUP: Record<LedgerCategoryType, { value: string; label: string }[]> = {
  EXPENSE: [
    { value: 'food', label: 'Food & Dining' },
    { value: 'groceries', label: 'Groceries' },
    { value: 'rent', label: 'Rent' },
    { value: 'utilities', label: 'Utilities' },
    { value: 'transportation', label: 'Transportation' },
    { value: 'subscriptions', label: 'Subscriptions' },
    { value: 'health', label: 'Health' },
    { value: 'shopping', label: 'Shopping' },
    { value: 'entertainment', label: 'Entertainment' },
    { value: 'travel', label: 'Travel' },
    { value: 'education', label: 'Education' },
    { value: 'insurance', label: 'Insurance' },
    { value: 'tax', label: 'Tax' },
    { value: 'donation', label: 'Donation' },
    { value: 'personal-care', label: 'Personal Care' },
    { value: 'home', label: 'Home' },
    { value: 'kids', label: 'Kids' },
    { value: 'pets', label: 'Pets' },
    { value: 'other-expense', label: 'Other Expense' },
  ],
  INCOME: [
    { value: 'salary', label: 'Salary' },
    { value: 'freelance', label: 'Freelance' },
    { value: 'business', label: 'Business' },
    { value: 'dividend', label: 'Dividend' },
    { value: 'interest', label: 'Interest' },
    { value: 'rental', label: 'Rental' },
    { value: 'refund', label: 'Refund' },
    { value: 'gift', label: 'Gift' },
    { value: 'bonus', label: 'Bonus' },
    { value: 'grant', label: 'Grant' },
    { value: 'other-income', label: 'Other Income' },
  ],
  ASSET: [
    { value: 'savings', label: 'Savings' },
    { value: 'current', label: 'Current' },
    { value: 'wallet', label: 'Wallet' },
    { value: 'cash', label: 'Cash' },
    { value: 'receivable', label: 'Receivable' },
    { value: 'property', label: 'Property' },
    { value: 'vehicle', label: 'Vehicle' },
    { value: 'stock', label: 'Stock' },
    { value: 'mutual-fund', label: 'Mutual Fund' },
    { value: 'etf', label: 'ETF' },
    { value: 'bond', label: 'Bond' },
    { value: 'gold', label: 'Gold' },
    { value: 'crypto', label: 'Crypto' },
    { value: 'other-asset', label: 'Other Asset' },
  ],
  LIABILITY: [
    { value: 'credit-card', label: 'Credit Card' },
    { value: 'loan', label: 'Loan' },
    { value: 'mortgage', label: 'Mortgage' },
    { value: 'payable', label: 'Payable' },
    { value: 'overdraft', label: 'Overdraft' },
    { value: 'other-liability', label: 'Other Liability' },
  ],
  EQUITY: [
    { value: 'opening-balance', label: 'Opening Balance' },
    { value: 'capital', label: 'Capital' },
    { value: 'retained-earnings', label: 'Retained Earnings' },
  ],
};

export const SUGGESTED_LEDGERS: SuggestedLedgerItem[] = [
  { id: 'inc-salary', name: 'Salary', type: 'INCOME', subType: 'salary', group: 'Income' },
  { id: 'inc-freelance', name: 'Freelance', type: 'INCOME', subType: 'freelance', group: 'Income' },
  { id: 'inc-interest', name: 'Interest', type: 'INCOME', subType: 'interest', group: 'Income' },
  { id: 'inc-bonus', name: 'Bonus', type: 'INCOME', subType: 'bonus', group: 'Income' },
  { id: 'inc-dividend', name: 'Dividend', type: 'INCOME', subType: 'dividend', group: 'Income' },
  { id: 'inc-rental', name: 'Rental Income', type: 'INCOME', subType: 'rental', group: 'Income' },
  { id: 'inc-refund', name: 'Cashback & Refunds', type: 'INCOME', subType: 'refund', group: 'Income' },

  { id: 'exp-food', name: 'Food & Dining', type: 'EXPENSE', subType: 'food', group: 'Food & Daily' },
  { id: 'exp-groceries', name: 'Groceries', type: 'EXPENSE', subType: 'groceries', group: 'Food & Daily' },
  { id: 'exp-coffee', name: 'Coffee & Cafes', type: 'EXPENSE', subType: 'food', group: 'Food & Daily' },
  { id: 'exp-transport', name: 'Transport & Fuel', type: 'EXPENSE', subType: 'transportation', group: 'Food & Daily' },
  { id: 'exp-shopping', name: 'Shopping', type: 'EXPENSE', subType: 'shopping', group: 'Food & Daily' },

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
  creditLimit?: string;
  dueDay?: string;
}

export type PersonaId = 'salaried' | 'freelancer' | 'household' | 'student' | 'blank';

export interface MobileOnboardingPersona {
  id: PersonaId;
  name: string;
  tagline: string;
  badge: string;
  accounts: Omit<OnboardingBankDraft, 'key'>[];
  ledgerIds: string[];
  modules: EnabledModules;
  suggestedMonthlyBudget: number;
  defaultGoal: { name: string; target: string } | null;
}

export const ONBOARDING_PERSONAS: MobileOnboardingPersona[] = [
  {
    id: 'salaried',
    name: 'Salaried',
    tagline: 'Salary, daily spend, credit cards, SIPs & monthly budget.',
    badge: 'Most popular',
    accounts: [
      { name: 'Primary Savings Bank', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'wallet', balance: '' },
      { name: 'Credit Card', subType: 'credit-card', balance: '', creditLimit: '', dueDay: '' },
    ],
    ledgerIds: [
      'inc-salary', 'inc-interest', 'inc-refund',
      'exp-food', 'exp-groceries', 'exp-transport', 'exp-shopping',
      'exp-rent', 'exp-utilities', 'exp-subscriptions', 'exp-health',
    ],
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      splits: true,
      reports: true,
      automation: true,
    },
    suggestedMonthlyBudget: 40000,
    defaultGoal: { name: 'Emergency Fund', target: '200000' },
  },
  {
    id: 'freelancer',
    name: 'Freelancer / Solo',
    tagline: 'Client current account, personal savings, work costs & tax.',
    badge: 'Work & life',
    accounts: [
      { name: 'Business Current Account', subType: 'current', balance: '' },
      { name: 'Personal Savings', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'wallet', balance: '' },
    ],
    ledgerIds: [
      'inc-freelance', 'inc-interest', 'inc-dividend',
      'exp-food', 'exp-transport', 'exp-utilities', 'exp-subscriptions', 'exp-travel',
    ],
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      splits: false,
      reports: true,
      automation: true,
    },
    suggestedMonthlyBudget: 60000,
    defaultGoal: { name: 'Tax Reserve', target: '150000' },
  },
  {
    id: 'household',
    name: 'Family & Household',
    tagline: 'Shared bills, groceries, insurance, education & savings goals.',
    badge: 'Calm & clear',
    accounts: [
      { name: 'Household Savings', subType: 'savings', balance: '' },
      { name: 'Cash at Home', subType: 'cash', balance: '' },
    ],
    ledgerIds: [
      'inc-salary', 'inc-bonus', 'inc-interest',
      'exp-food', 'exp-groceries', 'exp-rent', 'exp-utilities', 'exp-health', 'exp-insurance', 'exp-education',
    ],
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      splits: true,
      reports: true,
      automation: false,
    },
    suggestedMonthlyBudget: 75000,
    defaultGoal: { name: 'Family Cushion', target: '300000' },
  },
  {
    id: 'student',
    name: 'Student / Minimal',
    tagline: 'Just bank, cash & daily spend. Zero clutter, start fast.',
    badge: 'Fastest start',
    accounts: [
      { name: 'Main Bank Account', subType: 'savings', balance: '' },
      { name: 'Cash', subType: 'cash', balance: '' },
    ],
    ledgerIds: ['inc-refund', 'exp-food', 'exp-groceries', 'exp-transport', 'exp-subscriptions'],
    modules: {
      budgets: true,
      investments: false,
      debts: false,
      splits: true,
      reports: false,
      automation: false,
    },
    suggestedMonthlyBudget: 15000,
    defaultGoal: { name: 'Travel Fund', target: '25000' },
  },
  {
    id: 'blank',
    name: 'Start blank',
    tagline: 'Pick only the accounts, categories & tools you want.',
    badge: 'Custom',
    accounts: [{ name: 'Main Bank Account', subType: 'savings', balance: '' }],
    ledgerIds: ['inc-salary', 'exp-food', 'exp-groceries', 'exp-rent'],
    modules: {
      budgets: true,
      investments: false,
      debts: false,
      splits: false,
      reports: false,
      automation: false,
    },
    suggestedMonthlyBudget: 30000,
    defaultGoal: null,
  },
];

export const GOAL_PRESETS: { name: string; target: string }[] = [
  { name: 'Emergency Fund', target: '200000' },
  { name: 'Travel Fund', target: '50000' },
  { name: 'New Gadget', target: '80000' },
  { name: 'Home Fund', target: '1000000' },
];

export const MOBILE_BUDGET_PRESETS = [15000, 25000, 40000, 60000, 100000] as const;

export interface OnboardingInvestmentDraft {
  key: string;
  name: string;
  subType: 'stock' | 'mutual-fund' | 'etf' | 'crypto' | 'bond' | 'gold' | 'other-investment';
  symbol: string;
  units: string;
  amount: string;
}

export interface StarterTemplatePack {
  id: 'salaried' | 'freelancer' | 'household' | 'minimalist';
  name: string;
  tagline: string;
  accounts: Omit<OnboardingBankDraft, 'key'>[];
  ledgerIds: string[];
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
  },
];

export const BANK_SUGGESTIONS: { label: string; subType: OnboardingBankDraft['subType'] }[] = [
  { label: 'HDFC Savings', subType: 'savings' },
  { label: 'SBI Savings', subType: 'savings' },
  { label: 'ICICI Savings', subType: 'savings' },
  { label: 'Axis Savings', subType: 'savings' },
  { label: 'UPI Wallet', subType: 'wallet' },
  { label: 'Cash', subType: 'cash' },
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
 * Generates a starter CSV matching POST /import/accounts (`Name,Group,Type,Opening balance`).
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
