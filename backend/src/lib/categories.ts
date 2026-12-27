/** One catalog for every category the app reasons about.
 *
 *  `Account.subType` and `Category.key` hold the canonical key (a slug such as
 *  `mutual-fund`); `Category.name` is only the label shown to people. Features
 *  (investments, credit cards, loans, liquid cash, receivables) match on the key,
 *  so a category carrying a `feature` is locked: renaming or deleting it would
 *  silently empty that feature. Duplicates are prevented by key, not by label,
 *  so "Mutual Fund", "mutual fund" and "mutual-fund" collapse to one row. */

export const CATEGORY_TYPES = ['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export interface CategoryDef {
    key: string;
    name: string;
    aliases?: string[];
    /** Feature that reads this key; set means the row is system and read-only. */
    feature?: string;
}

/** Sub types that only exist inside the ledger (quick-add accounts, imports). */
export const INTERNAL_SUBTYPES = new Set(['category']);

const CATALOG: Record<CategoryType, CategoryDef[]> = {
    ASSET: [
        { key: 'savings', name: 'Savings', aliases: ['bank', 'checking', 'savings account'], feature: 'Liquid cash' },
        { key: 'current', name: 'Current', aliases: ['current account'], feature: 'Liquid cash' },
        { key: 'wallet', name: 'Wallet', feature: 'Liquid cash' },
        { key: 'cash', name: 'Cash', aliases: ['cashbox', 'cash in hand'], feature: 'Liquid cash' },
        { key: 'stock', name: 'Stock', aliases: ['stocks', 'shares', 'equity shares'], feature: 'Investments' },
        { key: 'mutual-fund', name: 'Mutual Fund', aliases: ['mutual funds', 'mf', 'fund'], feature: 'Investments' },
        { key: 'crypto', name: 'Crypto', aliases: ['cryptocurrency', 'bitcoin'], feature: 'Investments' },
        { key: 'etf', name: 'ETF', feature: 'Investments' },
        { key: 'bond', name: 'Bond', aliases: ['bonds'], feature: 'Investments' },
        { key: 'gold', name: 'Gold', feature: 'Investments' },
        { key: 'fd', name: 'Fixed Deposit (FD)', aliases: ['fd', 'fixed deposit', 'fixed deposits', 'fixed-deposit', 'term deposit'], feature: 'Investments' },
        { key: 'pf', name: 'Provident Fund (PF)', aliases: ['pf', 'epf', 'ppf', 'provident fund', 'nps'], feature: 'Investments' },
        { key: 'other-investment', name: 'Other Investment', aliases: ['investment', 'investments', 'other'], feature: 'Investments' },
        { key: 'receivable', name: 'Receivable', aliases: ['receivables', 'amount receivable'], feature: 'Splits & receivables' },
        { key: 'property', name: 'Property', aliases: ['real estate'] },
        { key: 'vehicle', name: 'Vehicle', aliases: ['car'] },
        { key: 'other-asset', name: 'Other Asset', aliases: ['asset'] },
    ],
    LIABILITY: [
        { key: 'credit-card', name: 'Credit Card', aliases: ['credit card', 'creditcard', 'cc', 'card'], feature: 'Credit cards' },
        { key: 'loan', name: 'Loan', aliases: ['loans', 'debt', 'debts', 'borrowed'], feature: 'Debts & loans' },
        { key: 'mortgage', name: 'Mortgage', aliases: ['home loan', 'housing loan'], feature: 'Debts & loans' },
        { key: 'payable', name: 'Payable', aliases: ['payables', 'amount payable'] },
        { key: 'overdraft', name: 'Overdraft' },
        { key: 'other-liability', name: 'Other Liability', aliases: ['other'] },
    ],
    INCOME: [
        { key: 'salary', name: 'Salary', aliases: ['wage', 'wages', 'paycheck'] },
        { key: 'freelance', name: 'Freelance', aliases: ['contract'] },
        { key: 'business', name: 'Business' },
        { key: 'dividend', name: 'Dividend', aliases: ['dividends'] },
        { key: 'interest', name: 'Interest' },
        { key: 'rental', name: 'Rental', aliases: ['rent received', 'rental income'] },
        { key: 'refund', name: 'Refund', aliases: ['reimbursement'] },
        { key: 'gift', name: 'Gift' },
        { key: 'bonus', name: 'Bonus' },
        { key: 'grant', name: 'Grant' },
        { key: 'other-income', name: 'Other Income', aliases: ['other'] },
    ],
    EXPENSE: [
        { key: 'food', name: 'Food', aliases: ['dining', 'eating out'] },
        { key: 'groceries', name: 'Groceries', aliases: ['grocery'] },
        { key: 'rent', name: 'Rent' },
        { key: 'utilities', name: 'Utilities', aliases: ['utility', 'bills'] },
        { key: 'transportation', name: 'Transportation', aliases: ['transport', 'fuel', 'commute'] },
        { key: 'entertainment', name: 'Entertainment' },
        { key: 'health', name: 'Health', aliases: ['medical', 'healthcare'] },
        { key: 'shopping', name: 'Shopping' },
        { key: 'travel', name: 'Travel' },
        { key: 'education', name: 'Education', aliases: ['school', 'tuition'] },
        { key: 'insurance', name: 'Insurance', aliases: ['premium'] },
        { key: 'tax', name: 'Tax', aliases: ['taxes'] },
        { key: 'donation', name: 'Donation', aliases: ['charity'] },
        { key: 'subscriptions', name: 'Subscriptions', aliases: ['subscription'] },
        { key: 'personal-care', name: 'Personal Care', aliases: ['personal care'] },
        { key: 'home', name: 'Home', aliases: ['household', 'maintenance'] },
        { key: 'kids', name: 'Kids', aliases: ['children'] },
        { key: 'pets', name: 'Pets' },
        { key: 'other-expense', name: 'Other Expense', aliases: ['other', 'misc', 'miscellaneous'] },
    ],
    EQUITY: [
        { key: 'opening-balance', name: 'Opening Balance', feature: 'Opening balances', aliases: ['opening balance equity', 'opening balances', 'initial balance'] },
        { key: 'capital', name: 'Capital' },
        { key: 'retained-earnings', name: 'Retained Earnings' },
    ],
};

