-- A budget line can group several expense accounts.
ALTER TABLE "BudgetLine" ADD COLUMN "accountIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

UPDATE "BudgetLine"
SET "accountIds" = ARRAY["accountId"]
WHERE "accountId" IS NOT NULL;

ALTER TABLE "BudgetLine" DROP CONSTRAINT "BudgetLine_accountId_fkey";
DROP INDEX "BudgetLine_accountId_idx";
ALTER TABLE "BudgetLine" DROP COLUMN "accountId";
