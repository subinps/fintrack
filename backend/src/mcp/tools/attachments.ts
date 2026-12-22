import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import {
    attachmentStorageProvider,
    hasValidAttachmentMagicBytes,
    normalizeAttachmentFilename,
    readAttachmentFile,
    removeAttachmentFile,
    resolveAttachmentMimeType,
    storageKeyFor,
    writeAttachmentFile,
} from '../../lib/attachment-store';
import { isStorageProvider, StorageProviderError } from '../../lib/storage-providers';
import { ALLOWED_ATTACHMENT_MIMES, MAX_STORAGE_BYTES, resolveUserBackend } from '../../routes/attachments';
import { attachReceiptsToExpense } from '../../services/splits';
import type { ToolContext } from '../lib';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const shape = (attachment: {
    id: string;
    transactionId: number | null;
    splitExpenseId: string | null;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    storageBackend: string | null;
    createdAt: Date;
}) => ({
    id: attachment.id,
    transactionId: attachment.transactionId,
    splitExpenseId: attachment.splitExpenseId,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    storageBackend: attachment.storageBackend ?? attachmentStorageProvider(),
    createdAt: attachment.createdAt,
    url: `/api/attachments/${attachment.id}/file`,
});

export function registerAttachmentTools({ userId, read, write }: ToolContext) {
    read(
        'get_attachment_usage',
        'Attachment storage usage, limit, file count, and active storage provider (platform, Google Drive, or Telegram).',
        {},
        async () => {
            const { backend } = await resolveUserBackend(userId);
            const [agg, externalQuota] = await Promise.all([
                prisma.attachment.aggregate({
                    where: { userId, ...(backend ? {} : { storageBackend: null }) },
                    _sum: { sizeBytes: true },
                    _count: { _all: true },
                }),
                backend?.quota ? backend.quota().catch(() => null) : Promise.resolve(null),
            ]);
            return {
                usedBytes: agg._sum.sizeBytes ?? 0,
                maxBytes: backend ? (externalQuota?.limitBytes ?? null) : MAX_STORAGE_BYTES,
                externalUsedBytes: externalQuota?.usedBytes ?? null,
                externalMaxBytes: externalQuota?.limitBytes ?? null,
                maxFileBytes: MAX_FILE_BYTES,
                count: agg._count._all,
                provider: backend?.provider ?? attachmentStorageProvider(),
                activeProvider: backend?.provider ?? 'platform',
            };
        }
    );

    read(
        'list_attachments',
        'List uploaded receipts/attachments, optionally filtered by transactionId, splitExpenseId, or unlinked only.',
        {
            transaction_id: z.number().int().positive().optional(),
            split_expense_id: z.string().trim().min(1).optional(),
            unlinked: z.boolean().optional(),
            limit: z.number().int().min(1).max(500).optional(),
            page: z.number().int().min(1).optional(),
        },
        async (input: any) => {
            const limit = input.limit ?? 100;
            const page = input.page ?? 1;
            const rows = await prisma.attachment.findMany({
                where: {
                    userId,
                    ...(input.unlinked
                        ? { transactionId: null }
                        : input.transaction_id
                          ? { transactionId: input.transaction_id }
                          : {}),
                    ...(input.split_expense_id ? { splitExpenseId: input.split_expense_id } : {}),
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: limit,
                skip: (page - 1) * limit,
                select: {
                    id: true,
                    transactionId: true,
                    splitExpenseId: true,
                    filename: true,
                    mimeType: true,
                    sizeBytes: true,
                    storageBackend: true,
                    createdAt: true,
                },
            });
            return rows.map(shape);
        }
    );

    read(
        'get_attachment',
        'Get metadata for a receipt/attachment (including ones shared via split groups). Set include_base64=true to fetch the file bytes.',
        {
            id: z.string().trim().min(1),
            include_base64: z.boolean().optional().describe('Include base64-encoded file contents (max 5 MB)'),
        },
        async (input: any) => {
            const attachment = await prisma.attachment.findFirst({
                where: {
                    id: input.id,
                    OR: [
                        { userId },
                        {
                            splitExpense: {
                                group: {
                                    OR: [{ userId }, { members: { some: { userId, status: 'ACTIVE' } } }],
                                },
                            },
                        },
                    ],
                },
                select: {
                    id: true,
                    userId: true,
                    transactionId: true,
                    splitExpenseId: true,
                    filename: true,
                    mimeType: true,
                    sizeBytes: true,
                    storageKey: true,
                    storageBackend: true,
                    createdAt: true,
                },
            });
            if (!attachment) throw new Error('Attachment not found.');

            if (!input.include_base64) return shape(attachment);
            if (!attachment.storageKey) throw new Error('Attachment file is missing.');

            let body: Buffer | null = null;
            if (isStorageProvider(attachment.storageBackend)) {
                const { backend } = await resolveUserBackend(attachment.userId, attachment.storageBackend);
                if (!backend) throw new Error('The storage this receipt was saved to is not connected right now.');
                body = await backend.download(attachment.storageKey);
            } else {
                body = await readAttachmentFile(attachment.storageKey);
            }
            if (!body) throw new Error('Attachment file is missing.');

            return {
                ...shape(attachment),
                content_base64: body.toString('base64'),
            };
        }
    );

    write(
        'upload_attachment',
        'Upload a receipt image or PDF (base64, max 5 MB; PNG/JPEG/WEBP/HEIC/PDF) and optionally link it to a transaction or shared split expense.',
        {
            filename: z.string().trim().min(1).max(160),
            content_base64: z.string().min(1).max(Math.ceil((MAX_FILE_BYTES * 4) / 3 * 1.1) + 1024).describe('Base64 file bytes (data URL prefix allowed)'),
            mime_type: z.string().trim().optional().describe('MIME type (inferred from filename if omitted)'),
            transaction_id: z.number().int().positive().optional(),
            split_group_id: z.string().trim().min(1).optional().describe('Required together with split_expense_id to attach to a shared expense'),
            split_expense_id: z.string().trim().min(1).optional(),
        },
        async (input: any) => {
            const maxBase64Chars = Math.ceil((MAX_FILE_BYTES * 4) / 3) + 1024;
            const rawInput = String(input.content_base64);
            if (rawInput.length > maxBase64Chars * 1.1) throw new Error('Attach a photo or PDF (max 5 MB).');
            const rawB64 = rawInput.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
            if (rawB64.length > maxBase64Chars) throw new Error('Attach a photo or PDF (max 5 MB).');
            const buffer = Buffer.from(rawB64, 'base64');
            if (buffer.length === 0) throw new Error('Decoded file is empty.');
            if (buffer.length > MAX_FILE_BYTES) throw new Error('Attach a photo or PDF (max 5 MB).');

            const mime = resolveAttachmentMimeType(input.mime_type, input.filename);
            if (!ALLOWED_ATTACHMENT_MIMES.has(mime)) {
                throw new Error('Attach a PNG, JPEG, WEBP, HEIC image or PDF.');
            }
            if (!hasValidAttachmentMagicBytes(buffer, mime)) {
                throw new Error('Uploaded file contents do not match an allowed image or PDF format.');
            }

            const transactionId = input.transaction_id ?? null;
            const { backend: userBackend } = await resolveUserBackend(userId);
            const filename = input.filename.replace(/[\r\n\0/\\]+/g, '_').slice(0, 160);

            const attachment = await prisma.$transaction(async (tx) => {
                await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
                if (transactionId) {
                    const owned = await tx.transaction.findFirst({ where: { id: transactionId, userId }, select: { id: true } });
                    if (!owned) throw new Error('Transaction not found.');
                    const count = await tx.attachment.count({ where: { transactionId } });
                    if (count >= 10) throw new Error('This transaction already has 10 attachments.');
                }
                if (!userBackend) {
                    const stored = await tx.attachment.aggregate({
                        where: { userId, storageBackend: null },
                        _sum: { sizeBytes: true },
                    });
                    if ((stored._sum.sizeBytes ?? 0) + buffer.length > MAX_STORAGE_BYTES) {
                        throw new Error('Your attachment storage is full. Delete a receipt or connect your own storage.');
                    }
                }
                return tx.attachment.create({
                    data: {
                        userId,
                        transactionId,
                        filename,
                        mimeType: mime,
                        sizeBytes: buffer.length,
                        ...(userBackend ? { storageBackend: userBackend.provider } : {}),
                    },
                    select: {
                        id: true,
                        transactionId: true,
                        splitExpenseId: true,
                        filename: true,
                        mimeType: true,
                        sizeBytes: true,
                        storageBackend: true,
                        createdAt: true,
                    },
                });
            });

            if (userBackend) {
                try {
                    const { remoteKey } = await userBackend.upload(filename, buffer, mime);
                    await prisma.attachment.update({ where: { id: attachment.id }, data: { storageKey: remoteKey, storageBackend: userBackend.provider } });
                } catch (uploadError) {
                    await prisma.attachment.deleteMany({ where: { id: attachment.id, userId } });
                    if (uploadError instanceof StorageProviderError) {
                        throw new Error(uploadError.message);
                    }
                    throw uploadError;
                }
            } else {
                const storageKey = storageKeyFor(userId, attachment.id);
                try {
                    await writeAttachmentFile(storageKey, buffer, mime);
                } catch (writeError) {
                    await prisma.attachment.deleteMany({ where: { id: attachment.id, userId } });
                    throw writeError;
                }
                await prisma.attachment.update({ where: { id: attachment.id }, data: { storageKey } });
            }

            if (input.split_group_id && input.split_expense_id) {
                await attachReceiptsToExpense(userId, input.split_group_id, input.split_expense_id, [attachment.id]);
            }

            return {
                ...shape({ ...attachment, splitExpenseId: input.split_expense_id ?? null }),
                _summary: `uploaded receipt ${attachment.filename}`,
            };
        }
    );

    write(
        'rename_attachment',
        'Rename a receipt/attachment or link/unlink it to a transaction.',
        {
            id: z.string().trim().min(1),
            filename: z.string().trim().max(200).optional(),
            transaction_id: z.number().int().positive().nullable().optional(),
        },
        async (input: any) => {
            if (input.filename === undefined && input.transaction_id === undefined) {
                throw new Error('Provide filename or transaction_id to update.');
            }
            const existing = await prisma.attachment.findFirst({
                where: { id: input.id, userId },
                select: { id: true, filename: true, transactionId: true },
            });
            if (!existing) throw new Error('Attachment not found.');
            const data: { filename?: string; transactionId?: number | null } = {};
            if (input.filename !== undefined) data.filename = normalizeAttachmentFilename(input.filename, existing.filename);
            if (input.transaction_id !== undefined) {
                if (input.transaction_id !== null) {
                    const owned = await prisma.transaction.findFirst({ where: { id: input.transaction_id, userId }, select: { id: true } });
                    if (!owned) throw new Error('Transaction not found.');
                    const count = await prisma.attachment.count({ where: { transactionId: input.transaction_id, id: { not: existing.id } } });
                    if (count >= 10) throw new Error('This transaction already has 10 attachments.');
                }
                data.transactionId = input.transaction_id;
            }
            const updated = await prisma.attachment.update({
                where: { id: existing.id },
                data,
                select: {
                    id: true,
                    transactionId: true,
                    splitExpenseId: true,
                    filename: true,
                    mimeType: true,
                    sizeBytes: true,
                    storageBackend: true,
                    createdAt: true,
                },
            });
            return { ...shape(updated), _summary: `updated receipt ${updated.filename}` };
        }
    );

    write(
        'delete_attachment',
        'Delete an attachment and its stored bytes (if no other linked copy references the same storageKey).',
        { id: z.string().trim().min(1) },
        async (input: any) => {
            const existing = await prisma.attachment.findFirst({
                where: { id: input.id, userId },
                select: { id: true, filename: true, storageKey: true, storageBackend: true },
            });
            if (!existing) throw new Error('Attachment not found.');
            await prisma.attachment.deleteMany({ where: { id: existing.id, userId } });
            if (existing.storageKey) {
                const sharedCount = await prisma.attachment.count({ where: { storageKey: existing.storageKey } });
                if (sharedCount === 0) {
                    if (isStorageProvider(existing.storageBackend)) {
                        const { backend } = await resolveUserBackend(userId, existing.storageBackend);
                        await backend?.remove(existing.storageKey).catch(() => undefined);
                    } else {
                        await removeAttachmentFile(existing.storageKey).catch(() => undefined);
                    }
                }
            }
            return { deleted: existing.filename, _summary: `deleted receipt ${existing.filename}` };
        }
    );
}
