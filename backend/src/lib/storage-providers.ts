import crypto from 'node:crypto';
import { decryptSecretsAny, encryptSecrets } from '../services/automation';
import { logger } from './logger';

export type StorageProviderId = 'google_drive' | 'telegram';

export const STORAGE_PROVIDERS: StorageProviderId[] = ['google_drive', 'telegram'];

export function isStorageProvider(value: unknown): value is StorageProviderId {
    return value === 'google_drive' || value === 'telegram';
}

export type StorageCredentials = Record<string, string>;

export type EncryptedCredentials = { credentialsEncrypted: string; credentialsIv: string };

export function encryptCredentials(creds: StorageCredentials, context = 'storage'): EncryptedCredentials {
    const { encryptedSecrets, secretsIv } = encryptSecrets(creds, context);
    return { credentialsEncrypted: encryptedSecrets, credentialsIv: secretsIv };
}

export function decryptCredentials(encrypted: string | null, iv: string | null, context = 'storage'): StorageCredentials {
    return decryptSecretsAny(encrypted, iv, [context, 'storage', 'global']);
}

// Never return raw tokens to clients.
export function maskCredentials(creds: StorageCredentials): Record<string, string> {
    const masked: Record<string, string> = {};
    for (const [key, value] of Object.entries(creds)) {
        // at most the last two characters are ever revealed.
        masked[key] = value ? `••••${value.slice(-2)}` : '';
    }
    return masked;
}

type FetchLikeResult = {
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
    text: () => Promise<string>;
    arrayBuffer?: () => Promise<ArrayBuffer>;
    headers?: { get?: (name: string) => string | null };
    body?: AsyncIterable<Uint8Array> | null;
};

/** Downloads are capped at the same 5MB the upload path enforces. */
export const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Reads a provider download with a hard size cap: rejects on a declared
 * content-length over the cap, streams when a body iterator is available and
 * aborts the moment the cap is crossed, and never buffers an unbounded file.
 */
export async function readCappedDownload(response: FetchLikeResult, maxBytes = MAX_DOWNLOAD_BYTES): Promise<Buffer> {
    const declared = Number(response.headers?.get?.('content-length') ?? NaN);
    if (Number.isFinite(declared) && declared > maxBytes) {
        throw new StorageProviderError('The stored file is larger than the 5 MB limit and cannot be downloaded.', 413);
    }
    if (response.body && typeof (response.body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
            total += chunk.byteLength;
            if (total > maxBytes) {
                throw new StorageProviderError('The stored file is larger than the 5 MB limit and cannot be downloaded.', 413);
            }
            chunks.push(Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
    }
    if (!response.arrayBuffer) {
        const text = await response.text();
        if (Buffer.byteLength(text, 'utf8') > maxBytes) {
            throw new StorageProviderError('The stored file is larger than the 5 MB limit and cannot be downloaded.', 413);
        }
        return Buffer.from(text, 'utf8');
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
        throw new StorageProviderError('The stored file is larger than the 5 MB limit and cannot be downloaded.', 413);
    }
    return buffer;
}

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal }) => Promise<FetchLikeResult>;

const PROVIDER_TIMEOUT_MS = 15_000;

/** Redacts Telegram bot tokens and query secrets before writing URLs to logs. */
export function safeLogUrl(url: string): string {
    return url
        .replace(/\/bot[^/]+/gi, '/bot[REDACTED]')
        .replace(/([?&](?:access_token|token|secret|key)=)[^&]+/gi, '$1[REDACTED]');
}

// Injectable so tests can stub network calls.
export const providerFetch: { impl: FetchLike } = {
    impl: (url, init) =>
        fetch(url, {
            ...(init as RequestInit),
            signal: init?.signal ?? AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        }) as unknown as Promise<FetchLikeResult>,
};

export class StorageProviderError extends Error {
    status: number;
    constructor(message: string, status = 502) {
        super(message);
        this.status = status;
    }
}

function providerUrl(name: string): string {
    if (name === 'google') return 'https://oauth2.googleapis.com';
    if (name === 'drive') return 'https://www.googleapis.com';
    return 'https://api.telegram.org';
}

