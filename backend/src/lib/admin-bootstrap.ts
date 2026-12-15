import type { Request } from 'express';
import { prisma } from './prisma';
import { logger } from './logger';
import { markRole } from './admin-access';
import { recordAdminAudit } from './admin-audit';

/**
 * First-account bootstrap.
 *
 * On a fresh install there is no admin yet, and asking a self-hoster to open a
 * shell before they can use the panel is a poor first run. The oldest account in
 * the deployment is promoted once, and only while the deployment has no admin.
 *
 * Disable with ADMIN_BOOTSTRAP=false (e.g. when provisioning accounts by script).
 */

export function isBootstrapEnabled(): boolean {
    const raw = (process.env.ADMIN_BOOTSTRAP ?? '').trim().toLowerCase();
    return !['false', '0', 'off', 'no'].includes(raw);
}

export async function maybeBootstrapAdmin(userId: string, email: string, req?: Request): Promise<boolean> {
    if (!isBootstrapEnabled()) return false;
    try {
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
