import fs from 'node:fs/promises';
import path from 'node:path';
import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadBucketCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';

// Receipt bytes live in Cloudflare R2 (when configured) or local disk, never
// in Postgres: a 5 MB row would otherwise be copied into every DB backup.
const rootDir = () =>
    process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(process.cwd(), 'uploads');

export const attachmentRoot = rootDir;

export const storageKeyFor = (userId: string, attachmentId: string) => `${userId}/${attachmentId}`;

const resolveKey = (storageKey: string) => {
    const root = rootDir();
    const file = path.resolve(root, storageKey);
    if (file !== root && !file.startsWith(root + path.sep)) {
        throw new Error('Invalid attachment path.');
    }
    return file;
};

interface R2Config {
    bucket: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    prefix: string;
}

function readR2Config(): R2Config | null {
    const bucket = process.env.R2_BUCKET?.trim();
    const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
    const accountId = process.env.R2_ACCOUNT_ID?.trim();
    const explicitEndpoint = process.env.R2_ENDPOINT?.trim();
    const endpoint = explicitEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

    if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) {
        return null;
    }

    const prefix = (process.env.R2_KEY_PREFIX ?? 'attachments').trim().replace(/^\/+|\/+$/g, '');
    return { bucket, endpoint, accessKeyId, secretAccessKey, prefix };
}

let cachedClient: { cacheKey: string; client: S3Client } | null = null;

