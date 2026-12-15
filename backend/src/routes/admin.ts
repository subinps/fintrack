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
import { recordAdminAudit, listAdminAudit } from '../lib/admin-audit';
import { markReactivated, markRole, markSuspended } from '../lib/admin-access';
import { issueStepUpToken, STEP_UP_HEADER } from '../lib/admin-stepup';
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
import { attachmentRoot, attachmentStorageProvider } from '../lib/attachment-store';
import { getTrafficSummary, pruneMetrics } from '../lib/admin-metrics';
import { queueHealth } from '../lib/queue';
import { queueEmail } from '../services/email-queue';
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
        where: { userId },
        orderBy: { lastActive: 'desc' },
        select: { id: true, lastStrongAuthAt: true, lastActive: true, device: true, ip: true },
    });
}

/**
 * Step-up: password (or email OTP for Google-only admins). Returns a token the
 * client must send as X-Admin-Step-Up on the sensitive action itself.
 */
const stepUpSchema = z.object({
    password: z.string().min(1).max(200).optional(),
    otp: z.string().trim().min(4).max(10).optional(),
    challengeId: z.string().uuid().optional(),
});

router.post('/step-up', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const parsed = stepUpSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Invalid step-up details', 'VALIDATION_ERROR');

    const user = await prisma.user.findUnique({
        where: { id: actor.id },
        select: { id: true, email: true, password: true, hasPassword: true },
    });
    if (!user) return error(res, 401, 'Unknown account', 'UNAUTHORIZED');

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
    const { token, expiresAt } = issueStepUpToken(actor.id);
    res.json({ stepUpToken: token, expiresAt, header: STEP_UP_HEADER });
});

