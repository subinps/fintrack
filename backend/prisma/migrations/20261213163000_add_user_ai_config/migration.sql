-- Sync existing schema.prisma columns for encrypted user AI settings
ALTER TABLE "User"
ADD COLUMN IF NOT EXISTS "aiConfigEncrypted" TEXT,
ADD COLUMN IF NOT EXISTS "aiConfigIv" TEXT;
