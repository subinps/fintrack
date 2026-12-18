import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import crypto from 'crypto';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import rateLimit from 'express-rate-limit';
import { renderAuthEmail, renderVerificationResultPage } from '../lib/email';
import {
    assertSignupAllowed,
    findOrCreateGoogleUser,
    findUserByEmail,
    getSignupMode,
    isSignupAllowed,
    normalizeEmail,
    SignupDisabledError,
} from '../lib/auth-users';
import { DeleteOtpError, generateDeleteAccountOtpChallenge, OtpChallengePurpose, verifyDeleteAccountOtpChallenge } from '../lib/delete-otp';
import { cleanIpDisplay, extractClientIp, parseSessionDeviceName } from '../lib/session-device';
import { resetUserFinancialData } from '../lib/reset-user-data';
import { resolveApiOrigin, resolveRequestOrigin, resolveWebOrigin } from '../lib/request-origin';
import { isAllowedGoogleRedirect, isValidPkceChallenge, verifyGooglePkceChallenge } from '../lib/oauth-redirect';
import { deleteUserAccount } from '../lib/delete-user-account';
import { sendMailDetailed } from '../lib/mailer';
import { queueEmail } from '../services/email-queue';
import { handleGoogleDriveCallback, isStorageOAuthState } from './storage';
import { maybeBootstrapAdmin } from '../lib/admin-bootstrap';
import { claimPendingSplitInvitesForUser } from '../services/splits';
import { prisma } from '../lib/prisma';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { isValidTimeZone, normalizeTimeZone } from '../lib/dates';

const router = createAsyncRouter();
function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET environment variable is required');
    return secret;
}
function getRefreshSecret(): string {
    const secret = getJwtSecret();
    return crypto.createHmac('sha256', secret).update('fynd-refresh-token-v1').digest('hex');
}
const ACCESS_TOKEN_EXPIRY = '15m'; // Short-lived access token
const REFRESH_TOKEN_EXPIRY = '7d'; // Long-lived refresh token

// Utility to hash tokens before storing in database
const hashToken = (token: string): string => {
    return crypto.createHash('sha256').update(token).digest('hex');
};

// Helper for production-safe error responses
const safeError = (error: unknown): { error: string } => {
    if (process.env.NODE_ENV === 'development' && error instanceof Error) {
        return { error: `Server error: ${error.message}` };
    }
    return { error: 'Server error' };
};

// Strict Rate Limiter for Auth Routes
// Only failed attempts count, so normal sign-ins never lock a shared IP out.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20, // Limit each IP to 20 failed attempts per windowMs
    skipSuccessfulRequests: true,
    message: 'Too many login/register attempts from this IP, please try again after 15 minutes',
    standardHeaders: true,
    legacyHeaders: false,
});

// Strict rate limiter for OTP email triggers: counts EVERY call (including 200s) to block email bombing.
const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => `user:${(req as AuthRequest).user?.id || 'anonymous'}`,
    validate: { keyGeneratorIpFallback: false },
    message: 'Too many verification code requests. Please try again after 15 minutes.',
    standardHeaders: true,
    legacyHeaders: false,
});

// Email Transporter
// Emails are delivered by the background queue (services/email-queue), not inline.

// The browser keeps its refresh token in this HttpOnly cookie and never sees it.
// Native clients keep using the Bearer refresh token in the response body.
const REFRESH_COOKIE = 'fynd_refresh';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const refreshCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/api/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
});

const readRefreshToken = (req: express.Request): string | undefined => {
    const fromCookie = (req as express.Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
    const fromBody = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    return fromCookie || fromBody;
};

/** Resolves the public origin safely via centralized allowlist/proxy rules. */
function requestOrigin(req: express.Request): string | null {
    return resolveRequestOrigin(req);
}

function apiOrigin(req: express.Request): string {
    return resolveApiOrigin(req);
}

function webOrigin(req: express.Request): string {
    return resolveWebOrigin(req);
}

// Register
const registerSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    // bcrypt silently ignores bytes past 72, so cap well below that.
    password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
    timezone: z.string().trim().max(64).optional(),
});

router.post('/register', authLimiter, async (req, res) => {
    try {
        const parsed = registerSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid details', code: 'VALIDATION_ERROR' });
        }
        await assertSignupAllowed();
        const { name, email, password, timezone } = parsed.data;

        // Check if user exists (case-insensitive / Gmail dot-canonical so Google users don't duplicate)
        const existingUser = await findUserByEmail(email);

        if (existingUser) {
            if (!existingUser.hasPassword) {
                return res.status(409).json({
                    error: 'This email is already linked to Google Sign-In. Create a password to also sign in with email.',
                    code: 'PASSWORD_NOT_SET',
                });
            }
            return res.status(409).json({
                error: 'An account with this email already exists. Try signing in instead.',
                code: 'EMAIL_EXISTS',
            });
        }

        // Hash password (cost 12)
        const hashedPassword = await bcrypt.hash(password, 12);

        // Create user
        const verificationToken = crypto.randomBytes(32).toString('hex');
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        const user = await prisma.user.create({
            data: {
                name,
                email,
                password: hashedPassword,
                hasPassword: true,
                timezone: normalizeTimeZone(timezone),
                verificationToken,
                verificationTokenExpiry,
                isVerified: false
            },
        });

        // Send Verification Email
        await maybeBootstrapAdmin(user.id, user.email, req);
        const verificationLink = `${apiOrigin(req)}/api/auth/verify?token=${verificationToken}`;

        const emailHtml = renderAuthEmail({
            badge: 'Email verification',
            preheader: 'Confirm your email address to activate your fynd.money account.',
            title: 'Verify your email address',
            greeting: `Hi ${name},`,
            paragraphs: [
                'Thanks for getting started with fynd.money. Confirm your email address below to activate your account and sync your ledger across devices.',
            ],
            buttonText: 'Verify Email Address',
            buttonUrl: verificationLink,
            expiryNotice: 'This verification link expires in 24 hours.',
        });

        // A mail outage must not undo a successful sign-up: the user can resend later.
        // The queue retries delivery; a failure here never fails the request.
        await queueEmail(email, 'Verify your fynd.money email address', emailHtml);


        res.status(201).json({
            message: 'User created. Please check your email to verify your account.',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                timezone: user.timezone,
            },
    });
    } catch (error) {
        if (error instanceof SignupDisabledError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        // Two sign-ups for the same address can race past the existence check above.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return res.status(409).json({ error: 'User already exists' });
        }
        console.error('Registration error:', error);
        res.status(500).json(safeError(error));
    }
});

