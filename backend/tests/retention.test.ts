import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '../src/lib/prisma';
import { QUEUES, queuePolicyFor } from '../src/lib/queue';
import { pruneOldData, retentionPolicy } from '../src/services/retention';

const RETENTION_ENV_KEYS = [
    'RETENTION_TRANSACTION_HISTORY_DAYS',
    'RETENTION_MCP_AUDIT_DAYS',
    'RETENTION_AUTOMATION_RUN_DAYS',
    'RETENTION_NOTIFICATION_DAYS',
    'RETENTION_UNREAD_NOTIFICATION_DAYS',
    'RETENTION_SESSION_DAYS',
    'RETENTION_TRASH_DAYS',
    'RETENTION_OAUTH_DAYS',
    'RETENTION_DAILY_SNAPSHOT_DAYS',
    'PGBOSS_DELETE_AFTER_SECONDS',
    'PGBOSS_RETENTION_SECONDS',
    'UPLOAD_DIR',
    'R2_BUCKET',
] as const;

const savedEnv = Object.fromEntries(RETENTION_ENV_KEYS.map((k) => [k, process.env[k]]));

describe('database retention & pg-boss queue policies', () => {
    const origExecuteRawUnsafe = prisma.$executeRawUnsafe;
    const origTxFindMany = prisma.transaction.findMany;
    const origAttFindMany = prisma.attachment.findMany;
    const origAttCount = prisma.attachment.count;
    const origTransaction = prisma.$transaction;

    afterEach(() => {
        prisma.$executeRawUnsafe = origExecuteRawUnsafe;
        prisma.transaction.findMany = origTxFindMany;
        prisma.attachment.findMany = origAttFindMany;
        prisma.attachment.count = origAttCount;
        prisma.$transaction = origTransaction;
        for (const key of RETENTION_ENV_KEYS) {
            const val = savedEnv[key];
            if (val === undefined) delete process.env[key];
            else process.env[key] = val;
        }
    });

    it('uses compact retentionPolicy defaults and honors overrides including 0 to disable', () => {
        for (const key of RETENTION_ENV_KEYS) delete process.env[key];
        assert.deepEqual(retentionPolicy(), {
            // L14: transaction history (the void/restore audit trail) keeps a year.
            transactionHistoryDays: 365,
            // M5: MCP audit trail also keeps a year by default.
            mcpAuditDays: 365,
            automationRunDays: 30,
            notificationDays: 30,
            unreadNotificationDays: 90,
            sessionDays: 30,
            trashDays: 60,
            oauthTokenDays: 7,
            dailySnapshotDays: 90,
        });

        process.env.RETENTION_TRASH_DAYS = '0';
        process.env.RETENTION_DAILY_SNAPSHOT_DAYS = '30';
        const custom = retentionPolicy();
        assert.equal(custom.trashDays, 0);
        assert.equal(custom.dailySnapshotDays, 30);

        // L14 floors: positive values below the floor clamp up; 0 still disables.
        process.env.RETENTION_TRANSACTION_HISTORY_DAYS = '30';
        process.env.RETENTION_MCP_AUDIT_DAYS = '30';
        process.env.RETENTION_TRASH_DAYS = '7';
        const floored = retentionPolicy();
        assert.equal(floored.transactionHistoryDays, 365);
        assert.equal(floored.mcpAuditDays, 365);
        assert.equal(floored.trashDays, 30);
    });

    it('configures short deleteAfterSeconds and retentionSeconds on pg-boss queues', () => {
        delete process.env.PGBOSS_DELETE_AFTER_SECONDS;
        delete process.env.PGBOSS_RETENTION_SECONDS;

        const cronPolicy = queuePolicyFor(QUEUES.automation);
        const emailPolicy = queuePolicyFor(QUEUES.email);
        assert.equal(cronPolicy.deleteAfterSeconds, 1800);
        assert.equal(cronPolicy.retentionSeconds, 259_200);
        assert.equal(emailPolicy.deleteAfterSeconds, 86_400);
    });

    it('prunes audit/trash/oauth/snapshot tables and removes orphaned receipt files on disk', async () => {
        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fynd-ret-'));
        try {
            delete process.env.R2_BUCKET;
            process.env.UPLOAD_DIR = tmpDir;
            await fs.mkdir(path.join(tmpDir, 'u1'), { recursive: true });
            await fs.writeFile(path.join(tmpDir, 'u1', 'orphan-receipt'), Buffer.from('bytes'));

            const sqlCalls: string[] = [];
            let occurrenceNulled: number[] = [];
            let deletedTxIds: number[] = [];

            prisma.$executeRawUnsafe = (async (sql: string) => {
                sqlCalls.push(sql);
                return 2;
            }) as any;

            prisma.transaction.findMany = (async () => [{ id: 101 }, { id: 102 }]) as any;
            prisma.attachment.findMany = (async () => [{ storageKey: 'u1/orphan-receipt' }]) as any;
            prisma.attachment.count = (async () => 0) as any;
            prisma.$transaction = (async (fn: any) =>
                fn({
                    recurringOccurrence: {
                        updateMany: async (args: any) => {
                            occurrenceNulled = args.where.transactionId.in;
                            return { count: 1 };
                        },
                    },
                    splitShare: { updateMany: async () => ({ count: 0 }) },
                    splitExpense: { updateMany: async () => ({ count: 0 }) },
                    splitSettlement: { updateMany: async () => ({ count: 0 }) },
                    splitAdjustmentEntry: { updateMany: async () => ({ count: 0 }) },
                    transaction: {
                        deleteMany: async (args: any) => {
                            deletedTxIds = args.where.id.in;
                            return { count: 2 };
                        },
                    },
                })) as any;

            const result = await pruneOldData(new Date('2026-12-08T00:00:00Z'));

            assert.equal(result.trashedTransactions, 2);
            assert.equal(result.orphanedReceiptFiles, 1);
            assert.deepEqual(occurrenceNulled, [101, 102]);
            assert.deepEqual(deletedTxIds, [101, 102]);
            assert.equal(result.thinnedSnapshots, 2);
            assert.ok(sqlCalls.some((s) => s.includes('"McpOAuthCode"')));
            assert.ok(sqlCalls.some((s) => s.includes('"McpOAuthRefreshToken"')));
            assert.ok(sqlCalls.some((s) => s.includes('"NetWorthSnapshot"')));

            await assert.rejects(() => fs.access(path.join(tmpDir, 'u1', 'orphan-receipt')), { code: 'ENOENT' });
        } finally {
            await fs.rm(tmpDir, { recursive: true, force: true });
        }
    });
});
