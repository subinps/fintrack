import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { extractSecurityClientIp } from '../lib/session-device';
import { isAdminCached, isSuspendedCached } from '../lib/admin-access';
import { getCachedMaintenanceMode } from '../lib/admin-settings';
import { STEP_UP_HEADER, adminBinding, verifyStepUpToken } from '../lib/admin-stepup';
import { isTokenVersionStale, TokenVersionUnavailableError } from '../lib/token-version';
import type { AuthRequest } from './auth';

/**
 * Guard rails for /api/admin/*.
 *
 * requireAdmin answers from the database on every call - not from the JWT - so a
 * demotion or suspension takes effect even for a token minted a minute ago.
 */

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
    const userId = req.user?.id;
    if (!userId) {
        res.status(401).json({ error: 'Access denied. No token provided.', code: 'UNAUTHORIZED' });
        return;
    }
    void (async () => {
        try {
            const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true, email: true } });
            if (!user) {
                res.status(401).json({ error: 'Invalid token', code: 'UNAUTHORIZED' });
                return;
            }
            if (user.status !== 'ACTIVE') {
                res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
                return;
            }
            if (user.role !== 'ADMIN') {
                res.status(403).json({ error: 'Admin access required.', code: 'FORBIDDEN' });
                return;
            }
            req.admin = { id: userId, email: user.email };
            next();
        } catch (error) {
            logger.error({ err: error }, 'admin role check failed');
            res.status(500).json({ error: 'Server error', code: 'SERVER_ERROR' });
        }
    })();
}

/**
 * Sensitive actions must carry a fresh step-up token from POST /api/admin/step-up,
 * bound to this exact action and target (M10, L9). The 403 names the binding the
 * client must request, so the panel can re-authenticate for precisely this action.
 */
export function requireStepUp(action: string, targetOf?: (req: AuthRequest) => string | null | undefined) {
    return (req: AuthRequest, res: Response, next: NextFunction): void => {
        const header = req.headers[STEP_UP_HEADER];
        const token = Array.isArray(header) ? header[0] : header;
        const targetId = targetOf ? targetOf(req) ?? '' : String(req.params?.id ?? '');
        void (async () => {
            const ok = req.user?.id
                ? await verifyStepUpToken(token, req.user.id, adminBinding(action, targetId)).catch(() => false)
                : false;
            if (!ok) {
                res.status(403).json({
                    error: 'Confirm your identity again to continue.',
                    code: 'STEP_UP_REQUIRED',
                    stepUp: { action, targetId },
                });
                return;
            }
            next();
        })();
    };
}

function ipv4ToInt(ip: string): number | null {
    const parts = ip.split('.');
    if (parts.length !== 4) return null;
    let value = 0;
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const octet = Number(part);
        if (octet > 255) return null;
        value = value * 256 + octet;
    }
    return value;
}

function isLoopback(ip: string): boolean {
    return ip === '::1' || ip === '127.0.0.1' || ip.startsWith('127.');
}

/** Accepts `10.0.0.0/8`, `203.0.113.7`, or an exact IPv6 literal. */
export function ipMatchesRule(ip: string, rule: string): boolean {
    const cleanIp = ip.replace(/^::ffff:/, '');
    const cleanRule = rule.trim().replace(/^::ffff:/, '');
    if (!cleanRule) return false;
    if (!cleanRule.includes('/')) return cleanIp === cleanRule;
    const parts = cleanRule.split('/');
    if (parts.length !== 2) return false;
    const [network, bitsRaw] = parts;
    if (!/^\d{1,2}$/.test(bitsRaw)) return false;
    const bits = Number(bitsRaw);
    const ipInt = ipv4ToInt(cleanIp);
    const netInt = ipv4ToInt(network);
    if (ipInt === null || netInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    if (bits === 0) return true;
    const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
}

export function allowedAdminIps(): string[] {
    return (process.env.ADMIN_ALLOWED_IPS ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}

/** Optional network fence in front of the panel. Loopback is always allowed. */
export function adminIpAllowlist(req: Request, res: Response, next: NextFunction): void {
    const rules = allowedAdminIps();
    if (rules.length === 0) {
        next();
        return;
    }
    const { ip, hasForwardedHeaders } = extractSecurityClientIp(req);
    const directLoopback = isLoopback(ip) && !hasForwardedHeaders;
    if (directLoopback || rules.some((rule) => ipMatchesRule(ip, rule))) {
        next();
        return;
    }
    res.status(403).json({ error: 'Admin access is restricted to allowed networks.', code: 'IP_NOT_ALLOWED' });
}

export const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    keyGenerator: (req) => (req as AuthRequest).user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
    message: { error: 'Too many admin requests. Slow down.', code: 'RATE_LIMITED' },
});