async function providerRawRequest(url: string, init?: Parameters<FetchLike>[1], unauthorizedMessage?: string): Promise<FetchLikeResult> {
    let response: FetchLikeResult;
    try {
        response = await providerFetch.impl(url, init);
    } catch (error) {
        logger.error({ err: error, url: safeLogUrl(url) }, 'storage provider request failed');
        throw new StorageProviderError('Could not reach the storage provider. Try again later.');
    }
    if (!response.ok) {
        let detail = '';
        try {
            detail = (await response.text()).slice(0, 300);
        } catch {
            detail = '';
        }
        logger.warn({ status: response.status, url: safeLogUrl(url), detail }, 'storage provider returned an error');
        if (response.status === 401 || response.status === 403) {
            throw new StorageProviderError(unauthorizedMessage || 'The connected storage account refused access. Reconnect it.', 401);
        }
        throw new StorageProviderError('The storage provider rejected the request.');
    }
    return response;
}

async function providerRequest(url: string, init?: Parameters<FetchLike>[1], unauthorizedMessage?: string): Promise<unknown> {
    const response = await providerRawRequest(url, init, unauthorizedMessage);
    try {
        return await response.json();
    } catch {
        return {};
    }
}

// ---------------------------------------------------------------------------
// Telegram (Bot API as a document store)
// ---------------------------------------------------------------------------

function encodeTelegramToken(token: string): string {
    // Keep the literal ':' between bot id and secret while encoding any unsafe path characters.
    return encodeURIComponent(token).replace(/%3A/gi, ':');
}

export function telegramApiBase(token: string): string {
    return `${providerUrl('telegram')}/bot${encodeTelegramToken(token)}`;
}

export function telegramFileBase(token: string): string {
    return `${providerUrl('telegram')}/file/bot${encodeTelegramToken(token)}`;
}

export async function validateTelegramCreds(creds: StorageCredentials): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
    const token = creds.botToken?.trim();
    const chatId = creds.chatId?.trim();
    if (!token || !chatId) return { ok: false, error: 'A bot token and chat id are required.' };
    try {
        const me = (await providerRequest(`${telegramApiBase(token)}/getMe`)) as { ok?: boolean; result?: { username?: string } };
        const username = me.result?.username ?? '';
        const chat = (await providerRequest(`${telegramApiBase(token)}/getChat?chat_id=${encodeURIComponent(chatId)}`)) as {
            ok?: boolean;
            result?: { title?: string; first_name?: string };
        };
        const chatName = chat.result?.title || chat.result?.first_name || chatId;
        return { ok: true, label: `@${username || 'bot'} → ${chatName}` };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Telegram validation failed.' };
    }
}

// Telegram bots can upload documents up to 50 MB via sendDocument, which covers
// receipts (the app caps files at 5 MB). Downloading uses getFile (20 MB limit),
// so larger historical files remain listed but may not preview.
async function telegramUpload(creds: StorageCredentials, filename: string, data: Buffer, mimeType: string): Promise<{ remoteKey: string }> {
    const token = creds.botToken;
    const chatId = creds.chatId;
    const form = new FormData();
    form.append('chat_id', chatId);
    const blob = new Blob([new Uint8Array(data)], { type: mimeType || 'application/octet-stream' });
    form.append('document', blob, filename);
    const body = (await providerRequest(`${telegramApiBase(token)}/sendDocument`, { method: 'POST', body: form })) as {
        ok?: boolean;
        result?: {
            message_id?: number;
            document?: { file_id?: string };
            animation?: { file_id?: string };
            sticker?: { file_id?: string };
            photo?: Array<{ file_id?: string }>;
        };
    };
    const fileId =
        body.result?.document?.file_id ??
        body.result?.animation?.file_id ??
        body.result?.sticker?.file_id ??
        body.result?.photo?.at(-1)?.file_id;
    const messageId = body.result?.message_id;
    if (!fileId) throw new StorageProviderError('Telegram did not return a file id for the upload.');
    if (typeof messageId !== 'number') throw new StorageProviderError('Telegram did not return a message id for the upload.');
    return { remoteKey: `tg:${encodeURIComponent(chatId)}:${messageId}:${encodeURIComponent(fileId)}` };
}

