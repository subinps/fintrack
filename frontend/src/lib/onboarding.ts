import type { WebModuleId } from './ui-prefs';

export const ONBOARDED_STORAGE_KEY = 'fynd:onboarded';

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
  bucket?: 'needs' | 'wants' | 'savings';
}

export const SUGGESTED_LEDGERS: SuggestedLedgerItem[] = [
  // Income
  { id: 'inc-salary', name: 'Salary', type: 'INCOME', subType: 'salary', group: 'Income' },
  { id: 'inc-freelance', name: 'Freelance', type: 'INCOME', subType: 'freelance', group: 'Income' },
  { id: 'inc-business', name: 'Business Income', type: 'INCOME', subType: 'business', group: 'Income' },
  { id: 'inc-interest', name: 'Interest', type: 'INCOME', subType: 'interest', group: 'Income' },
  { id: 'inc-bonus', name: 'Bonus', type: 'INCOME', subType: 'bonus', group: 'Income' },
  { id: 'inc-dividend', name: 'Dividend', type: 'INCOME', subType: 'dividend', group: 'Income' },
  { id: 'inc-rental', name: 'Rental Income', type: 'INCOME', subType: 'rental', group: 'Income' },
  { id: 'inc-refund', name: 'Cashback & Refunds', type: 'INCOME', subType: 'refund', group: 'Income' },
  { id: 'inc-gift', name: 'Allowance & Gifts', type: 'INCOME', subType: 'gift', group: 'Income' },
  // Food & Daily
  { id: 'exp-food', name: 'Food & Dining', type: 'EXPENSE', subType: 'food', group: 'Food & Daily', bucket: 'wants' },
  { id: 'exp-groceries', name: 'Groceries', type: 'EXPENSE', subType: 'groceries', group: 'Food & Daily', bucket: 'needs' },
  { id: 'exp-coffee', name: 'Coffee & Cafes', type: 'EXPENSE', subType: 'food', group: 'Food & Daily', bucket: 'wants' },
  { id: 'exp-transport', name: 'Transport & Fuel', type: 'EXPENSE', subType: 'transportation', group: 'Food & Daily', bucket: 'needs' },
  { id: 'exp-shopping', name: 'Shopping', type: 'EXPENSE', subType: 'shopping', group: 'Food & Daily', bucket: 'wants' },
  // Bills & Life
  { id: 'exp-rent', name: 'Rent', type: 'EXPENSE', subType: 'rent', group: 'Bills & Life', bucket: 'needs' },
  { id: 'exp-utilities', name: 'Utilities', type: 'EXPENSE', subType: 'utilities', group: 'Bills & Life', bucket: 'needs' },
  { id: 'exp-subscriptions', name: 'Subscriptions', type: 'EXPENSE', subType: 'subscriptions', group: 'Bills & Life', bucket: 'wants' },
  { id: 'exp-health', name: 'Health & Pharmacy', type: 'EXPENSE', subType: 'health', group: 'Bills & Life', bucket: 'needs' },
  { id: 'exp-entertainment', name: 'Entertainment', type: 'EXPENSE', subType: 'entertainment', group: 'Bills & Life', bucket: 'wants' },
  { id: 'exp-travel', name: 'Travel', type: 'EXPENSE', subType: 'travel', group: 'Bills & Life', bucket: 'wants' },
  { id: 'exp-insurance', name: 'Insurance', type: 'EXPENSE', subType: 'insurance', group: 'Bills & Life', bucket: 'needs' },
  { id: 'exp-education', name: 'Education', type: 'EXPENSE', subType: 'education', group: 'Bills & Life', bucket: 'needs' },
  { id: 'exp-tax', name: 'Taxes & Filing', type: 'EXPENSE', subType: 'tax', group: 'Bills & Life', bucket: 'needs' },
];

export interface OnboardingBankDraft {
  key: string;
  name: string;
  subType: 'savings' | 'current' | 'wallet' | 'cash' | 'credit-card';
  balance: string;
  creditLimit?: string;
  dueDay?: string;
}

export interface OnboardingInvestmentDraft {
  key: string;
  name: string;
  subType: 'stock' | 'mutual-fund' | 'etf' | 'crypto' | 'bond' | 'gold' | 'other-investment' | 'loan';
  symbol: string;
  units: string;
  amount: string;
  interestRate?: string;
}

export type PersonaId = 'salaried' | 'freelancer' | 'household' | 'student' | 'blank';

export interface StarterTemplatePack {
  id: 'salaried' | 'freelancer' | 'household' | 'minimalist';
  name: string;
  tagline: string;
  accounts: Omit<OnboardingBankDraft, 'key'>[];
  ledgerIds: string[];
  investments: Omit<OnboardingInvestmentDraft, 'key'>[];
}

export interface OnboardingPersona {
  id: PersonaId;
  name: string;
  tagline: string;
  badge: string;
  accounts: Omit<OnboardingBankDraft, 'key'>[];
  ledgerIds: string[];
  modules: Record<WebModuleId, boolean>;
  suggestedMonthlyIncome: string;
  defaultGoal: { name: string; target: string } | null;
}

