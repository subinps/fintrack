/** Mirrors backend/src/lib/categories.ts so offline data matches the server.
 *
 *  Accounts store the canonical key (`mutual-fund`); people read the label
 *  (`Mutual Fund`). A row with a `feature` is locked on the server because that
 *  feature filters on its key, so the app must not offer to rename or delete it.
 */

export type CategoryType = 'ASSET' | 'LIABILITY' | 'INCOME' | 'EXPENSE' | 'EQUITY';

export interface CategoryDef {
  key: string;
  name: string;
  feature?: string;
  aliases?: string[];
}

const CATALOG: Record<CategoryType, CategoryDef[]> = {
  ASSET: [
    { key: 'savings', name: 'Savings', feature: 'Liquid cash', aliases: ['Bank', 'Bank Account', 'Savings Account'] },
    { key: 'current', name: 'Current', feature: 'Liquid cash', aliases: ['Current Account'] },
    { key: 'wallet', name: 'Wallet', feature: 'Liquid cash', aliases: ['UPI', 'Paytm', 'PhonePe', 'GPay'] },
    { key: 'cash', name: 'Cash', feature: 'Liquid cash', aliases: ['Cash in Hand'] },
    { key: 'stock', name: 'Stock', feature: 'Investments', aliases: ['Stocks', 'Equity'] },
    { key: 'mutual-fund', name: 'Mutual Fund', feature: 'Investments', aliases: ['Mutual Funds', 'MF'] },
    { key: 'crypto', name: 'Crypto', feature: 'Investments', aliases: ['Cryptocurrency'] },
    { key: 'etf', name: 'ETF', feature: 'Investments', aliases: ['ETFs'] },
    { key: 'bond', name: 'Bond', feature: 'Investments', aliases: ['Bonds', 'Debenture'] },
    { key: 'gold', name: 'Gold', feature: 'Investments', aliases: ['SGB', 'Gold Bond'] },
    { key: 'fd', name: 'Fixed Deposit (FD)', feature: 'Investments', aliases: ['FD', 'Fixed Deposit', 'fixed-deposit', 'Term Deposit'] },
    { key: 'pf', name: 'Provident Fund (PF)', feature: 'Investments', aliases: ['PF', 'EPF', 'PPF', 'Provident Fund', 'NPS'] },
    { key: 'other-investment', name: 'Other Investment', feature: 'Investments', aliases: ['Investment'] },
    { key: 'receivable', name: 'Receivable', feature: 'Splits & receivables', aliases: ['Amount Receivable'] },
    { key: 'property', name: 'Property', aliases: ['Real Estate', 'House'] },
    { key: 'vehicle', name: 'Vehicle', aliases: ['Car', 'Bike'] },
    { key: 'other-asset', name: 'Other Asset', aliases: ['Other'] },
  ],
  LIABILITY: [
    { key: 'credit-card', name: 'Credit Card', feature: 'Credit cards', aliases: ['Credit Cards', 'Card'] },
    { key: 'loan', name: 'Loan', feature: 'Debts & loans', aliases: ['Personal Loan', 'Home Loan'] },
    { key: 'mortgage', name: 'Mortgage', feature: 'Debts & loans' },
    { key: 'payable', name: 'Payable', aliases: ['Amount Payable'] },
    { key: 'overdraft', name: 'Overdraft' },
    { key: 'other-liability', name: 'Other Liability', aliases: ['Other'] },
  ],
  INCOME: [
    { key: 'salary', name: 'Salary' },
    { key: 'freelance', name: 'Freelance' },
    { key: 'business', name: 'Business' },
    { key: 'dividend', name: 'Dividend' },
    { key: 'interest', name: 'Interest' },
    { key: 'rental', name: 'Rental' },
    { key: 'refund', name: 'Refund' },
    { key: 'gift', name: 'Gift' },
    { key: 'bonus', name: 'Bonus' },
    { key: 'grant', name: 'Grant' },
    { key: 'other-income', name: 'Other Income', aliases: ['Other'] },
  ],
  EXPENSE: [
    { key: 'food', name: 'Food' },
    { key: 'groceries', name: 'Groceries' },
    { key: 'rent', name: 'Rent' },
    { key: 'utilities', name: 'Utilities' },
    { key: 'transportation', name: 'Transportation' },
    { key: 'entertainment', name: 'Entertainment' },
    { key: 'health', name: 'Health' },
    { key: 'shopping', name: 'Shopping' },
    { key: 'travel', name: 'Travel' },
    { key: 'education', name: 'Education' },
    { key: 'insurance', name: 'Insurance' },
    { key: 'tax', name: 'Tax' },
    { key: 'donation', name: 'Donation' },
    { key: 'subscriptions', name: 'Subscriptions' },
    { key: 'personal-care', name: 'Personal Care' },
    { key: 'home', name: 'Home' },
    { key: 'kids', name: 'Kids' },
    { key: 'pets', name: 'Pets' },
    { key: 'other-expense', name: 'Other Expense', aliases: ['Other'] },
  ],
  EQUITY: [
    { key: 'opening-balance', name: 'Opening Balance', feature: 'Opening balances', aliases: ['Opening Balance Equity', 'Opening Balances', 'Initial Balance'] },
    { key: 'capital', name: 'Capital' },
    { key: 'retained-earnings', name: 'Retained Earnings' },
  ],
};

