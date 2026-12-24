import crypto from 'crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import fs from 'fs';
import os from 'os';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { authenticateToken, type AuthRequest } from '../middleware/auth';
import { adminIpAllowlist, adminLimiter, adminSensitiveLimiter, requireAdmin, requireStepUp } from '../middleware/admin';
import { recordAdminAudit, recordAdminAuditTx, listAdminAudit } from '../lib/admin-audit';
import { markReactivated, markRole, markSuspended } from '../lib/admin-access';
import { adminBinding, issueStepUpToken, STEP_UP_HEADER } from '../lib/admin-stepup';
import { revokeAllCredentials } from '../lib/token-version';
import { checkLoginGate, clearLoginFailures, recordLoginFailureDb } from '../lib/login-attempts';
import { normalizeEmail } from '../lib/auth-users';
import rateLimit from 'express-rate-limit';
import {
    APP_VERSIONS_KEY,
    MAINTENANCE_MODE_KEY,
    RETENTION_KEY,
    SIGNUP_MODE_KEY,
    SIGNUP_MODES,
    RETENTION_LIMITS,
    getAppVersions,
    getMaintenanceMode,
    getRetention,
    getSignupModeSetting,
    setSetting,
} from '../lib/admin-settings';
import { getSignupMode } from '../lib/auth-users';
import { deleteUserAccount } from '../lib/delete-user-account';
import {
    attachmentRoot,
    attachmentStorageProvider,
    getR2ConfigSummary,
    inspectLocalDiskAttachments,
    probeR2Storage,
} from '../lib/attachment-store';
import { flushMetrics, getTrafficSummary, pendingMetricCount, pruneMetrics } from '../lib/admin-metrics';
import { QUEUES, enqueue, isQueueStarted, queueDetails, queueHealth, type QueueName } from '../lib/queue';
import { sendMailDetailed } from '../lib/mailer';
import { renderAuthEmail } from '../lib/email';
import { extractClientIp } from '../lib/session-device';

const router = express.Router();

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;
const OTP_TTL_SECONDS = 10 * 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PURPOSE = 'admin_stepup';

const userSortFields = {
    createdAt: 'createdAt',
    email: 'email',
    lastActive: 'lastActive',
    status: 'status',
    role: 'role',
} as const;

const error = (res: express.Response, status: number, message: string, code: string) =>
    res.status(status).json({ error: message, code });

function parsePositiveInt(raw: unknown, fallback: number, max: number, min = 1): number {
    const value = Number(raw);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(value)));
}

const hashOtp = (userId: string, code: string): string =>
    crypto.createHash('sha256').update(`${process.env.JWT_SECRET ?? ''}:admin-stepup:${userId}:${code}`).digest('hex');

function admin(req: AuthRequest): { id: string; email: string } {
    if (!req.admin) throw new Error('requireAdmin must run before the handler');
    return req.admin;
}

router.use(authenticateToken, adminIpAllowlist, adminLimiter, requireAdmin);

/** Who am I, as an admin. The web shell calls this once to decide whether to show the panel. */
router.get('/me', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const user = await prisma.user.findUnique({
        where: { id: actor.id },
        select: { hasPassword: true, email: true, createdAt: true },
    });
    const session = await latestSession(actor.id);
    res.json({
        admin: { id: actor.id, email: actor.email },
        role: 'ADMIN',
        stepUp: {
            password: user?.hasPassword ?? false,
            emailOtp: true,
            windowMinutes: 10,
            lastStrongAuthAt: session?.lastStrongAuthAt ?? null,
        },
    });
});

async function latestSession(userId: string) {
    return prisma.session.findFirst({
        where: { userId, rotatedAt: null },
        orderBy: { lastActive: 'desc' },
        select: { id: true, lastStrongAuthAt: true, lastActive: true, device: true, ip: true },
    });
}

/**
 * Step-up: password (or email OTP for Google-only admins). Returns a token the
 * client must send as X-Admin-Step-Up on the sensitive action itself.
 */
/** Step-up issuance is strictly rate-limited per admin. */
const stepUpIssuanceLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    keyGenerator: (req) => (req as AuthRequest).user?.id ?? 'anonymous',
    validate: { keyGeneratorIpFallback: false },
    message: { error: 'Too many verification codes requested. Try again later.', code: 'RATE_LIMITED' },
});
const stepUpAttemptLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    keyGenerator: (req) => (req as AuthRequest).user?.id ?? 'anonymous',
    validate: { keyGeneratorIpFallback: false },
    message: { error: 'Too many step-up attempts. Try again later.', code: 'RATE_LIMITED' },
});

const stepUpSchema = z.object({
    password: z.string().min(1).max(200).optional(),
    otp: z.string().trim().min(4).max(10).optional(),
    challengeId: z.string().uuid().optional(),
    // The token is bound to exactly this action and target.
    action: z.string().trim().min(1).max(80),
    targetId: z.string().trim().max(120).optional(),
});

router.post('/step-up', stepUpAttemptLimiter, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const parsed = stepUpSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Invalid step-up details', 'VALIDATION_ERROR');

    const user = await prisma.user.findUnique({
        where: { id: actor.id },
        select: { id: true, email: true, password: true, hasPassword: true },
    });
    if (!user) return error(res, 401, 'Unknown account', 'UNAUTHORIZED');

    const clientIp = extractClientIp(req);
    const gate = await checkLoginGate(normalizeEmail(actor.email), clientIp);
    if (!gate.allowed) {
        return error(res, 429, 'Too many failed attempts. Try again in a few minutes.', 'LOCKED');
    }

    let verified = false;
    if (parsed.data.password) {
        if (!user.hasPassword || !user.password) {
            return error(res, 400, 'This account signs in with Google. Use the emailed code instead.', 'STEP_UP_USE_OTP');
        }
        verified = await bcrypt.compare(parsed.data.password, user.password);
    } else if (parsed.data.otp) {
        verified = await verifyOtp(user.id, parsed.data.otp, parsed.data.challengeId);
    }

    if (!verified) {
        // Step-up password guessing counts toward the shared login lockout.
        await recordLoginFailureDb(normalizeEmail(actor.email), clientIp);
        await recordAdminAudit({
            actor,
            action: 'admin.step_up',
            targetType: 'user',
            targetUserId: actor.id,
            targetEmail: actor.email,
            metadata: { outcome: 'failed' },
            req,
        });
        return error(res, 403, 'That password or code is not correct.', 'STEP_UP_FAILED');
    }

    const session = await latestSession(actor.id);
    if (session) {
        await prisma.session.update({ where: { id: session.id }, data: { lastStrongAuthAt: new Date() } }).catch(() => undefined);
    }
    await recordAdminAudit({
        actor,
        action: 'admin.step_up',
        targetType: 'user',
        targetUserId: actor.id,
        targetEmail: actor.email,
        metadata: { outcome: 'success', method: parsed.data.password ? 'password' : 'email_otp' },
        req,
    });
    await clearLoginFailures(normalizeEmail(actor.email), clientIp);
    const binding = adminBinding(parsed.data.action, parsed.data.targetId ?? '');
    const { token, expiresAt } = await issueStepUpToken(actor.id, binding);
    res.json({ stepUpToken: token, expiresAt, header: STEP_UP_HEADER, action: binding.action, targetId: binding.targetId });
});