// Remote keys carry chat id, message id and file id: getFile needs the file id,
// while deleteMessage needs the message id.
function parseTelegramRemoteKey(remoteKey: string): { chatId?: string; messageId?: string; fileId: string } {
    const body = remoteKey.replace(/^tg:/, '');
    const parts = body.split(':');
    if (parts.length >= 3) {
        const messageId = parts[parts.length - 2];
        const fileId = parts[parts.length - 1];
        const chatId = parts.slice(0, -2).join(':');
        return {
            chatId: chatId ? decodeURIComponent(chatId) : undefined,
            messageId: messageId || undefined,
            fileId: decodeURIComponent(fileId),
        };
    }
    return { fileId: decodeURIComponent(body) };
}

async function telegramDownload(creds: StorageCredentials, remoteKey: string): Promise<Buffer> {
    const { fileId } = parseTelegramRemoteKey(remoteKey);
    const token = creds.botToken;
    const file = (await providerRequest(`${telegramApiBase(token)}/getFile?file_id=${encodeURIComponent(fileId)}`)) as {
        result?: { file_path?: string };
    };
    const filePath = file.result?.file_path;
    if (!filePath || filePath.includes('..') || filePath.startsWith('/')) {
        throw new StorageProviderError('Telegram could not locate that file.');
    }
    const safePath = filePath.split('/').filter((seg) => seg && seg !== '.' && seg !== '..').map(encodeURIComponent).join('/');
    if (!safePath) throw new StorageProviderError('Telegram could not locate that file.');
    const response = await providerRawRequest(`${telegramFileBase(token)}/${safePath}`);
    return readCappedDownload(response);
}

async function telegramRemove(creds: StorageCredentials, remoteKey: string): Promise<void> {
    const { chatId, messageId } = parseTelegramRemoteKey(remoteKey);
    if (!messageId) throw new StorageProviderError('Telegram storage key is missing its message id.');
    await providerRequest(
        `${telegramApiBase(creds.botToken)}/deleteMessage?chat_id=${encodeURIComponent(chatId || creds.chatId)}&message_id=${encodeURIComponent(messageId)}`,
    );
}

// ---------------------------------------------------------------------------
// Google Drive (Drive REST v3, oauth refresh token, drive.file scope)
// ---------------------------------------------------------------------------

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DEFAULT_DRIVE_FOLDER_NAME = 'fynd.money Receipts';

export const MOBILE_STORAGE_RETURN = 'fyndmoney://settings/storage';

const DRIVE_FOLDER_CACHE_TTL_MS = 60 * 60 * 1000;
const DRIVE_FOLDER_CACHE_MAX = 500;
const driveFolderCache = new Map<string, { folderId: string; expiresAt: number }>();

function driveFolderCacheKey(refreshToken: string, folderName: string): string {
    return crypto.createHash('sha256').update(`${refreshToken}\0${folderName}`).digest('hex');
}

function getCachedDriveFolder(key: string): string | null {
    const entry = driveFolderCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        driveFolderCache.delete(key);
        return null;
    }
    return entry.folderId;
}

function setCachedDriveFolder(key: string, folderId: string): void {
    if (driveFolderCache.size >= DRIVE_FOLDER_CACHE_MAX) {
        const oldestKey = driveFolderCache.keys().next().value;
        if (oldestKey) driveFolderCache.delete(oldestKey);
    }
    driveFolderCache.set(key, { folderId, expiresAt: Date.now() + DRIVE_FOLDER_CACHE_TTL_MS });
}

/**
 * Find or create the dedicated app folder in the user's Google Drive.
 * Under the minimal `drive.file` scope, Drive only returns folders created by this app.
 */
