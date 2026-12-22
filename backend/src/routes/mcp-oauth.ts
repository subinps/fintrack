import crypto from 'node:crypto';
import { createAsyncRouter } from '../lib/async-handler';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import { InvalidGrantError, InvalidScopeError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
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
import { isLoopbackHostname, validateSafeExternalUrl } from '../lib/ssrf';
import { requestOrigin } from './mcp';
import { checkLoginGate, clearLoginFailures, recordLoginFailureDb } from '../lib/login-attempts';
import { normalizeEmail } from '../lib/auth-users';
import { extractClientIp } from '../lib/session-device';
import { verifyGooglePkceChallenge } from '../lib/oauth-redirect';

const SUPPORTED_SCOPES = ['read', 'write:transactions'] as const;
const ACCESS_TOKEN_TTL_SECONDS = 30 * 86_400; // 30 days
const REFRESH_TOKEN_TTL_SECONDS = 90 * 86_400; // 90 days
const AUTH_CODE_TTL_MS = 10 * 60_000; // 10 minutes
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 12);
const OAUTH_CSRF_COOKIE = 'fynd_oauth_csrf';
// Allow redirecting form POSTs across third-party OAuth callbacks (Claude/ChatGPT/localhost/custom schemes/Google).
const OAUTH_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'self' data:; form-action *";

type PendingAuthPayload = {
    type: 'mcp_oauth_req';
    clientId: string;
    clientName: string;
    redirectUri: string;
    codeChallenge: string;
    state: string | null;
    scopes: string[];
    resource: string | null;
    csrfNonce: string;
};

type GoogleMcpContextPayload = {
    type: 'mcp_google_ctx';
    requestToken: string;
    accessScope: 'read' | 'write:transactions';
    writeMode: 'DRAFT' | 'DIRECT';
    csrfNonce: string;
    /** PKCE verifier for the Google exchange (L1); the challenge rides the google_state. */
    codeVerifier: string;
};

function isGoogleSignInConfigured(): boolean {
    return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function redirectHostOf(redirectUri: string): string {
    try {
        return new URL(redirectUri).host || redirectUri;
    } catch {
        return redirectUri;
    }
}

function readOAuthCsrfCookie(req: Request): string | null {
    const parsed = (req as Request & { cookies?: Record<string, string> }).cookies?.[OAUTH_CSRF_COOKIE];
    if (typeof parsed === 'string' && parsed) return parsed;
    const rawHeader = req.headers.cookie;
    if (!rawHeader) return null;
    for (const part of rawHeader.split(';')) {
        const eqIdx = part.indexOf('=');
        if (eqIdx === -1) continue;
        const name = part.slice(0, eqIdx).trim();
        if (name === OAUTH_CSRF_COOKIE) {
            return decodeURIComponent(part.slice(eqIdx + 1).trim());
        }
    }
    return null;
}

function verifyOAuthCsrfCookie(req: Request, expectedNonce?: string): boolean {
    if (!expectedNonce || expectedNonce.length < 16) return false;
    const actual = readOAuthCsrfCookie(req);
    if (!actual || actual.length !== expectedNonce.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expectedNonce, 'utf8'));
    } catch {
        return false;
    }
}

function setOAuthCsrfCookie(res: Response, nonce: string): void {
    res.cookie(OAUTH_CSRF_COOKIE, nonce, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 10 * 60_000,
    });
}

function verifyPendingAuthToken(rawToken: string): PendingAuthPayload {
    const decoded = jwt.verify(rawToken, process.env.JWT_SECRET!, {
        algorithms: ['HS256'],
    }) as PendingAuthPayload;
    if (decoded.type !== 'mcp_oauth_req') throw new Error('Invalid token type');
    return decoded;
}

