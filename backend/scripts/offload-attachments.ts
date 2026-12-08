/**
 * One-off helper to move any legacy `Attachment.data` bytea blobs out of PostgreSQL
 * into Cloudflare R2 (when configured) or local disk (`UPLOAD_DIR` / `./uploads`),
 * setting `storageKey` and nulling `data` before running the DROP COLUMN migration.
 *
 * Usage:
 *   npm run db:offload-attachments
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma';
import { attachmentStorageProvider, storageKeyFor, writeAttachmentFile } from '../src/lib/attachment-store';

async function main() {
    const columns = await prisma.$queryRaw<{ exists: boolean }[]>`
        SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'Attachment'
              AND column_name = 'data'
        ) AS "exists"
    `;
    if (!columns[0]?.exists) {
        console.log('Attachment.data column is already removed; nothing to offload.');
        return;
    }

    const provider = attachmentStorageProvider();
    let migrated = 0;

    while (true) {
        const rows = await prisma.$queryRaw<
            { id: string; userId: string; mimeType: string; storageKey: string | null; data: Buffer }[]
        >`
            SELECT id, "userId", "mimeType", "storageKey", data
            FROM "Attachment"
            WHERE data IS NOT NULL
            LIMIT 100
        `;
        if (rows.length === 0) break;

        for (const row of rows) {
            const key = row.storageKey || storageKeyFor(row.userId, row.id);
            await writeAttachmentFile(key, Buffer.from(row.data), row.mimeType);
            await prisma.$executeRaw`
                UPDATE "Attachment"
                SET "storageKey" = ${key}, data = NULL
                WHERE id = ${row.id}
            `;
            migrated += 1;
        }
    }

    console.log(`Offloaded ${migrated} legacy attachment(s) to ${provider}.`);
    if (migrated > 0) {
        console.log('Tip: Run `VACUUM FULL "Attachment";` in PostgreSQL after dropping the column to reclaim disk space.');
    }
}

main()
    .catch((err) => {
        console.error('Failed to offload attachments:', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