/** Request a 6-digit step-up code by email (for admins without a password). */
router.post('/step-up/otp', stepUpIssuanceLimiter, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const code = String(crypto.randomInt(100000, 1000000));
    await prisma.otpChallenge.updateMany({
        where: { userId: actor.id, purpose: OTP_PURPOSE, consumedAt: null },
        data: { consumedAt: new Date() },
    });
    const challenge = await prisma.otpChallenge.create({
        data: {
            userId: actor.id,
            purpose: OTP_PURPOSE,
            codeHash: hashOtp(actor.id, code),
            expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
        },
        select: { id: true },
    });
    const html = renderAuthEmail({
        badge: 'Admin security',
        tone: 'amber',
        preheader: 'Use this code to verify your fynd.money admin action.',
        title: 'Verify this admin action',
        greeting: 'Hi admin,',
        paragraphs: ['We received a request for a verification code in the fynd.money admin panel. Enter the 6-digit code below to continue.'],
        otpCode: code,
        otpLabel: 'Admin verification code',
        expiryNotice: 'This verification code expires in 10 minutes and can only be used once.',
        securityNote: 'If this was not you, change your password and review the admin audit log immediately.',
    });
    const delivery = await sendMailDetailed(actor.email, 'Your fynd.money admin verification code', html);
    if (!delivery.ok) {
        logger.warn({ err: delivery.error }, 'admin step-up email failed to send');
        return error(res, 503, `Could not send verification email (${delivery.error || 'SMTP unavailable'}).`, 'EMAIL_SEND_FAILED');
    }
    res.json({ challengeId: challenge.id, expiresInSeconds: OTP_TTL_SECONDS, maskedEmail: maskEmail(actor.email) });
});

async function verifyOtp(userId: string, code: string, challengeId?: string): Promise<boolean> {
    const clean = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) return false;
    const record = await prisma.otpChallenge.findFirst({
        where: {
            userId,
            purpose: OTP_PURPOSE,
            consumedAt: null,
            expiresAt: { gt: new Date() },
            ...(challengeId ? { id: challengeId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, codeHash: true },
    });
    if (!record) return false;
    // Claim the attempt atomically BEFORE comparing: the conditional
    // increment is the cap, so parallel guesses cannot race past it.
    const claimed = await prisma.otpChallenge.updateMany({
        where: { id: record.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return false;
    const expected = Buffer.from(record.codeHash);
    const actual = Buffer.from(hashOtp(userId, clean));
    const matches = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!matches) return false;
    const consumed = await prisma.otpChallenge.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
    });
    return consumed.count === 1;
}

function maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!local || !domain) return '***';
    return `${local.slice(0, 2)}${'*'.repeat(Math.max(Math.min(local.length - 2, 4), 2))}@${domain}`;
}

/* ------------------------------------------------------------------ dashboard */

router.get('/dashboard/stats', async (req, res) => {
    const days = parsePositiveInt(req.query.days, 30, 90, 1);
    const now = new Date();
    const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const dayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
        totalUsers,
        verifiedUsers,
        suspendedUsers,
        activeUsers,
        emailUsers,
        googleUsers,
        aiConfiguredUsers,
        storage,
        dbSnapshot,
    ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { isVerified: true } }),
        prisma.user.count({ where: { status: 'SUSPENDED' } }),
        prisma.user.count({ where: { status: 'ACTIVE' } }),
        prisma.user.count({ where: { hasPassword: true } }),
        prisma.user.count({ where: { hasPassword: false } }),
        prisma.user.count({ where: { aiConfigEncrypted: { not: null } } }),
        prisma.attachment.aggregate({ _sum: { sizeBytes: true }, _count: { _all: true } }),
        getDatabaseSummarySnapshot(),
    ]);

    const [
        dau,
        wau,
        mau,
        signupsRaw,
        devices,
        recentAudit,
        transactionsTotal,
        transactions24h,
        draftsCount,
        accountsTotal,
        splitGroupsTotal,
        automationsTotal,
        automationRuns24h,
        automationFailures24h,
        activeSessions,
        activePersonalTokens,
        activeWebhooks,
    ] = await Promise.all([
        activeUsersInWindow(dayStart),
        activeUsersInWindow(weekStart),
        activeUsersInWindow(monthStart),
        prisma.$queryRaw<Array<{ day: Date; count: number }>>`
            SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::int AS count
            FROM "User"
            WHERE "createdAt" >= ${since}
            GROUP BY 1
            ORDER BY 1 ASC`,
        prisma.pushToken.groupBy({ by: ['platform'], _count: { _all: true } }),
        prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, action: true, actorEmail: true, createdAt: true } }),
        prisma.transaction.count({ where: { deletedAt: null } }),
        prisma.transaction.count({ where: { deletedAt: null, createdAt: { gte: dayStart } } }),
        prisma.transaction.count({ where: { deletedAt: null, status: 'DRAFT' } }),
        prisma.account.count(),
        prisma.splitGroup.count(),
        prisma.automation.count({ where: { archivedAt: null } }),
        prisma.automationRun.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.automationRun.count({ where: { createdAt: { gte: dayStart }, status: 'FAILED' } }),
        prisma.session.count({ where: { rotatedAt: null, lastActive: { gte: dayStart } } }),
        prisma.personalAccessToken.count({ where: { revokedAt: null } }),
        prisma.webhookEndpoint.count({ where: { enabled: true } }),
    ]);

    const [traffic, queue, signupsToday, toolCallsToday, toolFailuresToday] = await Promise.all([
        getTrafficSummary(dayStart, now, 1),
        queueHealth(),
        prisma.user.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.mcpAuditLog.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.mcpAuditLog.count({ where: { createdAt: { gte: dayStart }, status: { not: 'OK' } } }),
    ]);

    const r2Summary = getR2ConfigSummary();

    res.json({
        range: { days, from: since.toISOString(), to: now.toISOString() },
        today: {
            from: dayStart.toISOString(),
            to: now.toISOString(),
            signups: signupsToday,
            requests: traffic.totals.requests,
            errors: traffic.totals.errors,
            errorRate: traffic.totals.errorRate,
            p95: traffic.totals.p95,
            pendingMetrics: pendingMetricCount(),
            queue,
            aiToolCalls: toolCallsToday,
            aiToolFailures: toolFailuresToday,
        },
        users: {
            total: totalUsers,
            verified: verifiedUsers,
            active: activeUsers,
            suspended: suspendedUsers,
            dau,
            wau,
            mau,
        },
        engagement: {
            transactionsTotal,
            transactions24h,
            draftsCount,
            accountsTotal,
            splitGroupsTotal,
            automationsTotal,
            automationRuns24h,
            automationFailures24h,
            aiConfiguredUsers,
            activeSessions,
            activePersonalTokens,
            activeWebhooks,
        },
        database: dbSnapshot,
        signups: {
            series: fillDailySeries(since, now, signupsRaw.map((row) => ({ day: new Date(row.day), count: Number(row.count) }))),
            registeredByMethod: { email: emailUsers, google: googleUsers },
        },
        platforms: devices.map((row) => ({ platform: row.platform, devices: row._count._all })),
        storage: {
            provider: attachmentStorageProvider(),
            r2Configured: r2Summary.configured,
            totalBytes: storage._sum.sizeBytes ?? 0,
            attachmentCount: storage._count._all,
        },
        recentActivity: recentAudit.map((row) => ({
            id: row.id,
            action: row.action,
            actorEmail: row.actorEmail,
            createdAt: row.createdAt.toISOString(),
        })),
    });
});