// Login
const loginSchema = z.object({
    email: z.string().trim().min(1, 'Email is required').max(254),
    password: z.string().min(1, 'Password is required').max(200),
});

// BE-A5: per-account brute-force backoff. Per process (each PM2 worker keeps its own counter);
// the IP limiter still applies on top.
const failedLogins = new Map<string, { count: number; lastAt: number }>();
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
export const MAX_FAILED_LOGIN_ENTRIES = 10_000;
// BE-A4: a fixed hash so an unknown email costs the same bcrypt work as a known one.
const TIMING_GUARD_HASH = bcrypt.hashSync('fynd-timing-guard-not-a-password', 12);

export function getFailedLoginCount(): number {
    return failedLogins.size;
}

export function clearFailedLogins(): void {
    failedLogins.clear();
}

function pruneExpiredFailedLogins(now = Date.now()): void {
    for (const [key, value] of failedLogins) {
        if (now - value.lastAt > LOGIN_LOCK_MS) failedLogins.delete(key);
    }
}

function loginLocked(email: string): boolean {
    const state = failedLogins.get(email);
    if (!state) return false;
    if (Date.now() - state.lastAt > LOGIN_LOCK_MS) {
        failedLogins.delete(email);
        return false;
    }
    return state.count >= LOGIN_MAX_FAILURES;
}

export function recordLoginFailure(email: string, now = Date.now()): void {
    const state = failedLogins.get(email);
    if (state && now - state.lastAt <= LOGIN_LOCK_MS) {
        // Refresh insertion order so LRU eviction drops idle entries first.
        failedLogins.delete(email);
        failedLogins.set(email, { count: state.count + 1, lastAt: now });
        return;
    }
    if (failedLogins.size >= MAX_FAILED_LOGIN_ENTRIES) {
        pruneExpiredFailedLogins(now);
        while (failedLogins.size >= MAX_FAILED_LOGIN_ENTRIES) {
            const oldestKey = failedLogins.keys().next().value;
            if (oldestKey === undefined) break;
            failedLogins.delete(oldestKey);
        }
    }
    failedLogins.set(email, { count: 1, lastAt: now });
}

router.post('/login', authLimiter, async (req, res) => {
    try {
        const parsed = loginSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid details', code: 'VALIDATION_ERROR' });
        }
        const { email, password } = parsed.data;
        const accountKey = normalizeEmail(email);

        if (loginLocked(accountKey)) {
            return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'LOCKED' });
        }

        // Check user (case-insensitive / Gmail dot-canonical)
        const user = await findUserByEmail(email);

        if (user && !user.hasPassword) {
            return res.status(403).json({
                error: 'This account uses Google Sign-In and does not have a password yet. Create a password to sign in with email.',
                code: 'PASSWORD_NOT_SET',
            });
        }

        // Compare against a dummy hash when the account does not exist so response time
        // does not reveal whether an email is registered.
        const validPassword = await bcrypt.compare(password, user?.password ?? TIMING_GUARD_HASH);

        if (!user || !validPassword) {
            recordLoginFailure(accountKey);
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        if (!user.isVerified) {
            recordLoginFailure(accountKey);
            return res.status(403).json({ error: 'Please verify your email first.' });
        }

        if (user.status !== 'ACTIVE') {
            return res.status(403).json({
                error: 'This account is suspended. Contact the operator of this deployment.',
                code: 'ACCOUNT_SUSPENDED',
            });
        }
        failedLogins.delete(accountKey);

        return res.json(await issueSessionForUser(user, req, res));
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

async function issueSessionForUser(
    user: { id: string; email: string; name: string; timezone?: string },
    req: express.Request,
    res: express.Response,
) {
    await claimPendingSplitInvitesForUser(
        user.id,
        user.email,
        { apiOrigin: apiOrigin(req), webOrigin: webOrigin(req) },
        { requireVerified: true },
    ).catch(() => undefined);

    const accessToken = jwt.sign(
        { id: user.id, email: user.email, type: 'access' },
        getJwtSecret(),
        { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXPIRY }
    );
    const refreshToken = jwt.sign(
        { id: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
        getRefreshSecret(),
        { algorithm: 'HS256', expiresIn: REFRESH_TOKEN_EXPIRY }
    );
    const deviceName = parseSessionDeviceName(req);
    const ip = extractClientIp(req);

    await prisma.session.create({
        data: {
            userId: user.id,
            token: hashToken(refreshToken),
            device: deviceName,
            ip: String(ip),
        },
    });

    res.cookie(REFRESH_COOKIE, refreshToken, refreshCookieOptions());

    return {
        accessToken,
        refreshToken,
        expiresIn: 900,
        user: {
            id: user.id,
            name: user.name,
            email: user.email,
            timezone: normalizeTimeZone(user.timezone),
        },
    };
}

function googleCallbackUri(req: express.Request): string {
    if (process.env.GOOGLE_CALLBACK_URL) return process.env.GOOGLE_CALLBACK_URL;
    const reqOrigin = requestOrigin(req);
    const reqHostIsLocal = !reqOrigin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin);
    const fallbackApp = process.env.APP_URL && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.APP_URL)
        ? process.env.APP_URL
        : null;
    const base =
        process.env.PUBLIC_URL ||
        (reqHostIsLocal && fallbackApp ? fallbackApp : reqOrigin) ||
        resolveApiOrigin(req);
    return `${base.replace(/\/+$/, '')}/api/auth/google/callback`;
}

