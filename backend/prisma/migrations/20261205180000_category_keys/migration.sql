-- Categories get a canonical key so a feature (investments, credit cards, loans,
-- liquid cash, receivables) matches one row no matter which screen created it.
-- Also repairs what the old auto-create left behind: "Mutual Fund" next to
-- "mutual-fund", "Bank" next to "bank", and account sub types in either spelling.

-- Duplicates are prevented by key from here on, so the label loses its unique rule.
DROP INDEX IF EXISTS "Category_userId_type_name_key";

ALTER TABLE "Category" ADD COLUMN "key" TEXT;
ALTER TABLE "Category" ADD COLUMN "isSystem" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Category"
SET "key" = trim(both '-' from regexp_replace(lower("name"), '[^a-z0-9]+', '-', 'g'));

-- Keys a feature reads: fixed label, locked row.
UPDATE "Category" c
SET "key" = v.key, "name" = v.name, "isSystem" = true
FROM (VALUES
    ('ASSET', 'savings', 'Savings'),
    ('ASSET', 'current', 'Current'),
    ('ASSET', 'wallet', 'Wallet'),
    ('ASSET', 'cash', 'Cash'),
    ('ASSET', 'stock', 'Stock'),
    ('ASSET', 'mutual-fund', 'Mutual Fund'),
    ('ASSET', 'crypto', 'Crypto'),
    ('ASSET', 'etf', 'ETF'),
    ('ASSET', 'bond', 'Bond'),
    ('ASSET', 'gold', 'Gold'),
    ('ASSET', 'other-investment', 'Other Investment'),
    ('ASSET', 'receivable', 'Receivable'),
    ('LIABILITY', 'credit-card', 'Credit Card'),
    ('LIABILITY', 'loan', 'Loan'),
    ('LIABILITY', 'mortgage', 'Mortgage')
) AS v(type, key, name)
WHERE c."type" = v.type AND c."key" = v.key;