async function activeUsersInWindow(since: Date): Promise<number> {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(DISTINCT "userId")::int AS count
        FROM "Session"
        WHERE "lastActive" >= ${since}`;
    return rows[0]?.count ?? 0;
}

async function getDatabaseSummarySnapshot(): Promise<{
    sizeBytes: number | null;
    tableCount: number;
    activeConnections: number;
    idleConnections: number;
    waitingConnections: number;
    maxConnections: number | null;
    cacheHitRatio: number | null;
}> {
    try {
        const [sizeRows, statRows, connRows, maxRows, tableRows] = await Promise.all([
            prisma.$queryRaw<Array<{ sizeBytes: bigint | number }>>`
                SELECT pg_database_size(current_database())::bigint AS "sizeBytes"`,
            prisma.$queryRaw<Array<{ blksHit: bigint | number; blksRead: bigint | number }>>`
                SELECT blks_hit::bigint AS "blksHit", blks_read::bigint AS "blksRead"
                FROM pg_stat_database
                WHERE datname = current_database()`,
            prisma.$queryRaw<Array<{ state: string | null; waitEventType: string | null; count: number }>>`
                SELECT state, wait_event_type AS "waitEventType", COUNT(*)::int AS count
                FROM pg_stat_activity
                WHERE datname = current_database()
                GROUP BY state, wait_event_type`,
            prisma.$queryRaw<Array<{ setting: string }>>`
                SELECT setting FROM pg_settings WHERE name = 'max_connections'`,
            prisma.$queryRaw<Array<{ count: number }>>`
                SELECT COUNT(*)::int AS count
                FROM pg_stat_user_tables
                WHERE schemaname IN ('public', 'pgboss')`,
        ]);

        const sizeBytes = Number(sizeRows[0]?.sizeBytes ?? 0);
        const hits = Number(statRows[0]?.blksHit ?? 0);
        const reads = Number(statRows[0]?.blksRead ?? 0);
        const cacheHitRatio = hits + reads > 0 ? Number(((hits / (hits + reads)) * 100).toFixed(2)) : null;

        let activeConnections = 0;
        let idleConnections = 0;
        let waitingConnections = 0;
        for (const row of connRows) {
            if (row.state === 'active') activeConnections += row.count;
            else if (row.state === 'idle') idleConnections += row.count;
            if (row.waitEventType === 'Lock') waitingConnections += row.count;
        }
        const maxConnections = maxRows[0]?.setting ? Number.parseInt(maxRows[0].setting, 10) : null;

        return {
            sizeBytes,
            tableCount: tableRows[0]?.count ?? 0,
            activeConnections,
            idleConnections,
            waitingConnections,
            maxConnections: Number.isFinite(maxConnections) ? maxConnections : null,
            cacheHitRatio,
        };
    } catch (err) {
        logger.warn({ err }, 'database summary snapshot query failed');
        return {
            sizeBytes: null,
            tableCount: 0,
            activeConnections: 0,
            idleConnections: 0,
            waitingConnections: 0,
            maxConnections: null,
            cacheHitRatio: null,
        };
    }
}

function fillDailySeries(from: Date, to: Date, rows: Array<{ day: Date; count: number }>) {
    const buckets = new Map<string, number>();
    const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
    const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
    while (cursor <= end) {
        buckets.set(cursor.toISOString().slice(0, 10), 0);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    for (const row of rows) {
        const key = row.day.toISOString().slice(0, 10);
        if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + row.count);
    }
    return [...buckets.entries()].map(([date, count]) => ({ date, count }));
}

/* ---------------------------------------------------------------------- users */

router.get('/users', async (req, res) => {
    const page = parsePositiveInt(req.query.page, 1, 100000);
    const pageSize = parsePositiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const role = req.query.role === 'ADMIN' || req.query.role === 'USER' ? req.query.role : undefined;
    const status = req.query.status === 'ACTIVE' || req.query.status === 'SUSPENDED' ? req.query.status : undefined;
    const verified = req.query.verified === 'true' ? true : req.query.verified === 'false' ? false : undefined;
    const authMethod = req.query.authMethod === 'email' || req.query.authMethod === 'google' ? req.query.authMethod : undefined;
    const automationPaused = req.query.automationPaused === 'true' ? true : req.query.automationPaused === 'false' ? false : undefined;
    const sortKey = typeof req.query.sort === 'string' && req.query.sort in userSortFields ? (req.query.sort as keyof typeof userSortFields) : 'createdAt';
    const order = req.query.order === 'asc' ? 'asc' : 'desc';

    const where: Prisma.UserWhereInput = {
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
        ...(typeof verified === 'boolean' ? { isVerified: verified } : {}),
        ...(authMethod === 'email' ? { hasPassword: true } : authMethod === 'google' ? { hasPassword: false } : {}),
        ...(typeof automationPaused === 'boolean' ? { automationPaused } : {}),
        ...(search
            ? {
                  OR: [
                      { email: { contains: search, mode: 'insensitive' as const } },
                      { name: { contains: search, mode: 'insensitive' as const } },
                  ],
              }
            : {}),
    };

    const [total, rows] = await prisma.$transaction([
        prisma.user.count({ where }),
        prisma.user.findMany({
            where,
            orderBy: sortKey === 'lastActive' ? { createdAt: order } : { [userSortFields[sortKey]]: order },
            skip: (page - 1) * pageSize,
            take: pageSize,
            select: {
                id: true,
                email: true,
                name: true,
                role: true,
                status: true,
                isVerified: true,
                hasPassword: true,
                automationPaused: true,
                createdAt: true,
                suspendedAt: true,
                suspendedReason: true,
                signupSource: true,
                feedbackPromptState: true,
                feedbackRating: true,
            },
        }),
    ]);

    const lastActive = await prisma.session.groupBy({
        by: ['userId'],
        where: { userId: { in: rows.map((row) => row.id) } },
        _max: { lastActive: true },
    });
    const lastActiveByUser = new Map(lastActive.map((row) => [row.userId, row._max.lastActive]));

    res.json({
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        users: rows.map((row) => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
            suspendedAt: row.suspendedAt ? row.suspendedAt.toISOString() : null,
            lastActiveAt: lastActiveByUser.get(row.id)?.toISOString() ?? null,
        })),
    });
});

router.get('/users/:id', async (req, res) => {
    const id = String(req.params.id);
    const user = await prisma.user.findUnique({
        where: { id },
        select: {
            id: true,
            email: true,
            name: true,
            role: true,
            status: true,
            isVerified: true,
            hasPassword: true,
            automationPaused: true,
            createdAt: true,
            suspendedAt: true,
            suspendedReason: true,
            timezone: true,
            signupSource: true,
            feedbackPromptState: true,
            feedbackRating: true,
            feedbackText: true,
            feedbackAt: true,
        },
    });
    if (!user) return error(res, 404, 'User not found', 'NOT_FOUND');

    const [
        accounts,
        transactions,
        attachments,
        sessions,
        tokens,
        aiUsage,
        automations,
        recurringRules,
        splitGroups,
        unreadNotifications,
    ] = await Promise.all([
        prisma.account.count({ where: { userId: id } }),
        prisma.transaction.count({ where: { userId: id } }),
        prisma.attachment.aggregate({ where: { userId: id }, _sum: { sizeBytes: true }, _count: { _all: true } }),
        prisma.session.findMany({
            where: { userId: id, rotatedAt: null },
            orderBy: { lastActive: 'desc' },
            take: 5,
            select: { id: true, device: true, ip: true, lastActive: true, createdAt: true },
        }),
        prisma.personalAccessToken.count({ where: { userId: id } }),
        prisma.mcpAuditLog.count({ where: { userId: id } }),
        prisma.automation.count({ where: { userId: id, archivedAt: null } }),
        prisma.recurringRule.count({ where: { userId: id, deletedAt: null } }),
        prisma.splitMember.count({ where: { userId: id } }),
        prisma.notification.count({ where: { userId: id, readAt: null } }),
    ]);

    res.json({
        user: {
            ...user,
            createdAt: user.createdAt.toISOString(),
            suspendedAt: user.suspendedAt ? user.suspendedAt.toISOString() : null,
            feedbackAt: user.feedbackAt ? user.feedbackAt.toISOString() : null,
        },
        counts: {
            accounts,
            transactions,
            attachments: attachments._count._all,
            attachmentBytes: attachments._sum.sizeBytes ?? 0,
            sessions: sessions.length,
            personalAccessTokens: tokens,
            aiToolCalls: aiUsage,
            automations,
            recurringRules,
            splitGroups,
            unreadNotifications,
        },
        sessions: sessions.map((row) => ({
            ...row,
            lastActive: row.lastActive.toISOString(),
            createdAt: row.createdAt.toISOString(),
        })),
    });
});

/** How many admins exist, so the last one can never be suspended, demoted or deleted. */
async function adminCount(excludeUserId?: string): Promise<number> {
    return prisma.user.count({ where: { role: 'ADMIN', ...(excludeUserId ? { id: { not: excludeUserId } } : {}) } });
}

/**
 * Serialises last-admin decisions: the count check and the mutation run
 * under one advisory lock inside one transaction, so two admins concurrently
 * demoting/suspending each other cannot both pass and leave zero admins.
 * The audit row is written in the same transaction.
 */
async function withAdminSetLock<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('fynd-admin-set'))`;
        return fn(tx);
    });
}

