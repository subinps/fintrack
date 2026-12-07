-- Speeds up source-filtered transaction queries and GET /api/transactions/sources groupBy.
CREATE INDEX IF NOT EXISTS "Transaction_userId_deletedAt_source_idx"
ON "Transaction"("userId", "deletedAt", "source");
