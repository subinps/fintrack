import { PrismaClient } from '@prisma/client';

/**
 * Applies PostgreSQL constraints that Prisma's schema language cannot express:
 * - Case-insensitive uniqueness for active account names per user and type.
 * - Deferred commit-time trigger guaranteeing every transaction's splits sum to zero.
 */
export async function ensureDbInvariants(prisma: PrismaClient): Promise<void> {
    await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "Account_userId_lower_name_type_active_key"
        ON "Account" ("userId", lower(name), type)
        WHERE "deletedAt" IS NULL
    `);

    await prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION "fynd_transaction_splits_balanced"() RETURNS trigger AS $$
        DECLARE
          tx_id INTEGER;
          total NUMERIC;
          split_count INTEGER;
        BEGIN
          tx_id := COALESCE(NEW."transactionId", OLD."transactionId");
          IF tx_id IS NULL THEN
            RETURN NULL;
          END IF;
          SELECT COALESCE(SUM("amount"), 0), COUNT(*) INTO total, split_count
          FROM "TransactionSplit" WHERE "transactionId" = tx_id;
          IF split_count > 0 AND total <> 0 THEN
            RAISE EXCEPTION 'Transaction % is unbalanced: splits sum to % paise', tx_id, total
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NULL;
        END;
        $$ LANGUAGE plpgsql
    `);

    await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgname = 'transaction_splits_balanced'
              AND NOT tgisinternal
          ) THEN
            CREATE CONSTRAINT TRIGGER "transaction_splits_balanced"
              AFTER INSERT OR UPDATE OR DELETE ON "TransactionSplit"
              DEFERRABLE INITIALLY DEFERRED
              FOR EACH ROW EXECUTE FUNCTION "fynd_transaction_splits_balanced"();
          END IF;
        END;
        $$
    `);
}