async function adminCountTx(tx: Prisma.TransactionClient, excludeUserId?: string): Promise<number> {
    return tx.user.count({ where: { role: 'ADMIN', ...(excludeUserId ? { id: { not: excludeUserId } } : {}) } });
}

const reasonSchema = z.object({ reason: z.string().trim().max(280).optional() });

router.post('/users/:id/suspend', adminSensitiveLimiter, requireStepUp('user.suspend'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const parsed = reasonSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Invalid reason', 'VALIDATION_ERROR');
    if (targetId === actor.id) return error(res, 400, 'You cannot suspend your own account.', 'SELF_ACTION');

    const outcome = await withAdminSetLock(async (tx) => {
        const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true, status: true } });
        if (!target) return { kind: 'not_found' as const };
        if (target.status === 'SUSPENDED') return { kind: 'already' as const, target };
        if (target.role === 'ADMIN' && (await adminCountTx(tx, target.id)) === 0) {
            return { kind: 'last_admin' as const, target };
        }
        await tx.user.update({
            where: { id: target.id },
            data: { status: 'SUSPENDED', suspendedAt: new Date(), suspendedReason: parsed.data.reason ?? null },
        });
        await recordAdminAuditTx(tx, {
            actor,
            action: 'user.suspend',
            targetType: 'user',
            targetId: target.id,
            targetUserId: target.id,
            targetEmail: target.email,
            metadata: { reason: parsed.data.reason ?? '' },
            req,
        });
        return { kind: 'done' as const, target };
    });
    if (outcome.kind === 'not_found') return error(res, 404, 'User not found', 'NOT_FOUND');
    if (outcome.kind === 'last_admin') return error(res, 409, 'You cannot suspend the only admin.', 'LAST_ADMIN');
    if (outcome.kind === 'done') {
        markSuspended(outcome.target.id);
        // Every credential dies with the suspension: sessions, PATs, OAuth
        // refresh tokens and access-token version.
        await revokeAllCredentials(outcome.target.id);
    }
    res.json({ ok: true, status: 'SUSPENDED' });
});