function getR2Client(cfg: R2Config): S3Client {
    const cacheKey = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.secretAccessKey}`;
    if (!cachedClient || cachedClient.cacheKey !== cacheKey) {
        cachedClient = {
            cacheKey,
            client: new S3Client({
                region: 'auto',
                endpoint: cfg.endpoint,
                credentials: {
                    accessKeyId: cfg.accessKeyId,
                    secretAccessKey: cfg.secretAccessKey,
                },
            }),
        };
    }
    return cachedClient.client;
}

function r2ObjectKey(cfg: R2Config, storageKey: string): string {
    // Validate traversal safety even when targeting object storage.
    resolveKey(storageKey);
    const normalized = storageKey.replace(/^\/+/, '');
    return cfg.prefix ? `${cfg.prefix}/${normalized}` : normalized;
}

export function attachmentStorageProvider(): 'r2' | 'disk' {
    return readR2Config() ? 'r2' : 'disk';
}

export interface R2ConfigSummary {
    configured: boolean;
    bucket: string | null;
    endpointHost: string | null;
    prefix: string | null;
}

export interface R2ProbeResult extends R2ConfigSummary {
    reachable: boolean;
    latencyMs: number | null;
    liveObjectCount: number | null;
    liveBytes: number | null;
    sampleTruncated: boolean;
    checkedAt: string;
    error: string | null;
}

export function getR2ConfigSummary(): R2ConfigSummary {
    const cfg = readR2Config();
    if (!cfg) {
        return { configured: false, bucket: null, endpointHost: null, prefix: null };
    }
    let endpointHost: string | null = null;
    try {
        endpointHost = new URL(cfg.endpoint).hostname;
    } catch {
        endpointHost = 'custom-endpoint';
    }
    return {
        configured: true,
        bucket: cfg.bucket,
        endpointHost,
        prefix: cfg.prefix || null,
    };
}

let cachedR2Probe: { result: R2ProbeResult; at: number } | null = null;
const R2_PROBE_CACHE_TTL_MS = 30_000;

export async function probeR2Storage(options?: { force?: boolean; maxObjects?: number }): Promise<R2ProbeResult> {
    const summary = getR2ConfigSummary();
    const nowIso = new Date().toISOString();
    if (!summary.configured) {
        return {
            ...summary,
            reachable: false,
            latencyMs: null,
            liveObjectCount: null,
            liveBytes: null,
            sampleTruncated: false,
            checkedAt: nowIso,
            error: null,
        };
    }

    if (!options?.force && cachedR2Probe && Date.now() - cachedR2Probe.at < R2_PROBE_CACHE_TTL_MS) {
        return cachedR2Probe.result;
    }

    const cfg = readR2Config()!;
    const client = getR2Client(cfg);
    const maxObjects = Math.min(Math.max(options?.maxObjects ?? 2000, 100), 10000);
    const started = process.hrtime.bigint();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    try {
        await client.send(
            new HeadBucketCommand({ Bucket: cfg.bucket }),
            { abortSignal: controller.signal }
        );

        let objectCount = 0;
        let totalBytes = 0;
        let truncated = false;
        let continuationToken: string | undefined;
        const prefix = cfg.prefix ? `${cfg.prefix}/` : undefined;

        while (objectCount < maxObjects) {
            const remaining = maxObjects - objectCount;
            const page = await client.send(
                new ListObjectsV2Command({
                    Bucket: cfg.bucket,
                    Prefix: prefix,
                    MaxKeys: Math.min(1000, remaining),
                    ContinuationToken: continuationToken,
                }),
                { abortSignal: controller.signal }
            );
            const items = page.Contents ?? [];
            for (const item of items) {
                objectCount += 1;
                totalBytes += Number(item.Size ?? 0);
            }
            if (!page.IsTruncated || !page.NextContinuationToken) {
                break;
            }
            if (objectCount >= maxObjects) {
                truncated = true;
                break;
            }
            continuationToken = page.NextContinuationToken;
        }

        const latencyMs = Number((Number(process.hrtime.bigint() - started) / 1_000_000).toFixed(2));
        const result: R2ProbeResult = {
            ...summary,
            reachable: true,
            latencyMs,
            liveObjectCount: objectCount,
            liveBytes: totalBytes,
            sampleTruncated: truncated,
            checkedAt: nowIso,
            error: null,
        };
        cachedR2Probe = { result, at: Date.now() };
        return result;
    } catch (error) {
        const latencyMs = Number((Number(process.hrtime.bigint() - started) / 1_000_000).toFixed(2));
        const message =
            error instanceof Error
                ? error.name === 'AbortError'
                    ? 'R2 probe timed out after 4.5s'
                    : error.message.slice(0, 180)
                : 'Failed to reach Cloudflare R2 bucket';
        return {
            ...summary,
            reachable: false,
            latencyMs,
            liveObjectCount: null,
            liveBytes: null,
            sampleTruncated: false,
            checkedAt: nowIso,
            error: message,
        };
    } finally {
        clearTimeout(timer);
    }
}

export async function inspectLocalDiskAttachments(maxEntries = 5000): Promise<{
    path: string;
    files: number;
    bytes: number;
    truncated: boolean;
}> {
    const root = rootDir();
    let files = 0;
    let bytes = 0;
    let truncated = false;

    async function walk(dir: string): Promise<void> {
        if (truncated) return;
        let entries;
        try {
            entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            if (files >= maxEntries) {
                truncated = true;
                return;
            }
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                await walk(full);
            } else if (entry.isFile()) {
                try {
                    const stat = await fs.lstat(full);
                    files += 1;
                    bytes += stat.size;
                } catch {
                    // Skip vanished files
                }
            }
        }
    }

    await walk(root);
    return { path: root, files, bytes, truncated };
}

export function hasValidAttachmentMagicBytes(buffer: Buffer, mimeType: string): boolean {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
    switch (mimeType) {
        case 'image/png':
            return (
                buffer.length >= 8 &&
                buffer[0] === 0x89 &&
                buffer[1] === 0x50 &&
                buffer[2] === 0x4e &&
                buffer[3] === 0x47 &&
                buffer[4] === 0x0d &&
                buffer[5] === 0x0a &&
                buffer[6] === 0x1a &&
                buffer[7] === 0x0a
            );
        case 'image/jpeg':
            return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
        case 'image/webp':
            return (
                buffer.length >= 12 &&
                buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buffer.subarray(8, 12).toString('ascii') === 'WEBP'
            );
        case 'image/heic': {
            if (buffer.length < 12 || buffer.subarray(4, 8).toString('ascii') !== 'ftyp') return false;
            const brand = buffer.subarray(8, 12).toString('ascii');
            return ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand);
        }
        case 'application/pdf':
            return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
        default:
            return false;
    }
}

export async function writeAttachmentFile(storageKey: string, data: Buffer, contentType?: string) {
    const r2 = readR2Config();
    if (r2) {
        const client = getR2Client(r2);
        await client.send(
            new PutObjectCommand({
                Bucket: r2.bucket,
                Key: r2ObjectKey(r2, storageKey),
                Body: data,
                ContentType: contentType || 'application/octet-stream',
            })
        );
        return;
    }

    const file = resolveKey(storageKey);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, data, { mode: 0o600 });
}

export async function readAttachmentFile(storageKey: string): Promise<Buffer> {
    const r2 = readR2Config();
    if (r2) {
        try {
            const client = getR2Client(r2);
            const result = await client.send(
                new GetObjectCommand({
                    Bucket: r2.bucket,
                    Key: r2ObjectKey(r2, storageKey),
                })
            );
            if (result.Body) {
                const bytes = await result.Body.transformToByteArray();
                return Buffer.from(bytes);
            }
        } catch (error) {
            const code = (error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } })?.name;
            const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
            if (code !== 'NoSuchKey' && status !== 404) {
                throw error;
            }
            // Fall through to local disk if this attachment existed prior to R2 migration.
        }
    }

    return fs.readFile(resolveKey(storageKey));
}

export async function removeAttachmentFile(storageKey: string) {
    const r2 = readR2Config();
    if (r2) {
        const client = getR2Client(r2);
        await client.send(
            new DeleteObjectCommand({
                Bucket: r2.bucket,
                Key: r2ObjectKey(r2, storageKey),
            })
        );
    }

    await fs.rm(resolveKey(storageKey), { force: true });
}

/**
 * Clean a user-supplied receipt filename and keep the original extension when
 * the caller did not specify one (e.g. "Internet Bill" -> "Internet Bill.pdf").
 */
export function normalizeAttachmentFilename(rawName: string, currentFilename?: string): string {
    const cleaned = rawName
        .replace(/[\r\n\t\0\\/]+/g, ' ')
        .trim();
    if (!cleaned) {
        throw new Error('File name cannot be empty.');
    }
    const existingExt = currentFilename ? path.posix.extname(currentFilename) : '';
    const nextExt = path.posix.extname(cleaned);
    const withExt = !nextExt && existingExt && existingExt.length <= 10 ? `${cleaned}${existingExt}` : cleaned;
    return withExt.slice(0, 160);
}

/** Resolve browser MIME quirks such as application/x-pdf or .pdf sent as octet-stream. */
export function resolveAttachmentMimeType(mimeType: string, filename: string): string {
    const normalized = (mimeType || '').toLowerCase().trim();
    if (normalized === 'application/x-pdf') return 'application/pdf';
    if ((!normalized || normalized === 'application/octet-stream') && filename.toLowerCase().endsWith('.pdf')) {
        return 'application/pdf';
    }
    return normalized || 'application/octet-stream';
}
