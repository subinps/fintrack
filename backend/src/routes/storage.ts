import crypto from 'node:crypto';
import express from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { parseBody, strictLimiter } from '../lib/validation';
import {
    backendFor,
    decryptCredentials,
    encryptCredentials,
    GOOGLE_DRIVE_SCOPE,
    isStorageProvider,
    maskCredentials,
    providerDisplayName,
    sanitizeStorageReturnTo,
    STORAGE_PROVIDERS,
    StorageProviderError,
    validateGoogleDriveCreds,
    validateTelegramCreds,
} from '../lib/storage-providers';
import { resolveApiOrigin, resolveRequestOrigin, resolveWebOrigin } from '../lib/request-origin';

const router = createAsyncRouter();
const STORAGE_STATE_PREFIX = 'storage_';

export function isStorageOAuthState(state: string): boolean {
    return typeof state === 'string' && state.startsWith(STORAGE_STATE_PREFIX);
}

function googleDriveOAuthConfig() {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * Reuse the server's registered Google OAuth callback URI (`/api/auth/google/callback`)
 * unless a separate `GOOGLE_DRIVE_CALLBACK_URL` is configured, avoiding redirect_uri_mismatch
 * errors for deployments with one callback URI configured in Google Cloud Console.
 */
function resolveStorageGoogleCallbackUri(req: express.Request): string {
    const explicitDrive = process.env.GOOGLE_DRIVE_CALLBACK_URL?.trim();
    if (explicitDrive) return explicitDrive;
    const explicitAuth = process.env.GOOGLE_CALLBACK_URL?.trim();
    if (explicitAuth) return explicitAuth;
    const reqOrigin = resolveRequestOrigin(req);
    const reqHostIsLocal = !reqOrigin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin);
    const fallbackApp =
        process.env.APP_URL && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.APP_URL)
            ? process.env.APP_URL
            : null;
    const base =
        process.env.PUBLIC_URL?.trim() ||
        (reqHostIsLocal && fallbackApp ? fallbackApp : reqOrigin) ||
        resolveApiOrigin(req);
    return `${base.replace(/\/+$/, '')}/api/auth/google/callback`;
}

// In-memory state store for storage OAuth; short-lived and bounded.
const STORAGE_CSRF_COOKIE = 'fynd_storage_csrf';
const pendingStates = new Map<string, { userId: string; redirectUri: string; csrfNonce: string; expiresAt: number; returnTo?: string }>();
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 2000;

function pruneStates() {
    const now = Date.now();
    for (const [state, entry] of pendingStates) {
        if (entry.expiresAt < now) pendingStates.delete(state);
    }
}

function setStorageCsrfCookie(res: express.Response, nonce: string): void {
    res.cookie(STORAGE_CSRF_COOKIE, nonce, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: STATE_TTL_MS,
        path: '/',
    });
}

function clearStorageCsrfCookie(res: express.Response): void {
    res.clearCookie(STORAGE_CSRF_COOKIE, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
    });
}

function verifyStorageCsrfCookie(req: express.Request, expectedNonce: string): boolean {
    const cookieVal = req.cookies?.[STORAGE_CSRF_COOKIE];
    if (typeof cookieVal !== 'string' || !cookieVal || !expectedNonce) return false;
    const a = Buffer.from(cookieVal, 'utf8');
    const b = Buffer.from(expectedNonce, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const telegramSchema = z.object({
    botToken: z.string().min(10).max(200),
    chatId: z.string().min(1).max(100),
});

router.get('/providers', authenticateToken, (req, res) => {
    const drive = googleDriveOAuthConfig();
    res.json({
        providers: [
            {
                id: 'google_drive',
                name: 'Google Drive',
                configured: Boolean(drive),
                authType: 'oauth',
            },
            {
                id: 'telegram',
                name: 'Telegram',
                configured: true,
                authType: 'bot_token',
            },
        ],
    });
});

router.get('/connections', authenticateToken, async (req: AuthRequest, res) => {
    const connections = await prisma.storageConnection.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'asc' },
    });
    res.json(
        connections.map((connection) => {
            let label = connection.label;
            let masked: Record<string, string> = {};
            try {
                masked = maskCredentials(decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv, `storage:${connection.userId}:${connection.provider}`));
            } catch {
                masked = {};
            }
            return {
                id: connection.id,
                provider: connection.provider,
                providerName: providerDisplayName(connection.provider),
                label,
                status: connection.status,
                lastError: connection.lastError,
                lastCheckedAt: connection.lastCheckedAt,
                credentialHints: masked,
                createdAt: connection.createdAt,
            };
        })
    );
});