export async function ensureDriveFolder(
    accessToken: string,
    folderName = DEFAULT_DRIVE_FOLDER_NAME,
    refreshToken?: string,
): Promise<string> {
    const cleanName = folderName.trim().slice(0, 120) || DEFAULT_DRIVE_FOLDER_NAME;
    const cacheKey = refreshToken ? driveFolderCacheKey(refreshToken, cleanName) : null;
    if (cacheKey) {
        const cached = getCachedDriveFolder(cacheKey);
        if (cached) return cached;
    }

    const escaped = cleanName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const query = `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const searchUrl = `${providerUrl('drive')}/drive/v3/files?q=${encodeURIComponent(query)}&fields=${encodeURIComponent('files(id,name)')}&pageSize=1&spaces=drive`;
    const found = (await providerRequest(
        searchUrl,
        { headers: { Authorization: `Bearer ${accessToken}` } },
        'Google Drive access expired. Reconnect your Drive.',
    )) as { files?: Array<{ id?: string }> };

    const existingId = found.files?.[0]?.id;
    if (existingId) {
        if (cacheKey) setCachedDriveFolder(cacheKey, existingId);
        return existingId;
    }

    const created = (await providerRequest(
        `${providerUrl('drive')}/drive/v3/files?fields=id`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                name: cleanName,
                mimeType: 'application/vnd.google-apps.folder',
            }),
        },
        'Google Drive access expired. Reconnect your Drive.',
    )) as { id?: string };

    if (!created.id) {
        throw new StorageProviderError('Google Drive did not return a folder id.');
    }
    if (cacheKey) setCachedDriveFolder(cacheKey, created.id);
    return created.id;
}

/** Only the app's own deep link is accepted as an OAuth return target. */
export function sanitizeStorageReturnTo(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    return value.trim() === MOBILE_STORAGE_RETURN ? MOBILE_STORAGE_RETURN : null;
}

export async function googleDriveAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
    const response = await providerFetch.impl(`${providerUrl('google')}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: 'refresh_token',
        }).toString(),
    });
    if (!response.ok) {
        throw new StorageProviderError('Google Drive access expired. Reconnect your Drive.', 401);
    }
    const body = (await response.json()) as { access_token?: string };
    if (!body.access_token) throw new StorageProviderError('Google did not return an access token.');
    return body.access_token;
}

