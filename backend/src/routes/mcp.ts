import crypto from 'node:crypto';
import { createAsyncRouter } from '../lib/async-handler';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { badRequest, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { issueToken } from '../services/tokens';
import { mcpToolCatalog } from '../mcp/server';

const router = createAsyncRouter();

router.use(authenticateToken);

const scopesSchema = z.array(z.enum(['read', 'write:transactions'])).min(1).max(2);

const createTokenSchema = z.object({
    name: z.string().trim().min(1).max(60),
    scopes: scopesSchema.default(['read']),
    writeMode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
    accountAllowList: z.array(z.coerce.number().int().positive()).max(50).optional(),
    expiresInDays: z.union([z.coerce.number().int().min(1).max(3650), z.null()]).optional(),
});

const updateTokenSchema = z
    .object({
        name: z.string().trim().min(1).max(60).optional(),
        scopes: scopesSchema.optional(),
        writeMode: z.enum(['DRAFT', 'DIRECT']).optional(),
        accountAllowList: z.array(z.coerce.number().int().positive()).max(50).optional(),
        expiresInDays: z.union([z.coerce.number().int().min(1).max(3650), z.null()]).optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
        message: 'Provide at least one field to update',
    });

const updateSettingsSchema = z.object({
    auditEnabled: z.boolean(),
});

const tokenSelect = {
    id: true,
    name: true,
    prefix: true,
    scopes: true,
    writeMode: true,
    accountAllowList: true,
    expiresAt: true,
    revokedAt: true,
    lastUsedAt: true,
    createdAt: true,
} as const;

async function allAccountsOwnedBy(userId: string, accountIds: number[] | undefined): Promise<boolean> {
    if (!accountIds?.length) return true;
    const unique = [...new Set(accountIds)];
    const owned = await prisma.account.count({ where: { userId, id: { in: unique } } });
    return owned === unique.length;
}

function publicSnippet(url: string, token: string) {
    return {
        url,
        claudeDesktop: {
            mcpServers: {
                fynd: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } },
            },
        },
        claudeCode: `claude mcp add --transport http fynd ${url} --header "Authorization: Bearer ${token}"`,
        generic: { transport: 'streamable-http', headers: { Authorization: `Bearer ${token}` } },
    };
}

const HOST_PATTERN = /^(?:\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::\d{1,5})?$/i;

function safeHost(value: string | undefined): string | null {
    if (!value) return null;
    const host = value.split(',')[0].trim().toLowerCase();
    return HOST_PATTERN.test(host) ? host : null;
}

function forwardedHttps(req: Pick<AuthRequest, 'headers' | 'protocol'>): boolean {
    if (req.protocol === 'https') return true;
    const protoHeader = String(req.headers['x-forwarded-proto'] ?? '')
        .split(',')[0]
        .trim()
        .toLowerCase();
    if (protoHeader === 'https') return true;
    const sslHeader = String(req.headers['x-forwarded-ssl'] ?? '').trim().toLowerCase();
    if (sslHeader === 'on') return true;
    const cfVisitor = String(req.headers['cf-visitor'] ?? '');
    if (cfVisitor.includes('"https"')) return true;
    return false;
}

export function requestOrigin(req: Pick<AuthRequest, 'headers' | 'get' | 'protocol'>) {
    if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
    // Only forward headers that pass a strict host check, so an injected
    // X-Forwarded-Host cannot land an attacker's URL in the setup snippet.
    const host = safeHost(String(req.headers['x-forwarded-host'] ?? '')) ?? safeHost(req.get('host')) ?? 'localhost:3005';
    const proto = forwardedHttps(req) ? 'https' : 'http';
    return `${proto}://${host}`;
}

router.get('/tokens', readLimiter, async (req: AuthRequest, res) => {
    const tokens = await prisma.personalAccessToken.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        select: tokenSelect,
    });
    res.json({ data: tokens });
});

router.post('/tokens', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(createTokenSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const allowList = parsed.data.accountAllowList ? [...new Set(parsed.data.accountAllowList)] : [];
    if (!(await allAccountsOwnedBy(req.user!.id, allowList))) {
        return badRequest(res, 'One of the accounts does not belong to you', 'ACCOUNT_NOT_FOUND');
    }

    const issued = issueToken();
    const expiresAt = parsed.data.expiresInDays ? new Date(Date.now() + parsed.data.expiresInDays * 86_400_000) : null;

    const created = await prisma.personalAccessToken.create({
        data: {
            userId: req.user!.id,
            name: parsed.data.name,
            prefix: issued.prefix,
            tokenHash: issued.tokenHash,
            scopes: parsed.data.scopes,
            writeMode: parsed.data.writeMode,
            accountAllowList: allowList,
            expiresAt,
        },
    });

    const origin = requestOrigin(req);
    res.status(201).json({
        data: {
            id: created.id,
            name: created.name,
            prefix: created.prefix,
            scopes: created.scopes,
            writeMode: created.writeMode,
            accountAllowList: created.accountAllowList,
            expiresAt: created.expiresAt,
            token: issued.token,
            setup: publicSnippet(`${origin}/mcp`, issued.token),
        },
    });
});

