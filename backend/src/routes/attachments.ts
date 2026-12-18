import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { parseBody, uploadLimiter } from '../lib/validation';
import {
    attachmentStorageProvider,
    hasValidAttachmentMagicBytes,
    normalizeAttachmentFilename,
    readAttachmentFile,
    removeAttachmentFile,
    resolveAttachmentMimeType,
    storageKeyFor,
    writeAttachmentFile,
} from '../lib/attachment-store';
import {
    backendFor,
    decryptCredentials,
    isStorageProvider,
    StorageProviderError,
    type StorageProviderId,
    type UserStorageBackend,
} from '../lib/storage-providers';

const router = createAsyncRouter();

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf']);

const MAX_STORAGE_BYTES = 50 * 1024 * 1024;
// Types we are willing to hand back to the browser as inline content.
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const mime = resolveAttachmentMimeType(file.mimetype, file.originalname);
        if (!ALLOWED.has(mime)) return cb(new Error('Attach a photo or PDF (max 5 MB).'));
        file.mimetype = mime;
        cb(null, true);
    },
});

const shape = (attachment: { id: string; transactionId: number | null; filename: string; mimeType: string; sizeBytes: number; createdAt: Date }) => ({
    id: attachment.id,
    transactionId: attachment.transactionId,
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    createdAt: attachment.createdAt,
    url: `/api/attachments/${attachment.id}/file`,
});

