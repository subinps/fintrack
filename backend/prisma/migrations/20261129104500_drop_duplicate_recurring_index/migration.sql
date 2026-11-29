-- The unique index on (ruleId, dueDate) already serves every lookup on ruleId,
-- so the duplicate b-tree only added write cost on each occurrence insert.
DROP INDEX IF EXISTS "RecurringOccurrence_ruleId_dueDate_idx";
