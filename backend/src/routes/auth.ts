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
    getEffectiveSignupMode,
    getSignupMode,
    isSignupAllowed,
    normalizeEmail,
    SignupDisabledError,
} from '../lib/auth-users';
import {
    getAuthCapabilities,
    isEmailVerificationRequired,
    isSmtpConfigured,
} from '../lib/auth-capabilities';
import { DeleteOtpError, generateDeleteAccountOtpChallenge, maskEmailAddress, OtpChallengePurpose, verifyDeleteAccountOtpChallenge } from '../lib/delete-otp';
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
import { bumpTokenVersion, currentTokenVersion, revokeAllCredentials } from '../lib/token-version';
import { checkLoginGate, clearLoginFailures, recordLoginFailureDb } from '../lib/login-attempts';
import { issueBoundStepUpToken, USER_STEP_UP_HEADER } from '../lib/stepup';
import { logger } from '../lib/logger';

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
export const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => `user:${(req as AuthRequest).user?.id || 'anonymous'}`,
    validate: { keyGeneratorIpFallback: false },
    message: 'Too many verification code requests. Please try again after 15 minutes.',
    standardHeaders: true,
    legacyHeaders: false,
});

// Strict limiter for unauthenticated email-sending endpoints (register, forgot-password, resend verification):
// unlike authLimiter, this counts 2xx responses so callers cannot email-bomb victims via uniform 200 replies.
const emailSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: false,
    message: 'Too many email requests from this IP. Please try again after 15 minutes.',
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
export const SIGNUP_SOURCES = ['FRIEND', 'INSTAGRAM', 'X', 'REDDIT', 'GOOGLE', 'OTHER'] as const;

const registerSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    // bcrypt silently ignores bytes past 72, so cap well below that.
    password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
    timezone: z.string().trim().max(64).optional(),
    // Optional "How did you find fynd.money?" answer, validated against the
    // allowed set so the stored values stay countable.
    signupSource: z.enum(SIGNUP_SOURCES).optional(),
});

