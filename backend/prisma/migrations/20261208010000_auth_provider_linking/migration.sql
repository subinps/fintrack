-- Track whether a user has a local password vs Google-only OAuth, and store Google sub ID to prevent duplicate accounts.
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "hasPassword" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "googleId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_googleId_key" ON "User"("googleId");
