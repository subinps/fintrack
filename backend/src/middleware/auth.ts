import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { isSuspendedCached } from '../lib/admin-access';
import { isTokenVersionStale, TokenVersionUnavailableError } from '../lib/token-version';
import { getUserBillingStatus, isBillingEnabled, isPaywallExemptPath } from '../services/billing';

export interface AuthRequest extends Request {
    user?: {
        id: string;
        email: string;
    };
    /** Filled by requireAdmin after the database re-check succeeds. */
    admin?: {
        id: string;
        email: string;
    };
}

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }

    try {
        const verified = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ['HS256'] }) as {
            id: string;
            email: string;
            type?: string;
            tv?: number;
            iat: number
        };

        // Allowlist, not denylist: JWT_SECRET also signs purpose-bound tokens
        // (google_state, google_exchange, mcp_oauth_req, mcp_google_ctx, delete
        // challenges, admin step-up). Any of those presented as a Bearer token
        // must never become a session - several carry no user id, and an
        // undefined id silently drops Prisma userId filters, exposing every
        // user's rows. Only a real access token with a user id passes.
        if (
            verified.type !== 'access' ||
            typeof verified.id !== 'string' ||
            verified.id.length === 0 ||
            typeof verified.email !== 'string' ||
            verified.email.length === 0
        ) {
            return res.status(403).json({ error: 'Invalid token type' });
        }

        // Suspension must bite on the next request, not when the access token expires.
        if (isSuspendedCached(verified.id)) {
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
        }

        // Token version: password change/reset, suspension and credential
        // revocation bump the version, killing outstanding access tokens now
        // instead of at their 15-minute expiry.
        try {
            if (await isTokenVersionStale(verified.id, verified.tv)) {
                return res.status(401).json({ error: 'Session revoked. Please sign in again.', code: 'TOKEN_REVOKED' });
            }
        } catch (err) {
            if (err instanceof TokenVersionUnavailableError) {
                return res.status(503).json({ error: 'Service temporarily unavailable. Please retry.', code: 'SERVICE_UNAVAILABLE' });
            }
            throw err;
        }

        req.user = { id: verified.id, email: verified.email };

        // Hosted Cloud Mode paywall: strictly a no-op on self-hosted instances
        // (BILLING_ENABLED unset/false). Read, export, auth, and billing stay open.
        if (isBillingEnabled() && !isPaywallExemptPath(req.method, req.originalUrl || req.path)) {
            const billing = await getUserBillingStatus(verified.id);
            if (!billing.hasCloudAccess) {
                return res.status(402).json({
                    error: `Your ${billing.trialDays}-day Cloud Mode trial has ended. Subscribe for ₹${billing.priceInr}/month to continue syncing, or export your data and switch to Local Mode (always free).`,
                    code: 'SUBSCRIPTION_REQUIRED',
                    billing,
                });
            }
        }

        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid token' });
    }
};
