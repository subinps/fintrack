import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import crypto from 'crypto';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { UAParser } from 'ua-parser-js';
import rateLimit from 'express-rate-limit';
import { getHtmlEmail } from '../lib/email';
import { queueEmail } from '../services/email-queue';
import { prisma } from '../lib/prisma';
import { z } from 'zod';
import { Prisma } from '@prisma/client';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET!; // Validated in index.ts
const REFRESH_SECRET = process.env.JWT_SECRET! + '_refresh'; // Derived refresh secret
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

// Email Transporter
// Emails are delivered by the background queue (services/email-queue), not inline.

// The browser keeps its refresh token in this HttpOnly cookie and never sees it.
// Native clients keep using the Bearer refresh token in the response body.
const REFRESH_COOKIE = 'fintrack_refresh';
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

// Register
const registerSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(120),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
    // bcrypt silently ignores bytes past 72, so cap well below that.
    password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password must be at most 72 characters'),
});

router.post('/register', authLimiter, async (req, res) => {
    try {
        const parsed = registerSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid details', code: 'VALIDATION_ERROR' });
        }
        const { name, email, password } = parsed.data;

        // Check if user exists
        const existingUser = await prisma.user.findUnique({
            where: { email },
    });

        if (existingUser) {
            return res.status(409).json({ error: 'User already exists' });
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
                verificationToken,
                verificationTokenExpiry,
                isVerified: false
            },
    });

        // Send Verification Email

        const verificationLink = `${process.env.APP_URL || 'http://localhost:3000'}/api/auth/verify?token=${verificationToken}`;

        const emailHtml = getHtmlEmail(
            'Verify your email address',
            `Hi ${name},<br><br>Thanks for getting started with FinTrack! We need to verify your email address to complete your registration.`,
            'Verify Email Address',
            verificationLink
        );

        // A mail outage must not undo a successful sign-up: the user can resend later.
        // The queue retries delivery; a failure here never fails the request.
        await queueEmail(email, 'Verify your email address', emailHtml);


        res.status(201).json({
            message: 'User created. Please check your email to verify your account.',
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
            },
    });
    } catch (error) {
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
// BE-A4: a fixed hash so an unknown email costs the same bcrypt work as a known one.
const TIMING_GUARD_HASH = bcrypt.hashSync('fintrack-timing-guard-not-a-password', 12);

function loginLocked(email: string): boolean {
    const state = failedLogins.get(email);
    if (!state) return false;
    if (Date.now() - state.lastAt > LOGIN_LOCK_MS) {
        failedLogins.delete(email);
        return false;
    }
    return state.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(email: string): void {
    const state = failedLogins.get(email);
    if (!state || Date.now() - state.lastAt > LOGIN_LOCK_MS) {
        failedLogins.set(email, { count: 1, lastAt: Date.now() });
        return;
    }
    failedLogins.set(email, { count: state.count + 1, lastAt: Date.now() });
}

router.post('/login', authLimiter, async (req, res) => {
    try {
        const parsed = loginSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid details', code: 'VALIDATION_ERROR' });
        }
        const { email, password } = parsed.data;
        const accountKey = email.trim().toLowerCase();

        if (loginLocked(accountKey)) {
            return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'LOCKED' });
        }

        // Check user
        const user = await prisma.user.findUnique({
            where: { email },
    });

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
        failedLogins.delete(accountKey);

        return res.json(await issueSessionForUser(user, req, res));
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

function parseDeviceName(userAgent: string): string {
    const parser = new UAParser(userAgent);
    const result = parser.getResult();
    let deviceName = '';
    if (result.device.vendor && result.device.model) {
        deviceName = `${result.device.vendor} ${result.device.model}`;
    } else if (result.device.model) {
        deviceName = result.device.model;
    }
    if (result.os.name) {
        deviceName = deviceName ? `${deviceName} - ${result.os.name}` : result.os.name;
    }
    if (result.browser.name) {
        deviceName = deviceName ? `${deviceName} - ${result.browser.name}` : result.browser.name;
    }
    return deviceName || 'Unknown Device';
}

async function issueSessionForUser(
    user: { id: string; email: string; name: string },
    req: express.Request,
    res: express.Response,
) {
    const accessToken = jwt.sign(
        { id: user.id, email: user.email, type: 'access' },
        JWT_SECRET,
        { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXPIRY }
    );
    const refreshToken = jwt.sign(
        { id: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
        REFRESH_SECRET,
        { algorithm: 'HS256', expiresIn: REFRESH_TOKEN_EXPIRY }
    );
    const deviceName = parseDeviceName(req.headers['user-agent'] || '');
    const ip = req.ip || req.socket.remoteAddress || 'Unknown IP';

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
        },
    };
}

function googleCallbackUri(req: express.Request): string {
    if (process.env.GOOGLE_CALLBACK_URL) return process.env.GOOGLE_CALLBACK_URL;
    const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    return `${base.replace(/\/+$/, '')}/api/auth/google/callback`;
}

function isAllowedGoogleRedirect(target: string, extraOrigins: string[] = []): boolean {
    if (!target || target.length > 512) return false;
    if (target.startsWith('fintrack://') || target.startsWith('exp://') || target.startsWith('exps://')) {
        return true;
    }
    try {
        const parsed = new URL(target);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
        const allowed = [process.env.APP_URL, process.env.FRONTEND_URL, ...extraOrigins]
            .filter(Boolean)
            .map((raw) => new URL(raw!).origin);
        return allowed.includes(parsed.origin);
    } catch {
        return false;
    }
}

/** The origin this API was reached on, so a preview or LAN deployment can receive the callback. */
function requestOrigin(req: express.Request): string | null {
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const host = forwardedHost || req.get('host');
    if (!host) return null;
    try {
        return new URL(`${forwardedProto || req.protocol}://${host}`).origin;
    } catch {
        return null;
    }
}

async function findOrCreateGoogleUser(email: string, name?: string | null) {
    const normalizedEmail = email.trim().toLowerCase();
    const displayName = (name && name.trim()) || normalizedEmail.split('@')[0] || 'FinTrack User';
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
        if (!existing.isVerified) {
            return prisma.user.update({
                where: { id: existing.id },
                data: { isVerified: true, verificationToken: null, verificationTokenExpiry: null },
            });
        }
        return existing;
    }
    const placeholderPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
    return prisma.user.create({
        data: {
            email: normalizedEmail,
            name: displayName.slice(0, 120),
            password: placeholderPassword,
            isVerified: true,
        },
    });
}

