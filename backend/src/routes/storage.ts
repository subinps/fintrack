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
import { resolveApiOrigin, resolveWebOrigin } from '../lib/request-origin';

const router = createAsyncRouter();

function googleDriveOAuthConfig() {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    return clientId && clientSecret ? { clientId, clientSecret } : null;
}

// In-memory state store for storage OAuth; short-lived and bounded.
const pendingStates = new Map<string, { userId: string; expiresAt: number; returnTo?: string }>();
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 2000;

function pruneStates() {
    const now = Date.now();
    for (const [state, entry] of pendingStates) {
        if (entry.expiresAt < now) pendingStates.delete(state);
    }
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
                masked = maskCredentials(decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv));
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

// Starts the Google OAuth flow for Drive. The redirect lands back here with the
// code; the app stores only the refresh token.
router.get('/google/start', authenticateToken, strictLimiter, (req: AuthRequest, res) => {
    const cfg = googleDriveOAuthConfig();
    if (!cfg) {
        return res.status(400).json({ error: 'Google Drive is not configured on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).' });
    }
    pruneStates();
    if (pendingStates.size >= MAX_PENDING_STATES) {
        return res.status(429).json({ error: 'Too many pending storage authorization attempts. Try again shortly.' });
    }
    const state = crypto.randomBytes(32).toString('base64url');
    const returnTo = sanitizeStorageReturnTo(req.query.redirect);
    pendingStates.set(state, { userId: req.user!.id, expiresAt: Date.now() + STATE_TTL_MS, ...(returnTo ? { returnTo } : {}) });
    const redirectUri = `${resolveApiOrigin(req)}/api/storage/google/callback`;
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

router.get('/google/callback', async (req, res) => {
    const code = String(req.query.code ?? '');
    const state = String(req.query.state ?? '');
    const entry = pendingStates.get(state);
    const webBase = `${resolveWebOrigin(req)}/?tab=profile&section=data`;
    const returnBase = entry?.returnTo || webBase;
    const sep = returnBase.includes('?') ? '&' : '?';
    if (!entry || entry.expiresAt < Date.now()) {
        pendingStates.delete(state);
        return res.redirect(`${returnBase}${sep}storage=google&error=expired`);
    }
    pendingStates.delete(state);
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
                redirect_uri: `${resolveApiOrigin(req)}/api/storage/google/callback`,
            }).toString(),
        });
        if (!tokenResponse.ok) throw new Error('token exchange failed');
        const tokens = (await tokenResponse.json()) as { refresh_token?: string };
        if (!tokens.refresh_token) throw new Error('Google did not return a refresh token');
        const creds = { clientId: cfg.clientId, clientSecret: cfg.clientSecret, refreshToken: tokens.refresh_token };
        const check = await validateGoogleDriveCreds(creds);
        if (!check.ok) throw new Error(check.error);
        const encrypted = encryptCredentials(creds);
        await prisma.storageConnection.upsert({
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
        res.redirect(`${returnBase}${sep}storage=google&connected=1`);
    } catch (error) {
        const message = error instanceof StorageProviderError ? error.message : 'connection failed';
        res.redirect(`${returnBase}${sep}storage=google&error=failed&detail=${encodeURIComponent(message.slice(0, 120))}`);
    }
});

router.post('/telegram', authenticateToken, strictLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(telegramSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);
    const creds = { botToken: parsed.data.botToken.trim(), chatId: parsed.data.chatId.trim() };
    const check = await validateTelegramCreds(creds);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const encrypted = encryptCredentials(creds);
    const connection = await prisma.storageConnection.upsert({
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
    res.json({ id: connection.id, provider: connection.provider, label: connection.label, status: connection.status });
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
    const creds = decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv);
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
    const creds = decryptCredentials(connection.credentialsEncrypted, connection.credentialsIv);
    try {
        const backend = backendFor(provider, creds);
        const marker = Buffer.from(`fynd.money storage test ${new Date().toISOString()}`);
        const { remoteKey } = await backend.upload('fynd-money-storage-test.txt', marker, 'text/plain');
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
