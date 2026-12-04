-- How a formula amount is split across the debit accounts of a recurring rule
-- (for example interest: 10% to Bank 1, the rest to Bank 2, income credited in full).
-- Additive and nullable: existing rules keep scaling their template proportionally.

ALTER TABLE "RecurringRule" ADD COLUMN "allocation" JSONB;
