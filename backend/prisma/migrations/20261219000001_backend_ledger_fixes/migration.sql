-- backend-ledger stream: C3/M60 soft deletes, M11 pre-void state, M18 split FKs,
-- M25 goal baseline, H1 recurring large-amount confirmation, M27 occurrence retry/lines, M45 account name+type uniqueness.
ALTER TABLE "Account" ADD COLUMN "deletedAt" TIMESTAMP(3);
CREATE INDEX "Account_userId_deletedAt_idx" ON "Account"("userId", "deletedAt");
ALTER TABLE "Account" ADD COLUMN "hardDeletedAt" TIMESTAMP(3);
-- Partial unique index: one ACTIVE account per (userId, name, type); archived rows may repeat.
-- Pre-index dedupe: rename exact duplicates (keep the lowest id) so index
-- creation cannot fail on boot against a database that already has two
-- active accounts with the same name+type. Renaming preserves history and
-- references; case-only variants ("Cash" vs "cash") do not violate this
-- index and remain a manual db:dedupe choice.
UPDATE "Account" a
SET "name" = a."name" || ' #' || a."id"
FROM (
    SELECT "id", ROW_NUMBER() OVER (PARTITION BY "userId", "name", "type" ORDER BY "id") AS rn
    FROM "Account"
    WHERE "deletedAt" IS NULL
) d
WHERE a."id" = d."id" AND d.rn > 1;
CREATE UNIQUE INDEX "Account_userId_name_type_active_key" ON "Account"("userId", "name", "type") WHERE "deletedAt" IS NULL;

ALTER TABLE "Transaction" ADD COLUMN "preVoidStatus" "TransactionStatus";
ALTER TABLE "Transaction" ADD COLUMN "voidedSplitLinks" JSONB;

ALTER TABLE "Goal" ADD COLUMN "baselineBalancePaise" BIGINT;
ALTER TABLE "Goal" ADD COLUMN "baselineAt" TIMESTAMP(3);

ALTER TABLE "RecurringRule" ADD COLUMN "confirmLargeAmount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RecurringOccurrence" ADD COLUMN "lines" JSONB;
ALTER TABLE "RecurringOccurrence" ADD COLUMN "retryCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "RecurringOccurrence" ADD COLUMN "lastAttemptAt" TIMESTAMP(3);

ALTER TABLE "SplitGroup" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- M18: dangling-reference sweep before adding FKs.
UPDATE "SplitExpense" SET "transactionId" = NULL WHERE "transactionId" IS NOT NULL AND "transactionId" NOT IN (SELECT "id" FROM "Transaction");
UPDATE "SplitShare" SET "transactionId" = NULL WHERE "transactionId" IS NOT NULL AND "transactionId" NOT IN (SELECT "id" FROM "Transaction");
UPDATE "SplitSettlement" SET "transactionId" = NULL, "accountId" = NULL WHERE "transactionId" IS NOT NULL AND "transactionId" NOT IN (SELECT "id" FROM "Transaction");
UPDATE "SplitSettlement" SET "counterTransactionId" = NULL, "counterAccountId" = NULL WHERE "counterTransactionId" IS NOT NULL AND "counterTransactionId" NOT IN (SELECT "id" FROM "Transaction");
UPDATE "SplitAdjustmentEntry" SET "transactionId" = NULL WHERE "transactionId" IS NOT NULL AND "transactionId" NOT IN (SELECT "id" FROM "Transaction");

ALTER TABLE "SplitExpense" ADD CONSTRAINT "SplitExpense_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SplitShare" ADD CONSTRAINT "SplitShare_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SplitSettlement" ADD CONSTRAINT "SplitSettlement_counterTransactionId_fkey" FOREIGN KEY ("counterTransactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SplitAdjustmentEntry" ADD CONSTRAINT "SplitAdjustmentEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SplitExpense" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "SplitExpense_groupId_clientRequestId_key" ON "SplitExpense"("groupId", "clientRequestId");
ALTER TABLE "SplitExpense" ADD COLUMN "confirmLargeAmount" BOOLEAN NOT NULL DEFAULT false;
