-- Scope idempotency keys per user.
-- A globally unique key let a colliding key resolve to another user's transaction
-- (cross-tenant read), and silently skipped legitimate imports.

DROP INDEX "Transaction_idempotencyKey_key";

CREATE UNIQUE INDEX "Transaction_userId_idempotencyKey_key"
    ON "Transaction"("userId", "idempotencyKey");