router.post('/register', emailSendLimiter, authLimiter, async (req, res) => {
    try {
        const parsed = registerSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid details', code: 'VALIDATION_ERROR' });
        }
        await assertSignupAllowed();
        const { name, email, password, timezone, signupSource } = parsed.data;

        // Hash first (cost 12) so existing and new addresses cost the same work.
        const hashedPassword = await bcrypt.hash(password, 12);

        const smtpConfigured = isSmtpConfigured();
        const signupMode = await getEffectiveSignupMode();
        const requiresVerification = isEmailVerificationRequired(signupMode);

        // Uniform response when email verification is active so callers cannot
        // distinguish new, existing, or Google-only email addresses.
        const uniformMessage = smtpConfigured
            ? 'If this email can be registered, a verification mail is on its way.'
            : 'If this email can be registered, an account has been created.';
        const existingUser = await findUserByEmail(email);

        if (existingUser) {
            if (!smtpConfigured) {
                return res.status(201).json({
                    message: uniformMessage,
                    requiresVerification,
                });
            }
            if (!existingUser.hasPassword) {
                const setupToken = crypto.randomBytes(32).toString('hex');
                await prisma.user.update({
                    where: { id: existingUser.id },
                    data: {
                        resetToken: hashToken(setupToken),
                        resetTokenExpiry: new Date(Date.now() + 60 * 60 * 1000),
                    },
                });
                const setupLink = `${webOrigin(req)}/reset-password?token=${setupToken}&mode=setup`;
                await queueEmail(
                    existingUser.email,
                    'Create your fynd.money password',
                    renderAuthEmail({
                        badge: 'Create password',
                        preheader: 'Create a fynd.money password to sign in with email alongside Google.',
                        title: 'Create your fynd.money password',
                        greeting: `Hi ${existingUser.name},`,
                        paragraphs: [
                            'Someone tried to register with this email address, which already signs in with Google. If that was you, use the button below to create a password so you can also sign in directly with your email and password.',
                        ],
                        buttonText: 'Create Password',
                        buttonUrl: setupLink,
                        expiryNotice: 'This setup link expires in 1 hour and works once.',
                    }),
                );
            } else {
                await queueEmail(
                    existingUser.email,
                    'You already have a fynd.money account',
                    renderAuthEmail({
                        badge: 'Account notice',
                        preheader: 'A registration was attempted with your email address.',
                        title: 'You already have an account',
                        greeting: `Hi ${existingUser.name},`,
                        paragraphs: [
                            'Someone tried to register a new fynd.money account with this email address. You already have an account \u2014 just sign in. If this was not you, no action is needed and your password is unchanged.',
                        ],
                        buttonText: 'Sign in',
                        buttonUrl: `${webOrigin(req)}/login`,
                    }),
                );
            }
            return res.status(201).json({ message: uniformMessage });
        }

        // Create user. Only sha256(token) is stored; the raw token exists
        // solely in the emailed link. Self-host deployments without SMTP
        // (and non-open signup) auto-verify so the owner can sign in right away.
        const verificationToken = requiresVerification ? crypto.randomBytes(32).toString('hex') : null;
        const verificationTokenExpiry = requiresVerification
            ? new Date(Date.now() + 24 * 60 * 60 * 1000)
            : null;

        const user = await prisma.user.create({
            data: {
                name,
                email,
                password: hashedPassword,
                hasPassword: true,
                timezone: normalizeTimeZone(timezone),
                signupSource: signupSource ?? null,
                verificationToken: verificationToken ? hashToken(verificationToken) : null,
                verificationTokenExpiry,
                isVerified: !requiresVerification,
            },
        });

        await maybeBootstrapAdmin(user.id, user.email, req);

        if (requiresVerification && smtpConfigured && verificationToken) {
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
        }

        if (!requiresVerification) {
            return res.status(201).json({
                message: 'Account created. You can sign in now.',
                requiresVerification: false,
                autoVerified: true,
            });
        }

        res.status(201).json({ message: uniformMessage, requiresVerification: true });
    } catch (error) {
        if (error instanceof SignupDisabledError) {
            return res.status(error.statusCode).json({ error: error.message, code: error.code });
        }
        // Two sign-ups for the same address can race past the existence check above.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            // Lost a registration race: same uniform answer as any existing email.
            return res.status(201).json({ message: 'If this email can be registered, a verification mail is on its way.' });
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
        const clientIp = extractClientIp(req);

        // DB-backed (email, IP) backoff; the in-memory map remains only
        // as a fallback keyed by (email, IP) so one IP cannot lock out a victim.
        const fallbackKey = `${accountKey}|${clientIp}`;
        const gate = await checkLoginGate(accountKey, clientIp);
        if (!gate.allowed || loginLocked(fallbackKey)) {
            const retryAfterSeconds = Math.max(1, Math.ceil(gate.retryAfterMs / 1000));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'LOCKED', retryAfterSeconds });
        }

        // Check user (case-insensitive / Gmail dot-canonical)
        const user = await findUserByEmail(email);

        // Uniform credential failure: unknown email, wrong password,
        // Google-only account and unverified account are indistinguishable.
        // Compare against a dummy hash when there is no password to check so
        // response time does not reveal whether an email is registered.
        const validPassword =
            user && user.hasPassword
                ? await bcrypt.compare(password, user.password)
                : await bcrypt.compare(password, TIMING_GUARD_HASH).then(() => false);

        if (!user || !validPassword) {
            recordLoginFailure(fallbackKey);
            await recordLoginFailureDb(accountKey, clientIp);
            return res.status(403).json({
                error: 'Please verify your email address before signing in. We sent a fresh verification link.',
                code: 'EMAIL_NOT_VERIFIED',
            });
        }

        if (!user.isVerified) {
            if (!isSmtpConfigured()) {
                return res.status(403).json({
                    error: 'This account is not verified yet and email (SMTP) is not configured on this server. Ask the server admin to verify your account in the admin panel.',
                    code: 'EMAIL_NOT_VERIFIED',
                });
            }
            recordLoginFailure(fallbackKey);
            await recordLoginFailureDb(accountKey, clientIp);
            // Correct password, unverified mailbox: resend the verification
            // link by email instead of distinguishing the response.
            const verificationToken = crypto.randomBytes(32).toString('hex');
            await prisma.user.update({
                where: { id: user.id },
                data: {
                    verificationToken: hashToken(verificationToken),
                    verificationTokenExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
                },
            });
            const verificationLink = `${apiOrigin(req)}/api/auth/verify?token=${verificationToken}`;
            await queueEmail(
                user.email,
                'Verify your fynd.money email address',
                renderAuthEmail({
                    badge: 'Email verification',
                    preheader: 'Confirm your email address to activate your fynd.money account.',
                    title: 'Verify your email address',
                    greeting: `Hi ${user.name},`,
                    paragraphs: [
                        'You tried to sign in before verifying this email address. Confirm it below to activate your account.',
                    ],
                    buttonText: 'Verify Email Address',
                    buttonUrl: verificationLink,
                    expiryNotice: 'This verification link expires in 24 hours.',
                }),
            );
            return res.status(403).json({
                error: 'Please verify your email address before signing in. We sent a fresh verification link.',
                code: 'EMAIL_NOT_VERIFIED',
            });
        }

        if (user.status !== 'ACTIVE') {
            return res.status(403).json({
                error: 'This account is suspended. Contact the operator of this deployment.',
                code: 'ACCOUNT_SUSPENDED',
            });
        }
        failedLogins.delete(fallbackKey);
        failedLogins.delete(accountKey);
        await clearLoginFailures(accountKey, clientIp);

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
        { id: user.id, email: user.email, type: 'access', tv: await currentTokenVersion(user.id) },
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
            familyId: crypto.randomUUID(),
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