router.post('/users/:id/reactivate', adminSensitiveLimiter, requireStepUp('user.reactivate'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const target = await prisma.$transaction(async (tx) => {
        const found = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, status: true } });
        if (!found) return null;
        await tx.user.update({ where: { id: found.id }, data: { status: 'ACTIVE', suspendedAt: null, suspendedReason: null } });
        await recordAdminAuditTx(tx, {
            actor,
            action: 'user.reactivate',
            targetType: 'user',
            targetId: found.id,
            targetUserId: found.id,
            targetEmail: found.email,
            req,
        });
        return found;
    });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    markReactivated(target.id);
    res.json({ ok: true, status: 'ACTIVE' });
});

const roleSchema = z.object({ role: z.enum(['USER', 'ADMIN']) });

router.post('/users/:id/role', adminSensitiveLimiter, requireStepUp('user.role_change'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const parsed = roleSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Role must be USER or ADMIN', 'VALIDATION_ERROR');

    const outcome = await withAdminSetLock(async (tx) => {
        const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true } });
        if (!target) return { kind: 'not_found' as const };
        if (target.role === parsed.data.role) return { kind: 'already' as const, target };
        if (target.role === 'ADMIN' && parsed.data.role !== 'ADMIN' && (await adminCountTx(tx, target.id)) === 0) {
            return { kind: 'last_admin' as const, target };
        }
        await tx.user.update({ where: { id: target.id }, data: { role: parsed.data.role } });
        await recordAdminAuditTx(tx, {
            actor,
            action: 'user.role_change',
            targetType: 'user',
            targetId: target.id,
            targetUserId: target.id,
            targetEmail: target.email,
            metadata: { from: target.role, to: parsed.data.role },
            req,
        });
        return { kind: 'done' as const, target };
    });
    if (outcome.kind === 'not_found') return error(res, 404, 'User not found', 'NOT_FOUND');
    if (outcome.kind === 'last_admin') return error(res, 409, 'You cannot demote the only admin.', 'LAST_ADMIN');
    if (outcome.kind === 'done') markRole(outcome.target.id, parsed.data.role);
    res.json({ ok: true, role: parsed.data.role });
});

router.post('/users/:id/revoke-sessions', adminSensitiveLimiter, requireStepUp('user.sessions_revoked'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');

    const before = await prisma.session.count({ where: { userId: target.id } });
    // Sessions, PATs, OAuth refresh tokens and the access-token version.
    await revokeAllCredentials(target.id);
    await recordAdminAudit({
        actor,
        action: 'user.sessions_revoked',
        targetType: 'user',
        targetId: target.id,
        targetUserId: target.id,
        targetEmail: target.email,
        metadata: { revoked: before },
        req,
    });
    res.json({ ok: true, revoked: before });
});

router.post('/users/:id/verify', adminSensitiveLimiter, requireStepUp('user.verify'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const target = await prisma.$transaction(async (tx) => {
        const found = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, isVerified: true } });
        if (!found) return null;
        if (!found.isVerified) {
            await tx.user.update({
                where: { id: found.id },
                data: { isVerified: true, verificationToken: null, verificationTokenExpiry: null },
            });
            await recordAdminAuditTx(tx, {
                actor,
                action: 'user.verify',
                targetType: 'user',
                targetId: found.id,
                targetUserId: found.id,
                targetEmail: found.email,
                req,
            });
        }
        return found;
    });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    res.json({ ok: true, isVerified: true });
});

const automationsToggleSchema = z.object({ paused: z.boolean() });

router.post('/users/:id/automations', adminSensitiveLimiter, requireStepUp('user.automations_toggle'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const parsed = automationsToggleSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'paused boolean is required', 'VALIDATION_ERROR');

    const target = await prisma.$transaction(async (tx) => {
        const found = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, automationPaused: true } });
        if (!found) return null;
        await tx.user.update({
            where: { id: found.id },
            data: { automationPaused: parsed.data.paused },
        });
        await recordAdminAuditTx(tx, {
            actor,
            action: 'user.automations_toggle',
            targetType: 'user',
            targetId: found.id,
            targetUserId: found.id,
            targetEmail: found.email,
            metadata: { paused: parsed.data.paused },
            req,
        });
        return found;
    });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    res.json({ ok: true, automationPaused: parsed.data.paused });
});

router.delete('/users/:id', adminSensitiveLimiter, requireStepUp('user.deleted'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    if (targetId === actor.id) return error(res, 400, 'You cannot delete your own account here.', 'SELF_ACTION');

    const outcome = await withAdminSetLock(async (tx) => {
        const target = await tx.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true } });
        if (!target) return { kind: 'not_found' as const };
        if (target.role === 'ADMIN') return { kind: 'is_admin' as const };
        return { kind: 'ok' as const, target };
    });
    if (outcome.kind === 'not_found') return error(res, 404, 'User not found', 'NOT_FOUND');
    if (outcome.kind === 'is_admin') return error(res, 409, 'Admins cannot be deleted from the panel. Demote first.', 'TARGET_IS_ADMIN');
    const target = outcome.target;

    const summary = await deleteUserAccount(target.id);
    await recordAdminAudit({
        actor,
        action: 'user.deleted',
        targetType: 'user',
        targetId: target.id,
        targetEmail: target.email,
        metadata: { ...summary },
        req,
    });
    res.json({ ok: true, deleted: target.id });
});

/* ------------------------------------------------------------------ audit log */

router.get('/audit-log', async (req, res) => {
    const page = parsePositiveInt(req.query.page, 1, 100000);
    const pageSize = parsePositiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const action = typeof req.query.action === 'string' ? req.query.action.slice(0, 64) : undefined;
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : undefined;
    const targetUserId = typeof req.query.targetUserId === 'string' ? req.query.targetUserId : undefined;

    const { total, rows } = await listAdminAudit({ page, pageSize, action, actorId, targetUserId });
    res.json({
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        entries: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    });
});

/* ------------------------------------------------------------------- settings */

const settingsSchema = z.object({
    signupMode: z.enum(['open', 'first-user', 'closed']).optional(),
    maintenanceMode: z.boolean().optional(),
    appVersions: z
        .object({
            web: versionPlatformSchema(),
            android: versionPlatformSchema(),
            ios: versionPlatformSchema(),
        })
        .partial()
        .optional(),
    retention: z
        .object({
            metricsDays: z.number().int().min(RETENTION_LIMITS.metricsDays.min).max(RETENTION_LIMITS.metricsDays.max).optional(),
            auditDays: z.number().int().min(RETENTION_LIMITS.auditDays.min).max(RETENTION_LIMITS.auditDays.max).optional(),
        })
        .optional(),
});