/** Request a 6-digit step-up code by email (for admins without a password). */
router.post('/step-up/otp', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const code = String(crypto.randomInt(100000, 1000000));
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
        badge: 'Admin panel',
        preheader: 'Your admin verification code',
        title: 'Verify this admin action',
        greeting: 'Someone asked for a verification code for the fynd.money admin panel.',
        paragraphs: [`Your code is ${code}. It expires in 10 minutes.`],
        securityNote: 'If this was not you, change your password and review the admin audit log.',
    });
    await queueEmail(actor.email, 'Your fynd.money admin verification code', html).catch((err) => {
        logger.warn({ err }, 'admin step-up email failed to queue');
    });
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
        select: { id: true, codeHash: true, attempts: true },
    });
    if (!record || record.attempts >= OTP_MAX_ATTEMPTS) return false;
    const matches = crypto.timingSafeEqual(Buffer.from(record.codeHash), Buffer.from(hashOtp(userId, clean)));
    if (!matches) {
        await prisma.otpChallenge.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
        return false;
    }
    await prisma.otpChallenge.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
    return true;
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

    const [totalUsers, verifiedUsers, suspendedUsers, activeUsers, emailUsers, googleUsers, storage] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { isVerified: true } }),
        prisma.user.count({ where: { status: 'SUSPENDED' } }),
        prisma.user.count({ where: { status: 'ACTIVE' } }),
        prisma.user.count({ where: { hasPassword: true } }),
        prisma.user.count({ where: { hasPassword: false } }),
        prisma.attachment.aggregate({ _sum: { sizeBytes: true }, _count: { _all: true } }),
    ]);

    const [dau, wau, mau, signupsRaw, devices, recentAudit] = await Promise.all([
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
    ]);

    const [traffic, queue, signupsToday, toolCallsToday, toolFailuresToday] = await Promise.all([
        getTrafficSummary(dayStart, now, 1),
        queueHealth(),
        prisma.user.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.mcpAuditLog.count({ where: { createdAt: { gte: dayStart } } }),
        prisma.mcpAuditLog.count({ where: { createdAt: { gte: dayStart }, status: { not: 'OK' } } }),
    ]);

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
        signups: {
            series: fillDailySeries(since, now, signupsRaw.map((row) => ({ day: new Date(row.day), count: Number(row.count) }))),
            registeredByMethod: { email: emailUsers, google: googleUsers },
        },
        platforms: devices.map((row) => ({ platform: row.platform, devices: row._count._all })),
        storage: {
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
    const sortKey = typeof req.query.sort === 'string' && req.query.sort in userSortFields ? (req.query.sort as keyof typeof userSortFields) : 'createdAt';
    const order = req.query.order === 'asc' ? 'asc' : 'desc';

    const where: Prisma.UserWhereInput = {
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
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
                createdAt: true,
                suspendedAt: true,
                suspendedReason: true,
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
            createdAt: true,
            suspendedAt: true,
            suspendedReason: true,
            timezone: true,
        },
    });
    if (!user) return error(res, 404, 'User not found', 'NOT_FOUND');

    const [accounts, transactions, attachments, sessions, tokens, aiUsage] = await Promise.all([
        prisma.account.count({ where: { userId: id } }),
        prisma.transaction.count({ where: { userId: id } }),
        prisma.attachment.aggregate({ where: { userId: id }, _sum: { sizeBytes: true }, _count: { _all: true } }),
        prisma.session.findMany({
            where: { userId: id },
            orderBy: { lastActive: 'desc' },
            take: 5,
            select: { id: true, device: true, ip: true, lastActive: true, createdAt: true },
        }),
        prisma.personalAccessToken.count({ where: { userId: id } }),
        prisma.mcpAuditLog.count({ where: { userId: id } }),
    ]);

    res.json({
        user: {
            ...user,
            createdAt: user.createdAt.toISOString(),
            suspendedAt: user.suspendedAt ? user.suspendedAt.toISOString() : null,
        },
        counts: {
            accounts,
            transactions,
            attachments: attachments._count._all,
            attachmentBytes: attachments._sum.sizeBytes ?? 0,
            sessions: sessions.length,
            personalAccessTokens: tokens,
            aiToolCalls: aiUsage,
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

const reasonSchema = z.object({ reason: z.string().trim().max(280).optional() });

router.post('/users/:id/suspend', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const parsed = reasonSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Invalid reason', 'VALIDATION_ERROR');
    if (targetId === actor.id) return error(res, 400, 'You cannot suspend your own account.', 'SELF_ACTION');

    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true, status: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    if (target.status === 'SUSPENDED') return res.json({ ok: true, status: 'SUSPENDED' });
    if (target.role === 'ADMIN' && (await adminCount(target.id)) === 0) {
        return error(res, 409, 'You cannot suspend the only admin.', 'LAST_ADMIN');
    }

    await prisma.$transaction([
        prisma.user.update({
            where: { id: target.id },
            data: { status: 'SUSPENDED', suspendedAt: new Date(), suspendedReason: parsed.data.reason ?? null },
        }),
        prisma.session.deleteMany({ where: { userId: target.id } }),
    ]);
    markSuspended(target.id);
    await recordAdminAudit({
        actor,
        action: 'user.suspend',
        targetType: 'user',
        targetId: target.id,
        targetUserId: target.id,
        targetEmail: target.email,
        metadata: { reason: parsed.data.reason ?? '' },
        req,
    });
    res.json({ ok: true, status: 'SUSPENDED' });
});

router.post('/users/:id/reactivate', async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, status: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');

    await prisma.user.update({ where: { id: target.id }, data: { status: 'ACTIVE', suspendedAt: null, suspendedReason: null } });
    markReactivated(target.id);
    await recordAdminAudit({
        actor,
        action: 'user.reactivate',
        targetType: 'user',
        targetId: target.id,
        targetUserId: target.id,
        targetEmail: target.email,
        req,
    });
    res.json({ ok: true, status: 'ACTIVE' });
});

const roleSchema = z.object({ role: z.enum(['USER', 'ADMIN']) });

router.post('/users/:id/role', adminSensitiveLimiter, requireStepUp, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const parsed = roleSchema.safeParse(req.body ?? {});
    if (!parsed.success) return error(res, 400, 'Role must be USER or ADMIN', 'VALIDATION_ERROR');

    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    if (target.role === parsed.data.role) return res.json({ ok: true, role: target.role });
    if (target.role === 'ADMIN' && (await adminCount(target.id)) === 0) {
        return error(res, 409, 'You cannot demote the only admin.', 'LAST_ADMIN');
    }

    await prisma.user.update({ where: { id: target.id }, data: { role: parsed.data.role } });
    markRole(target.id, parsed.data.role);
    await recordAdminAudit({
        actor,
        action: 'user.role_change',
        targetType: 'user',
        targetId: target.id,
        targetUserId: target.id,
        targetEmail: target.email,
        metadata: { from: target.role, to: parsed.data.role },
        req,
    });
    res.json({ ok: true, role: parsed.data.role });
});

