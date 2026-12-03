-- Shared expenses post into the owner's books: every member gets a person account
-- (receivable while they owe, payable once the owner owes them), and each expense
-- records the account the bill was paid from and the expense account it debits.

ALTER TABLE "SplitMember"
  ADD COLUMN "accountId" INTEGER;

ALTER TABLE "SplitExpense"
  ADD COLUMN "accountId" INTEGER,
  ADD COLUMN "categoryAccountId" INTEGER;

ALTER TABLE "SplitMember"
  ADD CONSTRAINT "SplitMember_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SplitExpense"
  ADD CONSTRAINT "SplitExpense_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "SplitExpense_categoryAccountId_fkey" FOREIGN KEY ("categoryAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
