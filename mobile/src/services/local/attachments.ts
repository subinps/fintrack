import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';
import { ApiError } from './ledger';
import { load, mutate, nextKey, type AttachmentDoc, type Db } from './store';

const MAX_LOCAL_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_LOCAL_VAULT_BYTES = 50 * 1024 * 1024;

function attachmentsDir(): string | null {
    const base = FileSystem.documentDirectory;
    if (!base) return null;
    return `${base}local_attachments/`;
}

async function ensureAttachmentsDir(): Promise<string> {
    const dir = attachmentsDir();
    if (!dir || Platform.OS === 'web') {
        throw new ApiError(400, 'Local receipt storage requires the native mobile app.');
    }
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
    return dir;
}

function hydrateAttachment(data: Db, doc: AttachmentDoc) {
    const tx = doc.transactionId != null ? data.transactions.find((t) => t.id === doc.transactionId) : null;
    return {
        id: doc.id,
        transactionId: doc.transactionId,
        splitExpenseId: doc.splitExpenseId,
        filename: doc.filename,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt,
        transaction: tx
            ? {
                  id: tx.id,
                  description: tx.description,
                  date: tx.date,
                  status: tx.status,
              }
            : null,
    };
}

export async function listAttachments(params?: {
    unlinked?: boolean;
    transactionId?: number;
    limit?: number;
}) {
    const data = await load();
    const all = Array.isArray(data.attachments) ? data.attachments : [];
    let filtered = all;
    if (params?.transactionId != null && Number.isFinite(params.transactionId)) {
        filtered = filtered.filter((a) => a.transactionId === params.transactionId);
    } else if (params?.unlinked) {
        filtered = filtered.filter((a) => a.transactionId == null && a.splitExpenseId == null);
    }
    const limit = Math.min(Math.max(params?.limit ?? 500, 1), 500);
    return [...filtered]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((doc) => hydrateAttachment(data, doc));
}

export async function attachmentUsage() {
    const data = await load();
    const all = Array.isArray(data.attachments) ? data.attachments : [];
    const usedBytes = all.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
    return {
        usedBytes,
        maxBytes: MAX_LOCAL_VAULT_BYTES,
        maxFileBytes: MAX_LOCAL_ATTACHMENT_BYTES,
        count: all.length,
        provider: 'local',
    };
}

export interface LocalFileUpload {
    uri?: string;
    name?: string;
    type?: string;
    mimeType?: string;
    size?: number;
    base64?: string;
}

export async function uploadAttachment(
    file: LocalFileUpload | null | undefined,
    options?: { transactionId?: number | null; splitExpenseId?: string | null },
) {
    if (!file || (!file.uri && !file.base64)) {
        throw new ApiError(400, 'Choose a receipt photo or PDF to attach.');
    }

    const dir = await ensureAttachmentsDir();
    const id = nextKey('att');
    const safeName = String(file.name || 'receipt.jpg')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 120);
    const destUri = `${dir}${id}-${safeName}`;
    const mimeType = String(file.type || file.mimeType || 'application/octet-stream');

    let sizeBytes = Number(file.size ?? 0);
    if (file.uri) {
        await FileSystem.copyAsync({ from: file.uri, to: destUri });
        const info = await FileSystem.getInfoAsync(destUri);
        if (info.exists && typeof (info as { size?: number }).size === 'number') {
            sizeBytes = (info as { size: number }).size;
        }
    } else if (file.base64) {
        await FileSystem.writeAsStringAsync(destUri, file.base64, {
            encoding: FileSystem.EncodingType.Base64,
        });
        sizeBytes = Math.floor((file.base64.length * 3) / 4);
    }

    if (sizeBytes > MAX_LOCAL_ATTACHMENT_BYTES) {
        await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => undefined);
        throw new ApiError(400, 'File exceeds the 5 MB per-receipt limit.');
    }

    const doc: AttachmentDoc = {
        id,
        transactionId: options?.transactionId ?? null,
        splitExpenseId: options?.splitExpenseId ?? null,
        filename: String(file.name || safeName),
        mimeType,
        sizeBytes: Math.max(0, sizeBytes),
        localUri: destUri,
        createdAt: new Date().toISOString(),
    };

    const hydrated = await mutate((data) => {
        if (!Array.isArray(data.attachments)) data.attachments = [];
        if (doc.transactionId != null && !data.transactions.some((t) => t.id === doc.transactionId)) {
            throw new ApiError(404, 'Transaction not found');
        }
        data.attachments.push(doc);
        return hydrateAttachment(data, doc);
    });

    return hydrated;
}

export async function updateAttachment(
    id: string,
    patch: { filename?: string; transactionId?: number | null },
) {
    return mutate((data) => {
        if (!Array.isArray(data.attachments)) data.attachments = [];
        const doc = data.attachments.find((a) => a.id === id);
        if (!doc) throw new ApiError(404, 'Attachment not found');
        if (patch.filename !== undefined) {
            const clean = String(patch.filename).trim().slice(0, 160);
            if (!clean) throw new ApiError(400, 'Filename cannot be empty');
            doc.filename = clean;
        }
        if (patch.transactionId !== undefined) {
            if (patch.transactionId !== null && !data.transactions.some((t) => t.id === patch.transactionId)) {
                throw new ApiError(404, 'Transaction not found');
            }
            doc.transactionId = patch.transactionId;
        }
        return hydrateAttachment(data, doc);
    });
}

export async function deleteAttachment(id: string) {
    let removedUri: string | null = null;
    await mutate((data) => {
        if (!Array.isArray(data.attachments)) data.attachments = [];
        const target = data.attachments.find((a) => a.id === id);
        if (!target) throw new ApiError(404, 'Attachment not found');
        removedUri = target.localUri;
        data.attachments = data.attachments.filter((a) => a.id !== id);
        for (const expense of data.splitExpenses) {
            if (expense.attachmentIds?.includes(id)) {
                expense.attachmentIds = expense.attachmentIds.filter((item) => item !== id);
            }
        }
    });
    if (removedUri) {
        await FileSystem.deleteAsync(removedUri, { idempotent: true }).catch(() => undefined);
    }
    return { deleted: 1 };
}

export async function getLocalAttachmentFileUri(id: string): Promise<string | null> {
    const data = await load();
    const doc = (data.attachments ?? []).find((a) => a.id === id);
    if (!doc?.localUri) return null;
    try {
        const info = await FileSystem.getInfoAsync(doc.localUri);
        return info.exists ? doc.localUri : null;
    } catch {
        return null;
    }
}
