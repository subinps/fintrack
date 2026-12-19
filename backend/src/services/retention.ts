import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { removeAttachmentFile } from '../lib/attachment-store';

/**
 * Automated database retention & bloat control.
 * Trims high-churn audit/history/run logs, purges expired OAuth tokens and soft-deleted
 * trash (along with any orphaned external receipt files), and thins older daily net-worth
 * snapshots down to one end-of-month point per month.
 * All deletes run in bounded batches so a large table never holds long locks.
 */

const days = (name: string, fallback: number): number => {
    const raw = Number.parseInt(process.env[name] ?? '', 10);
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
};

/**
 * Audit/history evidence floors (M5, L14): a positive env value below the
 * floor is clamped up to it (0 still disables the sweep for that table,
 * which keeps data forever).
 */
export const RETENTION_FLOORS = { transactionHistoryDays: 365, mcpAuditDays: 365 } as const;

const daysWithFloor = (name: string, fallback: number, floor: number): number => {
    const value = days(name, fallback);
    return value > 0 && value < floor ? floor : value;
};

export const retentionPolicy = () => ({
    // Transaction history is the audit trail behind void/restore; keep a year.
    transactionHistoryDays: daysWithFloor('RETENTION_TRANSACTION_HISTORY_DAYS', 365, RETENTION_FLOORS.transactionHistoryDays),
    mcpAuditDays: daysWithFloor('RETENTION_MCP_AUDIT_DAYS', 365, RETENTION_FLOORS.mcpAuditDays),
    automationRunDays: days('RETENTION_AUTOMATION_RUN_DAYS', 30),
    notificationDays: days('RETENTION_NOTIFICATION_DAYS', 30),
    unreadNotificationDays: days('RETENTION_UNREAD_NOTIFICATION_DAYS', 90),
    sessionDays: days('RETENTION_SESSION_DAYS', 30),
    // Trash is the restore window users see; never shorten it below a month.
    trashDays: daysWithFloor('RETENTION_TRASH_DAYS', 60, 30),
    oauthTokenDays: days('RETENTION_OAUTH_DAYS', 7),
    dailySnapshotDays: days('RETENTION_DAILY_SNAPSHOT_DAYS', 90),
});

const BATCH = 5000;
const MAX_ROUNDS = 200;

type PrunableTable =
    | '"TransactionHistory"'
    | '"McpAuditLog"'
    | '"AutomationRun"'
    | '"Notification"'
    | '"Session"'
    | '"McpOAuthCode"'
    | '"McpOAuthRefreshToken"'
    | '"McpOAuthClient"'
    | '"OtpChallenge"'
    | '"Budget"'
    | '"BudgetPlan"'
    | '"RecurringRule"';

/** Deletes in id batches until `where` returns nothing, so one sweep never locks a table for long. */
async function deleteInBatches(table: PrunableTable, where: string, values: unknown[], keyCol = 'id'): Promise<number> {
    let removed = 0;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const deleted: number = await prisma.$executeRawUnsafe(
            `DELETE FROM ${table} WHERE ${keyCol} IN (SELECT ${keyCol} FROM ${table} WHERE ${where} LIMIT ${BATCH})`,
            ...values
        );
        removed += deleted;
        if (deleted < BATCH) break;
    }
    return removed;
}