router.get('/google/status', (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
    res.json({
        enabled: Boolean(clientId && clientSecret),
        idTokenEnabled: Boolean(clientId),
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
        : 'fintrack://auth/google';
    if (!isAllowedGoogleRedirect(redirect, [requestOrigin(req)].filter((origin): origin is string => Boolean(origin)))) {
        return res.status(400).json({ error: 'Invalid Google sign-in redirect URI' });
    }
    const state = jwt.sign(
        { type: 'google_state', redirect, nonce: crypto.randomBytes(12).toString('hex') },
        JWT_SECRET,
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
    let redirect = 'fintrack://auth/google';
    try {
        const decoded = jwt.verify(rawState, JWT_SECRET, { algorithms: ['HS256'] }) as {
            type?: string;
            redirect?: string;
        };
        if (decoded.type !== 'google_state' || !decoded.redirect || !isAllowedGoogleRedirect(decoded.redirect, [requestOrigin(req)].filter((origin): origin is string => Boolean(origin)))) {
            return res.status(400).send('Invalid OAuth state.');
        }
        redirect = decoded.redirect;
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
        });
        if (!profileResponse.ok) {
            return res.redirect(withQuery({ error: 'profile_fetch_failed' }));
        }
        const profile = (await profileResponse.json()) as {
            email?: string;
            email_verified?: boolean;
            name?: string;
        };
        if (!profile.email || !profile.email_verified) {
            return res.redirect(withQuery({ error: 'email_not_verified' }));
        }

        const user = await findOrCreateGoogleUser(profile.email, profile.name);
        const exchange = jwt.sign(
            { type: 'google_exchange', userId: user.id, email: user.email },
            JWT_SECRET,
            { algorithm: 'HS256', expiresIn: '60s' },
        );
        return res.redirect(withQuery({ exchange }));
    } catch (error) {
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
        let decoded: { type?: string; userId?: string };
        try {
            decoded = jwt.verify(exchange, JWT_SECRET, { algorithms: ['HS256'] }) as {
                type?: string;
                userId?: string;
            };
        } catch {
            return res.status(401).json({ error: 'Google sign-in token expired. Please try again.' });
        }
        if (decoded.type !== 'google_exchange' || !decoded.userId) {
            return res.status(401).json({ error: 'Invalid exchange token' });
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
        );
        if (!verifyRes.ok) {
            return res.status(401).json({ error: 'Invalid Google ID token' });
        }
        const info = (await verifyRes.json()) as {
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
        const user = await findOrCreateGoogleUser(info.email, info.name);
        return res.json(await issueSessionForUser(user, req, res));
    } catch (error) {
        console.error('Google token sign-in error:', error);
        return res.status(500).json(safeError(error));
    }
});

// Resend Verification Email
router.post('/resend-verification', authLimiter, async (req, res) => {
    try {
        const { email } = req.body;
        const user = await prisma.user.findUnique({ where: { email } });

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        if (user.isVerified) {
            return res.status(400).json({ error: 'Email is already verified' });
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');
        const verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        await prisma.user.update({
            where: { id: user.id },
            data: { verificationToken, verificationTokenExpiry }
    });

        const verificationLink = `${process.env.APP_URL || 'http://localhost:3000'}/api/auth/verify?token=${verificationToken}`;

        const emailHtml = getHtmlEmail(
            'Verify your email address',
            `Hi ${user.name},<br><br>You requested a new verification link. Click below to verify your email:<br><br>This link expires in 24 hours.`,
            'Verify Email Address',
            verificationLink
        );

        await queueEmail(email, 'Verify your email address', emailHtml);

        res.json({ message: 'Verification email sent' });
    } catch (error) {
        console.error('Resend verification error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Verify Email
router.get('/verify', async (req, res) => {
    try {
        const { token } = req.query;

        if (!token || typeof token !== 'string') {
            return res.status(400).send('Invalid token');
        }

        const user = await prisma.user.findFirst({
            where: { verificationToken: token },
    });

        if (!user) {
            return res.status(400).send('Invalid or expired verification link');
        }

        if (user.verificationTokenExpiry && user.verificationTokenExpiry < new Date()) {
            return res.status(400).send('Verification link has expired. Please request a new one.');
        }

        await prisma.user.update({
            where: { id: user.id },
            data: {
                isVerified: true,
                verificationToken: null,
                verificationTokenExpiry: null,
            },
    });

        // Return a simple success page
        res.send(`
            <html>
                <head>
                    <title>Email Verified</title>
                    <style>
                        body { font-family: sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; background-color: #f4f4f4; }
                        .container { text-align: center; background: white; padding: 40px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
                        h1 { color: #10b981; }
                        p { color: #4b5563; margin-bottom: 20px; }
                        a { background-color: #6366f1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <h1>Email Verified!</h1>
                        <p>Your email has been successfully verified. You can now log in to FinTrack.</p>
                        <a href="${process.env.FRONTEND_URL || '/'}">Go to Login</a>
                    </div>
                </body>
            </html>
        `);
    } catch (error) {
        console.error('Verification error:', error);
        res.status(500).send('Server error');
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
                createdAt: true,
            },
    });
        res.json(user);
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Update User
router.put('/me', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { name } = req.body;

        if (!name) {
            return res.status(400).json({ error: 'Name is required' });
        }

        const user = await prisma.user.update({
            where: { id: req.user?.id },
            data: { name },
            select: {
                id: true,
                name: true,
                email: true,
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
        const { currentRefreshToken } = req.query;
        const presentedRefreshToken =
            (typeof currentRefreshToken === 'string' && currentRefreshToken) ||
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

        const sessionsWithCurrent = sessions.map(s => ({
            id: s.id,
            device: s.device,
            ip: s.ip,
            lastActive: s.lastActive,
            createdAt: s.createdAt,
            isCurrent: currentHashedToken ? s.token === currentHashedToken : false
        }));

        res.json(sessionsWithCurrent);
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Revoke All Other Sessions
router.delete('/sessions/others', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const { password, currentRefreshToken } = req.body ?? {};
        const userId = req.user!.id;

        if (!password) {
            return res.status(400).json({ error: 'Password required' });
        }

        // Verify password
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) return res.status(404).json({ error: 'User not found' });

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) {
            return res.status(400).json({ error: 'Invalid password' });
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

// Delete Account
router.delete('/delete-account', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        // Manually delete transactions first to avoid FK constraint issues with Accounts
        await prisma.transaction.deleteMany({
            where: { userId },
    });

        // Delete user (Cascade will handle Sessions, Accounts, Snapshots)
        await prisma.user.delete({
            where: { id: userId },
    });

        res.json({ message: 'Account deleted successfully' });
    } catch (error) {
        console.error('Delete account error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Reset User Data
router.post('/reset-data', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.user!.id;

        // Use transaction to ensure all or nothing
        await prisma.$transaction(async (tx) => {
            // 1. Delete all transactions (cascades to splits)
            await tx.transaction.deleteMany({
                where: { userId },
    });

            // 2. Delete all accounts
            await tx.account.deleteMany({
                where: { userId },
    });

            // 3. Delete all categories (optional, but cleaner for full reset)
            await tx.category.deleteMany({
                where: { userId },
    });

            // 4. Delete snapshots
            await tx.netWorthSnapshot.deleteMany({
                where: { userId }
    });
    });

        res.json({ message: 'All data reset successfully' });
    } catch (error) {
        console.error('Reset error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Forgot Password
router.post('/forgot-password', authLimiter, async (req, res) => {
    try {
        const { email } = req.body;
        const user = await prisma.user.findUnique({ where: { email } });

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

        const resetLink = `${process.env.APP_URL || 'http://localhost:3000'}/reset-password?token=${resetToken}`;

        const emailHtml = getHtmlEmail(
            'Password Reset Request',
            `Hi ${user.name},<br><br>You requested to reset your password. Click the button below to set a new password:<br><br>This link will expire in 1 hour.`,
            'Reset Password',
            resetLink
        );

        await queueEmail(email, 'Password Reset Request', emailHtml);

        res.json({ message: 'If an account exists with this email, you will receive a reset link.' });
    } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Reset Password
router.post('/reset-password', authLimiter, async (req, res) => {
    try {
        const { token, password } = req.body;

        if (!token || !password) {
            return res.status(400).json({ error: 'Token and password are required' });
        }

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
                    resetToken: null,
                    resetTokenExpiry: null
                }
            }),
            prisma.session.deleteMany({ where: { userId: user.id } })
        ]);

        res.json({ message: 'Password reset successfully' });
    } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Refresh Token - Get new access token using refresh token
router.post('/refresh', async (req, res) => {
    try {
        const presentedToken = readRefreshToken(req);
        const fromCookie = Boolean((req as express.Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE]);

        if (!presentedToken) {
            return res.status(400).json({ error: 'Refresh token is required' });
        }

        // Verify refresh token
        let decoded;
        try {
            decoded = jwt.verify(presentedToken, REFRESH_SECRET, { algorithms: ['HS256'] }) as { id: string; email: string; type: string };
        } catch (err) {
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
            select: { id: true, email: true }
        });

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        // Generate new access token
        const accessToken = jwt.sign(
            { id: user.id, email: user.email, type: 'access' },
            JWT_SECRET,
            { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXPIRY }
        );

        if (!fromCookie) {
            // Bearer clients (the Expo app): keep the session as-is and return only the
            // access token, which is exactly what those clients expect today.
            await prisma.session.update({
                where: { id: session.id },
                data: { lastActive: new Date() }
            });
            return res.json({ accessToken, expiresIn: 900 });
        }

        // Browser path: rotate the refresh token and revoke the old session.
        const rotatedRefreshToken = jwt.sign(
            { id: user.id, email: user.email, type: 'refresh', jti: crypto.randomUUID() },
            REFRESH_SECRET,
            { algorithm: 'HS256', expiresIn: REFRESH_TOKEN_EXPIRY }
        );

        await prisma.$transaction([
            prisma.session.delete({ where: { id: session.id } }),
            prisma.session.create({
                data: {
                    userId: user.id,
                    token: hashToken(rotatedRefreshToken),
                    device: session.device,
                    ip: session.ip,
                },
            }),
        ]);

        res.cookie(REFRESH_COOKIE, rotatedRefreshToken, refreshCookieOptions());
        return res.json({ accessToken, expiresIn: 900 });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

export default router;
