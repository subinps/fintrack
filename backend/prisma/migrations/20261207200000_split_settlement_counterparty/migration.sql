-- Track counterparty's ledger entry and account on split settlements so both sides sync.
ALTER TABLE "SplitSettlement"
  ADD COLUMN IF NOT EXISTS "counterAccountId" INTEGER,
  ADD COLUMN IF NOT EXISTS "counterTransactionId" INTEGER;