function versionPlatformSchema() {
    return z
        .object({
            min: z.string().regex(/^\d+\.\d+\.\d+$/, 'Use a semantic version such as 1.4.0'),
            latest: z.string().regex(/^\d+\.\d+\.\d+$/, 'Use a semantic version such as 1.4.0'),
            notes: z.string().max(500).optional(),
        })
        .partial()
        .strict();
}

const SENSITIVE_SETTING_KEYS = new Set(['signupMode', 'maintenanceMode']);

router.get('/settings', async (_req, res) => {
    const [signupOverride, maintenanceMode, appVersions, retention] = await Promise.all([
        getSignupModeSetting(),
        getMaintenanceMode(),
        getAppVersions(),
        getRetention(),
    ]);
    res.json({
        signupMode: signupOverride ?? getSignupMode(),
        signupModeSource: signupOverride ? 'panel' : 'env',
        envSignupMode: getSignupMode(),
        allowedSignupModes: SIGNUP_MODES,
        maintenanceMode,
        appVersions,
        retention,
        retentionLimits: RETENTION_LIMITS,
        adminAllowedIps: (process.env.ADMIN_ALLOWED_IPS ?? '').split(',').map((entry) => entry.trim()).filter(Boolean),
    });
});

router.patch('/settings', adminSensitiveLimiter, async (req: AuthRequest, res, next) => {
    const parsed = settingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, parsed.error.issues[0]?.message ?? 'Invalid settings', 'VALIDATION_ERROR');
    const body = parsed.data;
    const sensitiveKeys = Object.keys(body).filter((key) => SENSITIVE_SETTING_KEYS.has(key));
    // Shrinking retention shrinks the audit trail itself: step-up, single-use.
    let retentionDecrease = false;
    if (body.retention) {
        const current = await getRetention();
        retentionDecrease =
            (body.retention.auditDays !== undefined && body.retention.auditDays < current.auditDays) ||
            (body.retention.metricsDays !== undefined && body.retention.metricsDays < current.metricsDays);
    }
    if (retentionDecrease && sensitiveKeys.length > 0) {
        return error(res, 400, 'Update retention limits separately from other sensitive settings.', 'VALIDATION_ERROR');
    }
    if (retentionDecrease) {
        return requireStepUp('settings.retention_decrease', () => 'retention')(req, res, next);
    }
    if (sensitiveKeys.length > 0) {
        return requireStepUp('settings.update', () => sensitiveKeys.sort().join(','))(req, res, next);
    }
    next();
}, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const parsed = settingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, parsed.error.issues[0]?.message ?? 'Invalid settings', 'VALIDATION_ERROR');
    const body = parsed.data;
    const changed: string[] = [];
    const auditMetadata: Record<string, unknown> = {};

    if (body.signupMode) {
        await setSetting(SIGNUP_MODE_KEY, body.signupMode, actor.id);
        changed.push('signupMode');
    }
    if (typeof body.maintenanceMode === 'boolean') {
        await setSetting(MAINTENANCE_MODE_KEY, body.maintenanceMode, actor.id);
        changed.push('maintenanceMode');
    }
    if (body.appVersions) {
        const current = await getAppVersions();
        const next = {
            web: { ...current.web, ...(body.appVersions.web ?? {}) },
            android: { ...current.android, ...(body.appVersions.android ?? {}) },
            ios: { ...current.ios, ...(body.appVersions.ios ?? {}) },
        };
        await setSetting(APP_VERSIONS_KEY, next, actor.id);
        changed.push('appVersions');
    }
    if (body.retention) {
        const current = await getRetention();
        const nextRetention = { ...current, ...body.retention };
        await setSetting(RETENTION_KEY, nextRetention, actor.id);
        changed.push('retention');
        auditMetadata.retentionFrom = current;
        auditMetadata.retentionTo = nextRetention;
        auditMetadata.severity =
            nextRetention.auditDays < current.auditDays || nextRetention.metricsDays < current.metricsDays
                ? 'high'
                : 'normal';
    }

    await recordAdminAudit({
        actor,
        action: 'settings.update',
        targetType: 'settings',
        targetId: changed.join(','),
        metadata: { changed, ...auditMetadata },
        req,
    });
    res.json({ ok: true, changed });
});

const retentionRunSchema = z.object({
    scopes: z.array(z.enum(['metrics', 'audit', 'sessions', 'otp', 'oauth'])).min(1).max(5).optional(),
});

/** Run retention & DB hygiene now instead of waiting for the nightly sweep. */
router.post('/retention/run', adminSensitiveLimiter, requireStepUp('retention.run', () => 'retention'), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const parsed = retentionRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Invalid retention scopes', 'VALIDATION_ERROR');

    const scopes = new Set(parsed.data.scopes ?? ['metrics', 'otp', 'sessions', 'oauth']);
    const retention = await getRetention();
    const now = new Date();

    const metricsRemoved = scopes.has('metrics') ? await pruneMetrics(retention.metricsDays, now) : 0;
    let auditRemoved = 0;
    let sessionsRemoved = 0;
    let otpRemoved = 0;
    let oauthRemoved = 0;

    if (scopes.has('audit')) {
        const auditCutoff = new Date(now.getTime() - retention.auditDays * 24 * 60 * 60 * 1000);
        auditRemoved = (await prisma.adminAuditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } } })).count;
    }
    if (scopes.has('sessions')) {
        const staleCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        sessionsRemoved = (await prisma.session.deleteMany({ where: { lastActive: { lt: staleCutoff } } })).count;
    }
    if (scopes.has('otp')) {
        const consumedCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        otpRemoved = (
            await prisma.otpChallenge.deleteMany({
                where: { OR: [{ expiresAt: { lt: now } }, { consumedAt: { not: null, lt: consumedCutoff } }] },
            })
        ).count;
    }
    if (scopes.has('oauth')) {
        const [codes, refreshes] = await Promise.all([
            prisma.mcpOAuthCode.deleteMany({ where: { expiresAt: { lt: now } } }),
            prisma.mcpOAuthRefreshToken.deleteMany({ where: { expiresAt: { lt: now } } }),
        ]);
        oauthRemoved = codes.count + refreshes.count;
    }

    await recordAdminAudit({
        actor,
        action: 'settings.update',
        targetType: 'system',
        targetId: 'retention',
        metadata: {
            ranRetention: true,
            scopes: [...scopes],
            metricsRemoved,
            auditRemoved,
            sessionsRemoved,
            otpRemoved,
            oauthRemoved,
            metricsDays: retention.metricsDays,
        },
        req,
    });
    res.json({ ok: true, metricsRemoved, auditRemoved, sessionsRemoved, otpRemoved, oauthRemoved });
});

/* ------------------------------------------------------- traffic, queues, db and storage */

