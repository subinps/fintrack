-- Auth/MCP hardening (C2,H2,H3,H4,M1-M10,L1,L18): token versioning, DB-backed
-- login lockout, refresh rotation families, hashed OAuth secrets/codes,
-- encrypted webhook secrets, MCP audit tombstones.

-- M2: per-user access-token version
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- H2: existing plaintext verification/reset tokens are hashed in place.
-- sha256() is built into PostgreSQL 14+. Links already emailed keep working
-- because lookups now hash the presented token before comparing.
UPDATE "User" SET "verificationToken" = encode(sha256(convert_to("verificationToken", 'UTF8')), 'hex')
 WHERE "verificationToken" IS NOT NULL;
UPDATE "User" SET "resetToken" = encode(sha256(convert_to("resetToken", 'UTF8')), 'hex')
 WHERE "resetToken" IS NOT NULL;

-- M3: shared login failure accounting keyed by (email, ip)
CREATE TABLE "LoginAttempt" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastFailure" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LoginAttempt_email_ip_key" ON "LoginAttempt"("email", "ip");
CREATE INDEX "LoginAttempt_lastFailure_idx" ON "LoginAttempt"("lastFailure");
CREATE INDEX "LoginAttempt_lockedUntil_idx" ON "LoginAttempt"("lockedUntil");

-- M1: refresh-token rotation families (existing sessions start a fresh family)
ALTER TABLE "Session" ADD COLUMN "familyId" TEXT;
ALTER TABLE "Session" ADD COLUMN "rotatedAt" TIMESTAMP(3);
UPDATE "Session" SET "familyId" = "id" WHERE "familyId" IS NULL;
CREATE INDEX "Session_familyId_idx" ON "Session"("familyId");

-- M5: MCP audit tombstones
ALTER TABLE "McpAuditLog" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- M7: OAuth client secrets hashed at rest; strip copies from metadata JSON
ALTER TABLE "McpOAuthClient" RENAME COLUMN "clientSecret" TO "clientSecretHash";
UPDATE "McpOAuthClient"
   SET "clientSecretHash" = encode(sha256(convert_to("clientSecretHash", 'UTF8')), 'hex')
 WHERE "clientSecretHash" IS NOT NULL;
UPDATE "McpOAuthClient" SET "metadata" = "metadata" - 'client_secret'
 WHERE "metadata" ? 'client_secret';

-- L18: authorization codes hashed at rest (10-minute TTL, so in-flight codes
-- are simply dropped); refresh tokens gain a rotation family
DELETE FROM "McpOAuthCode";
ALTER TABLE "McpOAuthCode" RENAME COLUMN "code" TO "codeHash";
ALTER TABLE "McpOAuthRefreshToken" ADD COLUMN "familyId" TEXT;
UPDATE "McpOAuthRefreshToken" SET "familyId" = "tokenHash" WHERE "familyId" IS NULL;
CREATE INDEX "McpOAuthRefreshToken_familyId_idx" ON "McpOAuthRefreshToken"("familyId");

-- M8: webhook signing secrets encrypted at rest. Existing plaintext secrets
-- are moved as-is into the new column with a NULL iv; the application treats
-- iv-less values as legacy plaintext, re-encrypts on first use, and operators
-- should rotate webhook secrets after deploying.
ALTER TABLE "WebhookEndpoint" RENAME COLUMN "secretHash" TO "secretEncrypted";
ALTER TABLE "WebhookEndpoint" ADD COLUMN "secretIv" TEXT;