/** Stricter bucket for destructive actions so a stolen session cannot spray deletes. */
export const adminSensitiveLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    keyGenerator: (req) => (req as AuthRequest).user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
    message: { error: 'Too many sensitive admin actions. Slow down.', code: 'RATE_LIMITED' },
});

/**
 * Maintenance mode: every API call except the admin panel, sign-in and health
 * answers 503 with a friendly code. Admins keep full access so they can switch it
 * back off.
 */
const MAINTENANCE_EXEMPT_PREFIXES = ['/api/admin', '/api/auth', '/api/app', '/health', '/api/health'];

export function maintenanceGuard(req: Request, res: Response, next: NextFunction): void {
    if (!getCachedMaintenanceMode()) {
        next();
        return;
    }
    // Only gate API and MCP traffic so the SPA shell, admin panel, and lazy JS chunks keep loading.
    if (!req.path.startsWith('/api/') && req.path !== '/mcp' && !req.path.startsWith('/oauth/')) {
        next();
        return;
    }
    if (MAINTENANCE_EXEMPT_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
        next();
        return;
    }
    const header = req.headers.authorization;
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
        res.status(503).json({
            error: 'fynd.money is in maintenance mode. Please check back shortly.',
            code: 'MAINTENANCE_MODE',
        });
        return;
    }
    let callerId: string | null = null;
    let tokenVersion: number | undefined;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET as string, { algorithms: ['HS256'] }) as {
            id?: string;
            type?: string;
            tv?: number;
        };
        if (decoded?.type === 'access' && decoded.id) {
            callerId = decoded.id;
            tokenVersion = typeof decoded.tv === 'number' ? decoded.tv : undefined;
        }
    } catch {
        callerId = null;
    }
    if (!callerId) {
        res.status(503).json({
            error: 'fynd.money is in maintenance mode. Please check back shortly.',
            code: 'MAINTENANCE_MODE',
        });
        return;
    }
    void (async () => {
        try {
            if (await isTokenVersionStale(callerId, tokenVersion)) {
                res.status(503).json({
                    error: 'fynd.money is in maintenance mode. Please check back shortly.',
                    code: 'MAINTENANCE_MODE',
                });
                return;
            }
        } catch (err) {
            if (err instanceof TokenVersionUnavailableError) {
                res.status(503).json({
                    error: 'fynd.money is temporarily unavailable. Please check back shortly.',
                    code: 'MAINTENANCE_MODE',
                });
                return;
            }
            logger.warn({ err }, 'maintenance token version check failed');
            res.status(503).json({
                error: 'fynd.money is in maintenance mode. Please check back shortly.',
                code: 'MAINTENANCE_MODE',
            });
            return;
        }
        if (isAdminCached(callerId) && !isSuspendedCached(callerId)) {
            next();
            return;
        }
        // Cache miss: confirm against the database so a freshly promoted admin is
        // not locked out of the very panel that turns maintenance off.
        try {
            const row = await prisma.user.findUnique({ where: { id: callerId }, select: { role: true, status: true } });
            if (row && row.role === 'ADMIN' && row.status === 'ACTIVE') {
                next();
                return;
            }
        } catch (error) {
            logger.warn({ err: error }, 'maintenance admin lookup failed');
        }
        res.status(503).json({
            error: 'fynd.money is in maintenance mode. Please check back shortly.',
            code: 'MAINTENANCE_MODE',
        });
    })();
}