// Resolve the user's active external storage connection, if any. Users who
// connected Google Drive or Telegram store receipts there and are not bound by
// the 50 MB platform quota; a broken connection falls back to platform storage.
async function resolveUserBackend(
    userId: string,
    provider?: StorageProviderId,
): Promise<{ backend: UserStorageBackend | null; connectionId: string | null }> {
    const connections = await prisma.storageConnection.findMany({
        where: {
            userId,
            provider: provider ?? { in: ['google_drive', 'telegram'] },
            status: provider ? { in: ['ACTIVE', 'INACTIVE', 'ERROR'] } : 'ACTIVE',
        },
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    for (const connection of connections) {
        if (!isStorageProvider(connection.provider)) continue;
        try {
            const creds = decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv);
            return { backend: backendFor(connection.provider, creds), connectionId: connection.id };
        } catch {
            // Try the next active connection; a broken row falls back to platform storage.
        }
    }
    return { backend: null, connectionId: null };
}

router.get('/usage', authenticateToken, async (req: AuthRequest, res) => {
    const { backend } = await resolveUserBackend(req.user!.id);
    const [agg, externalQuota] = await Promise.all([
        prisma.attachment.aggregate({
            where: {
                userId: req.user!.id,
                ...(backend ? {} : { storageBackend: null }),
            },
            _sum: { sizeBytes: true },
            _count: { _all: true },
        }),
        backend?.quota ? backend.quota().catch(() => null) : Promise.resolve(null),
    ]);
    res.json({
        usedBytes: agg._sum.sizeBytes ?? 0,
        maxBytes: backend ? (externalQuota?.limitBytes ?? null) : MAX_STORAGE_BYTES,
        externalUsedBytes: externalQuota?.usedBytes ?? null,
        externalMaxBytes: externalQuota?.limitBytes ?? null,
        maxFileBytes: 5 * 1024 * 1024,
        count: agg._count._all,
        provider: backend?.provider ?? attachmentStorageProvider(),
        activeProvider: backend?.provider ?? 'platform',
    });
});

router.get('/', authenticateToken, async (req: AuthRequest, res) => {
    const rawTx = req.query.transactionId;
    const unlinkedOnly = req.query.unlinked === '1' || req.query.unlinked === 'true';
    const transactionId = Number.parseInt(String(rawTx ?? ''), 10);
    const rawLimit = req.query.limit !== undefined ? Number.parseInt(String(req.query.limit)) : 200;
    const rawPage = req.query.page !== undefined ? Number.parseInt(String(req.query.page)) : 1;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 200;
    const page = Number.isFinite(rawPage) ? Math.max(rawPage, 1) : 1;
    const attachments = await prisma.attachment.findMany({
        where: {
            userId: req.user!.id,
            ...(unlinkedOnly
                ? { transactionId: null }
                : Number.isFinite(transactionId)
                  ? { transactionId }
                  : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: (page - 1) * limit,
        select: { id: true, transactionId: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
    });
    res.json(attachments.map(shape));
});

router.post('/', authenticateToken, uploadLimiter, upload.single('file'), async (req: AuthRequest, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Choose a file to attach.' });
        if (!hasValidAttachmentMagicBytes(req.file.buffer, req.file.mimetype)) {
            return res.status(400).json({ error: 'Uploaded file contents do not match an allowed image or PDF format.' });
        }
        const rawTransactionId = req.body.transactionId;
        const transactionId = rawTransactionId ? Number.parseInt(String(rawTransactionId), 10) : null;
        if (rawTransactionId && (!Number.isInteger(transactionId) || (transactionId as number) <= 0)) {
            return res.status(400).json({ error: 'transactionId must be a positive integer.' });
        }
        const { backend: userBackend } = await resolveUserBackend(req.user!.id);

        // Serialize per-user quota checks and 10-attachment-per-transaction caps atomically.
        const outcome = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${req.user!.id} FOR UPDATE`;
            if (transactionId) {
                const owned = await tx.transaction.findFirst({
                    where: { id: transactionId, userId: req.user!.id, deletedAt: null, status: { in: ['COMPLETED', 'DRAFT'] } },
                    select: { id: true },
                });
                if (!owned) {
                    return { ok: false as const, errorStatus: 404 as const, error: 'Transaction not found.' };
                }
                const count = await tx.attachment.count({ where: { transactionId } });
                if (count >= 10) {
                    return { ok: false as const, errorStatus: 400 as const, error: 'This receipt already has 10 attachments.' };
                }
            }
            // BE-A12: cap total platform storage per account so uploads cannot grow without
            // bound. Users with their own Drive/Telegram connection skip this cap, and
            // bytes already hosted on external storage do not count against platform storage.
            if (!userBackend) {
                const stored = await tx.attachment.aggregate({
                    where: { userId: req.user!.id, storageBackend: null },
                    _sum: { sizeBytes: true },
                });
                if ((stored._sum.sizeBytes ?? 0) + req.file!.size > MAX_STORAGE_BYTES) {
                    return {
                        ok: false as const,
                        errorStatus: 400 as const,
                        error: 'Your attachment storage is full. Delete a receipt to make room, or connect your own storage.',
                    };
                }
            }
            const attachment = await tx.attachment.create({
                data: {
                    userId: req.user!.id,
                    transactionId: transactionId ?? null,
                    filename: req.file!.originalname.slice(0, 160),
                    mimeType: req.file!.mimetype,
                    sizeBytes: req.file!.size,
                    ...(userBackend ? { storageBackend: userBackend.provider } : {}),
                },
                select: { id: true, transactionId: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
            });
            return { ok: true as const, attachment };
        });

        if (!outcome.ok) {
            return res.status(outcome.errorStatus).json({ error: outcome.error });
        }
        const { attachment } = outcome;
        // The bytes go to the user's own storage (or platform storage); the row
        // keeps only the pointer. If the write fails the row is rolled back so
        // no attachment points at nothing.
        if (userBackend) {
            try {
                const { remoteKey } = await userBackend.upload(req.file!.originalname.slice(0, 160), req.file.buffer, req.file.mimetype);
                await prisma.attachment.update({ where: { id: attachment.id }, data: { storageKey: remoteKey, storageBackend: userBackend.provider } });
            } catch (uploadError) {
                await prisma.attachment.deleteMany({ where: { id: attachment.id, userId: req.user!.id } });
                if (uploadError instanceof StorageProviderError) {
                    return res.status(uploadError.status).json({ error: uploadError.message });
                }
                throw uploadError;
            }
            res.status(201).json(shape(attachment));
            return;
        }
        const storageKey = storageKeyFor(req.user!.id, attachment.id);
        try {
            await writeAttachmentFile(storageKey, req.file.buffer, req.file.mimetype);
        } catch (writeError) {
            await prisma.attachment.deleteMany({ where: { id: attachment.id, userId: req.user!.id } });
            throw writeError;
        }
        await prisma.attachment.update({ where: { id: attachment.id }, data: { storageKey } });
        res.status(201).json(shape(attachment));
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not attach that file.';
        res.status(400).json({ error: message });
    }
});

router.get('/:id/file', authenticateToken, async (req: AuthRequest, res) => {
    const userId = req.user!.id;
    const attachment = await prisma.attachment.findFirst({
        where: {
            id: req.params.id,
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
        select: { storageKey: true, storageBackend: true, mimeType: true, filename: true, userId: true },
    });
    if (!attachment) return res.status(404).json({ error: 'Attachment not found.' });
    if (!attachment.storageKey) return res.status(404).json({ error: 'Attachment file is missing.' });
    let body: Buffer | null = null;
    try {
        if (isStorageProvider(attachment.storageBackend)) {
            // Bytes live in the uploader's Drive/Telegram; use the matching connection for that provider.
            const { backend } = await resolveUserBackend(attachment.userId, attachment.storageBackend);
            if (!backend) return res.status(503).json({ error: 'The storage this receipt was saved to is not connected right now.' });
            body = await backend.download(attachment.storageKey);
        } else {
            body = await readAttachmentFile(attachment.storageKey);
        }
    } catch (error) {
        if (error instanceof StorageProviderError) {
            return res.status(error.status).json({ error: error.message });
        }
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (!body) return res.status(404).json({ error: 'Attachment file is missing.' });
    const inline = INLINE_TYPES.has(attachment.mimeType);
    const isPdf = attachment.mimeType === 'application/pdf';
    res.setHeader('Content-Type', inline ? attachment.mimeType : 'application/octet-stream');
    // PDF viewers need plugin/object support when opened directly; other files stay sandboxed.
    res.setHeader(
        'Content-Security-Policy',
        isPdf ? "default-src 'none'; object-src 'self'; frame-ancestors 'self'" : "default-src 'none'; sandbox"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`
    );
    res.send(body);
});

const patchAttachmentSchema = z
    .object({
        filename: z.string().max(200).optional(),
        transactionId: z.number().int().positive().nullable().optional(),
    })
    .refine((data) => data.filename !== undefined || data.transactionId !== undefined, {
        message: 'Provide a filename or transactionId to update.',
    });

router.patch('/:id', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = parseBody(patchAttachmentSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const existing = await prisma.attachment.findFirst({
        where: { id: req.params.id, userId: req.user!.id },
        select: { id: true, filename: true, transactionId: true },
    });
    if (!existing) return res.status(404).json({ error: 'Attachment not found.' });

    const data: { filename?: string; transactionId?: number | null } = {};
    if (parsed.data.filename !== undefined) {
        try {
            data.filename = normalizeAttachmentFilename(parsed.data.filename, existing.filename);
        } catch (err) {
            return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file name.' });
        }
    }

    if (parsed.data.transactionId !== undefined) {
        const nextTxId = parsed.data.transactionId;
        if (nextTxId === null) {
            data.transactionId = null;
        } else {
            // Same serialisation as POST: lock the user row so two PATCHes cannot
            // both pass the 10-attachment cap check.
            const linkCheck = await prisma.$transaction(async (tx) => {
                await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${req.user!.id} FOR UPDATE`;
                const owned = await tx.transaction.findFirst({
                    where: { id: nextTxId, userId: req.user!.id, deletedAt: null, status: { in: ['COMPLETED', 'DRAFT'] } },
                    select: { id: true },
                });
                if (!owned) return { ok: false as const, status: 404 as const, error: 'Transaction not found.' };
                if (existing.transactionId !== nextTxId) {
                    const count = await tx.attachment.count({ where: { transactionId: nextTxId } });
                    if (count >= 10) return { ok: false as const, status: 400 as const, error: 'This transaction already has 10 attachments.' };
                }
                const moved = await tx.attachment.updateMany({
                    where: { id: existing.id, userId: req.user!.id },
                    data: { transactionId: nextTxId },
                });
                if (!moved.count) return { ok: false as const, status: 404 as const, error: 'Attachment not found.' };
                return { ok: true as const };
            });
            if (!linkCheck.ok) return res.status(linkCheck.status).json({ error: linkCheck.error });
            data.transactionId = nextTxId;
        }
    }

    const updated = await prisma.attachment.update({
        where: { id: existing.id },
        data,
        select: { id: true, transactionId: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
    });
    res.json(shape(updated));
});

router.delete('/:id', authenticateToken, async (req: AuthRequest, res) => {
    const existing = await prisma.attachment.findFirst({
        where: { id: req.params.id, userId: req.user!.id },
        select: { id: true, storageKey: true, storageBackend: true },
    });
    if (!existing) return res.status(404).json({ error: 'Attachment not found.' });
    const deleted = await prisma.attachment.deleteMany({ where: { id: existing.id, userId: req.user!.id } });
    if (deleted.count && existing.storageKey) {
        const stillReferenced = await prisma.attachment.count({ where: { storageKey: existing.storageKey } });
        if (stillReferenced === 0) {
            // Only remove underlying bytes once no personal or shared transaction copies point to them.
            if (isStorageProvider(existing.storageBackend)) {
                const { backend } = await resolveUserBackend(req.user!.id, existing.storageBackend);
                if (backend) await backend.remove(existing.storageKey).catch(() => undefined);
            } else {
                await removeAttachmentFile(existing.storageKey).catch(() => undefined);
            }
        }
    }
    res.json({ deleted: deleted.count });
});

export default router;