export const slug = (value: string): string =>
    value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const typeOf = (type: string): CategoryType | null =>
    (CATEGORY_TYPES as readonly string[]).includes(type) ? (type as CategoryType) : null;

const byKey = new Map<string, CategoryDef>();
const byAlias = new Map<string, CategoryDef>();
for (const type of CATEGORY_TYPES) {
    for (const def of CATALOG[type]) {
        byKey.set(`${type}:${def.key}`, def);
        for (const alias of [def.name, def.key, ...(def.aliases ?? [])]) {
            const scoped = `${type}:${slug(alias)}`;
            if (!byAlias.has(scoped)) byAlias.set(scoped, def);
        }
    }
}

/** The catalog row a value refers to, within one account type. */
export const findCategoryDef = (type: string, value: string | null | undefined): CategoryDef | null => {
    if (!value) return null;
    const normalised = slug(value);
    if (!normalised) return null;
    const scoped = typeOf(type);
    if (!scoped) return null;
    return byKey.get(`${scoped}:${normalised}`) ?? byAlias.get(`${scoped}:${normalised}`) ?? null;
};

/** Canonical key for a free-text sub type; unknown values keep their own slug. */
export const canonicalSubType = (type: string, value: string | null | undefined): string | null => {
    if (value === null || value === undefined) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    if (INTERNAL_SUBTYPES.has(slug(trimmed))) return slug(trimmed);
    return findCategoryDef(type, trimmed)?.key ?? slug(trimmed);
};

/** Label for a stored sub type or category key. */
export const subTypeLabel = (value: string | null | undefined): string => {
    if (!value) return 'Other';
    const normalised = slug(value);
    if (normalised === 'all-expenses') return 'All expenses';
    if (INTERNAL_SUBTYPES.has(normalised)) return 'Other';
    for (const type of CATEGORY_TYPES) {
        const def = byKey.get(`${type}:${normalised}`);
        if (def) return def.name;
    }
    return normalised.replace(/-+/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
};

/** Every spelling that should match a canonical key in a query filter. */
export const subTypesFor = (key: string): string[] =>
    [...new Set([key, slug(key), subTypeLabel(key), subTypeLabel(key).toLowerCase()])];

/** Alias spellings for several keys, for `subType: { in: ... }` filters. */
export const subTypesForKeys = (keys: string[]): string[] => {
    const values = new Set<string>();
    for (const type of CATEGORY_TYPES) {
        for (const def of CATALOG[type]) {
            if (!keys.includes(def.key)) continue;
            for (const alias of [def.key, def.name, ...(def.aliases ?? [])]) {
                values.add(alias);
                values.add(slug(alias));
            }
        }
    }
    return [...values];
};

/** Liquid asset spellings: the accounts every cash-flow and safe-to-spend figure reads. */
export const liquidSubTypes = (): string[] => subTypesForKeys(['savings', 'current', 'wallet', 'cash']);

/** True when a stored sub type belongs to one of the given keys, whatever its spelling. */
export const matchesAnyKey = (type: string, value: string | null | undefined, keys: string[]): boolean => {
    const def = findCategoryDef(type, value);
    const key = def?.key ?? (value ? slug(value) : null);
    return key !== null && keys.includes(key);
};

export const systemFeature = (type: string, key: string): string | null => {
    const def = byKey.get(`${type}:${slug(key)}`);
    return def?.feature ?? null;
};

export const isSystemCategory = (type: string, key: string): boolean => systemFeature(type, key) !== null;

/** Seeded starting set: label, key and lock for every type. */
export const defaultCategoryRows = (): { type: CategoryType; key: string; name: string; isSystem: boolean }[] =>
    CATEGORY_TYPES.flatMap((type) =>
        CATALOG[type].map((def) => ({ type, key: def.key, name: def.name, isSystem: Boolean(def.feature) })),
    );

/** Canonical keys one feature reads, e.g. `featureKeys('Investments')`. */
export const featureKeys = (feature: string): string[] =>
    CATEGORY_TYPES.flatMap((type) => CATALOG[type].filter((def) => def.feature === feature).map((def) => def.key));

/** A free-text name a client may post as a sub type, resolved to its label. */
export const canonicalLabel = (type: string, value: string | null | undefined): string | null => {
    const def = findCategoryDef(type, value);
    if (def) return def.name;
    if (!value || !String(value).trim()) return null;
    return String(value).trim();
};
