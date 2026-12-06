-- A recorded settlement can now be entered in the books: the account the money
-- moved through and the transaction it posted.
ALTER TABLE "SplitSettlement" ADD COLUMN "accountId" INTEGER;
ALTER TABLE "SplitSettlement" ADD COLUMN "transactionId" INTEGER;