/** Purges trashed transactions older than `cutoff`, clears recurring links, and removes orphaned receipt files. */
async function purgeTrashedTransactions(cutoff: Date): Promise<{ deleted: number; removedFiles: number }> {
    let totalDeleted = 0;
    let totalFilesRemoved = 0;

    for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const rows = await prisma.transaction.findMany({
            where: { deletedAt: { not: null, lt: cutoff } },
            select: { id: true },
            take: BATCH,
        });
        if (rows.length === 0) break;

        const ids = rows.map((row) => row.id);
        const attachmentRows = await prisma.attachment.findMany({
            where: { transactionId: { in: ids }, storageKey: { not: null } },
            select: { storageKey: true },
        });
        const candidateKeys: string[] = [
            ...new Set(
                (attachmentRows as { storageKey: string | null }[])
                    .map((row) => row.storageKey)
                    .filter((key): key is string => Boolean(key)),
            ),
        ];

        const deletedCount = await prisma.$transaction(async (tx) => {
            await tx.recurringOccurrence.updateMany({
                where: { transactionId: { in: ids } },
                data: { transactionId: null },
            });
            // Split links to purged transactions must not dangle (the FKs are
            // ON DELETE SET NULL, but clear them explicitly so behaviour does
            // not depend on migration state).
            await tx.splitShare.updateMany({ where: { transactionId: { in: ids } }, data: { transactionId: null } });
            await tx.splitExpense.updateMany({ where: { transactionId: { in: ids } }, data: { transactionId: null } });
            await tx.splitSettlement.updateMany({ where: { transactionId: { in: ids } }, data: { transactionId: null } });
            await tx.splitSettlement.updateMany({ where: { counterTransactionId: { in: ids } }, data: { counterTransactionId: null } });
            await tx.splitAdjustmentEntry.updateMany({ where: { transactionId: { in: ids } }, data: { transactionId: null } });
            const res = await tx.transaction.deleteMany({
                where: { id: { in: ids } },
            });
            return res.count;
        });

        totalDeleted += deletedCount;

        for (const storageKey of candidateKeys) {
            const stillReferenced = await prisma.attachment.count({ where: { storageKey } });
            if (stillReferenced === 0) {
                await removeAttachmentFile(storageKey).catch(() => undefined);
                totalFilesRemoved += 1;
            }
        }

        if (rows.length < BATCH) break;
    }

    return { deleted: totalDeleted, removedFiles: totalFilesRemoved };
}

/** Keeps the latest snapshot per (userId, month) for dates older than `cutoff` to prevent daily bloat. */
async function thinOldDailySnapshots(cutoff: Date): Promise<number> {
    let removed = 0;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
        const deleted: number = await prisma.$executeRawUnsafe(
            `WITH ranked AS (
                SELECT id,
                       ROW_NUMBER() OVER (
                           PARTITION BY "userId", date_trunc('month', "date")
                           ORDER BY "date" DESC, "createdAt" DESC, id DESC
                       ) AS rn
                FROM "NetWorthSnapshot"
                WHERE "date" < $1
            )
            DELETE FROM "NetWorthSnapshot"
            WHERE id IN (SELECT id FROM ranked WHERE rn > 1 LIMIT ${BATCH})`,
            cutoff
        );
        removed += deleted;
        if (deleted < BATCH) break;
    }
    return removed;
}

export interface RetentionResult {
    transactionHistory: number;
    mcpAudit: number;
    automationRuns: number;
    notifications: number;
    unreadNotifications: number;
    sessions: number;
    oauthCodes: number;
    oauthRefreshTokens: number;
    staleDcrClients: number;
    otpChallenges: number;
    trashedTransactions: number;
    trashedBudgets: number;
    trashedBudgetPlans: number;
    trashedRecurringRules: number;
    orphanedReceiptFiles: number;
    thinnedSnapshots: number;
}