async function issueCodeAndRedirect(
    res: Response,
    params: {
        pending: PendingAuthPayload;
        userId: string;
        accessScope: 'read' | 'write:transactions';
        writeMode: 'DRAFT' | 'DIRECT';
    }
): Promise<void> {
    // Consent choices are bound to what the client actually requested (L18):
    // the user may narrow the scope, never widen it past pending.scopes.
    const requested = new Set(params.pending.scopes);
    const grantedWrite = params.accessScope === 'write:transactions' && requested.has('write:transactions');
    const scopes = grantedWrite ? ['read', 'write:transactions'] : ['read'];

    // Suspended accounts never receive codes (H4).
    const user = await prisma.user.findUnique({ where: { id: params.userId }, select: { status: true } });
    if (!user || user.status !== 'ACTIVE') {
        res.status(403).type('text/plain').send('This account is suspended.');
        return;
    }

    const code = crypto.randomBytes(32).toString('base64url');
    await prisma.mcpOAuthCode.create({
        data: {
            // Only sha256(code) is stored (L18).
            codeHash: hashToken(code),
            clientId: params.pending.clientId,
            userId: params.userId,
            redirectUri: params.pending.redirectUri,
            codeChallenge: params.pending.codeChallenge,
            scopes,
            writeMode: params.writeMode,
            resource: params.pending.resource,
            expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS),
        } as never,
    });

    const redirectUrl = new URL(params.pending.redirectUri);
    redirectUrl.searchParams.set('code', code);
    if (params.pending.state) redirectUrl.searchParams.set('state', params.pending.state);
    res.clearCookie(OAUTH_CSRF_COOKIE, { path: '/' });
    res.redirect(302, redirectUrl.href);
}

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
    defaultWriteMode?: 'DRAFT' | 'DIRECT';
    error?: string;
    email?: string;
    actionBase?: string;
    googleEnabled?: boolean;
}): string {
    const readChecked = opts.defaultScope === 'read' ? 'checked' : '';
    const writeChecked = opts.defaultScope === 'write:transactions' ? 'checked' : '';
    const draftChecked = opts.defaultWriteMode !== 'DIRECT' ? 'checked' : '';
    const directChecked = opts.defaultWriteMode === 'DIRECT' ? 'checked' : '';
    const actionBase = opts.actionBase ?? '';
    const googleEnabled = opts.googleEnabled ?? isGoogleSignInConfigured();
    const errorHtml = opts.error
        ? `<div class="error" role="alert">${escapeHtml(opts.error)}</div>`
        : '';
    const googleButtonHtml = googleEnabled
        ? `<button class="google-btn" type="submit" formaction="${escapeHtml(actionBase)}/authorize/google" formnovalidate>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/>
              <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z"/>
              <path fill="#FBBC05" d="M5.2 14.2c-.2-.7-.4-1.4-.4-2.2s.1-1.5.4-2.2V6.7H1.2C.4 8.3 0 10.1 0 12s.4 3.7 1.2 5.3l4-3.1z"/>
              <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C18 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.7l4 3.1c1-2.9 3.6-5 6.8-5z"/>
            </svg>
            <span>Continue with Google</span>
          </button>
          <div class="divider"><span>or sign in with password</span></div>`
        : `<p class="hint">Using Google Sign-In? Add a password in <strong>fynd.money Settings &rarr; Security</strong> to authorize password login.</p>`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Connect ${escapeHtml(opts.clientName)} to fynd.money</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #09090b; color: #f4f4f5; min-height: 100vh;
    display: flex; align-items: center; justify-content: center; padding: 20px;
  }
  .card {
    width: 100%; max-width: 440px; background: #111114; border: 1px solid #27272a;
    border-radius: 16px; padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
  }
  .eyebrow { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #a1a1aa; margin-bottom: 6px; }
  h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; }
  .sub { margin: 0 0 18px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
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
  .google-btn {
    width: 100%; display: flex; align-items: center; justify-content: center; gap: 10px;
    padding: 11px 14px; border-radius: 10px; font-size: 14px; font-weight: 600;
    background: #ffffff; color: #18181b; border: 1px solid #e4e4e7; cursor: pointer;
    margin: 4px 0 14px;
  }
  .divider {
    display: flex; align-items: center; gap: 10px; color: #71717a; font-size: 12px;
    margin: 0 0 14px;
  }
  .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: #27272a; }
  .hint { margin: 0 0 14px; font-size: 12px; color: #a1a1aa; line-height: 1.4; }
  /* Place Authorize first in DOM so Enter submits approve, while keeping Deny visually on the left. */
  .actions { display: flex; flex-direction: row-reverse; gap: 10px; margin-top: 16px; }
  .actions button {
    flex: 1; padding: 11px 14px; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1px solid transparent;
  }
  .primary { background: #3b82f6; color: #ffffff; }
  .secondary { background: transparent; border-color: #27272a; color: #d4d4d8; }
</style>
</head>
<body>
  <main class="card">
    <div class="eyebrow">fynd.money MCP OAuth</div>
    <h1>Authorize ${escapeHtml(opts.clientName)}</h1>
    <p class="sub">Sign in with your fynd.money account to grant <strong>${escapeHtml(opts.clientName)}</strong> (${escapeHtml(opts.redirectHost)}) access to your ledger. Review or revoke access anytime under Connect AI.</p>
    ${errorHtml}
    <form method="POST" action="${escapeHtml(actionBase)}/authorize/confirm">
      <input type="hidden" name="request_token" value="${escapeHtml(opts.requestToken)}" />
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
          <input type="radio" name="write_mode" value="DRAFT" ${draftChecked} />
          <span>Save as drafts (recommended)<small>You approve entries inside fynd.money before they post</small></span>
        </label>
        <label class="opt">
          <input type="radio" name="write_mode" value="DIRECT" ${directChecked} />
          <span>Post directly<small>Write straight to your ledger</small></span>
        </label>
      </fieldset>
      ${googleButtonHtml}
      <label class="field" for="email">fynd.money email</label>
      <input id="email" name="email" type="email" required autocomplete="email" value="${escapeHtml(opts.email ?? '')}" />
      <label class="field" for="password">Password</label>
      <input id="password" name="password" type="password" required autocomplete="current-password" />
      <div class="actions">
        <button class="primary" type="submit" name="decision" value="approve">Authorize</button>
        <button class="secondary" type="submit" name="decision" value="deny" formnovalidate>Deny</button>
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
        const metadata = { ...(row.metadata as Record<string, unknown>) };
        delete metadata.client_secret;
        return {
            ...metadata,
            client_id: row.clientId,
            // The SDK compares the presented secret against this value; the
            // token endpoint hashes the presented secret first (see
            // hashPresentedClientSecret), so the stored hash is what matches.
            client_secret: (row as unknown as { clientSecretHash?: string | null }).clientSecretHash ?? undefined,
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
        const metadataPayload = JSON.parse(JSON.stringify(full)) as Record<string, unknown>;
        // Secrets never persist in metadata (M7).
        delete metadataPayload.client_secret;
        metadataPayload.registeredVia = 'dcr';
        try {
            await prisma.mcpOAuthClient.create({
                data: {
                    clientId,
                    clientSecretHash: full.client_secret ? hashToken(full.client_secret) : null,
                    clientSecretExpiresAt: full.client_secret_expires_at ?? null,
                    clientIdIssuedAt: issuedAt,
                    redirectUris: full.redirect_uris.map(String),
                    clientName: full.client_name ?? null,
                    tokenEndpointAuthMethod: full.token_endpoint_auth_method ?? 'client_secret_post',
                    metadata: metadataPayload as unknown as Record<string, never>,
                } as never,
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
        const stateValue = params.state ?? null;
        if (stateValue && stateValue.length > 2048) {
            res.status(400).send('Authorization state parameter is too long.');
            return;
        }
        const csrfNonce = crypto.randomBytes(24).toString('hex');
        const payload: PendingAuthPayload = {
            type: 'mcp_oauth_req',
            clientId: client.client_id,
            clientName,
            redirectUri: params.redirectUri,
            codeChallenge: params.codeChallenge,
            state: stateValue,
            scopes: normalizedScopes,
            resource: params.resource?.href ?? null,
            csrfNonce,
        };
        const requestToken = jwt.sign(payload, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '10m' });
        setOAuthCsrfCookie(res, csrfNonce);
        res.setHeader('Content-Security-Policy', OAUTH_CSP);
        res.status(200).type('html').send(
            renderConsentPage({
                requestToken,
                clientName,
                redirectHost,
                defaultScope: normalizedScopes.includes('write:transactions') ? 'write:transactions' : 'read',
                defaultWriteMode: 'DRAFT',
            })
        );
    },

    async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
        const record = await prisma.mcpOAuthCode.findUnique({ where: { codeHash: hashToken(authorizationCode) } as never });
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
                codeHash: hashToken(authorizationCode),
                clientId: client.client_id,
                usedAt: null,
                expiresAt: { gt: now },
            } as never,
            data: { usedAt: now },
        });
        if (claimed.count !== 1) {
            throw new InvalidGrantError('Authorization code is invalid, expired, or already used');
        }

        const record = await prisma.mcpOAuthCode.findUnique({ where: { codeHash: hashToken(authorizationCode) } as never });
        if (!record) throw new InvalidGrantError('Authorization code not found');
        if (redirectUri && record.redirectUri !== redirectUri) {
            throw new InvalidGrantError('redirect_uri does not match authorization request');
        }
        const codeUser = await prisma.user.findUnique({ where: { id: record.userId }, select: { status: true } });
        if (!codeUser || codeUser.status !== 'ACTIVE') {
            throw new InvalidGrantError('Account is suspended');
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
            // Reuse detection (L18): replaying an already-rotated/revoked
            // refresh token revokes the whole family and its access tokens.
            const replayed = (await prisma.mcpOAuthRefreshToken.findUnique({
                where: { tokenHash: refreshHash },
            })) as unknown as { clientId: string; familyId: string | null; patId: string | null; userId: string } | null;
            if (replayed && replayed.clientId === client.client_id) {
                const familyWhere = replayed.familyId
                    ? { familyId: replayed.familyId }
                    : { userId: replayed.userId, clientId: replayed.clientId };
                const family = (await prisma.mcpOAuthRefreshToken.findMany({
                    where: familyWhere as never,
                    select: { patId: true },
                })) as unknown as { patId: string | null }[];
                await prisma.mcpOAuthRefreshToken.updateMany({
                    where: { ...(familyWhere as object), revokedAt: null } as never,
                    data: { revokedAt: now },
                });
                const patIds = family.map((row) => row.patId).filter((id): id is string => Boolean(id));
                if (patIds.length) {
                    await prisma.personalAccessToken.updateMany({
                        where: { id: { in: patIds }, revokedAt: null },
                        data: { revokedAt: now },
                    });
                }
                logger.warn(
                    { userId: replayed.userId, clientId: replayed.clientId, alert: 'oauth_refresh_reuse' },
                    'MCP OAuth refresh token reuse detected; family revoked',
                );
            }
            throw new InvalidGrantError('Invalid or expired refresh token');
        }

        const existing = (await prisma.mcpOAuthRefreshToken.findUnique({ where: { tokenHash: refreshHash } })) as unknown as {
            userId: string;
            patId: string | null;
            scopes: string[];
            writeMode: string;
            familyId: string | null;
        } | null;
        if (!existing) throw new InvalidGrantError('Invalid refresh token');

        const refreshUser = await prisma.user.findUnique({ where: { id: existing.userId }, select: { status: true } });
        if (!refreshUser || refreshUser.status !== 'ACTIVE') {
            throw new InvalidGrantError('Account is suspended');
        }

        if (existing.patId) {
            await prisma.personalAccessToken
                .updateMany({
                    where: { id: existing.patId, revokedAt: null },
                    data: { revokedAt: now },
                })
                .catch(() => undefined);
        }

        // Strict scope intersection (L18): a disjoint or widening request is
        // an error, never a silent fallback to the granted scopes.
        let scopes = existing.scopes;
        if (requestedScopes?.length) {
            const intersection = existing.scopes.filter((scope) => requestedScopes.includes(scope));
            const widening = requestedScopes.some((scope) => !existing.scopes.includes(scope));
            if (intersection.length === 0 || widening) {
                throw new InvalidScopeError('Requested scope exceeds the granted scope');
            }
            scopes = intersection;
        }

        return issueOAuthTokenPair({
            userId: existing.userId,
            clientId: client.client_id,
            clientName: client.client_name ?? 'OAuth Client',
            scopes,
            writeMode: existing.writeMode === 'DIRECT' ? 'DIRECT' : 'DRAFT',
            familyId: existing.familyId ?? refreshHash,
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
        try {
            const refreshRow = await prisma.mcpOAuthRefreshToken.findFirst({
                where: { tokenHash: hashed, clientId: client.client_id },
                select: { tokenHash: true, patId: true, familyId: true },
            });
            if (refreshRow) {
                await prisma.mcpOAuthRefreshToken.updateMany({
                    where: refreshRow.familyId
                        ? { familyId: refreshRow.familyId, clientId: client.client_id, revokedAt: null }
                        : { tokenHash: hashed, clientId: client.client_id, revokedAt: null },
                    data: { revokedAt: now },
                });
                if (refreshRow.patId) {
                    await prisma.personalAccessToken.updateMany({
                        where: { id: refreshRow.patId, revokedAt: null },
                        data: { revokedAt: now },
                    });
                }
                return;
            }
            const patRow = await prisma.personalAccessToken.findFirst({
                where: { tokenHash: hashed, revokedAt: null },
                select: { id: true, userId: true },
            });
            if (patRow) {
                const linkedRefresh = await prisma.mcpOAuthRefreshToken.findFirst({
                    where: { patId: patRow.id, clientId: client.client_id },
                    select: { familyId: true },
                });
                if (linkedRefresh) {
                    await prisma.personalAccessToken.updateMany({
                        where: { id: patRow.id, userId: patRow.userId, revokedAt: null },
                        data: { revokedAt: now },
                    });
                    await prisma.mcpOAuthRefreshToken.updateMany({
                        where: linkedRefresh.familyId
                            ? { familyId: linkedRefresh.familyId, clientId: client.client_id, revokedAt: null }
                            : { patId: patRow.id, clientId: client.client_id, revokedAt: null },
                        data: { revokedAt: now },
                    });
                }
            }
        } catch {
            // RFC 7009: revocation endpoint succeeds even if token is unknown or already revoked.
        }
    },
};

async function issueOAuthTokenPair(params: {
    userId: string;
    clientId: string;
    clientName: string;
    scopes: string[];
    writeMode: 'DRAFT' | 'DIRECT';
    familyId?: string;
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
            familyId: params.familyId ?? crypto.randomUUID(),
            scopes: params.scopes,
            writeMode: params.writeMode,
            expiresAt: refreshExpiresAt,
        } as never,
    });

    return {
        access_token: issued.token,
        token_type: 'Bearer',
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        scope: params.scopes.join(' '),
        refresh_token: refreshRaw,
    };
}

/**
 * Client secrets are stored as sha256 hashes (M7). The SDK compares the
 * presented secret with clientsStore's client_secret, so the presented value
 * is hashed here first and the comparison becomes hash === hash.
 */
function hashPresentedClientSecret(req: Request, _res: Response, next: NextFunction) {
    if (req.body && typeof req.body === 'object' && typeof req.body.client_secret === 'string' && req.body.client_secret) {
        req.body.client_secret = hashToken(req.body.client_secret);
    }
    next();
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
    request_token: z.string().min(1).max(8192),
    decision: z.enum(['approve', 'deny']).default('approve'),
    email: z.string().max(254).optional(),
    password: z.string().max(128).optional(),
    access_scope: z.enum(['read', 'write:transactions']).default('read'),
    write_mode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
});