router.get('/metrics/traffic', async (req, res) => {
    const hours = parsePositiveInt(req.query.hours, 24, 168, 1);
    const to = new Date();
    const from = new Date(to.getTime() - hours * 60 * 60 * 1000);
    const summary = await getTrafficSummary(from, to);
    res.json({ ...summary, pendingInMemory: pendingMetricCount() });
});

router.post('/metrics/flush', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const flushed = await flushMetrics();
    await recordAdminAudit({
        actor,
        action: 'metrics.flush',
        targetType: 'system',
        targetId: 'metrics',
        metadata: { flushed },
        req,
    });
    res.json({ ok: true, flushed });
});

router.post('/queues/:name/trigger', adminSensitiveLimiter, requireStepUp('queue.trigger', (req) => String(req.params.name ?? '')), async (req: AuthRequest, res) => {
    const actor = admin(req);
    const name = String(req.params.name);
    const validQueues = new Set<string>(Object.values(QUEUES));
    if (!validQueues.has(name)) {
        return error(res, 400, 'Unknown queue name', 'VALIDATION_ERROR');
    }
    if (!isQueueStarted()) {
        return error(res, 409, 'Job queue worker is not running in this process.', 'QUEUE_NOT_RUNNING');
    }
    const jobId = await enqueue(name as QueueName, { triggeredByAdmin: actor.id });
    if (!jobId) {
        return error(res, 500, 'Failed to enqueue job', 'QUEUE_ERROR');
    }
    await recordAdminAudit({
        actor,
        action: 'queue.trigger',
        targetType: 'system',
        targetId: name,
        metadata: { queue: name, jobId },
        req,
    });
    res.json({ ok: true, queue: name, jobId });
});

router.get('/database', async (_req, res) => {
    const now = new Date();
    const dayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const staleSessionCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
        summary,
        engineInfo,
        tablesRaw,
        transactions,
        draftTransactions,
        transactions24h,
        transactions7d,
        accounts,
        categories,
        budgets,
        goals,
        splitGroups,
        splitExpenses,
        automations,
        activeAutomations,
        automationRuns24h,
        automationFailures24h,
        recurringRules,
        activeRecurringRules,
        sessions,
        staleSessions,
        otpChallenges,
        expiredOtpChallenges,
        personalAccessTokens,
        mcpOAuthClients,
        mcpOAuthCodes,
        expiredMcpCodes,
        notifications,
        unreadNotifications,
        webhookEndpoints,
        aiConfiguredUsers,
        topMcpToolsRaw,
    ] = await Promise.all([
        getDatabaseSummarySnapshot(),
        prisma.$queryRaw<Array<{ dbName: string; version: string; commits: bigint | number; rollbacks: bigint | number; deadlocks: bigint | number }>>`
            SELECT
                current_database() AS "dbName",
                version() AS "version",
                COALESCE(d.xact_commit, 0)::bigint AS "commits",
                COALESCE(d.xact_rollback, 0)::bigint AS "rollbacks",
                COALESCE(d.deadlocks, 0)::bigint AS "deadlocks"
            FROM pg_stat_database d
            WHERE d.datname = current_database()
        `.catch(() => []),
        prisma.$queryRaw<
            Array<{
                schema: string;
                table: string;
                liveRows: bigint | number;
                deadRows: bigint | number;
                tableBytes: bigint | number;
                indexBytes: bigint | number;
                totalBytes: bigint | number;
                lastVacuum: Date | null;
                lastAutovacuum: Date | null;
                lastAnalyze: Date | null;
            }>
        >`
            SELECT
                schemaname AS "schema",
                relname AS "table",
                n_live_tup::bigint AS "liveRows",
                n_dead_tup::bigint AS "deadRows",
                pg_relation_size(relid)::bigint AS "tableBytes",
                pg_indexes_size(relid)::bigint AS "indexBytes",
                pg_total_relation_size(relid)::bigint AS "totalBytes",
                last_vacuum AS "lastVacuum",
                last_autovacuum AS "lastAutovacuum",
                last_analyze AS "lastAnalyze"
            FROM pg_stat_user_tables
            WHERE schemaname IN ('public', 'pgboss')
            ORDER BY pg_total_relation_size(relid) DESC
            LIMIT 35
        `.catch(() => []),
        prisma.transaction.count({ where: { deletedAt: null } }),
        prisma.transaction.count({ where: { deletedAt: null, status: 'DRAFT' } }),
        prisma.transaction.count({ where: { deletedAt: null, createdAt: { gte: dayStart } } }),
        prisma.transaction.count({ where: { deletedAt: null, createdAt: { gte: weekStart } } }),
        prisma.account.count(),
        prisma.category.count(),
        prisma.budget.count(),
        prisma.goal.count(),
        prisma.splitGroup.count(),
        prisma.splitExpense.count(),
        prisma.automation.count({ where: { archivedAt: null } }),
        prisma.automation.count({ where: { archivedAt: null, isActive: true } }),
        prisma.automationRun.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.automationRun.count({ where: { createdAt: { gte: dayStart }, status: 'FAILED' } }),
        prisma.recurringRule.count({ where: { deletedAt: null } }),
        prisma.recurringRule.count({ where: { deletedAt: null, isActive: true } }),
        prisma.session.count({ where: { rotatedAt: null } }),
        prisma.session.count({ where: { lastActive: { lt: staleSessionCutoff } } }),
        prisma.otpChallenge.count(),
        prisma.otpChallenge.count({ where: { expiresAt: { lt: now } } }),
        prisma.personalAccessToken.count({ where: { revokedAt: null } }),
        prisma.mcpOAuthClient.count(),
        prisma.mcpOAuthCode.count(),
        prisma.mcpOAuthCode.count({ where: { expiresAt: { lt: now } } }),
        prisma.notification.count(),
        prisma.notification.count({ where: { readAt: null } }),
        prisma.webhookEndpoint.count({ where: { enabled: true } }),
        prisma.user.count({ where: { aiConfigEncrypted: { not: null } } }),
        prisma.mcpAuditLog.groupBy({
            by: ['tool'],
            _count: { _all: true },
            where: { createdAt: { gte: weekStart } },
            orderBy: { _count: { tool: 'desc' } },
            take: 8,
        }),
    ]);

    const engine = engineInfo[0];
    const tables = tablesRaw.map((row) => ({
        schema: row.schema,
        table: row.table,
        liveRows: Number(row.liveRows ?? 0),
        deadRows: Number(row.deadRows ?? 0),
        tableBytes: Number(row.tableBytes ?? 0),
        indexBytes: Number(row.indexBytes ?? 0),
        totalBytes: Number(row.totalBytes ?? 0),
        lastVacuum: row.lastVacuum ? row.lastVacuum.toISOString() : null,
        lastAutovacuum: row.lastAutovacuum ? row.lastAutovacuum.toISOString() : null,
        lastAnalyze: row.lastAnalyze ? row.lastAnalyze.toISOString() : null,
    }));

    const totalTableBytes = tables.reduce((sum, t) => sum + t.tableBytes, 0);
    const totalIndexBytes = tables.reduce((sum, t) => sum + t.indexBytes, 0);
    const totalDeadTuples = tables.reduce((sum, t) => sum + t.deadRows, 0);

    res.json({
        engine: {
            dbName: engine?.dbName ?? 'postgres',
            version: engine?.version?.split(',')[0] ?? 'PostgreSQL',
            databaseBytes: summary.sizeBytes,
            tableBytes: totalTableBytes,
            indexBytes: totalIndexBytes,
            deadTuples: totalDeadTuples,
            cacheHitRatio: summary.cacheHitRatio,
            commits: Number(engine?.commits ?? 0),
            rollbacks: Number(engine?.rollbacks ?? 0),
            deadlocks: Number(engine?.deadlocks ?? 0),
            connections: {
                active: summary.activeConnections,
                idle: summary.idleConnections,
                waiting: summary.waitingConnections,
                max: summary.maxConnections,
            },
        },
        tables,
        volumes: {
            transactions,
            draftTransactions,
            transactions24h,
            transactions7d,
            accounts,
            categories,
            budgets,
            goals,
            splitGroups,
            splitExpenses,
            automations,
            activeAutomations,
            automationRuns24h,
            automationFailures24h,
            recurringRules,
            activeRecurringRules,
            sessions,
            staleSessions,
            otpChallenges,
            expiredOtpChallenges,
            personalAccessTokens,
            mcpOAuthClients,
            mcpOAuthCodes,
            expiredMcpCodes,
            notifications,
            unreadNotifications,
            webhookEndpoints,
            aiConfiguredUsers,
        },
        topMcpTools: topMcpToolsRaw.map((row) => ({ tool: row.tool, calls: row._count._all })),
    });
});

