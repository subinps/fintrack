-- Add optional splitExpenseId so shared expenses can hold receipts viewable by group members
-- and linked into members' transactions when posted to their books.
ALTER TABLE "Attachment" ADD COLUMN IF NOT EXISTS "splitExpenseId" TEXT;

CREATE INDEX IF NOT EXISTS "Attachment_splitExpenseId_idx" ON "Attachment"("splitExpenseId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'Attachment_splitExpenseId_fkey'
    ) THEN
        ALTER TABLE "Attachment"
        ADD CONSTRAINT "Attachment_splitExpenseId_fkey"
        FOREIGN KEY ("splitExpenseId") REFERENCES "SplitExpense"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