function isDcrEnabled(): boolean {
    const raw = process.env.MCP_DCR_ENABLED?.trim().toLowerCase();
    return raw !== 'false' && raw !== '0' && raw !== 'no';
}

const ALLOWED_SINGLE_LABEL_NATIVE_SCHEMES = new Set(['cursor:', 'claude:', 'windsurf:', 'zed:', 'vscode:', 'raycast:', 'obsidian:', 'fyndmoney:']);

export function isSafeDcrRedirectUri(rawUri: unknown): boolean {
    if (typeof rawUri !== 'string' || rawUri.length === 0 || rawUri.length > 2048 || /[\s\r\n\0]/.test(rawUri)) {
        return false;
    }
    let parsed: URL;
    try {
        parsed = new URL(rawUri);
    } catch {
        return false;
    }
    if (parsed.username || parsed.password) return false;

    const proto = parsed.protocol.toLowerCase();
    if (proto === 'javascript:' || proto === 'data:' || proto === 'vbscript:' || proto === 'file:' || proto === 'about:' || proto === 'blob:' || proto === 'intent:') {
        return false;
    }
    if (proto === 'http:' || proto === 'https:') {
        const host = parsed.hostname.toLowerCase();
        const loopback = isLoopbackHostname(host);
        if (proto === 'http:' && !loopback) return false; // non-loopback HTTP redirects rejected
        try {
            validateSafeExternalUrl(rawUri, { allowLoopback: loopback, allowHttp: loopback });
            return true;
        } catch {
            return false;
        }
    }
    // RFC 8252 private-use URI schemes: allow reverse-DNS schemes (e.g. com.example.app:/) or known desktop AI app schemes.
    if (ALLOWED_SINGLE_LABEL_NATIVE_SCHEMES.has(proto)) return true;
    const schemeName = proto.slice(0, -1);
    return /^[a-z][a-z0-9+-]*\.[a-z0-9.-]+$/.test(schemeName);
}

