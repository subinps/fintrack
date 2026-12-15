import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { prisma, startServer, stopServer } from './harness';

describe('PERF-03 database indexes & squashed baseline migration', () => {
    before(async () => {
        await startServer();
    });

    after(async () => {
        await stopServer();
    });

    it('creates missing hot-predicate and FK indexes and removes duplicate leading-prefix indexes', async () => {
        const rows = (await prisma.$queryRawUnsafe(
            `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'`,
        )) as Array<{ tablename: string; indexname: string; indexdef: string }>;

        const defsByTable = new Map<string, string[]>();
        for (const row of rows) {
            const list = defsByTable.get(row.tablename) ?? [];
            list.push(row.indexdef);
            defsByTable.set(row.tablename, list);
        }

        const hasCols = (table: string, colsSql: string) =>
            (defsByTable.get(table) ?? []).some((def) => def.includes(`(${colsSql})`));

        assert.equal(hasCols('Attachment', '"storageKey"'), true, 'Missing Attachment(storageKey) index');
        assert.equal(hasCols('Attachment', '"transactionId"'), true, 'Missing Attachment(transactionId) index');
        assert.equal(hasCols('Transaction', '"userId", "sourceId"'), true, 'Missing Transaction(userId, sourceId) index');
        assert.equal(
            hasCols('Automation', '"isActive", "archivedAt", "triggerType"'),
            true,
            'Missing Automation(isActive, archivedAt, triggerType) index',
        );
        assert.equal(
            hasCols('RecurringRule', '"isActive", "deletedAt", "nextRunAt"'),
            true,
            'Missing RecurringRule(isActive, deletedAt, nextRunAt) index',
        );
        assert.equal(hasCols('McpOAuthCode', '"userId"'), true, 'Missing McpOAuthCode(userId) index');
        assert.equal(hasCols('McpOAuthCode', '"expiresAt"'), true, 'Missing McpOAuthCode(expiresAt) index');
        assert.equal(hasCols('McpOAuthRefreshToken', '"expiresAt"'), true, 'Missing McpOAuthRefreshToken(expiresAt) index');
        assert.equal(hasCols('Session', '"lastActive"'), true, 'Missing Session(lastActive) index');
        assert.equal(hasCols('BudgetItem', '"parentId"'), true, 'Missing BudgetItem(parentId) index');
        assert.equal(hasCols('Goal', '"linkedAccountId"'), true, 'Missing Goal(linkedAccountId) index');
        assert.equal(hasCols('ImportRule', '"accountId"'), true, 'Missing ImportRule(accountId) index');
        assert.equal(hasCols('SplitExpense', '"paidById"'), true, 'Missing SplitExpense(paidById) index');
        assert.equal(hasCols('SplitExpense', '"transactionId"'), true, 'Missing SplitExpense(transactionId) index');
        assert.equal(hasCols('SplitSettlement', '"fromId"'), true, 'Missing SplitSettlement(fromId) index');
        assert.equal(hasCols('SplitSettlement', '"toId"'), true, 'Missing SplitSettlement(toId) index');
        assert.equal(hasCols('SplitAdjustmentEntry', '"transactionId"'), true, 'Missing SplitAdjustmentEntry(transactionId) index');

        // Verify the 7 redundant leading-prefix indexes were removed
        assert.equal(hasCols('BudgetAlertLog', '"itemId"'), false, 'Redundant BudgetAlertLog(itemId) index still exists');
        assert.equal(hasCols('BudgetWeek', '"planId", "monthKey"'), false, 'Redundant BudgetWeek(planId, monthKey) index still exists');
        assert.equal(hasCols('WebhookEndpoint', '"userId"'), false, 'Redundant WebhookEndpoint(userId) index still exists');
        assert.equal(hasCols('Account', '"userId"'), false, 'Redundant Account(userId) index still exists');
        assert.equal(hasCols('Transaction', '"userId", "deletedAt"'), false, 'Redundant Transaction(userId, deletedAt) index still exists');
        assert.equal(hasCols('Category', '"userId", "type"'), false, 'Redundant Category(userId, type) index still exists');
        assert.equal(hasCols('SplitCounterAccount', '"userId", "groupId"'), false, 'Redundant SplitCounterAccount(userId, groupId) index still exists');
    });

    it('keeps Prisma migrations squashed into a single clean init baseline with DB balance trigger and case-insensitive account uniqueness', async () => {
        const migrationsDir = path.resolve(process.cwd(), 'prisma/migrations');
        const dirs = fs
            .readdirSync(migrationsDir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => d.name);
        // init stays the one squashed baseline; anything after it must be an additive, timestamped
        // migration that sorts later, so a deployed database can be upgraded without a reset.
        const sorted = [...dirs].sort();
        assert.equal(sorted[0], '00000000000000_init', 'init must remain the first (squashed baseline) migration');
        for (const name of sorted.slice(1)) {
            assert.match(name, /^\d{14}_[a-z0-9_]+$/, `migration ${name} must be a timestamped migration that sorts after init`);
        }

        const uniqueIdx = (await prisma.$queryRawUnsafe(
            `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'Account_userId_lower_name_type_key'`,
        )) as Array<{ indexname: string }>;
        assert.equal(uniqueIdx.length, 1);

        const triggers = (await prisma.$queryRawUnsafe(
            `SELECT tgname FROM pg_trigger WHERE tgname = 'transaction_splits_balanced' AND NOT tgisinternal`,
        )) as Array<{ tgname: string }>;
        assert.equal(triggers.length, 1);
    });
});