export async function pruneOldData(now = new Date()): Promise<RetentionResult> {
    const policy = retentionPolicy();
    const cutoff = (ageDays: number) => new Date(now.getTime() - ageDays * 24 * 60 * 60 * 1000);

    const result: RetentionResult = {
        transactionHistory: 0,
        mcpAudit: 0,
        automationRuns: 0,
        notifications: 0,
        unreadNotifications: 0,
        sessions: 0,
        oauthCodes: 0,
        oauthRefreshTokens: 0,
        staleDcrClients: 0,
        otpChallenges: 0,
        trashedTransactions: 0,
        trashedBudgets: 0,
        trashedBudgetPlans: 0,
        trashedRecurringRules: 0,
        orphanedReceiptFiles: 0,
        thinnedSnapshots: 0,
    };

    if (policy.transactionHistoryDays > 0) {
        result.transactionHistory = await deleteInBatches('"TransactionHistory"', '"createdAt" < $1', [
            cutoff(policy.transactionHistoryDays),
        ]);
    }
    if (policy.mcpAuditDays > 0) {
        result.mcpAudit = await deleteInBatches('"McpAuditLog"', '"createdAt" < $1', [cutoff(policy.mcpAuditDays)]);
    }
    if (policy.automationRunDays > 0) {
        result.automationRuns = await deleteInBatches('"AutomationRun"', '"createdAt" < $1', [
            cutoff(policy.automationRunDays),
        ]);
    }
    if (policy.notificationDays > 0) {
        result.notifications = await deleteInBatches('"Notification"', '"createdAt" < $1 AND "readAt" IS NOT NULL', [
            cutoff(policy.notificationDays),
        ]);
    }
    if (policy.unreadNotificationDays > 0) {
        result.unreadNotifications = await deleteInBatches(
            '"Notification"',
            '"createdAt" < $1 AND "readAt" IS NULL',
            [cutoff(policy.unreadNotificationDays)]
        );
    }
    if (policy.sessionDays > 0) {
        // Sessions are touched on activity, so an old lastActive means the login was abandoned.
        result.sessions = await deleteInBatches('"Session"', '"lastActive" < $1', [cutoff(policy.sessionDays)]);
    }
    if (policy.oauthTokenDays > 0) {
        const oauthCutoff = cutoff(policy.oauthTokenDays);
        result.oauthCodes = await deleteInBatches('"McpOAuthCode"', '"expiresAt" < $1', [now], 'code');
        result.oauthRefreshTokens = await deleteInBatches(
            '"McpOAuthRefreshToken"',
            '"expiresAt" < $1 OR ("revokedAt" IS NOT NULL AND "revokedAt" < $2)',
            [now, oauthCutoff],
            '"tokenHash"'
        );
        result.staleDcrClients = await deleteInBatches(
            '"McpOAuthClient"',
            `(metadata->>'registeredVia') = 'dcr' AND "clientIdIssuedAt" < $1 AND NOT EXISTS (SELECT 1 FROM "McpOAuthRefreshToken" r WHERE r."clientId" = "McpOAuthClient"."clientId" AND r."revokedAt" IS NULL AND r."expiresAt" > $2) AND NOT EXISTS (SELECT 1 FROM "McpOAuthCode" k WHERE k."clientId" = "McpOAuthClient"."clientId" AND k."expiresAt" > $2)`,
            [Math.floor(oauthCutoff.getTime() / 1000), now],
            '"clientId"'
        );
    }
    result.otpChallenges = await deleteInBatches(
        '"OtpChallenge"',
        '"expiresAt" < $1 OR ("consumedAt" IS NOT NULL AND "consumedAt" < $2)',
        [now, cutoff(1)]
    );
    if (policy.trashDays > 0) {
        const trashCutoff = cutoff(policy.trashDays);
        const txTrash = await purgeTrashedTransactions(trashCutoff);
        result.trashedTransactions = txTrash.deleted;
        result.orphanedReceiptFiles = txTrash.removedFiles;
        result.trashedBudgets = await deleteInBatches('"Budget"', '"deletedAt" IS NOT NULL AND "deletedAt" < $1', [
            trashCutoff,
        ]);
        result.trashedBudgetPlans = await deleteInBatches(
            '"BudgetPlan"',
            '"deletedAt" IS NOT NULL AND "deletedAt" < $1',
            [trashCutoff]
        );
        result.trashedRecurringRules = await deleteInBatches(
            '"RecurringRule"',
            '"deletedAt" IS NOT NULL AND "deletedAt" < $1',
            [trashCutoff]
        );
    }
    if (policy.dailySnapshotDays > 0) {
        result.thinnedSnapshots = await thinOldDailySnapshots(cutoff(policy.dailySnapshotDays));
    }

    const total = Object.values(result).reduce((sum, count) => sum + count, 0);
    if (total > 0) logger.info({ ...result }, 'retention sweep finished');
    return result;
}