async function enforceDcrPolicy(req: Request, res: Response, next: NextFunction) {
    if (req.method !== 'POST') {
        next();
        return;
    }
    if (!isDcrEnabled()) {
        res.status(403).json({
            error: 'access_denied',
            error_description: 'Dynamic client registration is disabled on this server.',
        });
        return;
    }
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: 'invalid_client_metadata', error_description: 'Expected JSON object.' });
        return;
    }
    if (typeof body.client_name === 'string' && body.client_name.trim().length > 120) {
        res.status(400).json({ error: 'invalid_client_metadata', error_description: 'client_name must be 120 characters or less.' });
        return;
    }
    if (typeof body.scope === 'string' && body.scope.length > 200) {
        res.status(400).json({ error: 'invalid_client_metadata', error_description: 'scope exceeds max length.' });
        return;
    }
    const redirectUris = body.redirect_uris;
    if (!Array.isArray(redirectUris) || redirectUris.length === 0 || redirectUris.length > 10) {
        res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'Provide between 1 and 10 valid redirect_uris.' });
        return;
    }
    if (!redirectUris.every(isSafeDcrRedirectUri)) {
        res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'One or more redirect_uris are invalid or unsafe.' });
        return;
    }

    const maxClients = Math.max(10, Number(process.env.MCP_DCR_MAX_CLIENTS) || 500);
    const totalClients = await prisma.mcpOAuthClient.count().catch(() => 0);
    if (totalClients >= maxClients) {
        const staleCutoffEpoch = Math.floor(Date.now() / 1000) - 7 * 86_400;
        await prisma.$executeRawUnsafe(
            `DELETE FROM "McpOAuthClient" c
             WHERE (c.metadata->>'registeredVia') = 'dcr'
               AND c."clientIdIssuedAt" < $1
               AND NOT EXISTS (SELECT 1 FROM "McpOAuthRefreshToken" r WHERE r."clientId" = c."clientId" AND r."revokedAt" IS NULL AND r."expiresAt" > NOW())
               AND NOT EXISTS (SELECT 1 FROM "McpOAuthCode" k WHERE k."clientId" = c."clientId" AND k."expiresAt" > NOW())`,
            staleCutoffEpoch,
        ).catch(() => 0);
        const afterPrune = await prisma.mcpOAuthClient.count().catch(() => maxClients);
        if (afterPrune >= maxClients) {
            res.status(429).json({
                error: 'temporarily_unavailable',
                error_description: 'Dynamic client registration capacity reached.',
            });
            return;
        }
    }

    next();
}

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
    const router = createAsyncRouter();

    const protectedResourceHandler = (req: Request, res: Response) => {
        const origin = requestOrigin(req);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
            resource: `${origin}/mcp`,
            authorization_servers: [origin],
            scopes_supported: [...SUPPORTED_SCOPES],
            bearer_methods_supported: ['header'],
            resource_name: 'fynd.money Ledger',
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
            max: Math.max(1, Number(process.env.MCP_DCR_RATE_LIMIT) || 20),
            validate: false,
        },
    });
    const dcrJson = express.json({ type: ['application/json', 'application/*+json'], limit: '16kb' });
    router.use('/register', publicCors, dcrJson, sanitizeRegistrationBody, enforceDcrPolicy, registrationHandler);
    router.use('/oauth/register', publicCors, dcrJson, sanitizeRegistrationBody, enforceDcrPolicy, registrationHandler);
    router.use('/mcp/register', publicCors, dcrJson, sanitizeRegistrationBody, enforceDcrPolicy, registrationHandler);

    const confirmLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 25,
        standardHeaders: true,
        legacyHeaders: false,
        validate: false,
    });

    router.post('/authorize/google', confirmLimiter, express.urlencoded({ extended: false }), async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', OAUTH_CSP);

        const parsed = confirmBodySchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).type('text/plain').send('Invalid Google authorization submission');
        }

        let pending: PendingAuthPayload;
        try {
            pending = verifyPendingAuthToken(parsed.data.request_token);
        } catch {
            return res.status(400).type('text/plain').send('Authorization request expired. Please reconnect from your AI app.');
        }

        if (!verifyOAuthCsrfCookie(req, pending.csrfNonce)) {
            return res.status(403).type('text/plain').send('CSRF verification failed. Return to your AI app and restart sign-in.');
        }

        const redirectHost = redirectHostOf(pending.redirectUri);
        if (!isGoogleSignInConfigured()) {
            return res.status(503).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    defaultWriteMode: parsed.data.write_mode,
                    actionBase: req.baseUrl,
                    error: 'Google Sign-In is not configured on this server. Sign in with your fynd.money email & password.',
                })
            );
        }

        const codeVerifier = crypto.randomBytes(32).toString('base64url');
        const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
        const ctxPayload: GoogleMcpContextPayload = {
            type: 'mcp_google_ctx',
            requestToken: parsed.data.request_token,
            accessScope: parsed.data.access_scope,
            writeMode: parsed.data.write_mode,
            csrfNonce: pending.csrfNonce,
            codeVerifier,
        };
        const ctxToken = jwt.sign(ctxPayload, process.env.JWT_SECRET!, { algorithm: 'HS256', expiresIn: '10m' });
        const origin = requestOrigin(req);
        const base = req.baseUrl || '';
        const completeUrl = `${origin}${base}/authorize/google/complete?ctx=${encodeURIComponent(ctxToken)}`;
        const googleStartUrl = `${origin}/api/auth/google/start?redirect=${encodeURIComponent(completeUrl)}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256`;
        return res.redirect(302, googleStartUrl);
    });

    router.get('/authorize/google/complete', confirmLimiter, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', OAUTH_CSP);

        const rawCtx = typeof req.query.ctx === 'string' ? req.query.ctx : '';
        if (!rawCtx) {
            return res.status(400).type('text/plain').send('Missing Google authorization context. Please reconnect from your AI app.');
        }

        let ctx: GoogleMcpContextPayload;
        let pending: PendingAuthPayload;
        try {
            const decodedCtx = jwt.verify(rawCtx, process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as GoogleMcpContextPayload;
            if (decodedCtx.type !== 'mcp_google_ctx' || !decodedCtx.requestToken) throw new Error('Invalid context');
            ctx = decodedCtx;
            pending = verifyPendingAuthToken(ctx.requestToken);
        } catch {
            return res.status(400).type('text/plain').send('Authorization request expired. Please reconnect from your AI app.');
        }

        if (!verifyOAuthCsrfCookie(req, ctx.csrfNonce || pending.csrfNonce)) {
            return res.status(403).type('text/plain').send('CSRF verification failed. Return to your AI app and restart sign-in.');
        }

        const redirectHost = redirectHostOf(pending.redirectUri);
        if (typeof req.query.error === 'string' && req.query.error) {
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: ctx.requestToken,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: ctx.accessScope,
                    defaultWriteMode: ctx.writeMode,
                    actionBase: req.baseUrl,
                    error: 'Google Sign-In was cancelled or failed. Try again or sign in with password.',
                })
            );
        }

        const exchange = typeof req.query.exchange === 'string' ? req.query.exchange : '';
        if (!exchange) {
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: ctx.requestToken,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: ctx.accessScope,
                    defaultWriteMode: ctx.writeMode,
                    actionBase: req.baseUrl,
                    error: 'Missing Google sign-in verification token. Please try again.',
                })
            );
        }

        let userId: string;
        try {
            const decoded = jwt.verify(exchange, process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as {
                type?: string;
                userId?: string;
                jti?: string;
                codeChallenge?: string;
            };
            if (decoded.type !== 'google_exchange' || !decoded.userId || !decoded.jti || !decoded.codeChallenge) {
                throw new Error('Invalid exchange token');
            }
            if (!ctx.codeVerifier || !verifyGooglePkceChallenge(decoded.codeChallenge, ctx.codeVerifier)) {
                throw new Error('PKCE verification failed');
            }
            // Single-use claim, shared with /api/auth/google/exchange (L1).
            await prisma.otpChallenge.create({
                data: {
                    id: decoded.jti,
                    userId: decoded.userId,
                    purpose: 'google_exchange',
                    codeHash: hashToken(decoded.jti),
                    consumedAt: new Date(),
                    expiresAt: new Date(Date.now() + 60 * 1000),
                },
            });
            userId = decoded.userId;
        } catch {
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: ctx.requestToken,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: ctx.accessScope,
                    defaultWriteMode: ctx.writeMode,
                    actionBase: req.baseUrl,
                    error: 'Google Sign-In session expired. Please try again.',
                })
            );
        }

        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, isVerified: true, status: true } });
        if (!user || !user.isVerified || user.status !== 'ACTIVE') {
            return res.status(403).type('html').send(
                renderConsentPage({
                    requestToken: ctx.requestToken,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: ctx.accessScope,
                    defaultWriteMode: ctx.writeMode,
                    actionBase: req.baseUrl,
                    error: !user
                        ? 'fynd.money account not found for this Google profile.'
                        : 'Please verify your fynd.money email address before authorizing AI access.',
                })
            );
        }

        await issueCodeAndRedirect(res, {
            pending,
            userId: user.id,
            accessScope: ctx.accessScope,
            writeMode: ctx.writeMode,
        });
    });

    router.post('/authorize/confirm', confirmLimiter, express.urlencoded({ extended: false }), async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', OAUTH_CSP);

        const parsed = confirmBodySchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).type('text/plain').send('Invalid authorization form submission');
        }

        let pending: PendingAuthPayload;
        try {
            pending = verifyPendingAuthToken(parsed.data.request_token);
        } catch {
            return res.status(400).type('text/plain').send('Authorization request expired. Please reconnect from your AI app.');
        }

        if (!verifyOAuthCsrfCookie(req, pending.csrfNonce)) {
            return res.status(403).type('text/plain').send('CSRF verification failed. Return to your AI app and restart sign-in.');
        }

        if (parsed.data.decision === 'deny') {
            res.clearCookie(OAUTH_CSRF_COOKIE, { path: '/' });
            const target = new URL(pending.redirectUri);
            target.searchParams.set('error', 'access_denied');
            target.searchParams.set('error_description', 'User denied access');
            if (pending.state) target.searchParams.set('state', pending.state);
            return res.redirect(302, target.href);
        }

        const email = (parsed.data.email ?? '').trim().toLowerCase();
        const password = parsed.data.password ?? '';
        const redirectHost = redirectHostOf(pending.redirectUri);

        const clientIp = extractClientIp(req);
        const gate = email ? await checkLoginGate(normalizeEmail(email), clientIp) : { allowed: true, retryAfterMs: 0, failures: 0 };
        if (!gate.allowed) {
            return res.status(429).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    defaultWriteMode: parsed.data.write_mode,
                    actionBase: req.baseUrl,
                    email,
                    error: 'Too many failed attempts. Try again in a few minutes.',
                })
            );
        }
        const user = email ? await findUserByEmail(email) : null;
        const passwordOk = user && user.hasPassword ? await bcrypt.compare(password, user.password) : await bcrypt.compare(password, DUMMY_PASSWORD_HASH).then(() => false);
        if (!user || !passwordOk) {
            // Consent password guessing counts toward the login lockout (L18).
            if (email) await recordLoginFailureDb(normalizeEmail(email), clientIp);
            return res.status(401).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    defaultWriteMode: parsed.data.write_mode,
                    actionBase: req.baseUrl,
                    email,
                    error: 'Invalid fynd.money email or password.',
                })
            );
        }
        if (!user.isVerified || user.status !== 'ACTIVE') {
            return res.status(403).type('html').send(
                renderConsentPage({
                    requestToken: parsed.data.request_token,
                    clientName: pending.clientName,
                    redirectHost,
                    defaultScope: parsed.data.access_scope,
                    defaultWriteMode: parsed.data.write_mode,
                    actionBase: req.baseUrl,
                    email,
                    error: user.status !== 'ACTIVE'
                        ? 'This account is suspended.'
                        : 'Please verify your email address before authorizing AI access.',
                })
            );
        }
        await clearLoginFailures(normalizeEmail(email), clientIp);

        await issueCodeAndRedirect(res, {
            pending,
            userId: user.id,
            accessScope: parsed.data.access_scope,
            writeMode: parsed.data.write_mode,
        });
    });

    router.use('/authorize', authorizationHandler({ provider: oauthProvider }));

    router.use(
        '/token',
        cors(),
        express.urlencoded({ extended: false }),
        express.json(),
        extractBasicClientAuth,
        hashPresentedClientSecret,
        tokenHandler({ provider: oauthProvider })
    );

    router.use(
        '/revoke',
        cors(),
        express.urlencoded({ extended: false }),
        express.json(),
        extractBasicClientAuth,
        hashPresentedClientSecret,
        revocationHandler({ provider: oauthProvider })
    );

    return router;
}
