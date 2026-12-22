-- Add dynamic category tracking to budget lines
ALTER TABLE "BudgetLine" ADD COLUMN "categoryKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
