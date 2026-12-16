import { decryptSecrets, encryptSecrets } from '../services/automation';
import { logger } from './logger';

export type StorageProviderId = 'google_drive' | 'telegram';

export const STORAGE_PROVIDERS: StorageProviderId[] = ['google_drive', 'telegram'];

export function isStorageProvider(value: unknown): value is StorageProviderId {
    return value === 'google_drive' || value === 'telegram';
}

export type StorageCredentials = Record<string, string>;

export type EncryptedCredentials = { credentialsEncrypted: string; credentialsIv: string };

export function encryptCredentials(creds: StorageCredentials): EncryptedCredentials {
    const { encryptedSecrets, secretsIv } = encryptSecrets(creds);
    return { credentialsEncrypted: encryptedSecrets, credentialsIv: secretsIv };
}

export function decryptCredentials(encrypted: string | null, iv: string | null): StorageCredentials {
    return decryptSecrets(encrypted, iv);
}

// Never return raw tokens to clients.
export function maskCredentials(creds: StorageCredentials): Record<string, string> {
    const masked: Record<string, string> = {};
    for (const [key, value] of Object.entries(creds)) {
        masked[key] = value ? `${value.slice(0, 4)}…${value.slice(-2)}` : '';
    }
    return masked;
}

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
    text: () => Promise<string>;
}>;

// Injectable so tests can stub network calls.
export const providerFetch: { impl: FetchLike } = {
    impl: (url, init) => fetch(url, init as RequestInit) as unknown as Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>,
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

async function providerRequest(url: string, init?: Parameters<FetchLike>[1]): Promise<unknown> {
    let response: Awaited<ReturnType<FetchLike>>;
    try {
        response = await providerFetch.impl(url, init);
    } catch (error) {
        logger.error({ err: error, url }, 'storage provider request failed');
        throw new StorageProviderError('Could not reach the storage provider. Try again later.');
    }
    if (!response.ok) {
        let detail = '';
        try {
            detail = (await response.text()).slice(0, 300);
        } catch {
            detail = '';
        }
        logger.warn({ status: response.status, url, detail }, 'storage provider returned an error');
        if (response.status === 401 || response.status === 403) {
            throw new StorageProviderError('The connected storage account refused access. Reconnect it.', 401);
        }
        throw new StorageProviderError('The storage provider rejected the request.');
    }
    try {
        return await response.json();
    } catch {
        return {};
    }
}

// ---------------------------------------------------------------------------
// Telegram (Bot API as a document store)
// ---------------------------------------------------------------------------

export function telegramApiBase(token: string): string {
    return `${providerUrl('telegram')}/bot${encodeURIComponent(token)}`;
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
    const response = await fetch(`${telegramApiBase(token)}/sendDocument`, { method: 'POST', body: form });
    if (!response.ok) {
        throw new StorageProviderError('Telegram refused the upload. Check that the bot can message the chat.');
    }
    const body = (await response.json()) as {
        ok?: boolean;
        result?: { message_id?: number; document?: { file_id?: string } };
    };
    const fileId = body.result?.document?.file_id;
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
    if (!filePath) throw new StorageProviderError('Telegram could not locate that file.');
    const response = await fetch(`${telegramApiBase(token)}/file/${filePath}`);
    if (!response.ok) throw new StorageProviderError('Telegram refused the download.');
    return Buffer.from(await response.arrayBuffer());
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

export const MOBILE_STORAGE_RETURN = 'fyndmoney://settings/storage';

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
    const metadata: Record<string, unknown> = { name: filename, mimeType: mimeType || 'application/octet-stream' };
    if (creds.folderId) metadata.parents = [creds.folderId];
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', new Blob([new Uint8Array(data)], { type: mimeType || 'application/octet-stream' }), filename);
    const response = await fetch(`${providerUrl('drive')}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
    });
    if (!response.ok) {
        throw new StorageProviderError('Google Drive refused the upload.');
    }
    const body = (await response.json()) as { id?: string };
    if (!body.id) throw new StorageProviderError('Google Drive did not return a file id.');
    return { remoteKey: `gdrive:${body.id}` };
}

async function driveDownload(creds: StorageCredentials, remoteKey: string): Promise<Buffer> {
    const accessToken = await googleDriveAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
    const fileId = remoteKey.replace(/^gdrive:/, '');
    const response = await fetch(`${providerUrl('drive')}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new StorageProviderError('Google Drive refused the download.');
    return Buffer.from(await response.arrayBuffer());
}

async function driveRemove(creds: StorageCredentials, remoteKey: string): Promise<void> {
    const accessToken = await googleDriveAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
    const fileId = remoteKey.replace(/^gdrive:/, '');
    const response = await fetch(`${providerUrl('drive')}/drive/v3/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok && response.status !== 404) {
        throw new StorageProviderError('Google Drive refused the delete.');
    }
}

export async function validateGoogleDriveCreds(creds: StorageCredentials): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
    const { clientId, clientSecret, refreshToken } = creds;
    if (!clientId || !clientSecret || !refreshToken) {
        return { ok: false, error: 'Google Drive connection is missing an OAuth token.' };
    }
    try {
        const accessToken = await googleDriveAccessToken(clientId, clientSecret, refreshToken);
        const response = await fetch(`${providerUrl('drive')}/drive/v3/about?fields=user`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok) return { ok: false, error: 'Google Drive refused access to the account.' };
        const body = (await response.json()) as { user?: { emailAddress?: string; displayName?: string } };
        return { ok: true, label: body.user?.emailAddress || body.user?.displayName || 'Google Drive' };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Google Drive validation failed.' };
    }
}

// ---------------------------------------------------------------------------
// Unified backend interface
// ---------------------------------------------------------------------------

export interface UserStorageBackend {
    provider: StorageProviderId;
    upload(filename: string, data: Buffer, mimeType: string): Promise<{ remoteKey: string }>;
    download(remoteKey: string): Promise<Buffer>;
    remove(remoteKey: string): Promise<void>;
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
    };
}

export function providerDisplayName(provider: string): string {
    if (provider === 'google_drive') return 'Google Drive';
    if (provider === 'telegram') return 'Telegram';
    return provider;
}
