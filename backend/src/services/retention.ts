import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

/**
 * Data that grows forever and is only read back for a short while: transaction snapshots,
 * MCP tool audit rows, automation run logs, read notifications and dead sessions. Pruning is
 * batched so a large table is trimmed over several short deletes instead of one long lock.
 */

const days = (name: string, fallback: number): number => {
    const raw = Number.parseInt(process.env[name] ?? '', 10);
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
};

export const retentionPolicy = () => ({
    transactionHistoryDays: days('RETENTION_TRANSACTION_HISTORY_DAYS', 180),
    mcpAuditDays: days('RETENTION_MCP_AUDIT_DAYS', 90),
    automationRunDays: days('RETENTION_AUTOMATION_RUN_DAYS', 90),
    notificationDays: days('RETENTION_NOTIFICATION_DAYS', 30),
    sessionDays: days('RETENTION_SESSION_DAYS', 30),
});

const BATCH = 5000;

type PrunableTable = '"TransactionHistory"' | '"McpAuditLog"' | '"AutomationRun"' | '"Notification"' | '"Session"';

/** Deletes in id batches until `where` returns nothing, so one sweep never locks a table for long. */
async function deleteInBatches(table: PrunableTable, where: string, values: unknown[]): Promise<number> {
    let removed = 0;
    for (let round = 0; round < 200; round += 1) {
        const deleted: number = await prisma.$executeRawUnsafe(
            `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${where} LIMIT ${BATCH})`,
            ...values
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
    sessions: number;
}

export async function pruneOldData(now = new Date()): Promise<RetentionResult> {
    const policy = retentionPolicy();
    const cutoff = (ageDays: number) => new Date(now.getTime() - ageDays * 24 * 60 * 60 * 1000);

    const result: RetentionResult = {
        transactionHistory: 0,
        mcpAudit: 0,
        automationRuns: 0,
        notifications: 0,
        sessions: 0,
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
    if (policy.sessionDays > 0) {
        // Sessions are touched on activity, so an old lastActive means the login was abandoned.
        result.sessions = await deleteInBatches('"Session"', '"lastActive" < $1', [cutoff(policy.sessionDays)]);
    }

    const total = Object.values(result).reduce((sum, count) => sum + count, 0);
    if (total > 0) logger.info({ ...result }, 'retention sweep finished');
    return result;
}
