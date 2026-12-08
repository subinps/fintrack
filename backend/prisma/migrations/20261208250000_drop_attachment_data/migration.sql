-- Drop legacy Attachment.data bytea column; all attachments now live in Cloudflare R2 or local disk via storageKey.
-- If upgrading an older database with non-null Attachment.data rows, run `npm run db:offload-attachments` before deploying this migration.
ALTER TABLE "Attachment" DROP COLUMN IF EXISTS "data";
