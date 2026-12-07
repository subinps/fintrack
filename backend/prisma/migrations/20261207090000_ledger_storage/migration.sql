-- Balance queries sum every split of an account, so carry the amount in the index:
-- the aggregation becomes an index-only scan instead of reading the table.
DROP INDEX IF EXISTS "TransactionSplit_accountId_idx";
CREATE INDEX "TransactionSplit_accountId_amount_idx" ON "TransactionSplit"("accountId", "amount");

-- Receipts no longer live inside the database: new uploads are written to disk and
-- referenced by storageKey, while older rows keep their bytes for the read fallback.
ALTER TABLE "Attachment" ALTER COLUMN "data" DROP NOT NULL;
ALTER TABLE "Attachment" ADD COLUMN "storageKey" TEXT;