function googleExtraOrigins(req: express.Request): string[] {
    return [requestOrigin(req), apiOrigin(req), webOrigin(req)].filter((origin): origin is string => Boolean(origin));
}

router.get('/google/status', async (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
    const signupAllowed = await isSignupAllowed().catch(() => true);
    res.json({
        enabled: Boolean(clientId && clientSecret),
        idTokenEnabled: Boolean(clientId),
        signupAllowed,
        signupMode: getSignupMode(),
    });
});

router.get('/google/start', (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        return res.status(503).json({
            error: 'Google sign-in is not configured on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
        });
    }
    const redirect = typeof req.query.redirect === 'string' && req.query.redirect
        ? req.query.redirect
        : 'fyndmoney://auth/google';
    if (!isAllowedGoogleRedirect(redirect, googleExtraOrigins(req))) {
        return res.status(400).json({ error: 'Invalid Google sign-in redirect URI' });
    }
    const rawChallenge = typeof req.query.code_challenge === 'string' ? req.query.code_challenge.trim() : '';
    const rawMethod = typeof req.query.code_challenge_method === 'string' ? req.query.code_challenge_method.trim() : '';
    if (rawChallenge || rawMethod) {
        if (rawMethod !== 'S256' || !isValidPkceChallenge(rawChallenge)) {
            return res.status(400).json({ error: 'Invalid PKCE code challenge (only S256 is supported)' });
        }
    }
    const rawTimezone = typeof req.query.timezone === 'string' ? req.query.timezone.trim() : '';
    const stateTimezone = rawTimezone && isValidTimeZone(rawTimezone) ? rawTimezone : undefined;
    const state = jwt.sign(
        {
            type: 'google_state',
            redirect,
            nonce: crypto.randomBytes(12).toString('hex'),
            ...(rawChallenge ? { codeChallenge: rawChallenge } : {}),
            ...(stateTimezone ? { timezone: stateTimezone } : {}),
        },
        getJwtSecret(),
        { algorithm: 'HS256', expiresIn: '10m' },
    );
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: googleCallbackUri(req),
        response_type: 'code',
        scope: 'openid email profile',
        access_type: 'offline',
        prompt: 'select_account',
        state,
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

router.get('/google/callback', async (req, res) => {
    const rawState = typeof req.query.state === 'string' ? req.query.state : '';
    if (isStorageOAuthState(rawState)) {
        return handleGoogleDriveCallback(req, res);
    }
    let redirect = 'fyndmoney://auth/google';
    let decodedState: { type?: string; redirect?: string; codeChallenge?: string; timezone?: string };
    try {
        decodedState = jwt.verify(rawState, getJwtSecret(), { algorithms: ['HS256'] }) as {
            type?: string;
            redirect?: string;
            codeChallenge?: string;
            timezone?: string;
        };
        if (decodedState.type !== 'google_state' || !decodedState.redirect || !isAllowedGoogleRedirect(decodedState.redirect, googleExtraOrigins(req))) {
            return res.status(400).send('Invalid OAuth state.');
        }
        redirect = decodedState.redirect;
    } catch {
        return res.status(400).send('Google sign-in session expired. Please return to the app and try again.');
    }

    const withQuery = (params: Record<string, string>) => {
        const sep = redirect.includes('?') ? '&' : '?';
        return `${redirect}${sep}${new URLSearchParams(params).toString()}`;
    };

    if (typeof req.query.error === 'string') {
        return res.redirect(withQuery({ error: req.query.error }));
    }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!code || !clientId || !clientSecret) {
        return res.redirect(withQuery({ error: 'missing_code' }));
    }

    try {
        const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            signal: AbortSignal.timeout(10_000),
            body: new URLSearchParams({
                code,
                client_id: clientId,
                client_secret: clientSecret,
                redirect_uri: googleCallbackUri(req),
                grant_type: 'authorization_code',
            }).toString(),
        });
        if (!tokenResponse.ok) {
            return res.redirect(withQuery({ error: 'token_exchange_failed' }));
        }
        const tokenPayload = (await tokenResponse.json()) as { access_token?: string; id_token?: string };
        if (!tokenPayload.access_token) {
            return res.redirect(withQuery({ error: 'missing_access_token' }));
        }
        const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
            signal: AbortSignal.timeout(10_000),
        });
        if (!profileResponse.ok) {
            return res.redirect(withQuery({ error: 'profile_fetch_failed' }));
        }
        const profile = (await profileResponse.json()) as {
            sub?: string;
            email?: string;
            email_verified?: boolean;
            name?: string;
        };
        if (!profile.email || !profile.email_verified) {
            return res.redirect(withQuery({ error: 'email_not_verified' }));
        }

        const user = await findOrCreateGoogleUser(profile.email, profile.name, profile.sub, decodedState.timezone);
        if (user.isVerified && Date.now() - new Date(user.createdAt).getTime() < 60_000) {
            await maybeBootstrapAdmin(user.id, user.email, req);
        }
        await claimPendingSplitInvitesForUser(user.id, user.email, {
            apiOrigin: apiOrigin(req),
            webOrigin: webOrigin(req),
        }).catch(() => undefined);
        const exchange = jwt.sign(
            {
                type: 'google_exchange',
                userId: user.id,
                email: user.email,
                ...(decodedState.codeChallenge ? { codeChallenge: decodedState.codeChallenge } : {}),
            },
            getJwtSecret(),
            { algorithm: 'HS256', expiresIn: '60s' },
        );
        return res.redirect(withQuery({ exchange }));
    } catch (error) {
        if (error instanceof SignupDisabledError) {
            return res.redirect(withQuery({ error: 'signup_disabled' }));
        }
        console.error('Google callback error:', error);
        return res.redirect(withQuery({ error: 'server_error' }));
    }
});

