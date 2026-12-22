-- Add missing indexes identified during security & performance audit
CREATE INDEX IF NOT EXISTS "TransactionSplit_accountId_reconciledAt_idx" ON "TransactionSplit"("accountId", "reconciledAt");
CREATE INDEX IF NOT EXISTS "SplitMember_email_idx" ON "SplitMember"("email");
CREATE INDEX IF NOT EXISTS "SplitShare_transactionId_idx" ON "SplitShare"("transactionId");