router.patch('/tokens/:id', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updateTokenSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const token = await prisma.personalAccessToken.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!token) return res.status(404).json({ error: 'Token not found', code: 'TOKEN_NOT_FOUND' });
    if (token.revokedAt) return badRequest(res, 'Revoked keys cannot be edited', 'TOKEN_REVOKED');

    const allowList =
        parsed.data.accountAllowList !== undefined ? [...new Set(parsed.data.accountAllowList)] : undefined;
    if (!(await allAccountsOwnedBy(req.user!.id, allowList))) {
        return badRequest(res, 'One of the accounts does not belong to you', 'ACCOUNT_NOT_FOUND');
    }

    const data: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) data.name = parsed.data.name;
    if (parsed.data.scopes !== undefined) data.scopes = parsed.data.scopes;
    if (parsed.data.writeMode !== undefined) data.writeMode = parsed.data.writeMode;
    if (allowList !== undefined) data.accountAllowList = allowList;
    if (parsed.data.expiresInDays !== undefined) {
        data.expiresAt =
            parsed.data.expiresInDays === null
                ? null
                : new Date(Date.now() + parsed.data.expiresInDays * 86_400_000);
    }

    const updated = await prisma.personalAccessToken.update({
        where: { id: token.id },
        data,
        select: tokenSelect,
    });
    res.json({ data: updated });
});

router.delete('/tokens/:id', writeLimiter, async (req: AuthRequest, res) => {
    const token = await prisma.personalAccessToken.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!token) return res.status(404).json({ error: 'Token not found', code: 'TOKEN_NOT_FOUND' });

    const permanent = req.query.permanent === 'true' || req.query.permanent === '1';
    if (permanent) {
        await prisma.personalAccessToken.delete({ where: { id: token.id } });
        return res.json({ data: { ok: true, deleted: true } });
    }

    await prisma.personalAccessToken.update({ where: { id: token.id }, data: { revokedAt: new Date() } });
    res.json({ data: { ok: true, deleted: false } });
});

router.get('/audit', readLimiter, async (req: AuthRequest, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const logs = await prisma.mcpAuditLog.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { token: { select: { name: true, prefix: true } } },
    });
    res.json({
        data: logs.map((log) => ({
            id: log.id,
            tool: log.tool,
            status: log.status,
            summary: log.summary,
            error: log.error,
            durationMs: log.durationMs,
            tokenName: log.token?.name ?? null,
            createdAt: log.createdAt.toISOString(),
        })),
    });
});

router.delete('/audit', writeLimiter, async (req: AuthRequest, res) => {
    const result = await prisma.mcpAuditLog.deleteMany({ where: { userId: req.user!.id } });
    res.json({ data: { ok: true, deletedCount: result.count } });
});

router.get('/settings', readLimiter, async (req: AuthRequest, res) => {
    const [account, auditCount] = await Promise.all([
        prisma.user.findUnique({ where: { id: req.user!.id }, select: { mcpAuditEnabled: true } }),
        prisma.mcpAuditLog.count({ where: { userId: req.user!.id } }),
    ]);
    res.json({ data: { auditEnabled: account?.mcpAuditEnabled ?? true, auditCount } });
});

router.patch('/settings', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updateSettingsSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    await prisma.user.update({
        where: { id: req.user!.id },
        data: { mcpAuditEnabled: parsed.data.auditEnabled },
    });
    const auditCount = await prisma.mcpAuditLog.count({ where: { userId: req.user!.id } });
    res.json({ data: { auditEnabled: parsed.data.auditEnabled, auditCount } });
});

router.get('/setup', readLimiter, async (req: AuthRequest, res) => {
    const origin = requestOrigin(req);
    res.json({
        data: {
            url: `${origin}/mcp`,
            transport: 'streamable-http',
            auth: 'OAuth 2.1 (ChatGPT) or Bearer token created in Settings › Connect AI',
            oauth: {
                issuer: origin,
                authorizationUrl: `${origin}/authorize`,
                tokenUrl: `${origin}/token`,
                registrationUrl: `${origin}/register`,
                resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource/mcp`,
            },
            tools: mcpToolCatalog(),
        },
    });
});

const createOAuthClientSchema = z.object({
    name: z.string().trim().min(1).max(80).default('ChatGPT Connector'),
    redirectUris: z
        .array(z.string().url())
        .min(1)
        .max(10)
        .default(['https://chatgpt.com/connector_platform_oauth_redirect']),
});

router.post('/oauth-clients', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(createOAuthClientSchema, req.body ?? {});
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const clientId = crypto.randomUUID();
    const clientSecret = crypto.randomBytes(32).toString('hex');
    const issuedAt = Math.floor(Date.now() / 1000);
    const origin = requestOrigin(req);

    await prisma.mcpOAuthClient.create({
        data: {
            clientId,
            clientSecret,
            clientSecretExpiresAt: 0,
            clientIdIssuedAt: issuedAt,
            redirectUris: parsed.data.redirectUris,
            clientName: parsed.data.name,
            tokenEndpointAuthMethod: 'client_secret_post',
            metadata: {
                client_id: clientId,
                client_name: parsed.data.name,
                redirect_uris: parsed.data.redirectUris,
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                token_endpoint_auth_method: 'client_secret_post',
                client_id_issued_at: issuedAt,
                client_secret_expires_at: 0,
            },
        },
    });

    res.status(201).json({
        data: {
            clientId,
            clientSecret,
            clientName: parsed.data.name,
            redirectUris: parsed.data.redirectUris,
            authorizationUrl: `${origin}/authorize`,
            tokenUrl: `${origin}/token`,
            registrationUrl: `${origin}/register`,
            scope: 'read write:transactions',
        },
    });
});

export default router;
