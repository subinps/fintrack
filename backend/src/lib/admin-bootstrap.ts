import type { Request } from 'express';
import { prisma } from './prisma';
import { logger } from './logger';
import { markRole } from './admin-access';
import { recordAdminAudit } from './admin-audit';

/**
 * Admin bootstrap via env var or first-account fallback.
 *
 * - Set ADMIN_EMAIL (or comma-separated ADMIN_EMAILS) to automatically promote
 *   matching accounts to ADMIN on sign-in / registration.
 * - If no ADMIN_EMAIL(S) are configured, the oldest account on a fresh install
 *   is promoted once while the deployment has zero admins (disable with
 *   ADMIN_BOOTSTRAP=false).
 */

export function getConfiguredAdminEmails(): Set<string> {
    const raw = [process.env.ADMIN_EMAIL ?? '', process.env.ADMIN_EMAILS ?? ''].join(',');
    const list = raw
        .split(/[,\s;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'));
    return new Set(list);
}

export function isBootstrapEnabled(): boolean {
    const raw = (process.env.ADMIN_BOOTSTRAP ?? '').trim().toLowerCase();
    return !['false', '0', 'off', 'no'].includes(raw);
}

export async function maybeBootstrapAdmin(userId: string, email: string, req?: Request): Promise<boolean> {
    try {
        const normalizedEmail = email.trim().toLowerCase();
        const configured = getConfiguredAdminEmails();

        if (configured.size > 0) {
            if (!configured.has(normalizedEmail)) return false;
            const current = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
            if (!current || current.role === 'ADMIN') return false;
            await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
            markRole(userId, 'ADMIN');
            await recordAdminAudit({
                actor: { id: userId, email },
                action: 'admin.bootstrap',
                targetType: 'system',
                targetId: userId,
                targetUserId: userId,
                targetEmail: email,
                metadata: { reason: 'matched ADMIN_EMAIL env var' },
                req,
            });
            logger.info({ userId, email: normalizedEmail }, 'promoted account to ADMIN via ADMIN_EMAIL');
            return true;
        }

        if (!isBootstrapEnabled()) return false;
        const adminCount = await prisma.user.count({ where: { role: 'ADMIN' } });
        if (adminCount > 0) return false;
        const oldest = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
        if (!oldest || oldest.id !== userId) return false;
        await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
        markRole(userId, 'ADMIN');
        await recordAdminAudit({
            actor: { id: userId, email },
            action: 'admin.bootstrap',
            targetType: 'system',
            targetId: userId,
            targetUserId: userId,
            targetEmail: email,
            metadata: { reason: 'first account on a fresh install' },
            req,
        });
        logger.info({ userId }, 'promoted first account to ADMIN');
        return true;
    } catch (error) {
        logger.warn({ err: error }, 'admin bootstrap skipped');
        return false;
    }
}
