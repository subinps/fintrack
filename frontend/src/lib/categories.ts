/** Mirrors backend/src/lib/categories.ts for display and grouping.
 *
 *  Accounts store the canonical key (`mutual-fund`); people read the label
 *  (`Mutual Fund`). A row with a `feature` is locked in the backend because that
 *  feature filters on its key, so the UI must not offer to rename or delete it.
 */

export const CATEGORY_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export interface CategoryDef {
    key: string;
    name: string;
    feature?: string;
}

const CATALOG: Record<CategoryType, CategoryDef[]> = {
    ASSET: [
        { key: 'savings', name: 'Savings', feature: 'Liquid cash' },
        { key: 'current', name: 'Current', feature: 'Liquid cash' },
        { key: 'wallet', name: 'Wallet', feature: 'Liquid cash' },
        { key: 'cash', name: 'Cash', feature: 'Liquid cash' },
        { key: 'stock', name: 'Stock', feature: 'Investments' },
        { key: 'mutual-fund', name: 'Mutual Fund', feature: 'Investments' },
        { key: 'crypto', name: 'Crypto', feature: 'Investments' },
        { key: 'etf', name: 'ETF', feature: 'Investments' },
        { key: 'bond', name: 'Bond', feature: 'Investments' },
        { key: 'gold', name: 'Gold', feature: 'Investments' },
        { key: 'fd', name: 'Fixed Deposit (FD)', feature: 'Investments' },
        { key: 'pf', name: 'Provident Fund (PF)', feature: 'Investments' },
        { key: 'other-investment', name: 'Other Investment', feature: 'Investments' },
        { key: 'receivable', name: 'Receivable', feature: 'Splits & receivables' },
        { key: 'property', name: 'Property' },
        { key: 'vehicle', name: 'Vehicle' },
        { key: 'other-asset', name: 'Other Asset' },
    ],
    LIABILITY: [
        { key: 'credit-card', name: 'Credit Card', feature: 'Credit cards' },
        { key: 'loan', name: 'Loan', feature: 'Debts & loans' },
        { key: 'mortgage', name: 'Mortgage', feature: 'Debts & loans' },
        { key: 'payable', name: 'Payable' },
        { key: 'overdraft', name: 'Overdraft' },
        { key: 'other-liability', name: 'Other Liability' },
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
        { key: 'other-income', name: 'Other Income' },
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
        { key: 'other-expense', name: 'Other Expense' },
    ],
    EQUITY: [
        { key: 'opening-balance', name: 'Opening Balance', feature: 'Opening balances' },
        { key: 'capital', name: 'Capital' },
        { key: 'retained-earnings', name: 'Retained Earnings' },
    ],
};

export const slugify = (value: string): string =>
    value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const byKey = new Map<string, CategoryDef>();
for (const type of CATEGORY_TYPES) {
    for (const def of CATALOG[type]) byKey.set(`${type}:${def.key}`, def);
}

export const INVESTMENT_KEYS = ['stock', 'mutual-fund', 'crypto', 'etf', 'bond', 'gold', 'other-investment'];
export const LIQUID_KEYS = ['savings', 'current', 'wallet', 'cash'];
export const CARD_KEYS = ['credit-card'];
export const LOAN_KEYS = ['loan', 'mortgage'];
export const RECEIVABLE_KEYS = ['receivable'];

export type AccountCategoryKind = 'loan' | 'credit-card' | 'investment' | null;

/** Which category-specific term sheet applies when creating or editing an account. */
export const accountCategoryKind = (type: string, subType: string | null | undefined): AccountCategoryKind => {
    const upper = type.toUpperCase();
    if (upper === 'ASSET' && isOneOf(subType, INVESTMENT_KEYS)) return 'investment';
    if (upper === 'LIABILITY' && isOneOf(subType, CARD_KEYS)) return 'credit-card';
    if (upper === 'LIABILITY' && isOneOf(subType, LOAN_KEYS)) return 'loan';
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

export const categoryKey = (value: string | null | undefined): string => (value ? slugify(value) : '');

/**
 * Label for a stored key. System categories use their catalog name; custom
 * categories display as entered - never silently title-cased, so
 * "QA-20261218-cat" stays "QA-20261218-cat".
 */
export const categoryLabel = (value: string | null | undefined): string => {
    if (!value) return 'Uncategorised';
    const key = slugify(value);
    if (key === 'category') return 'Uncategorised';
    for (const type of CATEGORY_TYPES) {
        const def = byKey.get(`${type}:${key}`);
        if (def) return def.name;
    }
    return value === key ? key : value.trim();
};

export const featureFor = (type: string, value: string | null | undefined): string | null =>
    byKey.get(`${type}:${slugify(value ?? '')}`)?.feature ?? null;

export const isSystemCategory = (type: string, value: string | null | undefined): boolean =>
    featureFor(type, value) !== null;

export const isOneOf = (value: string | null | undefined, keys: string[]): boolean =>
    keys.includes(slugify(value ?? ''));

/** Starting names offered by the account form for a type. */
export const defaultCategoryNames = (type: string): string[] =>
    (CATALOG[type as CategoryType] ?? []).map((def) => def.name);
