import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import { InvalidGrantError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { authorizationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { revocationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/revoke.js';
import { tokenHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/token.js';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { prisma } from '../lib/prisma';
import { findUserByEmail } from '../lib/auth-users';
import { logger } from '../lib/logger';
import { authenticatePersonalToken, hashToken, issueToken } from '../services/tokens';
import { requestOrigin } from './mcp';

const SUPPORTED_SCOPES = ['read', 'write:transactions'] as const;
const ACCESS_TOKEN_TTL_SECONDS = 30 * 86_400; // 30 days
const REFRESH_TOKEN_TTL_SECONDS = 90 * 86_400; // 90 days
const AUTH_CODE_TTL_MS = 10 * 60_000; // 10 minutes
const DUMMY_PASSWORD_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8u1qP9X2sN6g8g6x7J5N8X5O8p4y1y';

type PendingAuthPayload = {
    type: 'mcp_oauth_req';
    clientId: string;
    clientName: string;
    redirectUri: string;
    codeChallenge: string;
    state: string | null;
    scopes: string[];
    resource: string | null;
};

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function normalizeRequestedScopes(scopes?: string[]): string[] {
    if (!scopes || scopes.length === 0) return ['read'];
    const filtered = scopes.filter((scope) => scope === 'read' || scope === 'write:transactions');
    if (filtered.length === 0) return ['read'];
    return filtered.includes('write:transactions') ? ['read', 'write:transactions'] : ['read'];
}

function renderConsentPage(opts: {
    requestToken: string;
    clientName: string;
    redirectHost: string;
    defaultScope: 'read' | 'write:transactions';
    error?: string;
    email?: string;
}): string {
    const readChecked = opts.defaultScope === 'read' ? 'checked' : '';
    const writeChecked = opts.defaultScope === 'write:transactions' ? 'checked' : '';
    const errorHtml = opts.error
        ? `<div class="error" role="alert">${escapeHtml(opts.error)}</div>`
        : '';

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Connect ${escapeHtml(opts.clientName)} to FinTrack</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #09090b; color: #f4f4f5; min-height: 100vh;
    display: flex; align-items: center; justify-content: center; padding: 24px;
  }
  .card {
    width: 100%; max-width: 440px; background: #111114; border: 1px solid #27272a;
    border-radius: 16px; padding: 28px; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
  }
  .eyebrow { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #a1a1aa; margin-bottom: 6px; }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; }
  .sub { margin: 0 0 20px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
  .error {
    background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35);
    color: #fca5a5; padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-bottom: 16px;
  }
  label.field { display: block; font-size: 12px; font-weight: 500; color: #d4d4d8; margin-bottom: 6px; }
  input[type="email"], input[type="password"] {
    width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid #27272a;
    background: #18181b; color: #f4f4f5; font-size: 14px; margin-bottom: 14px;
  }
  input[type="email"]:focus, input[type="password"]:focus { outline: 2px solid #3b82f6; border-color: transparent; }
  fieldset { border: 1px solid #27272a; border-radius: 10px; padding: 12px; margin: 0 0 14px; }
  legend { font-size: 12px; color: #a1a1aa; padding: 0 6px; }
  .opt { display: flex; align-items: flex-start; gap: 10px; font-size: 13px; padding: 5px 0; cursor: pointer; }
  .opt small { display: block; color: #a1a1aa; font-size: 11px; margin-top: 2px; }
  .actions { display: flex; gap: 10px; margin-top: 18px; }
  button {
    flex: 1; padding: 11px 14px; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1px solid transparent;
  }
  .primary { background: #3b82f6; color: #ffffff; }
  .secondary { background: transparent; border-color: #27272a; color: #d4d4d8; }
</style>
</head>
<body>
  <main class="card">
    <div class="eyebrow">FinTrack MCP OAuth</div>
    <h1>Authorize ${escapeHtml(opts.clientName)}</h1>
    <p class="sub">Sign in with your FinTrack account to grant <strong>${escapeHtml(opts.clientName)}</strong> (${escapeHtml(opts.redirectHost)}) access to your ledger. You can review or revoke access anytime under Connect AI.</p>
    ${errorHtml}
    <form method="POST" action="/authorize/confirm">
      <input type="hidden" name="request_token" value="${escapeHtml(opts.requestToken)}" />
      <label class="field" for="email">FinTrack email</label>
      <input id="email" name="email" type="email" required autocomplete="email" value="${escapeHtml(opts.email ?? '')}" />
      <label class="field" for="password">Password</label>
      <input id="password" name="password" type="password" required autocomplete="current-password" />
      <fieldset>
        <legend>Permissions</legend>
        <label class="opt">
          <input type="radio" name="access_scope" value="read" ${readChecked} />
          <span>Read-only<small>View balances, transactions, budgets, goals and reports</small></span>
        </label>
        <label class="opt">
          <input type="radio" name="access_scope" value="write:transactions" ${writeChecked} />
          <span>Read &amp; write<small>Also record transactions, splits, budgets and goals</small></span>
        </label>
      </fieldset>
      <fieldset>
        <legend>When AI writes transactions</legend>
        <label class="opt">
          <input type="radio" name="write_mode" value="DRAFT" checked />
          <span>Save as drafts (recommended)<small>You approve entries inside FinTrack before they post</small></span>
        </label>
        <label class="opt">
          <input type="radio" name="write_mode" value="DIRECT" />
          <span>Post directly<small>Write straight to your ledger</small></span>
        </label>
      </fieldset>
      <div class="actions">
        <button class="secondary" type="submit" name="decision" value="deny" formnovalidate>Deny</button>
        <button class="primary" type="submit" name="decision" value="approve">Authorize</button>
      </div>
    </form>
  </main>
</body>
</html>`;
}

const clientsStore: OAuthRegisteredClientsStore = {
    async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
        const row = await prisma.mcpOAuthClient.findUnique({ where: { clientId } });
        if (!row) return undefined;
        return {
            ...(row.metadata as Record<string, unknown>),
            client_id: row.clientId,
            client_secret: row.clientSecret ?? undefined,
            client_secret_expires_at: row.clientSecretExpiresAt ?? undefined,
            client_id_issued_at: row.clientIdIssuedAt,
            redirect_uris: row.redirectUris,
            client_name: row.clientName ?? undefined,
            token_endpoint_auth_method: row.tokenEndpointAuthMethod,
        } as OAuthClientInformationFull;
    },

    async registerClient(
        client: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>
    ): Promise<OAuthClientInformationFull> {
        const withId = client as OAuthClientInformationFull;
        const clientId = withId.client_id ?? crypto.randomUUID();
        const issuedAt = withId.client_id_issued_at ?? Math.floor(Date.now() / 1000);
        const full: OAuthClientInformationFull = {
            ...withId,
            client_id: clientId,
            client_id_issued_at: issuedAt,
        };
        try {
            await prisma.mcpOAuthClient.create({
                data: {
                    clientId,
                    clientSecret: full.client_secret ?? null,
                    clientSecretExpiresAt: full.client_secret_expires_at ?? null,
                    clientIdIssuedAt: issuedAt,
                    redirectUris: full.redirect_uris.map(String),
                    clientName: full.client_name ?? null,
                    tokenEndpointAuthMethod: full.token_endpoint_auth_method ?? 'client_secret_post',
                    metadata: JSON.parse(JSON.stringify(full)),
                },
            });
        } catch (err) {
            logger.error({ err, clientId }, 'Failed to persist registered MCP OAuth client');
            throw err;
        }
        return full;
    },
};

const oauthProvider: OAuthServerProvider = {
    clientsStore,

    async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
        const normalizedScopes = normalizeRequestedScopes(params.scopes);
        const clientName = client.client_name ?? 'AI Client';
        let redirectHost = params.redirectUri;
        try {
            redirectHost = new URL(params.redirectUri).host;
        } catch {
            // keep literal if parsing fails
        }
        const payload: PendingAuthPayload = {
            type: 'mcp_oauth_req',
            clientId: client.client_id,
            clientName,
            redirectUri: params.redirectUri,
            codeChallenge: params.codeChallenge,
            state: params.state ?? null,
            scopes: normalizedScopes,
            resource: params.resource?.href ?? null,
        };
        const requestToken = jwt.sign(payload, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '10m' });
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"
        );
        res.status(200).type('html').send(
            renderConsentPage({
                requestToken,
                clientName,
                redirectHost,
                defaultScope: normalizedScopes.includes('write:transactions') ? 'write:transactions' : 'read',
            })
        );
    },

    async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
        const record = await prisma.mcpOAuthCode.findUnique({ where: { code: authorizationCode } });
        if (!record || record.clientId !== client.client_id || record.usedAt || record.expiresAt < new Date()) {
            throw new InvalidGrantError('Invalid or expired authorization code');
        }
        return record.codeChallenge;
    },

    async exchangeAuthorizationCode(
        client: OAuthClientInformationFull,
        authorizationCode: string,
        _codeVerifier?: string,
        redirectUri?: string
    ): Promise<OAuthTokens> {
        const now = new Date();
        const claimed = await prisma.mcpOAuthCode.updateMany({
            where: {
                code: authorizationCode,
                clientId: client.client_id,
                usedAt: null,
                expiresAt: { gt: now },
            },
            data: { usedAt: now },
        });
        if (claimed.count !== 1) {
            throw new InvalidGrantError('Authorization code is invalid, expired, or already used');
        }

        const record = await prisma.mcpOAuthCode.findUnique({ where: { code: authorizationCode } });
        if (!record) throw new InvalidGrantError('Authorization code not found');
        if (redirectUri && record.redirectUri !== redirectUri) {
            throw new InvalidGrantError('redirect_uri does not match authorization request');
        }

        return issueOAuthTokenPair({
            userId: record.userId,
            clientId: client.client_id,
            clientName: client.client_name ?? 'OAuth Client',
            scopes: record.scopes,
            writeMode: record.writeMode === 'DIRECT' ? 'DIRECT' : 'DRAFT',
        });
    },

    async exchangeRefreshToken(
        client: OAuthClientInformationFull,
        refreshToken: string,
        requestedScopes?: string[]
    ): Promise<OAuthTokens> {
        const now = new Date();
        const refreshHash = hashToken(refreshToken);
        const claimed = await prisma.mcpOAuthRefreshToken.updateMany({
            where: {
                tokenHash: refreshHash,
                clientId: client.client_id,
                revokedAt: null,
                expiresAt: { gt: now },
            },
            data: { revokedAt: now },
        });
        if (claimed.count !== 1) {
            throw new InvalidGrantError('Invalid or expired refresh token');
        }

        const existing = await prisma.mcpOAuthRefreshToken.findUnique({ where: { tokenHash: refreshHash } });
        if (!existing) throw new InvalidGrantError('Invalid refresh token');

        if (existing.patId) {
            await prisma.personalAccessToken
                .updateMany({
                    where: { id: existing.patId, revokedAt: null },
                    data: { revokedAt: now },
                })
                .catch(() => undefined);
        }

        const effectiveScopes = requestedScopes?.length
            ? existing.scopes.filter((scope) => requestedScopes.includes(scope))
            : existing.scopes;
        const scopes = effectiveScopes.length > 0 ? effectiveScopes : existing.scopes;

        return issueOAuthTokenPair({
            userId: existing.userId,
            clientId: client.client_id,
            clientName: client.client_name ?? 'OAuth Client',
            scopes,
            writeMode: existing.writeMode === 'DIRECT' ? 'DIRECT' : 'DRAFT',
        });
    },

    async verifyAccessToken(token: string): Promise<AuthInfo> {
        const verified = await authenticatePersonalToken(token);
        if (!verified) throw new InvalidGrantError('Invalid or expired access token');
        return {
            token,
            clientId: verified.id,
            scopes: verified.scopes,
            extra: { userId: verified.userId },
        };
    },

    async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
        const now = new Date();
        const hashed = hashToken(request.token);
        await prisma.mcpOAuthRefreshToken
            .updateMany({
                where: { tokenHash: hashed, clientId: client.client_id, revokedAt: null },
                data: { revokedAt: now },
            })
            .catch(() => undefined);
        await prisma.personalAccessToken
            .updateMany({
                where: { tokenHash: hashed, revokedAt: null },
                data: { revokedAt: now },
            })
            .catch(() => undefined);
    },
};

async function issueOAuthTokenPair(params: {
    userId: string;
    clientId: string;
    clientName: string;
    scopes: string[];
    writeMode: 'DRAFT' | 'DIRECT';
}): Promise<OAuthTokens> {
    const issued = issueToken();
    const accessExpiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshRaw = `ft_rt_${crypto.randomBytes(32).toString('base64url')}`;
    const refreshExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const pat = await prisma.personalAccessToken.create({
        data: {
            userId: params.userId,
            name: `${params.clientName} (OAuth)`.slice(0, 60),
            prefix: issued.prefix,
            tokenHash: issued.tokenHash,
            scopes: params.scopes,
            writeMode: params.writeMode,
            accountAllowList: [],
            expiresAt: accessExpiresAt,
        },
        select: { id: true },
    });

    await prisma.mcpOAuthRefreshToken.create({
        data: {
            tokenHash: hashToken(refreshRaw),
            clientId: params.clientId,
            userId: params.userId,
            patId: pat.id,
            scopes: params.scopes,
            writeMode: params.writeMode,
            expiresAt: refreshExpiresAt,
        },
    });

    return {
        access_token: issued.token,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        scope: params.scopes.join(' '),
        refresh_token: refreshRaw,
    };
}

/** Supports client_secret_basic in addition to client_secret_post/none for OAuth clients like ChatGPT. */
function extractBasicClientAuth(req: Request, _res: Response, next: NextFunction) {
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Basic ') && req.body && typeof req.body === 'object') {
        try {
            const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
            const sep = decoded.indexOf(':');
            if (sep > 0) {
                const clientId = decodeURIComponent(decoded.slice(0, sep));
                const clientSecret = decodeURIComponent(decoded.slice(sep + 1));
                if (!req.body.client_id) req.body.client_id = clientId;
                if (!req.body.client_secret && clientSecret) req.body.client_secret = clientSecret;
            }
        } catch {
            // fall through to standard client auth validation
        }
    }
    next();
}

const confirmBodySchema = z.object({
    request_token: z.string().min(1),
    decision: z.enum(['approve', 'deny']).default('approve'),
    email: z.string().optional(),
    password: z.string().optional(),
    access_scope: z.enum(['read', 'write:transactions']).default('read'),
    write_mode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
});

/** Strip empty-string optional URLs or scopes so strict RFC 7591 schema validation succeeds for all MCP clients. */
function sanitizeRegistrationBody(req: Request, _res: Response, next: NextFunction) {
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
        const body = { ...(req.body as Record<string, unknown>) };
        for (const urlKey of ['client_uri', 'logo_uri', 'tos_uri', 'policy_uri', 'jwks_uri']) {
            if (body[urlKey] === '' || body[urlKey] === null) delete body[urlKey];
        }
        if (body.scope === '' || body.scope === null) delete body.scope;
        if (body.client_name === '') delete body.client_name;
        req.body = body;
    }
    next();
}

export function buildMcpOAuthRouter(): express.Router {
    const router = express.Router();

    const protectedResourceHandler = (req: Request, res: Response) => {
        const origin = requestOrigin(req);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
            resource: `${origin}/mcp`,
            authorization_servers: [origin],
            scopes_supported: [...SUPPORTED_SCOPES],
            bearer_methods_supported: ['header'],
            resource_name: 'FinTrack Ledger',
        });
    };

    const authServerMetadataHandler = (req: Request, res: Response) => {
        const origin = requestOrigin(req);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
            issuer: origin,
            authorization_endpoint: `${origin}/authorize`,
            token_endpoint: `${origin}/token`,
            registration_endpoint: `${origin}/register`,
            revocation_endpoint: `${origin}/revoke`,
            response_types_supported: ['code'],
            response_modes_supported: ['query'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
            revocation_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
            scopes_supported: [...SUPPORTED_SCOPES],
        });
    };

    const publicCors = cors();

    router.options('/.well-known/*', publicCors);
    router.options('/mcp/.well-known/*', publicCors);
    router.options(['/register', '/oauth/register', '/mcp/register', '/token', '/revoke', '/authorize'], publicCors);

    router.get('/.well-known/oauth-protected-resource', publicCors, protectedResourceHandler);
    router.get('/.well-known/oauth-protected-resource/mcp', publicCors, protectedResourceHandler);
    router.get('/mcp/.well-known/oauth-protected-resource', publicCors, protectedResourceHandler);

    router.get('/.well-known/oauth-authorization-server', publicCors, authServerMetadataHandler);
    router.get('/.well-known/oauth-authorization-server/mcp', publicCors, authServerMetadataHandler);
    router.get('/.well-known/openid-configuration', publicCors, authServerMetadataHandler);
    router.get('/.well-known/openid-configuration/mcp', publicCors, authServerMetadataHandler);

    const registrationHandler = clientRegistrationHandler({
        clientsStore,
        clientSecretExpirySeconds: 0,
        rateLimit: {
            windowMs: 60 * 60 * 1000,
            max: 60,
            validate: false,
        },
    });
    const dcrJson = express.json({ type: ['application/json', 'application/*+json'] });
    router.use('/register', publicCors, dcrJson, sanitizeRegistrationBody, registrationHandler);
    router.use('/oauth/register', publicCors, dcrJson, sanitizeRegistrationBody, registrationHandler);
    router.use('/mcp/register', publicCors, dcrJson, sanitizeRegistrationBody, registrationHandler);

    const confirmLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 25,
        standardHeaders: true,
        legacyHeaders: false,
    });

    router.post('/authorize/confirm', confirmLimiter, express.urlencoded({ extended: false }), async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"
        );

        const parsed = confirmBodySchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).type('text/plain').send('Invalid authorization form submission');
        }

        let pending: PendingAuthPayload;
        try {
            const decoded = jwt.verify(parsed.data.request_token, process.env.JWT_SECRET!, {
                algorithms: ['HS256'],
            }) as PendingAuthPayload;
            if (decoded.type !== 'mcp_oauth_req') throw new Error('Invalid token type');
            pending = decoded;
        } catch {
            return res.status(400).type('text/plain').send('Authorization request expired. Please reconnect from your AI app.');
        }

        if (parsed.data.decision === 'deny') {
            const target = new URL(pending.redirectUri);
            target.searchParams.set('error', 'access_denied');
            target.searchParams.set('error_description', 'User denied access');
            if (pending.state) target.searchParams.set('state', pending.state);
            return res.redirect(302, target.href);
        }

        const email = (parsed.data.email ?? '').trim().toLowerCase();
        const password = parsed.data.password ?? '';
        let redirectHost = pending.redirectUri;
        try {
            redirectHost = new URL(pending.redirectUri).host;
        } catch {
            // keep literal
        }

        const user = email ? await findUserByEmail(email) : null;
        if (user && !user.hasPassword) {
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    email,
                    error: 'This account uses Google Sign-In and does not have a password yet. Create a password in FinTrack first.',
                })
            );
        }
        const passwordOk = user ? await bcrypt.compare(password, user.password) : await bcrypt.compare(password, DUMMY_PASSWORD_HASH).then(() => false);
        if (!user || !passwordOk) {
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    email,
                    error: 'Invalid FinTrack email or password.',
                })
            );
        }

        const scopes = parsed.data.access_scope === 'write:transactions' ? ['read', 'write:transactions'] : ['read'];
        const code = crypto.randomBytes(32).toString('base64url');
        await prisma.mcpOAuthCode.create({
            data: {
                code,
                clientId: pending.clientId,
                userId: user.id,
                redirectUri: pending.redirectUri,
                codeChallenge: pending.codeChallenge,
                scopes,
                writeMode: parsed.data.write_mode,
                resource: pending.resource,
                expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS),
            },
        });

        const redirectUrl = new URL(pending.redirectUri);
        redirectUrl.searchParams.set('code', code);
        if (pending.state) redirectUrl.searchParams.set('state', pending.state);
        return res.redirect(302, redirectUrl.href);
    });

    router.use('/authorize', authorizationHandler({ provider: oauthProvider }));

    router.use(
        '/token',
        cors(),
        express.urlencoded({ extended: false }),
        express.json(),
        extractBasicClientAuth,
        tokenHandler({ provider: oauthProvider })
    );

    router.use(
        '/revoke',
        cors(),
        express.urlencoded({ extended: false }),
        express.json(),
        extractBasicClientAuth,
        revocationHandler({ provider: oauthProvider })
    );

    return router;
}