async function driveUpload(creds: StorageCredentials, filename: string, data: Buffer, mimeType: string): Promise<{ remoteKey: string }> {
    const accessToken = await googleDriveAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
    const safeMime = (mimeType || 'application/octet-stream').replace(/[\r\n]+/g, '').trim() || 'application/octet-stream';
    const folderName = creds.folderName?.trim() || DEFAULT_DRIVE_FOLDER_NAME;
    const explicitFolderId = creds.folderId?.trim() || '';
    const folderId = explicitFolderId || (await ensureDriveFolder(accessToken, folderName, creds.refreshToken));

    const sendMultipart = async (parentId: string) => {
        const metadata: Record<string, unknown> = { name: filename, mimeType: safeMime, parents: [parentId] };
        // Google Drive v3 uploadType=multipart requires RFC 2387 multipart/related (not multipart/form-data).
        const boundary = `fynd_${crypto.randomBytes(16).toString('hex')}`;
        const preamble = Buffer.from(
            `--${boundary}\r\n` +
                'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
                `${JSON.stringify(metadata)}\r\n` +
                `--${boundary}\r\n` +
                `Content-Type: ${safeMime}\r\n\r\n`,
            'utf8',
        );
        const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
        const multipartBody = Buffer.concat([preamble, data, epilogue]);
        return (await providerRequest(
            `${providerUrl('drive')}/upload/drive/v3/files?uploadType=multipart&fields=id`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`,
                },
                body: multipartBody,
            },
            'Google Drive access expired. Reconnect your Drive.',
        )) as { id?: string };
    };

    const body = await sendMultipart(folderId);
    if (!body.id) throw new StorageProviderError('Google Drive did not return a file id.');
    return { remoteKey: `gdrive:${body.id}` };
}

async function driveDownload(creds: StorageCredentials, remoteKey: string): Promise<Buffer> {
    const accessToken = await googleDriveAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
    const fileId = remoteKey.replace(/^gdrive:/, '');
    const response = await providerRawRequest(
        `${providerUrl('drive')}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
        'Google Drive access expired. Reconnect your Drive.',
    );
    return readCappedDownload(response);
}

async function driveRemove(creds: StorageCredentials, remoteKey: string): Promise<void> {
    const accessToken = await googleDriveAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
    const fileId = remoteKey.replace(/^gdrive:/, '');
    try {
        const response = await providerFetch.impl(`${providerUrl('drive')}/drive/v3/files/${encodeURIComponent(fileId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok && response.status !== 404) {
            throw new StorageProviderError('Google Drive refused the delete.');
        }
    } catch (error) {
        if (error instanceof StorageProviderError) throw error;
        logger.error({ err: error }, 'google drive delete failed');
        throw new StorageProviderError('Could not reach Google Drive. Try again later.');
    }
}

export async function validateGoogleDriveCreds(creds: StorageCredentials): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
    const { clientId, clientSecret, refreshToken } = creds;
    if (!clientId || !clientSecret || !refreshToken) {
        return { ok: false, error: 'Google Drive connection is missing an OAuth token.' };
    }
    try {
        const accessToken = await googleDriveAccessToken(clientId, clientSecret, refreshToken);
        const body = (await providerRequest(
            `${providerUrl('drive')}/drive/v3/about?fields=user`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
            'Google Drive refused access to the account.',
        )) as { user?: { emailAddress?: string; displayName?: string } };
        return { ok: true, label: body.user?.emailAddress || body.user?.displayName || 'Google Drive' };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Google Drive validation failed.' };
    }
}

export interface StorageQuotaInfo {
    usedBytes: number | null;
    limitBytes: number | null;
}

export async function getGoogleDriveQuota(creds: StorageCredentials): Promise<StorageQuotaInfo> {
    const { clientId, clientSecret, refreshToken } = creds;
    if (!clientId || !clientSecret || !refreshToken) {
        return { usedBytes: null, limitBytes: null };
    }
    const accessToken = await googleDriveAccessToken(clientId, clientSecret, refreshToken);
    const body = (await providerRequest(
        `${providerUrl('drive')}/drive/v3/about?fields=storageQuota`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
        'Google Drive access expired. Reconnect your Drive.',
    )) as { storageQuota?: { limit?: string | number; usage?: string | number } };
    const usageRaw = body.storageQuota?.usage != null ? Number(body.storageQuota.usage) : Number.NaN;
    const limitRaw = body.storageQuota?.limit != null ? Number(body.storageQuota.limit) : Number.NaN;
    return {
        usedBytes: Number.isFinite(usageRaw) && usageRaw >= 0 ? usageRaw : null,
        limitBytes: Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : null,
    };
}

// ---------------------------------------------------------------------------
// Unified backend interface
// ---------------------------------------------------------------------------

export interface UserStorageBackend {
    provider: StorageProviderId;
    upload(filename: string, data: Buffer, mimeType: string): Promise<{ remoteKey: string }>;
    download(remoteKey: string): Promise<Buffer>;
    remove(remoteKey: string): Promise<void>;
    quota?: () => Promise<StorageQuotaInfo>;
}

export function backendFor(provider: StorageProviderId, creds: StorageCredentials): UserStorageBackend {
    if (provider === 'telegram') {
        return {
            provider,
            upload: (f, d, m) => telegramUpload(creds, f, d, m),
            download: (key) => telegramDownload(creds, key),
            remove: (key) => telegramRemove(creds, key),
        };
    }
    return {
        provider,
        upload: (f, d, m) => driveUpload(creds, f, d, m),
        download: (key) => driveDownload(creds, key),
        remove: (key) => driveRemove(creds, key),
        quota: () => getGoogleDriveQuota(creds),
    };
}

export function providerDisplayName(provider: string): string {
    if (provider === 'google_drive') return 'Google Drive';
    if (provider === 'telegram') return 'Telegram';
    return provider;
}