router.post('/users/:id/revoke-sessions', adminSensitiveLimiter, requireStepUp, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');

    const result = await prisma.session.deleteMany({ where: { userId: target.id } });
    await recordAdminAudit({
        actor,
        action: 'user.sessions_revoked',
        targetType: 'user',
        targetId: target.id,
        targetUserId: target.id,
        targetEmail: target.email,
        metadata: { revoked: result.count },
        req,
    });
    res.json({ ok: true, revoked: result.count });
});

router.delete('/users/:id', adminSensitiveLimiter, requireStepUp, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const targetId = String(req.params.id);
    if (targetId === actor.id) return error(res, 400, 'You cannot delete your own account here.', 'SELF_ACTION');

    const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true } });
    if (!target) return error(res, 404, 'User not found', 'NOT_FOUND');
    if (target.role === 'ADMIN') return error(res, 409, 'Admins cannot be deleted from the panel. Demote first.', 'TARGET_IS_ADMIN');
    if (target.role === 'ADMIN' && (await adminCount(target.id)) === 0) {
        return error(res, 409, 'You cannot delete the only admin.', 'LAST_ADMIN');
    }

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
    const touchesSensitive = Object.keys(body).some((key) => SENSITIVE_SETTING_KEYS.has(key));
    if (touchesSensitive) {
        return requireStepUp(req, res, next);
    }
    next();
}, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const body = req.body as z.infer<typeof settingsSchema>;
    const changed: string[] = [];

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
        await setSetting(RETENTION_KEY, { ...current, ...body.retention }, actor.id);
        changed.push('retention');
    }

    await recordAdminAudit({
        actor,
        action: 'settings.update',
        targetType: 'settings',
        targetId: changed.join(','),
        metadata: { changed },
        req,
    });
    res.json({ ok: true, changed });
});

/** Run retention now instead of waiting for the nightly sweep. */
router.post('/retention/run', adminSensitiveLimiter, requireStepUp, async (req: AuthRequest, res) => {
    const actor = admin(req);
    const retention = await getRetention();
    const removed = await pruneMetrics(retention.metricsDays);
    await recordAdminAudit({
        actor,
        action: 'settings.update',
        targetType: 'system',
        targetId: 'retention',
        metadata: { ranRetention: true, metricsRemoved: removed, metricsDays: retention.metricsDays },
        req,
    });
    res.json({ ok: true, metricsRemoved: removed });
});

/* ------------------------------------------------------- traffic and storage */

router.get('/metrics/traffic', async (req, res) => {
    const hours = parsePositiveInt(req.query.hours, 24, 168, 1);
    const to = new Date();
    const from = new Date(to.getTime() - hours * 60 * 60 * 1000);
    const summary = await getTrafficSummary(from, to);
    res.json(summary);
});

router.get('/storage', async (_req, res) => {
    const [totals, perUser, disk] = await Promise.all([
        prisma.attachment.aggregate({ _sum: { sizeBytes: true }, _count: { _all: true } }),
        prisma.attachment.groupBy({
            by: ['userId'],
            _sum: { sizeBytes: true },
            _count: { _all: true },
            orderBy: { _sum: { sizeBytes: 'desc' } },
            take: 10,
        }),
        diskUsage(),
    ]);
    res.json({
        provider: attachmentStorageProvider(),
        totalBytes: totals._sum.sizeBytes ?? 0,
        attachmentCount: totals._count._all,
        topUsers: perUser.map((row) => ({
            userId: row.userId,
            bytes: row._sum.sizeBytes ?? 0,
            attachments: row._count._all,
        })),
        disk,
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
    const memory = process.memoryUsage();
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
        storage: { provider: attachmentStorageProvider(), disk: await diskUsage() },
    });
});

export default router;