router.get('/capabilities', async (_req, res) => {
    const capabilities = await getAuthCapabilities();
    res.json(capabilities);
});

router.get('/google/status', async (_req, res) => {
    const capabilities = await getAuthCapabilities();
    res.json({
        enabled: capabilities.googleEnabled,
        idTokenEnabled: capabilities.googleIdTokenEnabled,
        signupAllowed: capabilities.signupAllowed,
        signupMode: capabilities.signupMode,
        smtpConfigured: capabilities.smtpConfigured,
        emailVerificationRequired: capabilities.emailVerificationRequired,
        passwordResetAvailable: capabilities.passwordResetAvailable,
        emailOtpAvailable: capabilities.emailOtpAvailable,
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
    // PKCE is mandatory: the exchange token travels in a redirect URL, so
    // possession of the URL alone must never be enough to mint a session.
    if (rawMethod !== 'S256' || !isValidPkceChallenge(rawChallenge)) {
        return res.status(400).json({ error: 'A PKCE code challenge (S256) is required for Google sign-in' });
    }
    const rawTimezone = typeof req.query.timezone === 'string' ? req.query.timezone.trim() : '';
    const stateTimezone = rawTimezone && isValidTimeZone(rawTimezone) ? rawTimezone : undefined;
    const state = jwt.sign(
        {
            type: 'google_state',
            redirect,
            nonce: crypto.randomBytes(12).toString('hex'),
            codeChallenge: rawChallenge,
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
        if (user.status !== 'ACTIVE') {
            return res.redirect(withQuery({ error: 'account_suspended' }));
        }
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
                jti: crypto.randomUUID(),
                codeChallenge: decodedState.codeChallenge,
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
        let decoded: { type?: string; userId?: string; codeChallenge?: string; jti?: string };
        try {
            decoded = jwt.verify(exchange, getJwtSecret(), { algorithms: ['HS256'] }) as {
                type?: string;
                userId?: string;
                codeChallenge?: string;
                jti?: string;
            };
        } catch {
            return res.status(401).json({ error: 'Google sign-in token expired. Please try again.' });
        }
        if (decoded.type !== 'google_exchange' || !decoded.userId || !decoded.jti || !decoded.codeChallenge) {
            return res.status(401).json({ error: 'Invalid exchange token' });
        }
        const verifier = typeof req.body?.code_verifier === 'string' ? req.body.code_verifier : '';
        if (!verifyGooglePkceChallenge(decoded.codeChallenge, verifier)) {
            return res.status(401).json({ error: 'Invalid or missing PKCE code verifier' });
        }
        // Single-use claim: the jti row is created already-consumed, so a
        // replayed exchange URL collides on the primary key and dies here.
        try {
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
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                return res.status(401).json({ error: 'Google sign-in token already used. Please try again.' });
            }
            throw error;
        }
        const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }
        if (user.status !== 'ACTIVE') {
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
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
        if (user.status !== 'ACTIVE') {
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
        }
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
router.post('/resend-verification', emailSendLimiter, authLimiter, async (req, res) => {
    if (!isSmtpConfigured()) {
        return res.status(503).json({
            error: 'Email service (SMTP) is not configured on this server. Accounts can be verified from the admin panel or via EMAIL_VERIFICATION_REQUIRED=false.',
            code: 'SMTP_NOT_CONFIGURED',
        });
    }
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
            data: { verificationToken: hashToken(verificationToken), verificationTokenExpiry }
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
            where: { verificationToken: hashToken(token) },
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

router.post('/verify/resend', express.urlencoded({ extended: false }), emailSendLimiter, authLimiter, async (req, res) => {
    const loginUrl = `${webOrigin(req)}/login`;
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token : '';
        if (!token) {
            return res.status(400).type('html').send(
                renderVerificationResultPage({ status: 'invalid', loginUrl })
            );
        }

        const user = await prisma.user.findFirst({
            where: { verificationToken: hashToken(token) },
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
            data: { verificationToken: hashToken(verificationToken), verificationTokenExpiry },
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

// One-time feedback prompt after the first successful transaction. The
// prompt is eligible only while feedbackPromptState is null and the user has
// at least one completed, non-deleted transaction. Dismissing or submitting
// settles it permanently, so it never nags.
router.get('/feedback-prompt', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user?.id },
            select: { feedbackPromptState: true },
        });
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }
        if (user.feedbackPromptState !== null) {
            return res.json({ eligible: false });
        }
        const firstTransaction = await prisma.transaction.findFirst({
            where: { userId: req.user!.id, status: 'COMPLETED', deletedAt: null },
            select: { id: true },
        });
        res.json({ eligible: Boolean(firstTransaction) });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

const feedbackPromptSchema = z.object({
    action: z.enum(['dismiss', 'submit']),
    rating: z.number().int().min(1).max(5).optional(),
    text: z.string().trim().max(1000).optional(),
});

router.post('/feedback-prompt', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const parsed = feedbackPromptSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid feedback', code: 'VALIDATION_ERROR' });
        }
        const { action, rating, text } = parsed.data;
        if (action === 'submit' && rating === undefined && !text) {
            return res.status(400).json({ error: 'Add a rating or a short note', code: 'VALIDATION_ERROR' });
        }
        // Only the first answer counts: the state guard in the where clause
        // makes repeat calls a no-op instead of overwriting stored feedback.
        const updated = await prisma.user.updateMany({
            where: { id: req.user!.id, feedbackPromptState: null },
            data: action === 'dismiss'
                ? { feedbackPromptState: 'DISMISSED' }
                : {
                    feedbackPromptState: 'SUBMITTED',
                    feedbackRating: rating ?? null,
                    feedbackText: text || null,
                    feedbackAt: new Date(),
                },
        });
        res.json({ recorded: updated.count > 0 });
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
            // Scoped by userId: a presented token can only ever kill its
            // owner's sessions, even under a future identity bug.
            await prisma.session.deleteMany({
                where: { userId: req.user!.id, token: { in: presented.map(hashToken) } }
            });
        }
        // Outstanding access tokens die with the session; other devices
        // recover transparently through their refresh tokens.
        await bumpTokenVersion(req.user!.id).catch(() => undefined);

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
            where: { userId: req.user!.id, rotatedAt: null },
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
        // Access tokens of revoked sessions die immediately via the version bump.
        await bumpTokenVersion(userId).catch(() => undefined);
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
            where: { id: sessionId, userId },
            select: { id: true, familyId: true },
        });

        if (!session) {
            return res.status(404).json({ error: 'Session not found' });
        }

        // Delete the whole rotation family so sibling rotated tokens can't
        // revive the session inside the grace window or leave orphan rows.
        if (session.familyId) {
            await prisma.session.deleteMany({
                where: { userId, familyId: session.familyId },
            });
        } else {
            await prisma.session.delete({
                where: { id: sessionId },
            });
        }
        await bumpTokenVersion(userId).catch(() => undefined);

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
        tone: 'danger',
        preheader: isDelete
            ? 'Confirm permanent deletion of your fynd.money account.'
            : 'Confirm resetting your fynd.money workspace data.',
        title: isDelete ? 'Confirm account deletion' : 'Confirm data reset',
        greeting: `Hi ${user.name},`,
        paragraphs: [
            isDelete
                ? 'We received a request to permanently delete your fynd.money account and erase all financial data.'
                : 'We received a request to reset all financial data in your fynd.money workspace.',
            isDelete
                ? 'Enter the 6-digit code below in fynd.money to complete deletion. All accounts, transactions, splits, attachments, and active sessions will be permanently removed.'
                : 'Enter the 6-digit code below in fynd.money to erase all accounts, ledgers, transactions, attachments, and shared groups while keeping your login active.',
        ],
        otpCode: code,
        otpLabel: 'Verification code',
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
router.post('/request-password-setup', emailSendLimiter, authLimiter, async (req, res) => {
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
                data: { resetToken: hashToken(resetToken), resetTokenExpiry },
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
router.post('/forgot-password', emailSendLimiter, authLimiter, async (req, res) => {
    if (!isSmtpConfigured()) {
        return res.status(503).json({
            error: 'Password reset by email is disabled because SMTP is not configured on this server. Ask the server admin or run node scripts/reset-password.mjs.',
            code: 'SMTP_NOT_CONFIGURED',
        });
    }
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
            data: { resetToken: hashToken(resetToken), resetTokenExpiry }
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
                resetToken: hashToken(token),
                resetTokenExpiry: { gt: new Date() }
            }
        });

        if (!user) {
            return res.status(400).json({ error: 'Invalid or expired reset token' });
        }

        // Hash new password. bcrypt stores the cost inside the hash, so existing
        // hashes keep verifying at their original cost while new ones get 12.
        const hashedPassword = await bcrypt.hash(password, 12);

        // A reset is a recovery action: every credential that predates it may
        // belong to whoever had the account, so sessions, PATs and OAuth
        // refresh tokens are all revoked and access tokens version-killed.
        const tokenHash = hashToken(token);
        const claimed = await prisma.user.updateMany({
            where: {
                id: user.id,
                resetToken: tokenHash,
                resetTokenExpiry: { gt: new Date() },
            },
            data: {
                password: hashedPassword,
                hasPassword: true,
                isVerified: true,
                verificationToken: null,
                verificationTokenExpiry: null,
                resetToken: null,
                resetTokenExpiry: null,
            },
        });
        if (claimed.count !== 1) {
            return res.status(400).json({ error: 'Invalid or expired reset token' });
        }
        await revokeAllCredentials(user.id);
        await clearLoginFailures(normalizeEmail(user.email), extractClientIp(req));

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
            await prisma.user.update({
                where: { id: user.id },
                data: { password: hashedPassword, hasPassword: true },
            });
            // Every other credential dies with the old password; the
            // current session's refresh token survives so this device stays
            // signed in, but its access token is version-killed and refreshed.
            await revokeAllCredentials(user.id, { keepSessionTokenHash: currentHashedToken });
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

// Refresh Token - Get new access token using refresh token.
//
// Rotation with reuse detection on every client: each refresh mints a new
// refresh token in the same family and marks the presented one rotated. A
// rotated token presented again inside the grace window is treated as an
// in-flight retry and rotated from the family's live session; presented after
// the grace window it is token reuse - the whole family is revoked and the
// access-token version bumped, so a stolen token's replay kills the session
// for thief and owner alike instead of silently renewing access.
const REFRESH_ROTATION_GRACE_MS = 30 * 1000;

type SessionRow = {
    id: string;
    userId: string;
    token: string;
    device: string | null;
    ip: string | null;
    createdAt: Date;
    lastStrongAuthAt: Date | null;
    familyId: string | null;
    rotatedAt: Date | null;
};

const sessionByTokenHash = async (tokenHash: string): Promise<SessionRow | null> =>
    (await prisma.session.findUnique({ where: { token: tokenHash } })) as unknown as SessionRow | null;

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

        if (decoded.type !== 'refresh' || typeof decoded.id !== 'string' || !decoded.id) {
            return res.status(401).json({ error: 'Invalid token type' });
        }

        const hashedToken = hashToken(presentedToken);
        const session = await sessionByTokenHash(hashedToken);

        if (!session || session.userId !== decoded.id) {
            return res.status(401).json({ error: 'Session expired or revoked' });
        }

        const user = await prisma.user.findUnique({
            where: { id: decoded.id },
            select: { id: true, email: true, status: true }
        });

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        if (user.status !== 'ACTIVE') {
            await revokeAllCredentials(user.id).catch(() => undefined);
            return res.status(403).json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED' });
        }

        const familyId = session.familyId ?? session.id;
        const now = new Date();

        // Rotate the family's live session and return the fresh pair. The
        // claim (rotatedAt null -> now) is atomic: exactly one concurrent
        // refresh wins it, the loser falls into the grace path below.
        const rotateFrom = async (live: SessionRow) => {
            const claimed = await prisma.session.updateMany({
                where: { id: live.id, rotatedAt: null } as never,
                data: { rotatedAt: now } as never,
            });
            if (claimed.count !== 1) return null;
            const rotatedRefreshToken = jwt.sign(
                { id: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
                getRefreshSecret(),
                { algorithm: 'HS256', expiresIn: REFRESH_TOKEN_EXPIRY }
            );
            await prisma.session.create({
                data: {
                    userId: user.id,
                    token: hashToken(rotatedRefreshToken),
                    device: live.device,
                    ip: live.ip,
                    createdAt: live.createdAt,
                    lastStrongAuthAt: live.lastStrongAuthAt,
                    familyId,
                } as never,
            });
            return rotatedRefreshToken;
        };

        let rotatedRefreshToken: string | null = null;
        if (!session.rotatedAt) {
            rotatedRefreshToken = await rotateFrom(session);
        }
        if (!rotatedRefreshToken) {
            // Presented token was already rotated (or lost a concurrent claim).
            const rotatedAt = session.rotatedAt ? new Date(session.rotatedAt).getTime() : now.getTime();
            const withinGrace = now.getTime() - rotatedAt <= REFRESH_ROTATION_GRACE_MS;
            if (withinGrace) {
                // Concurrent retries can also race each other for the live
                // session's claim, and the winner's replacement session may
                // not exist yet in the instant after its claim. Losing either
                // race is still a retry, not reuse, so re-find and try again.
                for (let attempt = 0; attempt < 6 && !rotatedRefreshToken; attempt += 1) {
                    const live = (await prisma.session.findFirst({
                        where: { familyId, rotatedAt: null } as never,
                        orderBy: { createdAt: 'desc' },
                    })) as unknown as SessionRow | null;
                    if (live) rotatedRefreshToken = await rotateFrom(live);
                    if (!rotatedRefreshToken) await new Promise((resolve) => setTimeout(resolve, 50));
                }
            }
            if (!rotatedRefreshToken) {
                // Reuse of a rotated-out token outside the grace window: treat
                // as theft. Revoke the family and version-kill access tokens.
                await prisma.session.deleteMany({ where: { familyId } as never });
                await bumpTokenVersion(user.id).catch(() => undefined);
                logger.warn(
                    { userId: user.id, familyId, alert: 'refresh_token_reuse' },
                    'refresh token reuse detected; session family revoked',
                );
                return res.status(401).json({ error: 'Session expired or revoked', code: 'REFRESH_TOKEN_REUSE' });
            }
        }

        const accessToken = jwt.sign(
            { id: user.id, email: user.email, type: 'access', tv: await currentTokenVersion(user.id) },
            getJwtSecret(),
            { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXPIRY }
        );

        const parsedDevice = parseSessionDeviceName(req);
        const parsedIp = extractClientIp(req);
        await prisma.session.updateMany({
            where: { token: hashToken(rotatedRefreshToken) },
            data: {
                lastActive: now,
                ...(!session.device || session.device === 'Unknown Device' ? { device: parsedDevice } : {}),
                ...(parsedIp !== 'Unknown IP' ? { ip: parsedIp } : {}),
            },
        }).catch(() => undefined);

        if (fromCookie) {
            res.cookie(REFRESH_COOKIE, rotatedRefreshToken, refreshCookieOptions());
            return res.json({ accessToken, expiresIn: 900 });
        }
        // Bearer clients receive the rotated refresh token and must store it;
        // the presented one is dead outside the grace window.
        return res.json({ accessToken, refreshToken: rotatedRefreshToken, expiresIn: 900 });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

/* ------------------------------------------------------------------ step-up */

// User step-up: re-authenticate for one named sensitive action (MCP token
// creation/escalation) and receive a bound, single-use token for X-Step-Up.
export const USER_STEP_UP_ACTIONS = new Set([
    'mcp.token_create',
    'mcp.token_escalate',
    'mcp.token_delete',
    'mcp.oauth_client_create',
    'data.replace',
]);

const USER_STEP_UP_OTP_PURPOSE = 'user_stepup';
const USER_STEP_UP_OTP_MAX_ATTEMPTS = 5;
const hashUserStepUpOtp = (userId: string, code: string): string =>
    crypto.createHash('sha256').update(`${getJwtSecret()}:user-stepup:${userId}:${code}`).digest('hex');

const userStepUpSchema = z.object({
    password: z.string().min(1).max(200).optional(),
    otp: z.string().trim().min(4).max(10).optional(),
    challengeId: z.string().uuid().optional(),
    action: z.string().trim().min(1).max(80),
    targetId: z.string().trim().max(120).optional(),
});

router.post('/step-up/otp', authenticateToken, otpSendLimiter, async (req: AuthRequest, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, email: true, name: true } });
    if (!user) return res.status(401).json({ error: 'Unknown account' });
    const code = String(crypto.randomInt(100000, 1000000));
    // A fresh code kills older live ones.
    await prisma.otpChallenge.updateMany({
        where: { userId: user.id, purpose: USER_STEP_UP_OTP_PURPOSE, consumedAt: null },
        data: { consumedAt: new Date() },
    });
    const challenge = await prisma.otpChallenge.create({
        data: {
            userId: user.id,
            purpose: USER_STEP_UP_OTP_PURPOSE,
            codeHash: hashUserStepUpOtp(user.id, code),
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
        select: { id: true },
    });
    const emailHtml = renderAuthEmail({
        badge: 'Security check',
        tone: 'amber',
        preheader: 'Use this code to verify your sensitive action in fynd.money.',
        title: 'Verify this action',
        greeting: `Hi ${user.name},`,
        paragraphs: ['We received a request to confirm a sensitive action on your fynd.money account. Enter the 6-digit code below to continue.'],
        otpCode: code,
        otpLabel: 'Security verification code',
        expiryNotice: 'This verification code expires in 10 minutes and can only be used once.',
        securityNote: 'If this was not you, change your password and review your API tokens and active sessions.',
    });
    const delivery = await sendMailDetailed(user.email, 'Your fynd.money verification code', emailHtml);
    if (!delivery.ok) {
        const userWithPw = await prisma.user.findUnique({ where: { id: user.id }, select: { hasPassword: true } });
        const hint = userWithPw?.hasPassword
            ? ' You can verify with your password instead.'
            : ' Configure SMTP on the server or create a password in Profile first.';
        return res.status(503).json({
            error: `Could not send verification email (${delivery.error || 'SMTP unavailable'}).${hint}`,
            code: 'EMAIL_SEND_FAILED',
        });
    }
    res.json({ challengeId: challenge.id, expiresInSeconds: 600, maskedEmail: maskEmailAddress(user.email) });
});

router.post('/step-up', authenticateToken, authLimiter, async (req: AuthRequest, res) => {
    const parsed = userStepUpSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid step-up details', code: 'VALIDATION_ERROR' });
    if (!USER_STEP_UP_ACTIONS.has(parsed.data.action)) {
        return res.status(400).json({ error: 'Unknown step-up action', code: 'VALIDATION_ERROR' });
    }
    const user = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: { id: true, email: true, password: true, hasPassword: true },
    });
    if (!user) return res.status(401).json({ error: 'Unknown account' });

    const accountKey = normalizeEmail(user.email);
    const clientIp = extractClientIp(req);
    const fallbackKey = `${accountKey}|${clientIp}`;
    const gate = await checkLoginGate(accountKey, clientIp);
    if (!gate.allowed) {
        return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'LOCKED' });
    }

    let verified = false;
    let failureMessage = 'That password or code is not correct.';
    if (parsed.data.password) {
        if (!user.hasPassword) {
            return res.status(400).json({ error: 'This account signs in with Google. Use the emailed code instead.', code: 'STEP_UP_USE_OTP' });
        }
        verified = await bcrypt.compare(parsed.data.password, user.password);
        if (!verified) failureMessage = 'Incorrect password. Please try again.';
    } else if (parsed.data.otp) {
        const clean = parsed.data.otp.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(clean)) {
            failureMessage = 'Enter the 6-digit verification code from your email.';
        } else {
            const record = await prisma.otpChallenge.findFirst({
                where: {
                    userId: user.id,
                    purpose: USER_STEP_UP_OTP_PURPOSE,
                    consumedAt: null,
                    expiresAt: { gt: new Date() },
                    ...(parsed.data.challengeId ? { id: parsed.data.challengeId } : {}),
                },
                orderBy: { createdAt: 'desc' },
                select: { id: true, codeHash: true, attempts: true },
            });
            if (!record) {
                failureMessage = 'Verification code expired or not found. Request a new code.';
            } else if (record.attempts >= USER_STEP_UP_OTP_MAX_ATTEMPTS) {
                failureMessage = 'Too many attempts for this code. Request a new code.';
            } else {
                // Atomic attempt claim before hash comparison: parallel guesses cannot race past the cap.
                const attemptClaim = await prisma.otpChallenge.updateMany({
                    where: { id: record.id, consumedAt: null, attempts: { lt: USER_STEP_UP_OTP_MAX_ATTEMPTS } },
                    data: { attempts: { increment: 1 } },
                });
                if (attemptClaim.count === 1) {
                    const expected = Buffer.from(record.codeHash);
                    const actual = Buffer.from(hashUserStepUpOtp(user.id, clean));
                    const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
                    if (matches) {
                        const claimed = await prisma.otpChallenge.updateMany({
                            where: { id: record.id, consumedAt: null, attempts: { lte: USER_STEP_UP_OTP_MAX_ATTEMPTS } },
                            data: { consumedAt: new Date() },
                        });
                        verified = claimed.count === 1;
                    } else {
                        failureMessage = 'Incorrect verification code. Please check your email and try again.';
                    }
                } else {
                    failureMessage = 'Too many attempts for this code. Request a new code.';
                }
            }
        }
    } else {
        return res.status(400).json({ error: 'Enter your password or emailed verification code.', code: 'VALIDATION_ERROR' });
    }

    if (!verified) {
        recordLoginFailure(fallbackKey);
        await recordLoginFailureDb(accountKey, clientIp);
        return res.status(403).json({ error: failureMessage, code: 'STEP_UP_FAILED' });
    }

    failedLogins.delete(fallbackKey);
    await clearLoginFailures(accountKey, clientIp);
    const { token, expiresAt } = await issueBoundStepUpToken('user-stepup', user.id, {
        action: parsed.data.action,
        targetId: parsed.data.targetId ?? '',
        singleUse: true,
    });
    res.json({ stepUpToken: token, expiresAt, header: USER_STEP_UP_HEADER });
});

export default router;