router.post('/google/exchange', authLimiter, async (req, res) => {
    try {
        const exchange = typeof req.body?.exchange === 'string' ? req.body.exchange : '';
        if (!exchange) {
            return res.status(400).json({ error: 'Exchange token is required' });
        }
        let decoded: { type?: string; userId?: string; codeChallenge?: string };
        try {
            decoded = jwt.verify(exchange, getJwtSecret(), { algorithms: ['HS256'] }) as {
                type?: string;
                userId?: string;
                codeChallenge?: string;
            };
        } catch {
            return res.status(401).json({ error: 'Google sign-in token expired. Please try again.' });
        }
        if (decoded.type !== 'google_exchange' || !decoded.userId) {
            return res.status(401).json({ error: 'Invalid exchange token' });
        }
        if (decoded.codeChallenge) {
            const verifier = typeof req.body?.code_verifier === 'string' ? req.body.code_verifier : '';
            if (!verifyGooglePkceChallenge(decoded.codeChallenge, verifier)) {
                return res.status(401).json({ error: 'Invalid or missing PKCE code verifier' });
            }
        }
        const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }
        return res.json(await issueSessionForUser(user, req, res));
    } catch (error) {
        console.error('Google exchange error:', error);
        return res.status(500).json(safeError(error));
    }
});