// Starts the Google OAuth flow for Drive. The redirect lands back on the
// server's Google callback URI with a storage-prefixed state; the app stores only
// the refresh token.
router.get('/google/start', authenticateToken, strictLimiter, (req: AuthRequest, res) => {
    const cfg = googleDriveOAuthConfig();
    if (!cfg) {
        return res.status(400).json({ error: 'Google Drive is not configured on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).' });
    }
    pruneStates();
    if (pendingStates.size >= MAX_PENDING_STATES) {
        return res.status(429).json({ error: 'Too many pending storage authorization attempts. Try again shortly.' });
    }
    const state = `${STORAGE_STATE_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
    const csrfNonce = crypto.randomBytes(24).toString('base64url');
    const returnTo = sanitizeStorageReturnTo(req.query.redirect);
    const redirectUri = resolveStorageGoogleCallbackUri(req);
    pendingStates.set(state, { userId: req.user!.id, redirectUri, csrfNonce, expiresAt: Date.now() + STATE_TTL_MS, ...(returnTo ? { returnTo } : {}) });
    setStorageCsrfCookie(res, csrfNonce);
    const params = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: GOOGLE_DRIVE_SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        state,
    });
    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

export async function handleGoogleDriveCallback(req: express.Request, res: express.Response) {
    const code = String(req.query.code ?? '');
    const state = String(req.query.state ?? '');
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const entry = pendingStates.get(state);
    const webBase = `${resolveWebOrigin(req)}/?tab=profile&section=data`;
    const returnBase = entry?.returnTo || webBase;
    const sep = returnBase.includes('?') ? '&' : '?';
    if (!entry || entry.expiresAt < Date.now()) {
        pendingStates.delete(state);
        clearStorageCsrfCookie(res);
        return res.redirect(`${returnBase}${sep}storage=google&error=expired`);
    }
    // Mobile apps invoke /storage/google/start via RN fetch/axios and open the Google URL
    // in the system browser (ASWebAuthenticationSession / Custom Tabs), which does not share
    // the RN cookie jar. Keep CSRF cookie binding mandatory for web browser flows; mobile
    // deep-link returns rely on the one-time server-side 256-bit state token.
    const isMobileReturn = Boolean(entry.returnTo && !/^https?:/i.test(entry.returnTo));
    if (!isMobileReturn && !verifyStorageCsrfCookie(req, entry.csrfNonce)) {
        pendingStates.delete(state);
        clearStorageCsrfCookie(res);
        return res.redirect(`${returnBase}${sep}storage=google&error=csrf`);
    }
    pendingStates.delete(state);
    clearStorageCsrfCookie(res);
    if (oauthError) {
        return res.redirect(`${returnBase}${sep}storage=google&error=failed&detail=${encodeURIComponent(oauthError.slice(0, 120))}`);
    }
    const cfg = googleDriveOAuthConfig();
    if (!cfg || !code) {
        return res.redirect(`${returnBase}${sep}storage=google&error=not_configured`);
    }
    try {
        const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            signal: AbortSignal.timeout(15_000),
            body: new URLSearchParams({
                client_id: cfg.clientId,
                client_secret: cfg.clientSecret,
                code,
                grant_type: 'authorization_code',
                redirect_uri: entry.redirectUri,
            }).toString(),
        });
        if (!tokenResponse.ok) throw new Error('token exchange failed');
        const tokens = (await tokenResponse.json()) as { refresh_token?: string };
        if (!tokens.refresh_token) throw new Error('Google did not return a refresh token');
        const creds = { clientId: cfg.clientId, clientSecret: cfg.clientSecret, refreshToken: tokens.refresh_token };
        const check = await validateGoogleDriveCreds(creds);
        if (!check.ok) throw new Error(check.error);
        const encrypted = encryptCredentials(creds, `storage:${entry.userId}:google_drive`);
        await prisma.$transaction(async (tx) => {
            await tx.storageConnection.updateMany({
                where: { userId: entry.userId, provider: { not: 'google_drive' }, status: 'ACTIVE' },
                data: { status: 'INACTIVE' },
            });
            await tx.storageConnection.upsert({
                where: { userId_provider: { userId: entry.userId, provider: 'google_drive' } },
                create: {
                    userId: entry.userId,
                    provider: 'google_drive',
                    label: check.label,
                    credentialsEncrypted: encrypted.credentialsEncrypted,
                    credentialsIv: encrypted.credentialsIv,
                    status: 'ACTIVE',
                    lastCheckedAt: new Date(),
                },
                update: {
                    label: check.label,
                    credentialsEncrypted: encrypted.credentialsEncrypted,
                    credentialsIv: encrypted.credentialsIv,
                    status: 'ACTIVE',
                    lastError: null,
                    lastCheckedAt: new Date(),
                },
            });
        });
        res.redirect(`${returnBase}${sep}storage=google&connected=1`);
    } catch (error) {
        const message = error instanceof StorageProviderError ? error.message : 'connection failed';
        res.redirect(`${returnBase}${sep}storage=google&error=failed&detail=${encodeURIComponent(message.slice(0, 120))}`);
    }
}

router.get('/google/callback', handleGoogleDriveCallback);

router.post('/telegram', authenticateToken, strictLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(telegramSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const creds = { botToken: parsed.data.botToken.trim(), chatId: parsed.data.chatId.trim() };
    const check = await validateTelegramCreds(creds);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const encrypted = encryptCredentials(creds, `storage:${req.user!.id}:telegram`);
    const connection = await prisma.$transaction(async (tx) => {
        await tx.storageConnection.updateMany({
            where: { userId: req.user!.id, provider: { not: 'telegram' }, status: 'ACTIVE' },
            data: { status: 'INACTIVE' },
        });
        return tx.storageConnection.upsert({
            where: { userId_provider: { userId: req.user!.id, provider: 'telegram' } },
            create: {
                userId: req.user!.id,
                provider: 'telegram',
                label: check.label,
                credentialsEncrypted: encrypted.credentialsEncrypted,
                credentialsIv: encrypted.credentialsIv,
                status: 'ACTIVE',
                lastCheckedAt: new Date(),
            },
            update: {
                label: check.label,
                credentialsEncrypted: encrypted.credentialsEncrypted,
                credentialsIv: encrypted.credentialsIv,
                status: 'ACTIVE',
                lastError: null,
                lastCheckedAt: new Date(),
            },
        });
    });
    res.json({ id: connection.id, provider: connection.provider, label: connection.label, status: connection.status });
});

const activeSchema = z.object({
    provider: z.enum(['platform', 'google_drive', 'telegram']),
});

router.put('/active', authenticateToken, async (req: AuthRequest, res) => {
    const parsed = parseBody(activeSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const target = parsed.data.provider;
    if (target === 'platform') {
        await prisma.storageConnection.updateMany({
            where: { userId: req.user!.id, status: 'ACTIVE' },
            data: { status: 'INACTIVE' },
        });
        return res.json({ activeProvider: 'platform' });
    }
    const existing = await prisma.storageConnection.findUnique({
        where: { userId_provider: { userId: req.user!.id, provider: target } },
        select: { id: true },
    });
    if (!existing) {
        return res.status(404).json({ error: 'Connect this storage provider before selecting it.' });
    }
    await prisma.$transaction([
        prisma.storageConnection.updateMany({
            where: { userId: req.user!.id, provider: { not: target }, status: 'ACTIVE' },
            data: { status: 'INACTIVE' },
        }),
        prisma.storageConnection.update({
            where: { id: existing.id },
            data: { status: 'ACTIVE' },
        }),
    ]);
    return res.json({ activeProvider: target });
});

router.delete('/:provider', authenticateToken, async (req: AuthRequest, res) => {
    const provider = req.params.provider;
    if (!isStorageProvider(provider)) return res.status(400).json({ error: 'Unknown storage provider.' });
    const deleted = await prisma.storageConnection.deleteMany({
        where: { userId: req.user!.id, provider },
    });
    if (!deleted.count) return res.status(404).json({ error: 'No connection for that provider.' });
    res.json({ deleted: deleted.count });
});

// Health check: tries a cheap call against the connected provider and records
// the result so the settings screen can show a stale or broken connection.
router.post('/:provider/check', authenticateToken, strictLimiter, async (req: AuthRequest, res) => {
    const provider = req.params.provider;
    if (!isStorageProvider(provider)) return res.status(400).json({ error: 'Unknown storage provider.' });
    const connection = await prisma.storageConnection.findUnique({
        where: { userId_provider: { userId: req.user!.id, provider } },
    });
    if (!connection) return res.status(404).json({ error: 'No connection for that provider.' });
    let creds: ReturnType<typeof decryptCredentials>;
    try {
        creds = decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv, `storage:${connection.userId}:${connection.provider}`);
    } catch {
        return res.status(500).json({ ok: false, error: 'Stored storage credentials could not be decrypted. Reconnect this provider.' });
    }
    const check = provider === 'telegram' ? await validateTelegramCreds(creds) : await validateGoogleDriveCreds(creds);
    const status = check.ok ? 'ACTIVE' : 'ERROR';
    await prisma.storageConnection.update({
        where: { id: connection.id },
        data: { status, lastError: check.ok ? null : check.error, lastCheckedAt: new Date() },
    });
    if (!check.ok) return res.status(400).json({ ok: false, error: check.error });
    res.json({ ok: true, label: check.label });
});

// Round-trip probe: uploads a small marker file to the user's own storage.
router.post('/:provider/test', authenticateToken, strictLimiter, async (req: AuthRequest, res) => {
    const provider = req.params.provider;
    if (!isStorageProvider(provider)) return res.status(400).json({ error: 'Unknown storage provider.' });
    const connection = await prisma.storageConnection.findUnique({
        where: { userId_provider: { userId: req.user!.id, provider } },
    });
    if (!connection) return res.status(404).json({ error: 'No connection for that provider.' });
    let creds: ReturnType<typeof decryptCredentials>;
    try {
        creds = decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv, `storage:${connection.userId}:${connection.provider}`);
    } catch {
        return res.status(500).json({ ok: false, error: 'Stored storage credentials could not be decrypted. Reconnect this provider.' });
    }
    try {
        const backend = backendFor(provider, creds);
        const marker = Buffer.from(`fynd.money storage test ${new Date().toISOString()}`);
        const { remoteKey } = await backend.upload('fynd-money-storage-test.txt', marker, 'text/plain');
        await backend.download(remoteKey);
        await backend.remove(remoteKey);
        await prisma.storageConnection.update({
            where: { id: connection.id },
            data: { status: 'ACTIVE', lastError: null, lastCheckedAt: new Date() },
        });
        res.json({ ok: true });
    } catch (error) {
        const message = error instanceof StorageProviderError ? error.message : 'Storage test failed.';
        await prisma.storageConnection.update({
            where: { id: connection.id },
            data: { status: 'ERROR', lastError: message, lastCheckedAt: new Date() },
        });
        return res.status(502).json({ ok: false, error: message });
    }
});

export default router;