-- Account sub types: every alias spelling collapses onto the canonical key.
UPDATE "Account" a
SET "subType" = m.key
FROM (VALUES
    ('ASSET', 'savings', 'savings'), ('ASSET', 'bank', 'savings'), ('ASSET', 'checking', 'savings'), ('ASSET', 'savings-account', 'savings'),
    ('ASSET', 'current', 'current'), ('ASSET', 'current-account', 'current'),
    ('ASSET', 'wallet', 'wallet'),
    ('ASSET', 'cash', 'cash'), ('ASSET', 'cashbox', 'cash'), ('ASSET', 'cash-in-hand', 'cash'),
    ('ASSET', 'stock', 'stock'), ('ASSET', 'stocks', 'stock'), ('ASSET', 'shares', 'stock'), ('ASSET', 'equity-shares', 'stock'),
    ('ASSET', 'mutual-fund', 'mutual-fund'), ('ASSET', 'mutual-funds', 'mutual-fund'), ('ASSET', 'mf', 'mutual-fund'), ('ASSET', 'fund', 'mutual-fund'),
    ('ASSET', 'crypto', 'crypto'), ('ASSET', 'cryptocurrency', 'crypto'), ('ASSET', 'bitcoin', 'crypto'),
    ('ASSET', 'etf', 'etf'),
    ('ASSET', 'bond', 'bond'), ('ASSET', 'bonds', 'bond'),
    ('ASSET', 'gold', 'gold'),
    ('ASSET', 'other-investment', 'other-investment'), ('ASSET', 'investment', 'other-investment'), ('ASSET', 'investments', 'other-investment'),
    ('ASSET', 'receivable', 'receivable'), ('ASSET', 'receivables', 'receivable'), ('ASSET', 'amount-receivable', 'receivable'),
    ('ASSET', 'property', 'property'), ('ASSET', 'real-estate', 'property'),
    ('ASSET', 'vehicle', 'vehicle'), ('ASSET', 'car', 'vehicle'),
    ('ASSET', 'other-asset', 'other-asset'), ('ASSET', 'asset', 'other-asset'), ('ASSET', 'other', 'other-asset'),
    ('LIABILITY', 'credit-card', 'credit-card'), ('LIABILITY', 'creditcard', 'credit-card'), ('LIABILITY', 'cc', 'credit-card'), ('LIABILITY', 'card', 'credit-card'),
    ('LIABILITY', 'loan', 'loan'), ('LIABILITY', 'loans', 'loan'), ('LIABILITY', 'debt', 'loan'), ('LIABILITY', 'debts', 'loan'), ('LIABILITY', 'borrowed', 'loan'),
    ('LIABILITY', 'mortgage', 'mortgage'), ('LIABILITY', 'home-loan', 'mortgage'), ('LIABILITY', 'housing-loan', 'mortgage'),
    ('LIABILITY', 'payable', 'payable'), ('LIABILITY', 'payables', 'payable'), ('LIABILITY', 'amount-payable', 'payable'),
    ('LIABILITY', 'overdraft', 'overdraft'),
    ('LIABILITY', 'other-liability', 'other-liability'), ('LIABILITY', 'other', 'other-liability'),
    ('INCOME', 'salary', 'salary'), ('INCOME', 'wage', 'salary'), ('INCOME', 'wages', 'salary'), ('INCOME', 'paycheck', 'salary'),
    ('INCOME', 'freelance', 'freelance'), ('INCOME', 'contract', 'freelance'),
    ('INCOME', 'business', 'business'),
    ('INCOME', 'dividend', 'dividend'), ('INCOME', 'dividends', 'dividend'),
    ('INCOME', 'interest', 'interest'),
    ('INCOME', 'rental', 'rental'), ('INCOME', 'rent-received', 'rental'), ('INCOME', 'rental-income', 'rental'),
    ('INCOME', 'refund', 'refund'), ('INCOME', 'reimbursement', 'refund'),
    ('INCOME', 'gift', 'gift'), ('INCOME', 'bonus', 'bonus'), ('INCOME', 'grant', 'grant'),
    ('INCOME', 'other-income', 'other-income'), ('INCOME', 'other', 'other-income'),
    ('EXPENSE', 'food', 'food'), ('EXPENSE', 'dining', 'food'), ('EXPENSE', 'eating-out', 'food'),
    ('EXPENSE', 'groceries', 'groceries'), ('EXPENSE', 'grocery', 'groceries'),
    ('EXPENSE', 'rent', 'rent'),
    ('EXPENSE', 'utilities', 'utilities'), ('EXPENSE', 'utility', 'utilities'), ('EXPENSE', 'bills', 'utilities'),
    ('EXPENSE', 'transportation', 'transportation'), ('EXPENSE', 'transport', 'transportation'), ('EXPENSE', 'fuel', 'transportation'), ('EXPENSE', 'commute', 'transportation'),
    ('EXPENSE', 'entertainment', 'entertainment'),
    ('EXPENSE', 'health', 'health'), ('EXPENSE', 'medical', 'health'), ('EXPENSE', 'healthcare', 'health'),
    ('EXPENSE', 'shopping', 'shopping'),
    ('EXPENSE', 'travel', 'travel'),
    ('EXPENSE', 'education', 'education'), ('EXPENSE', 'school', 'education'), ('EXPENSE', 'tuition', 'education'),
    ('EXPENSE', 'insurance', 'insurance'), ('EXPENSE', 'premium', 'insurance'),
    ('EXPENSE', 'tax', 'tax'), ('EXPENSE', 'taxes', 'tax'),
    ('EXPENSE', 'donation', 'donation'), ('EXPENSE', 'charity', 'donation'),
    ('EXPENSE', 'subscriptions', 'subscriptions'), ('EXPENSE', 'subscription', 'subscriptions'),
    ('EXPENSE', 'personal-care', 'personal-care'),
    ('EXPENSE', 'home', 'home'), ('EXPENSE', 'household', 'home'), ('EXPENSE', 'maintenance', 'home'),
    ('EXPENSE', 'kids', 'kids'), ('EXPENSE', 'children', 'kids'),
    ('EXPENSE', 'pets', 'pets'),
    ('EXPENSE', 'other-expense', 'other-expense'), ('EXPENSE', 'other', 'other-expense'), ('EXPENSE', 'misc', 'other-expense'), ('EXPENSE', 'miscellaneous', 'other-expense'),
    ('EQUITY', 'opening-balance', 'opening-balance'), ('EQUITY', 'opening-balance-equity', 'opening-balance'), ('EQUITY', 'initial-balance', 'opening-balance'),
    ('EQUITY', 'capital', 'capital'),
    ('EQUITY', 'retained-earnings', 'retained-earnings')
) AS m(type, alias, key)
WHERE a."type" = m.type
  AND a."subType" IS NOT NULL
  AND trim(both '-' from regexp_replace(lower(a."subType"), '[^a-z0-9]+', '-', 'g')) = m.alias
  AND a."subType" <> m.key;

-- One row per user/type/key: the duplicate the other screen created goes away.
DELETE FROM "Category" c
USING "Category" d
WHERE c."userId" = d."userId"
  AND c."type" = d."type"
  AND c."key" = d."key"
  AND c."id" > d."id";

ALTER TABLE "Category" ALTER COLUMN "key" SET NOT NULL;

CREATE UNIQUE INDEX "Category_userId_type_key_key" ON "Category"("userId", "type", "key");
CREATE INDEX "Category_userId_type_idx" ON "Category"("userId", "type");