router.post('/google', authLimiter, async (req, res) => {
    try {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) {
            return res.status(503).json({
                error: 'Google sign-in is not configured on this server (missing GOOGLE_CLIENT_ID).',
            });
        }
        const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
        if (!idToken) {
            return res.status(400).json({ error: 'Google ID token is required' });
        }
        const verifyRes = await fetch(
            `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
            { signal: AbortSignal.timeout(10_000) },
        );
        if (!verifyRes.ok) {
            return res.status(401).json({ error: 'Invalid Google ID token' });
        }
        const info = (await verifyRes.json()) as {
            sub?: string;
            aud?: string;
            email?: string;
            email_verified?: string | boolean;
            name?: string;
        };
        if (info.aud !== clientId) {
            return res.status(401).json({ error: 'Google token audience mismatch' });
        }
        if (!info.email || (info.email_verified !== true && info.email_verified !== 'true')) {
            return res.status(401).json({ error: 'Google email is not verified' });
        }
        const rawTimezone = typeof req.body?.timezone === 'string' ? req.body.timezone.trim() : undefined;
        const user = await findOrCreateGoogleUser(info.email, info.name, info.sub, rawTimezone);
        await claimPendingSplitInvitesForUser(user.id, user.email, {
            apiOrigin: apiOrigin(req),
            webOrigin: webOrigin(req),
        }).catch(() => undefined);
        return res.json(await issueSessionForUser(user, req, res));
    } catch (error) {
        if (error instanceof SignupDisabledError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        console.error('Google token sign-in error:', error);
        return res.status(500).json(safeError(error));
    }
});

// Resend Verification Email
router.post('/resend-verification', authLimiter, async (req, res) => {
    const genericMessage =
        'If an unverified account exists for that email address, a verification link has been sent.';
    try {
        const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
        if (!rawEmail) {
            return res.status(400).json({ error: 'Email address is required' });
        }
        const user = await findUserByEmail(rawEmail);

        if (!user || user.isVerified) {
            return res.json({ message: genericMessage });
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        await prisma.user.update({
            where: { id: user.id },
            data: { verificationToken, verificationTokenExpiry }
        });

        const verificationLink = `${apiOrigin(req)}/api/auth/verify?token=${verificationToken}`;

        const emailHtml = renderAuthEmail({
            badge: 'Email verification',
            preheader: 'Here is your new fynd.money email verification link.',
            title: 'Verify your email address',
            greeting: `Hi ${user.name},`,
            paragraphs: [
                'You requested a fresh verification link for your fynd.money account. Click the button below to confirm your email address.',
            ],
            buttonText: 'Verify Email Address',
            buttonUrl: verificationLink,
            expiryNotice: 'This verification link expires in 24 hours.',
        });

        await queueEmail(user.email, 'Verify your fynd.money email address', emailHtml);

        res.json({ message: genericMessage });
    } catch (error) {
        console.error('Resend verification error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Verify Email
router.get('/verify', async (req, res) => {
    const loginUrl = `${webOrigin(req)}/login`;
    try {
        const { token } = req.query;

        if (!token || typeof token !== 'string') {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'invalid', loginUrl })
            );
        }

        const user = await prisma.user.findFirst({
            where: { verificationToken: token },
        });

        if (!user) {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'invalid', loginUrl })
            );
        }

        if (user.isVerified) {
            await claimPendingSplitInvitesForUser(user.id, user.email, {
                apiOrigin: apiOrigin(req),
                webOrigin: webOrigin(req),
            }).catch(() => undefined);
            return res.status(200).type('html').send(
                renderVerificationResultPage({ status: 'already_verified', loginUrl })
            );
        }

        if (user.verificationTokenExpiry && user.verificationTokenExpiry < new Date()) {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'expired', loginUrl, resendToken: token })
            );
        }

        await prisma.user.update({
            where: { id: user.id },
            data: {
                isVerified: true,
                verificationToken: null,
                verificationTokenExpiry: null,
            },
        });

        await claimPendingSplitInvitesForUser(user.id, user.email, {
            apiOrigin: apiOrigin(req),
            webOrigin: webOrigin(req),
        }).catch(() => undefined);

        return res.status(200).type('html').send(
            renderVerificationResultPage({ status: 'verified', loginUrl })
        );
    } catch (error) {
        console.error('Verification error:', error);
        res.status(500).type('html').send(
            renderVerificationResultPage({ status: 'invalid', loginUrl })
        );
    }
});

router.post('/verify/resend', express.urlencoded({ extended: false }), authLimiter, async (req, res) => {
    const loginUrl = `${webOrigin(req)}/login`;
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token : '';
        if (!token) {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'invalid', loginUrl })
            );
        }

        const user = await prisma.user.findFirst({
            where: { verificationToken: token },
        });
        if (!user) {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'invalid', loginUrl })
            );
        }
        if (user.isVerified) {
            await claimPendingSplitInvitesForUser(user.id, user.email, {
                apiOrigin: apiOrigin(req),
                webOrigin: webOrigin(req),
            }).catch(() => undefined);
            return res.status(200).type('html').send(
                renderVerificationResultPage({ status: 'already_verified', loginUrl })
            );
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await prisma.user.update({
            where: { id: user.id },
            data: { verificationToken, verificationTokenExpiry },
        });

        const verificationLink = `${apiOrigin(req)}/api/auth/verify?token=${verificationToken}`;
        const emailHtml = renderAuthEmail({
            badge: 'Email verification',
            preheader: 'Here is your new fynd.money email verification link.',
            title: 'Verify your email address',
            greeting: `Hi ${user.name},`,
            paragraphs: [
                'Here is the fresh verification link you requested. Click below to confirm your email address and activate your fynd.money account.',
            ],
            buttonText: 'Verify Email Address',
            buttonUrl: verificationLink,
            expiryNotice: 'This verification link expires in 24 hours.',
        });

        await queueEmail(user.email, 'Verify your fynd.money email address', emailHtml);

        return res.status(200).type('html').send(
            renderVerificationResultPage({ status: 'resent', loginUrl })
        );
    } catch (error) {
        console.error('Verify resend error:', error);
        return res.status(500).type('html').send(
            renderVerificationResultPage({ status: 'invalid', loginUrl })
        );
    }
});

// Get User
router.get('/me', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user?.id },
            select: {
                id: true,
                name: true,
                email: true,
                timezone: true,
                createdAt: true,
                hasPassword: true,
                googleId: true,
            },
        });
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }
        res.json({
            id: user.id,
            name: user.name,
            email: user.email,
            timezone: user.timezone,
            createdAt: user.createdAt,
            hasPassword: user.hasPassword,
            googleConnected: Boolean(user.googleId),
        });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

const updateMeSchema = z
    .object({
        name: z
            .string({ message: 'Name is required' })
            .trim()
            .min(1, 'Name is required')
            .max(100, 'Name must be at most 100 characters')
            .optional(),
        timezone: z
            .string({ message: 'Timezone is required' })
            .trim()
            .min(1, 'Timezone is required')
            .max(64, 'Timezone must be at most 64 characters')
            .refine(isValidTimeZone, 'Invalid IANA timezone')
            .optional(),
    })
    .refine((data) => data.name !== undefined || data.timezone !== undefined, {
        message: 'Name or timezone is required',
    });

// Update User
router.put('/me', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = updateMeSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update' });
        }

        const updateData: { name?: string; timezone?: string } = {};
        if (parsed.data.name !== undefined) {
            updateData.name = parsed.data.name;
        }
        if (parsed.data.timezone !== undefined) {
            updateData.timezone = parsed.data.timezone;
        }

        const user = await prisma.user.update({
            where: { id: req.user?.id },
            data: updateData,
            select: {
                id: true,
                name: true,
                email: true,
                timezone: true,
                createdAt: true,
            },
        });
        res.json(user);
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Logout (Current Session) - requires refresh token to identify session
router.post('/logout', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const presented = [req.body?.refreshToken, readRefreshToken(req)].filter(
            (value): value is string => typeof value === 'string' && value.length > 0
        );

        if (presented.length > 0) {
            await prisma.session.deleteMany({
                where: { token: { in: presented.map(hashToken) } }
            });
        }

        res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
        res.json({ message: 'Logged out successfully' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Get Active Sessions
router.get('/sessions', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const headerRefreshToken = typeof req.headers['x-refresh-token'] === 'string' ? req.headers['x-refresh-token'] : '';
        const presentedRefreshToken =
            headerRefreshToken ||
            (req as unknown as express.Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE] ||
            '';

        const sessions = await prisma.session.findMany({
            where: { userId: req.user!.id },
            orderBy: { lastActive: 'desc' },
            select: {
                id: true,
                device: true,
                ip: true,
                lastActive: true,
                createdAt: true,
                token: true // For comparison only
            }
    });

        // Mark current session by comparing hashed refresh token
        const currentHashedToken = presentedRefreshToken ? hashToken(presentedRefreshToken) : null;
        const parsedCurrentDevice = parseSessionDeviceName(req);
        const parsedCurrentIp = extractClientIp(req);

        const sessionsWithCurrent = await Promise.all(
            sessions.map(async (s) => {
                const isCurrent = currentHashedToken ? s.token === currentHashedToken : false;
                let device = s.device || 'Unknown Device';
                let ip = cleanIpDisplay(s.ip);

                if (isCurrent) {
                    const needsDeviceUpgrade =
                        !s.device ||
                        s.device === 'Unknown Device' ||
                        (typeof req.headers['x-device-name'] === 'string' &&
                            req.headers['x-device-name'].trim().length > 0 &&
                            parsedCurrentDevice !== 'Unknown Device' &&
                            s.device !== parsedCurrentDevice);
                    const nextDevice = needsDeviceUpgrade && parsedCurrentDevice !== 'Unknown Device'
                        ? parsedCurrentDevice
                        : device;
                    const nextIp = parsedCurrentIp !== 'Unknown IP' ? parsedCurrentIp : ip;

                    if (nextDevice !== s.device || nextIp !== s.ip) {
                        device = nextDevice;
                        ip = nextIp;
                        await prisma.session
                            .update({
                                where: { id: s.id },
                                data: { device: nextDevice, ip: nextIp, lastActive: new Date() },
                            })
                            .catch(() => undefined);
                    }
                }

                return {
                    id: s.id,
                    device,
                    ip,
                    lastActive: s.lastActive,
                    createdAt: s.createdAt,
                    isCurrent,
                };
            }),
        );

        res.json(sessionsWithCurrent);
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Revoke All Other Sessions
router.delete('/sessions/others', authenticateToken, authLimiter, async (req: AuthRequest, res) => {
    try {
        const { password, confirm, currentRefreshToken } = req.body ?? {};
        const userId = req.user!.id;

        // Verify password when password auth is set; Google-only accounts confirm explicitly.
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) return res.status(404).json({ error: 'User not found' });

        if (user.hasPassword) {
            if (!password) {
                return res.status(400).json({ error: 'Password required' });
            }
            const validPassword = await bcrypt.compare(password, user.password);
            if (!validPassword) {
                return res.status(400).json({ error: 'Invalid password' });
            }
        } else if (confirm !== 'REVOKE' && !password) {
            return res.status(400).json({ error: 'Confirmation required to revoke other sessions' });
        }

        const presentedRefreshToken =
            (typeof currentRefreshToken === 'string' && currentRefreshToken) ||
            (req as unknown as express.Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE] ||
            '';
        const currentHashedToken = presentedRefreshToken ? hashToken(presentedRefreshToken) : null;

        if (!currentHashedToken) {
            return res.status(400).json({ error: 'Cannot identify the current session. Sign in again and retry.' });
        }

        // Sessions store sha256 hashes of refresh tokens, so compare against the hash,
        // never the raw access token from the Authorization header.
        await prisma.session.deleteMany({
            where: { userId, token: { not: currentHashedToken } }
        });
        res.json({ message: 'All other sessions revoked' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Revoke Session
router.delete('/sessions/:id', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const sessionId = req.params.id;
        const userId = req.user!.id;

        // Ensure session belongs to user
        const session = await prisma.session.findFirst({
            where: { id: sessionId, userId }
    });

        if (!session) {
            return res.status(404).json({ error: 'Session not found' });
        }

        await prisma.session.delete({
            where: { id: sessionId }
    });

        res.json({ message: 'Session revoked' });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

async function sendActionOtpEmail(
    userId: string,
    purpose: OtpChallengePurpose,
    res: express.Response,
) {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, hasPassword: true },
    });
    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }

    const { code, challengeToken, maskedEmail, expiresInSeconds } = await generateDeleteAccountOtpChallenge(
        user.id,
        user.email,
        getJwtSecret(),
        purpose,
    );

    const isDelete = purpose === 'delete_account';
    const emailHtml = renderAuthEmail({
        badge: isDelete ? 'Account deletion' : 'Data reset',
        preheader: isDelete
            ? `Your fynd.money account deletion code is ${code}.`
            : `Your fynd.money data reset code is ${code}.`,
        title: isDelete ? 'Confirm account deletion' : 'Confirm data reset',
        greeting: `Hi ${user.name},`,
        paragraphs: [
            isDelete
                ? 'We received a request to permanently delete your fynd.money account and erase all financial data.'
                : 'We received a request to reset all financial data in your fynd.money workspace.',
            `Verification code: ${code}`,
            isDelete
                ? 'Enter this 6-digit code in fynd.money to complete deletion. All accounts, transactions, splits, attachments, and active sessions will be permanently removed.'
                : 'Enter this 6-digit code in fynd.money to erase all accounts, ledgers, transactions, attachments, and shared groups while keeping your login active.',
        ],
        expiryNotice: 'This verification code expires in 10 minutes and can only be used once.',
        securityNote:
            'If you did not request this action, ignore this email and consider changing your password or revoking unrecognized sessions.',
    });

    const subject = isDelete
        ? 'fynd.money account deletion verification code'
        : 'fynd.money data reset verification code';
    const delivery = await sendMailDetailed(user.email, subject, emailHtml);
    if (!delivery.ok) {
        const hint = user.hasPassword
            ? ' You can verify with your password instead.'
            : ' Configure SMTP on the server or create a password in Profile first.';
        return res.status(503).json({
            error: `Could not send verification email (${delivery.error || 'SMTP unavailable'}).${hint}`,
            code: 'EMAIL_SEND_FAILED',
        });
    }

    return res.json({
        message: `Verification code sent to ${maskedEmail}`,
        challengeToken,
        maskedEmail,
        expiresInSeconds,
    });
}

async function verifyActionCredential(
    userId: string,
    req: AuthRequest,
    purpose: OtpChallengePurpose,
): Promise<{ ok: true } | { ok: false; statusCode: number; error: string; code?: string }> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, password: true, hasPassword: true },
    });
    if (!user) {
        return { ok: false, statusCode: 404, error: 'User not found' };
    }

    if (req.query?.otp !== undefined || req.query?.challengeToken !== undefined) {
        return {
            ok: false,
            statusCode: 400,
            code: 'QUERY_CREDENTIAL_FORBIDDEN',
            error: 'Verification credentials must be sent in the request body, not in URL query parameters.',
        };
    }

    const body = (req.body ?? {}) as { password?: unknown; otp?: unknown; challengeToken?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    const otp = typeof body.otp === 'string' ? body.otp : '';
    const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken : '';

    if (password.length > 0) {
        if (!user.hasPassword) {
            return {
                ok: false,
                statusCode: 400,
                code: 'NO_PASSWORD_SET',
                error: 'Your account uses Google sign-in and has no password yet. Verify with an email OTP or create a password first.',
            };
        }
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) {
            return {
                ok: false,
                statusCode: 400,
                code: 'INVALID_PASSWORD',
                error: 'Incorrect password. Please try again.',
            };
        }
        return { ok: true };
    }

    if (otp.trim().length > 0 || challengeToken.length > 0) {
        try {
            await verifyDeleteAccountOtpChallenge(userId, otp, challengeToken, getJwtSecret(), purpose);
            return { ok: true };
        } catch (err) {
            if (err instanceof DeleteOtpError) {
                return { ok: false, statusCode: err.statusCode, error: err.message, code: err.code };
            }
            throw err;
        }
    }

    return {
        ok: false,
        statusCode: 400,
        code: 'VERIFICATION_REQUIRED',
        error: user.hasPassword
            ? 'Enter your password or verify with an email OTP to continue.'
            : 'Verify with an email OTP to continue.',
    };
}

// Request Email OTP before permanently deleting account
router.post('/delete-account/send-otp', authenticateToken, otpSendLimiter, async (req: AuthRequest, res) => {
    try {
        return await sendActionOtpEmail(req.user!.id, 'delete_account', res);
    } catch (error) {
        console.error('Send delete OTP error:', error);
        res.status(500).json({ error: 'Failed to send verification code' });
    }
});

// Delete Account (requires password or email OTP validation)
router.delete('/delete-account', authenticateToken, authLimiter, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;
        const verification = await verifyActionCredential(userId, req, 'delete_account');
        if (!verification.ok) {
            return res.status(verification.statusCode).json({ error: verification.error, code: verification.code });
        }

        await deleteUserAccount(userId);

        res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
        res.json({ message: 'Account deleted successfully' });
    } catch (error) {
        console.error('Delete account error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Request Email OTP before resetting all financial data
router.post('/reset-data/send-otp', authenticateToken, otpSendLimiter, async (req: AuthRequest, res) => {
    try {
        return await sendActionOtpEmail(req.user!.id, 'reset_data', res);
    } catch (error) {
        console.error('Send reset OTP error:', error);
        res.status(500).json({ error: 'Failed to send verification code' });
    }
});

// Reset User Data (/reset-data; requires password or email OTP validation)
const handleResetData: express.RequestHandler = async (req: AuthRequest, res) => {
    try {
        const verification = await verifyActionCredential(req.user!.id, req, 'reset_data');
        if (!verification.ok) {
            return res.status(verification.statusCode).json({ error: verification.error, code: verification.code });
        }

        const reset = await resetUserFinancialData(req.user!.id);
        res.json({
            message: 'All data reset successfully',
            removedAttachmentFiles: reset.removedFiles,
            retained: reset.retained,
            note: 'A reset clears your ledger and workspace data. It keeps: ' + reset.retained.join('; ') + '.',
        });
    } catch (error) {
        console.error('Reset error:', error);
        res.status(500).json({ error: 'Failed to reset user data' });
    }
};

router.post('/reset-data', authenticateToken, authLimiter, handleResetData);

// Request Password Setup (for Google-only accounts wanting to also sign in with email)
router.post('/request-password-setup', authLimiter, async (req, res) => {
    try {
        const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
        if (!rawEmail.trim()) {
            return res.status(400).json({ error: 'Email address is required' });
        }

        const user = await findUserByEmail(rawEmail);
        if (user && !user.hasPassword) {
            const resetToken = crypto.randomBytes(32).toString('hex');
            const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

            await prisma.user.update({
                where: { id: user.id },
                data: { resetToken, resetTokenExpiry },
            });

            const setupLink = `${webOrigin(req)}/reset-password?token=${resetToken}&mode=setup`;
            const emailHtml = renderAuthEmail({
                badge: 'Create password',
                preheader: 'Create a fynd.money password to sign in with email alongside Google.',
                title: 'Create your fynd.money password',
                greeting: `Hi ${user.name},`,
                paragraphs: [
                    'Your fynd.money account currently signs in with Google. Use the button below to create a password so you can also sign in directly with your email and password.',
                ],
                buttonText: 'Create Password',
                buttonUrl: setupLink,
                expiryNotice: 'This setup link expires in 1 hour and works once.',
            });

            await queueEmail(user.email, 'Create your fynd.money password', emailHtml);
        }

        return res.json({
            message: 'If this account uses Google Sign-In without a password, we sent a password creation link to your email.',
        });
    } catch (error) {
        console.error('Password setup request error:', error);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Forgot Password
router.post('/forgot-password', authLimiter, async (req, res) => {
    try {
        const rawEmail = typeof req.body?.email === 'string' ? req.body.email : '';
        const user = rawEmail.trim() ? await findUserByEmail(rawEmail) : null;

        // For security, don't reveal if user exists
        if (!user) {
            return res.json({ message: 'If an account exists with this email, you will receive a reset link.' });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        const resetTokenExpiry = new Date(Date.now() + 1 * 60 * 60 * 1000); // 1 hour

        await prisma.user.update({
            where: { id: user.id },
            data: { resetToken, resetTokenExpiry }
        });

        const isSetup = !user.hasPassword;
        const resetLink = `${webOrigin(req)}/reset-password?token=${resetToken}${isSetup ? '&mode=setup' : ''}`;

        const emailHtml = renderAuthEmail(
            isSetup
                ? {
                    badge: 'Create password',
                    preheader: 'Create a fynd.money password to enable email sign-in.',
                    title: 'Create your fynd.money password',
                    greeting: `Hi ${user.name},`,
                    paragraphs: [
                        'Your fynd.money account is linked to Google Sign-In and does not have a password yet. Click below to create a password so you can also sign in with email.',
                    ],
                    buttonText: 'Create Password',
                    buttonUrl: resetLink,
                    expiryNotice: 'This link expires in 1 hour and can only be used once.',
                }
                : {
                    badge: 'Password reset',
                    preheader: 'Reset your fynd.money password.',
                    title: 'Reset your password',
                    greeting: `Hi ${user.name},`,
                    paragraphs: [
                        'We received a request to reset the password for your fynd.money account. Choose a new password using the button below.',
                    ],
                    buttonText: 'Reset Password',
                    buttonUrl: resetLink,
                    expiryNotice: 'This reset link expires in 1 hour and revokes active sessions once completed.',
                },
        );

        await queueEmail(
            user.email,
            isSetup ? 'Create your fynd.money password' : 'Reset your fynd.money password',
            emailHtml,
        );

        res.json({ message: 'If an account exists with this email, you will receive a reset link.' });
    } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Reset or Create Password via Email Token
const resetPasswordSchema = z.object({
    token: z.string().min(1, 'Reset token is required'),
    password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
});

router.post('/reset-password', authLimiter, async (req, res) => {
    try {
        const parsed = resetPasswordSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Token and password are required' });
        }
        const { token, password } = parsed.data;

        const user = await prisma.user.findFirst({
            where: {
                resetToken: token,
                resetTokenExpiry: { gt: new Date() }
            }
        });

        if (!user) {
            return res.status(400).json({ error: 'Invalid or expired reset token' });
        }

        // Hash new password. bcrypt stores the cost inside the hash, so existing
        // hashes keep verifying at their original cost while new ones get 12.
        const hashedPassword = await bcrypt.hash(password, 12);

        // A reset is a recovery action: sessions that existed before it may belong to
        // whoever had the account, so they are revoked in the same transaction.
        await prisma.$transaction([
            prisma.user.update({
                where: { id: user.id },
                data: {
                    password: hashedPassword,
                    hasPassword: true,
                    isVerified: true,
                    verificationToken: null,
                    verificationTokenExpiry: null,
                    resetToken: null,
                    resetTokenExpiry: null
                }
            }),
            prisma.session.deleteMany({ where: { userId: user.id } })
        ]);

        res.json({ message: user.hasPassword ? 'Password reset successfully' : 'Password created successfully' });
    } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Set / Change Password while signed in (allows Google-only users to add a password directly)
const setPasswordSchema = z.object({
    currentPassword: z.string().optional(),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
});

const handleSetPassword: express.RequestHandler = async (req: AuthRequest, res) => {
    try {
        const parsed = setPasswordSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password' });
        }
        const { currentPassword, newPassword } = parsed.data;
        const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const isChangingExisting = user.hasPassword;
        if (isChangingExisting) {
            if (!currentPassword) {
                return res.status(400).json({ error: 'Current password is required' });
            }
            const valid = await bcrypt.compare(currentPassword, user.password);
            if (!valid) {
                return res.status(400).json({ error: 'Current password is incorrect' });
            }
        }

        const hashedPassword = await bcrypt.hash(newPassword, 12);
        const presentedRefreshToken =
            (typeof req.body?.currentRefreshToken === 'string' && req.body.currentRefreshToken) ||
            readRefreshToken(req) ||
            '';
        const currentHashedToken = presentedRefreshToken ? hashToken(presentedRefreshToken) : null;

        if (isChangingExisting) {
            await prisma.$transaction([
                prisma.user.update({
                    where: { id: user.id },
                    data: { password: hashedPassword, hasPassword: true },
                }),
                prisma.session.deleteMany({
                    where: {
                        userId: user.id,
                        ...(currentHashedToken ? { token: { not: currentHashedToken } } : {}),
                    },
                }),
            ]);
        } else {
            await prisma.user.update({
                where: { id: user.id },
                data: { password: hashedPassword, hasPassword: true },
            });
        }

        res.json({ message: isChangingExisting ? 'Password updated' : 'Password created', hasPassword: true });
    } catch (error) {
        console.error('Set password error:', error);
        res.status(500).json({ error: 'Server error' });
    }
};

router.post('/set-password', authenticateToken, authLimiter, handleSetPassword);
router.post('/change-password', authenticateToken, authLimiter, handleSetPassword);

// Refresh Token - Get new access token using refresh token
router.post('/refresh', authLimiter, async (req, res) => {
    try {
        const presentedToken = readRefreshToken(req);
        const fromCookie = Boolean((req as express.Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE]);

        if (!presentedToken) {
            return res.status(400).json({ error: 'Refresh token is required' });
        }

        let decoded: { id: string; email: string; type: string };
        try {
            decoded = jwt.verify(presentedToken, getRefreshSecret(), { algorithms: ['HS256'] }) as {
                id: string;
                email: string;
                type: string;
            };
        } catch {
            return res.status(401).json({ error: 'Invalid or expired refresh token' });
        }

        if (decoded.type !== 'refresh') {
            return res.status(401).json({ error: 'Invalid token type' });
        }

        // Check if session exists in database
        const hashedToken = hashToken(presentedToken);
        const session = await prisma.session.findUnique({
            where: { token: hashedToken }
        });

        if (!session) {
            return res.status(401).json({ error: 'Session expired or revoked' });
        }

        // Check if user still exists
        const user = await prisma.user.findUnique({
            where: { id: decoded.id },
            select: { id: true, email: true, status: true }
        });

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        if (user.status !== 'ACTIVE') {
            await prisma.session.deleteMany({ where: { userId: user.id } });
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
        }

        // Generate new access token
        const accessToken = jwt.sign(
            { id: user.id, email: user.email, type: 'access' },
            getJwtSecret(),
            { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXPIRY }
        );

        const parsedDevice = parseSessionDeviceName(req);
        const nextDevice =
            !session.device ||
            session.device === 'Unknown Device' ||
            (typeof req.headers['x-device-name'] === 'string' && parsedDevice !== 'Unknown Device')
                ? parsedDevice
                : session.device;
        const parsedIp = extractClientIp(req);
        const nextIp = parsedIp !== 'Unknown IP' ? parsedIp : cleanIpDisplay(session.ip);

        if (!fromCookie) {
            // Bearer clients (the Expo app): keep the session as-is and return only the
            // access token, which is exactly what those clients expect today.
            await prisma.session.update({
                where: { id: session.id },
                data: { lastActive: new Date(), device: nextDevice, ip: nextIp }
            });
            return res.json({ accessToken, expiresIn: 900 });
        }

        // Browser path: rotate the refresh token and revoke the old session.
        const rotatedRefreshToken = jwt.sign(
            { id: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
            getRefreshSecret(),
            { algorithm: 'HS256', expiresIn: REFRESH_TOKEN_EXPIRY }
        );

        try {
            await prisma.$transaction([
                prisma.session.delete({ where: { id: session.id } }),
                prisma.session.create({
                    data: {
                        userId: user.id,
                        token: hashToken(rotatedRefreshToken),
                        device: nextDevice,
                        ip: nextIp,
                    },
                }),
            ]);
        } catch (error) {
            // A refresh sent in parallel with this one already rotated the cookie away
            // (the delete finds nothing left). That is a revoked session, not a server
            // fault, so answer 401 like any other stale token.
            if ((error as { code?: string }).code === 'P2025') {
                return res.status(401).json({ error: 'Session expired or revoked' });
            }
            throw error;
        }

        res.cookie(REFRESH_COOKIE, rotatedRefreshToken, refreshCookieOptions());
        return res.json({ accessToken, expiresIn: 900 });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

export default router;