export const ONBOARDING_PERSONAS: OnboardingPersona[] = [
  {
    id: 'salaried',
    name: 'Salaried',
    tagline: 'Salary, everyday spending, credit cards, SIPs & monthly budgets.',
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
      shared: true,
      recurring: true,
      insights: true,
      tax: true,
      ai: true,
    },
    suggestedMonthlyIncome: '75000',
    defaultGoal: { name: 'Emergency Fund', target: '200000' },
  },
  {
    id: 'freelancer',
    name: 'Freelancer / Solo',
    tagline: 'Client current account, personal savings, irregular income & tax.',
    badge: 'Work & personal',
    accounts: [
      { name: 'Business Current Account', subType: 'current', balance: '' },
      { name: 'Personal Savings', subType: 'savings', balance: '' },
      { name: 'Cash Wallet', subType: 'wallet', balance: '' },
    ],
    ledgerIds: [
      'inc-freelance', 'inc-business', 'inc-interest', 'inc-dividend',
      'exp-food', 'exp-transport', 'exp-utilities', 'exp-subscriptions', 'exp-travel', 'exp-tax',
    ],
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      shared: false,
      recurring: true,
      insights: true,
      tax: true,
      ai: true,
    },
    suggestedMonthlyIncome: '120000',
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
      shared: true,
      recurring: true,
      insights: true,
      tax: false,
      ai: true,
    },
    suggestedMonthlyIncome: '150000',
    defaultGoal: { name: 'Family Cushion', target: '300000' },
  },
  {
    id: 'student',
    name: 'Student / Minimal',
    tagline: 'Just 2 accounts and daily expenses. Zero clutter, start in seconds.',
    badge: 'Fastest start',
    accounts: [
      { name: 'Main Bank Account', subType: 'savings', balance: '' },
      { name: 'Cash', subType: 'cash', balance: '' },
    ],
    ledgerIds: ['inc-gift', 'inc-refund', 'exp-food', 'exp-groceries', 'exp-transport', 'exp-subscriptions'],
    modules: {
      budgets: true,
      investments: false,
      debts: false,
      shared: true,
      recurring: false,
      insights: true,
      tax: false,
      ai: true,
    },
    suggestedMonthlyIncome: '25000',
    defaultGoal: { name: 'Travel Fund', target: '25000' },
  },
  {
    id: 'blank',
    name: 'Start blank',
    tagline: 'Pick only the accounts, categories & tools you want from scratch.',
    badge: 'Custom',
    accounts: [{ name: 'Main Bank Account', subType: 'savings', balance: '' }],
    ledgerIds: ['inc-salary', 'exp-food', 'exp-groceries', 'exp-rent'],
    modules: {
      budgets: true,
      investments: false,
      debts: false,
      shared: false,
      recurring: false,
      insights: true,
      tax: false,
      ai: true,
    },
    suggestedMonthlyIncome: '',
    defaultGoal: null,
  },
];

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
  { label: 'Axis Savings', subType: 'savings' },
  { label: 'Kotak Savings', subType: 'savings' },
  { label: 'UPI Wallet', subType: 'wallet' },
  { label: 'Cash', subType: 'cash' },
  { label: 'Credit Card', subType: 'credit-card' },
];

export const INVESTMENT_SUGGESTIONS: {
  name: string;
  subType: OnboardingInvestmentDraft['subType'];
  symbol: string;
  hint: string;
}[] = [
  { name: 'Nifty 50 Index Fund', subType: 'mutual-fund', symbol: '', hint: 'Mutual fund' },
  { name: 'Emergency FD / Bond', subType: 'bond', symbol: '', hint: 'Fixed deposit' },
  { name: 'Sovereign Gold', subType: 'gold', symbol: '', hint: 'Gold' },
  { name: 'Reliance Industries', subType: 'stock', symbol: 'RELIANCE.NS', hint: 'Stock' },
  { name: 'Home / Car Loan', subType: 'loan', symbol: '', hint: 'Liability' },
];

export const INCOME_PRESETS: { label: string; value: string }[] = [
  { label: '₹25k', value: '25000' },
  { label: '₹50k', value: '50000' },
  { label: '₹75k', value: '75000' },
  { label: '₹1.2L', value: '120000' },
  { label: '₹2L', value: '200000' },
];

export const GOAL_PRESETS: { name: string; target: string; hint: string }[] = [
  { name: 'Emergency Fund', target: '200000', hint: '6 months buffer' },
  { name: 'Travel Fund', target: '50000', hint: 'Next getaway' },
  { name: 'New Gadget', target: '80000', hint: 'Phone or laptop' },
  { name: 'Home Downpayment', target: '1000000', hint: 'Long-term goal' },
];

export const COMMON_TIMEZONES: { value: string; label: string }[] = [
  { value: 'Asia/Kolkata', label: 'India (IST, UTC+5:30)' },
  { value: 'Asia/Dubai', label: 'Dubai (GST, UTC+4)' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT, UTC+8)' },
  { value: 'Europe/London', label: 'London (GMT/BST)' },
  { value: 'America/New_York', label: 'New York (ET)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (PT)' },
  { value: 'UTC', label: 'UTC' },
];

export interface StarterBudgetAllocation {
  needsPaise: string;
  wantsPaise: string;
  savingsPaise: string;
  needsPercent: number;
  wantsPercent: number;
  savingsPercent: number;
}

/**
 * Computes a calm 50/30/20 starter budget split in integer paise from monthly income in rupees.
 */
export function buildStarterBudgetAllocation(monthlyIncomeRupees: string): StarterBudgetAllocation | null {
  const cleaned = monthlyIncomeRupees.replace(/,/g, '').trim();
  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  const totalPaise = Math.round(value * 100);
  const needs = Math.round(totalPaise * 0.5);
  const wants = Math.round(totalPaise * 0.3);
  const savings = Math.max(0, totalPaise - needs - wants);
  return {
    needsPaise: String(needs),
    wantsPaise: String(wants),
    savingsPaise: String(savings),
    needsPercent: 50,
    wantsPercent: 30,
    savingsPercent: 20,
  };
}

export function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function currentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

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
