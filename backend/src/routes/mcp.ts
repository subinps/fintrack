import crypto from 'node:crypto';
import { createAsyncRouter } from '../lib/async-handler';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { badRequest, parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { hashToken, issueToken } from '../services/tokens';
import { requireUserStepUp } from '../middleware/stepup';
import { createNotification } from '../services/notifications';
import { resolveApiOrigin, resolveRequestOrigin } from '../lib/request-origin';
import { mcpToolCatalog } from '../mcp/server';
import { normalizeToolPacks, publicToolPacksCatalog, VALID_MCP_TOOL_PACK_IDS } from '../mcp/tool-packs';
import { isSafeDcrRedirectUri } from './mcp-oauth';

const router = createAsyncRouter();

router.use(authenticateToken);

const scopesSchema = z.array(z.enum(['read', 'write:transactions'])).min(1).max(2);

const toolModeSchema = z.enum(['COMPACT', 'FULL']);
const toolPacksSchema = z
    .array(z.string().trim().toLowerCase().refine((id) => VALID_MCP_TOOL_PACK_IDS.has(id), { message: 'Unknown tool pack' }))
    .max(20);

const createTokenSchema = z.object({
    name: z.string().trim().min(1).max(60),
    scopes: scopesSchema.default(['read']),
    writeMode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
    toolMode: toolModeSchema.default('COMPACT'),
    toolPacks: toolPacksSchema.optional(),
    accountAllowList: z.array(z.coerce.number().int().positive()).max(50).optional(),
    expiresInDays: z.union([z.coerce.number().int().min(1).max(365), z.null()]).optional(),
});

const updateTokenSchema = z
    .object({
        name: z.string().trim().min(1).max(60).optional(),
        scopes: scopesSchema.optional(),
        writeMode: z.enum(['DRAFT', 'DIRECT']).optional(),
        toolMode: toolModeSchema.optional(),
        toolPacks: toolPacksSchema.optional(),
        accountAllowList: z.array(z.coerce.number().int().positive()).max(50).optional(),
        expiresInDays: z.union([z.coerce.number().int().min(1).max(365), z.null()]).optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
        message: 'Provide at least one field to update',
    });

const updateSettingsSchema = z.object({
    auditEnabled: z.boolean(),
});

/** Default 90 days, max 365 days, or null for tokens that never expire. */
export const TOKEN_DEFAULT_EXPIRY_DAYS = 90;
export const TOKEN_MAX_EXPIRY_DAYS = 365;
export function tokenExpiryFrom(days: number | null | undefined, now = Date.now()): Date | null {
    if (days === null) return null;
    const effective = Math.min(TOKEN_MAX_EXPIRY_DAYS, Math.max(1, days ?? TOKEN_DEFAULT_EXPIRY_DAYS));
    return new Date(now + effective * 86_400_000);
}

const tokenSelect = {
    id: true,
    name: true,
    prefix: true,
    scopes: true,
    writeMode: true,
    toolMode: true,
    toolPacks: true,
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

export function requestOrigin(req: Pick<AuthRequest, 'headers' | 'get' | 'protocol'>) {
    const configured = process.env.PUBLIC_URL?.trim() || process.env.APP_URL?.trim();
    if (configured) return configured.replace(/\/+$/, '');
    return resolveRequestOrigin(req) || resolveApiOrigin(req);
}

router.get('/tokens', readLimiter, async (req: AuthRequest, res) => {
    const tokens = await prisma.personalAccessToken.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        select: tokenSelect,
    });
    res.json({ data: tokens });
});