export const CATEGORY_TYPES: CategoryType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];

export const slugify = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const byKey = new Map<string, CategoryDef>();
const byAlias = new Map<string, CategoryDef>();
for (const type of CATEGORY_TYPES) {
  for (const def of CATALOG[type]) {
    byKey.set(`${type}:${def.key}`, def);
    for (const alias of [def.name, def.key, ...(def.aliases ?? [])]) {
      const scoped = `${type}:${slugify(alias)}`;
      if (!byAlias.has(scoped)) byAlias.set(scoped, def);
    }
  }
}

export const findCategoryDef = (type: string, value: string | null | undefined): CategoryDef | null => {
  if (!value) return null;
  const key = slugify(value);
  if (!key) return null;
  return byKey.get(`${type}:${key}`) ?? byAlias.get(`${type}:${key}`) ?? null;
};

/** Canonical key for a free-text sub type; unknown values keep their own slug. */
export const canonicalSubType = (type: string, value: string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return findCategoryDef(type, trimmed)?.key ?? slugify(trimmed);
};

/** Label for a stored key; unknown keys read as "Peer To Peer" rather than "peer-to-peer". */
export const categoryLabel = (value: string | null | undefined): string => {
  if (!value) return 'Uncategorised';
  const key = slugify(value);
  for (const type of CATEGORY_TYPES) {
    const def = byKey.get(`${type}:${key}`);
    if (def) return def.name;
  }
  return key.replace(/-+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
};

export const featureFor = (type: string, value: string | null | undefined): string | null =>
  byKey.get(`${type}:${slugify(value ?? '')}`)?.feature ?? null;

export const isSystemCategory = (type: string, value: string | null | undefined): boolean =>
  featureFor(type, value) !== null;

export type AccountCategoryKind = 'loan' | 'credit-card' | 'investment' | null;

/** Which category-specific term sheet applies when creating or editing an account. */
export const accountCategoryKind = (type: string, value: string | null | undefined): AccountCategoryKind => {
  const upper = type.toUpperCase();
  const feature = findCategoryDef(upper, value)?.feature ?? featureFor(upper, value);
  if (feature === 'Investments') return 'investment';
  if (feature === 'Credit cards') return 'credit-card';
  if (feature === 'Debts & loans') return 'loan';
  return null;
};

/** Reducing-balance monthly EMI in rupees (or null if principal/tenure missing). */
export const computeMonthlyEmi = (
  principalRupees: number,
  annualRatePercent: number,
  tenureMonths: number,
): number | null => {
  if (!Number.isFinite(principalRupees) || principalRupees <= 0) return null;
  if (!Number.isFinite(tenureMonths) || tenureMonths <= 0) return null;
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0) return null;
  const r = annualRatePercent / 100 / 12;
  if (r === 0) return Math.round(principalRupees / tenureMonths);
  const factor = Math.pow(1 + r, tenureMonths);
  return Math.round((principalRupees * r * factor) / (factor - 1));
};

/** The one equity account every opening balance posts against. */
export const OPENING_BALANCE_ACCOUNT = 'Opening Balance Equity';
export const OPENING_BALANCE_KEY = 'opening-balance';

/** Seeded chart of accounts: one row per catalog entry, keys included. */
export const defaultCategoryRows = (): { key: string; name: string; type: CategoryType; isSystem: boolean }[] =>
  CATEGORY_TYPES.flatMap((type) =>
    CATALOG[type].map((def) => ({ key: def.key, name: def.name, type, isSystem: Boolean(def.feature) })),
  );