router.get('/storage', async (req, res) => {
    const forceProbe = req.query.refresh === '1';
    const [totals, perUser, byMime, txLinkedCount, splitLinkedCount, unlinkedCount, missingKeyCount, disk, localDiskFiles, r2] =
        await Promise.all([
            prisma.attachment.aggregate({ _sum: { sizeBytes: true }, _count: { _all: true } }),
            prisma.attachment.groupBy({
                by: ['userId'],
                _sum: { sizeBytes: true },
                _count: { _all: true },
                orderBy: { _sum: { sizeBytes: 'desc' } },
                take: 10,
            }),
            prisma.attachment.groupBy({
                by: ['mimeType'],
                _sum: { sizeBytes: true },
                _count: { _all: true },
                orderBy: { _sum: { sizeBytes: 'desc' } },
            }),
            prisma.attachment.count({ where: { transactionId: { not: null } } }),
            prisma.attachment.count({ where: { splitExpenseId: { not: null } } }),
            prisma.attachment.count({ where: { transactionId: null, splitExpenseId: null } }),
            prisma.attachment.count({ where: { storageKey: null } }),
            diskUsage(),
            inspectLocalDiskAttachments(),
            probeR2Storage({ force: forceProbe }),
        ]);

    const userIds = perUser.map((row) => row.userId);
    const userRows = userIds.length
        ? await prisma.user.findMany({
              where: { id: { in: userIds } },
              select: { id: true, email: true, name: true, status: true },
          })
        : [];
    const userMap = new Map(userRows.map((u) => [u.id, u]));

    res.json({
        provider: attachmentStorageProvider(),
        totalBytes: totals._sum.sizeBytes ?? 0,
        attachmentCount: totals._count._all,
        byMimeType: byMime.map((row) => ({
            mimeType: row.mimeType,
            bytes: row._sum.sizeBytes ?? 0,
            count: row._count._all,
        })),
        linking: {
            transactionLinked: txLinkedCount,
            splitLinked: splitLinkedCount,
            unlinked: unlinkedCount,
            missingStorageKey: missingKeyCount,
        },
        topUsers: perUser.map((row) => {
            const owner = userMap.get(row.userId);
            return {
                userId: row.userId,
                email: owner?.email ?? null,
                name: owner?.name ?? null,
                status: owner?.status ?? null,
                bytes: row._sum.sizeBytes ?? 0,
                attachments: row._count._all,
            };
        }),
        disk,
        localDiskFiles,
        r2,
    });
});

async function diskUsage(): Promise<{ availableBytes: number | null; totalBytes: number | null; path: string } | null> {
    try {
        const root = attachmentRoot();
        const stats = await fs.promises.statfs(root);
        return { availableBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize, path: root };
    } catch {
        return null;
    }
}

router.get('/server/health', async (_req, res) => {
    const dbStarted = process.hrtime.bigint();
    let dbOk = true;
    let dbMs = 0;
    try {
        await prisma.$queryRaw`SELECT 1`;
        dbMs = Number(process.hrtime.bigint() - dbStarted) / 1_000_000;
    } catch {
        dbOk = false;
    }
    const [disk, queues, dbStats] = await Promise.all([
        diskUsage(),
        queueDetails(),
        dbOk ? getDatabaseSummarySnapshot() : Promise.resolve(null),
    ]);
    const memory = process.memoryUsage();
    const r2Summary = getR2ConfigSummary();
    res.json({
        status: dbOk ? 'ok' : 'degraded',
        uptimeSeconds: Math.round(process.uptime()),
        version: process.env.APP_VERSION ?? null,
        node: process.version,
        platform: `${os.type()} ${os.release()}`,
        hostname: os.hostname(),
        loadAverage: os.loadavg(),
        memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
        database: { ok: dbOk, latencyMs: Number(dbMs.toFixed(2)) },
        dbStats,
        queues,
        storage: { provider: attachmentStorageProvider(), r2: r2Summary, disk },
        environment: {
            nodeEnv: process.env.NODE_ENV ?? 'development',
            encryptionKeySet: Boolean(process.env.ENCRYPTION_KEY?.trim()),
            r2Configured: r2Summary.configured,
            smtpConfigured: Boolean(process.env.SMTP_HOST?.trim()),
            googleOAuthConfigured: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
            adminIpRestricted: Boolean(process.env.ADMIN_ALLOWED_IPS?.trim()),
            workerInline: process.env.RUN_WORKER_INLINE !== 'false',
        },
    });
});

export default router;
