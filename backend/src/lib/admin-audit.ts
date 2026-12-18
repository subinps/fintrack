import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from './prisma';
import { extractClientIp } from './session-device';
import { logger } from './logger';

/**
 * Append-only audit trail for the admin panel.
 *
 * The table stores who did what to whom, when, from which IP and a small
 * sanitised metadata object. It never stores passwords, hashes, tokens or
 * financial rows - callers pass only the fields a human reviewer needs.
 */

export type AdminAuditAction =
    | 'admin.bootstrap'
    | 'admin.step_up'
    | 'admin.login_denied'
    | 'user.suspend'
    | 'user.reactivate'
    | 'user.role_change'
    | 'user.sessions_revoked'
    | 'user.verify'
    | 'user.automations_toggle'
    | 'user.deleted'
    | 'settings.update'
    | 'queue.trigger'
    | 'metrics.flush';

export interface AuditActor {
    id: string;
    email: string;
}

export interface AuditEntryInput {
    actor: AuditActor;
    action: AdminAuditAction;
    targetType?: 'user' | 'settings' | 'system';
    targetId?: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    metadata?: Record<string, unknown>;
    req?: Request;
}

const METADATA_VALUE_LIMIT = 500;

/** Keep metadata small, flat and free of anything that looks like a secret. */
export function sanitizeAuditMetadata(input: Record<string, unknown> | undefined): Prisma.InputJsonValue | undefined {
    if (!input) return undefined;
    const output: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined) continue;
        if (/password|token|secret|hash|cookie|authorization/i.test(key)) continue;
        const safeKey = key.slice(0, 64);
        if (value === null) {
            continue;
        } else if (typeof value === 'string') {
            output[safeKey] = value.slice(0, METADATA_VALUE_LIMIT);
        } else if (typeof value === 'number' || typeof value === 'boolean') {
            output[safeKey] = value;
        } else if (Array.isArray(value)) {
            output[safeKey] = value
                .filter((item) => ['string', 'number', 'boolean'].includes(typeof item))
                .slice(0, 20)
                .map((item) => (typeof item === 'string' ? item.slice(0, 120) : item)) as Prisma.InputJsonValue;
        } else {
            output[safeKey] = JSON.stringify(value).slice(0, METADATA_VALUE_LIMIT);
        }
    }
    return output as Prisma.InputJsonValue;
}

/** Structural client so both the root client and a $transaction tx satisfy it. */
type AuditClient = { adminAuditLog: { create(args: { data: Record<string, unknown> }): Promise<unknown> } };

function auditData(input: AuditEntryInput) {
    return {
        actorId: input.actor.id,
        actorEmail: input.actor.email,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        targetUserId: input.targetUserId ?? null,
        targetEmail: input.targetEmail ?? null,
        metadata: sanitizeAuditMetadata(input.metadata) ?? Prisma.JsonNull,
        ip: input.req ? extractClientIp(input.req) : null,
        userAgent: input.req ? String(input.req.headers['user-agent'] ?? '').slice(0, 255) || null : null,
    };
}

/**
 * Writes the audit row and THROWS on failure (L10). Callers running inside a
 * $transaction pass their tx client so the action and its audit record commit
 * or roll back together — there is no crash window with an unaudited action.
 */
export async function recordAdminAuditTx(client: AuditClient, input: AuditEntryInput): Promise<void> {
    await client.adminAuditLog.create({ data: auditData(input) as Record<string, unknown> });
}

export async function recordAdminAudit(input: AuditEntryInput): Promise<void> {
    try {
        await recordAdminAuditTx(prisma as unknown as AuditClient, input);
    } catch (error) {
        // Non-transactional callers only (step-up outcomes, metrics flush):
        // mutating handlers use recordAdminAuditTx inside their transaction,
        // where a failure rolls the action back. This path stays loud with an
        // alertable log line carrying the full action identity.
        logger.error(
            { err: error, action: input.action, actorId: input.actor.id, targetUserId: input.targetUserId, alert: 'admin_audit_write_failed' },
            'admin audit write failed',
        );
    }
}

export interface AuditLogQuery {
    page: number;
    pageSize: number;
    action?: string;
    actorId?: string;
    targetUserId?: string;
}

export async function listAdminAudit(query: AuditLogQuery) {
    const where: Prisma.AdminAuditLogWhereInput = {
        ...(query.action ? { action: query.action } : {}),
        ...(query.actorId ? { actorId: query.actorId } : {}),
        ...(query.targetUserId ? { targetUserId: query.targetUserId } : {}),
    };
    const [total, rows] = await prisma.$transaction([
        prisma.adminAuditLog.count({ where }),
        prisma.adminAuditLog.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
            select: {
                id: true,
                actorId: true,
                actorEmail: true,
                action: true,
                targetType: true,
                targetId: true,
                targetUserId: true,
                targetEmail: true,
                metadata: true,
                ip: true,
                createdAt: true,
            },
        }),
    ]);
    return { total, rows };
}