router.post('/tokens', writeLimiter, requireUserStepUp('mcp.token_create', () => ''), async (req: AuthRequest, res) => {
    const parsed = parseBody(createTokenSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const allowList = parsed.data.accountAllowList ? [...new Set(parsed.data.accountAllowList)] : [];
    const toolPacks = normalizeToolPacks(parsed.data.toolPacks ?? []);
    if (!(await allAccountsOwnedBy(req.user!.id, allowList))) {
        return badRequest(res, 'One of the accounts does not belong to you', 'ACCOUNT_NOT_FOUND');
    }

    const issued = issueToken();
    const expiresAt = tokenExpiryFrom(parsed.data.expiresInDays);

    const created = await prisma.personalAccessToken.create({
        data: {
            userId: req.user!.id,
            name: parsed.data.name,
            prefix: issued.prefix,
            tokenHash: issued.tokenHash,
            scopes: parsed.data.scopes,
            writeMode: parsed.data.writeMode,
            toolMode: parsed.data.toolMode,
            toolPacks,
            accountAllowList: allowList,
            expiresAt,
        },
    });

    // The account holder hears about every new token: in-app + push + email.
    await createNotification({
        userId: req.user!.id,
        type: 'security',
        title: 'New AI access token created',
        body: `A token "${created.name}" (${created.writeMode}, scopes: ${created.scopes.join(', ')}) was created and ${expiresAt ? `expires ${expiresAt.toISOString().slice(0, 10)}` : 'does not expire'}. Revoke it in Settings if this was not you.`,
        href: '/?tab=connect-ai',
        email: true,
    }).catch(() => undefined);

    const origin = requestOrigin(req);
    res.status(201).json({
        data: {
            id: created.id,
            name: created.name,
            prefix: created.prefix,
            scopes: created.scopes,
            writeMode: created.writeMode,
            toolMode: created.toolMode,
            toolPacks: created.toolPacks,
            accountAllowList: created.accountAllowList,
            expiresAt: created.expiresAt,
            token: issued.token,
            setup: publicSnippet(`${origin}/mcp`, issued.token),
        },
    });
});

router.patch('/tokens/:id', writeLimiter, async (req: AuthRequest, res, next) => {
    const parsed = parseBody(updateTokenSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const token = await prisma.personalAccessToken.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!token) return res.status(404).json({ error: 'Token not found', code: 'TOKEN_NOT_FOUND' });
    if (token.revokedAt) return badRequest(res, 'Revoked keys cannot be edited', 'TOKEN_REVOKED');

    // Escalation needs step-up: broader scopes, DRAFT -> DIRECT, a wider
    // account allowlist, or a later expiry. Narrowing a token is always free.
    const scopeRank = (scopes: string[]) => (scopes.includes('write:transactions') ? 2 : 1);
    const allowWidened =
        parsed.data.accountAllowList !== undefined &&
        (parsed.data.accountAllowList.length === 0
            ? token.accountAllowList.length > 0
            : parsed.data.accountAllowList.some((id) => !token.accountAllowList.includes(id)));
    const nextExpiry = parsed.data.expiresInDays !== undefined ? tokenExpiryFrom(parsed.data.expiresInDays) : undefined;
    const expiryExtended =
        nextExpiry !== undefined &&
        (nextExpiry === null
            ? token.expiresAt !== null
            : token.expiresAt !== null && nextExpiry.getTime() > token.expiresAt.getTime());
    const packsWidened =
        parsed.data.toolPacks !== undefined &&
        token.toolPacks.length > 0 &&
        (parsed.data.toolPacks.length === 0 ||
            parsed.data.toolPacks.some((pack) => !token.toolPacks.includes(pack)));
    const escalates =
        (parsed.data.scopes !== undefined && scopeRank(parsed.data.scopes) > scopeRank(token.scopes)) ||
        (parsed.data.writeMode === 'DIRECT' && token.writeMode !== 'DIRECT') ||
        allowWidened ||
        packsWidened ||
        expiryExtended;
    if (escalates) {
        return requireUserStepUp('mcp.token_escalate', () => token.id)(req, res, next);
    }
    next();
}, async (req: AuthRequest, res) => {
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
    if (parsed.data.toolMode !== undefined) data.toolMode = parsed.data.toolMode;
    if (parsed.data.toolPacks !== undefined) data.toolPacks = normalizeToolPacks(parsed.data.toolPacks);
    if (allowList !== undefined) data.accountAllowList = allowList;
    if (parsed.data.expiresInDays !== undefined) {
        data.expiresAt = tokenExpiryFrom(parsed.data.expiresInDays);
    }

    const updated = await prisma.personalAccessToken.update({
        where: { id: token.id },
        data,
        select: tokenSelect,
    });
    res.json({ data: updated });
});

router.delete('/tokens/:id', writeLimiter, async (req: AuthRequest, res, next) => {
    const permanent = req.query.permanent === 'true' || req.query.permanent === '1';
    if (permanent) return requireUserStepUp('mcp.token_delete', () => String(req.params.id))(req, res, next);
    next();
}, async (req: AuthRequest, res) => {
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
        where: { userId: req.user!.id, deletedAt: null } as never,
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

/**
 * Audit rows are never hard-deleted by the audited user. DELETE
 * tombstones them: tool, status and time survive for reconstruction, the
 * argument payload is redacted, and the tombstoning itself is audited.
 * Only the admin retention sweep removes rows, past the retention floor.
 */
router.delete('/audit', writeLimiter, async (req: AuthRequest, res) => {
    const result = await prisma.mcpAuditLog.updateMany({
        where: { userId: req.user!.id, deletedAt: null } as never,
        data: { args: {}, summary: null, error: null, deletedAt: new Date() } as never,
    });
    await prisma.mcpAuditLog.create({
        data: {
            userId: req.user!.id,
            tool: 'audit.tombstone',
            args: { tombstonedCount: result.count },
            status: 'OK',
            summary: `Audit log tombstoned (${result.count} rows)`,
        },
    });
    res.json({ data: { ok: true, tombstonedCount: result.count } });
});

router.get('/settings', readLimiter, async (req: AuthRequest, res) => {
    const [account, auditCount] = await Promise.all([
        prisma.user.findUnique({ where: { id: req.user!.id }, select: { mcpAuditEnabled: true } }),
        prisma.mcpAuditLog.count({ where: { userId: req.user!.id, deletedAt: null } as never }),
    ]);
    res.json({ data: { auditEnabled: account?.mcpAuditEnabled ?? true, auditCount } });
});

router.patch('/settings', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(updateSettingsSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    // The toggle itself is always audited, before it takes effect.
    await prisma.mcpAuditLog.create({
        data: {
            userId: req.user!.id,
            tool: 'audit.settings',
            args: { auditEnabled: parsed.data.auditEnabled },
            status: 'OK',
            summary: `MCP audit ${parsed.data.auditEnabled ? 'enabled' : 'disabled'} for read tools (writes are always audited)`,
        },
    });
    await prisma.user.update({
        where: { id: req.user!.id },
        data: { mcpAuditEnabled: parsed.data.auditEnabled },
    });
    const auditCount = await prisma.mcpAuditLog.count({ where: { userId: req.user!.id, deletedAt: null } as never });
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
            toolPacks: publicToolPacksCatalog(),
            modes: {
                COMPACT: 'Default: ~16 core tools + find_tools/call_tool (~2.5K tokens)',
                FULL: 'All tools exposed upfront (higher token use; >128 tools may hit OpenAI caps)',
                queryOverrides: '?mode=compact|full&packs=core,splits (packs can only narrow token access)',
            },
        },
    });
});

const createOAuthClientSchema = z.object({
    name: z.string().trim().min(1).max(80).default('ChatGPT Connector'),
    redirectUris: z
        .array(
            z.string().url().refine((uri) => isSafeDcrRedirectUri(uri), {
                message: 'Redirect URI must be HTTPS, loopback HTTP, or an allowed native app scheme.',
            }),
        )
        .min(1)
        .max(10)
        .default(['https://chatgpt.com/connector_platform_oauth_redirect']),
});

router.post('/oauth-clients', writeLimiter, requireUserStepUp('mcp.oauth_client_create', () => ''), async (req: AuthRequest, res) => {
    const parsed = parseBody(createOAuthClientSchema, req.body ?? {});
    if (!parsed.ok) return res.status(400).json(parsed.error);

    const clientId = crypto.randomUUID();
    const clientSecret = crypto.randomBytes(32).toString('hex');
    const issuedAt = Math.floor(Date.now() / 1000);
    const origin = requestOrigin(req);

    await prisma.mcpOAuthClient.create({
        data: {
            clientId,
            // Only sha256(secret) is stored; the raw secret is returned once below.
            clientSecretHash: hashToken(clientSecret),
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
