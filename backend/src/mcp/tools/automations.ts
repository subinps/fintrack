import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import {
    decryptSecretsAny,
    encryptSecrets,
    invalidateScheduleAutomationCache,
    isCronExpression,
    rehearseFinScript,
    runAutomation,
} from '../../services/automation';
import { checkFinScript, isFinScript } from '../../services/finscript';
import { AUTOMATION_TEMPLATES } from '../../routes/automations';
import { LedgerError } from '../../services/ledger';
import type { ToolContext } from '../lib';

const triggerTypeSchema = z.enum(['MANUAL', 'SCHEDULE', 'EVENT', 'WEBHOOK']);
const eventSchema = z.enum([
    'transaction.created',
    'transaction.updated',
    'transaction.voided',
    'transaction.restored',
    'transaction.completed',
    'account.changed',
]);

function validateTrigger(triggerType: string, triggerConfig: Record<string, unknown>) {
    if (triggerType === 'SCHEDULE') {
        const cron = typeof triggerConfig.cron === 'string' ? triggerConfig.cron.trim() : '';
        if (!cron || !isCronExpression(cron)) {
            throw new Error('A schedule needs a 5-field cron expression, for example 0 9 * * 1');
        }
    }
    if (triggerType === 'EVENT') {
        const events = Array.isArray(triggerConfig.events) ? triggerConfig.events : [];
        if (!events.length || !events.every((event) => eventSchema.safeParse(event).success)) {
            throw new Error('Pick at least one valid ledger event to listen to');
        }
    }
}

function secretKeysOf(row: { id: string; userId: string; encryptedSecrets: string | null; secretsIv: string | null }): string[] {
    try {
        return Object.keys(
            decryptSecretsAny(row.encryptedSecrets, row.secretsIv, [`automation:${row.id}`, `user:${row.userId}`, 'global']),
        );
    } catch {
        return [];
    }
}

const serialise = (row: any, lastRun?: { status: string; createdAt: Date } | null) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    triggerType: row.triggerType,
    triggerConfig: row.triggerConfig ?? {},
    script: row.script,
    variables: row.variables ?? {},
    secretKeys: secretKeysOf(row),
    isActive: row.isActive,
    failCount: row.failCount,
    lastRunAt: row.lastRunAt,
    lastRunStatus: lastRun?.status ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
});

export function registerAutomationTools({ userId, read, write }: ToolContext) {
    read(
        'list_automations',
        'List all non-archived FinScript automations with their trigger, status, and secret key names (never secret values).',
        {},
        async () => {
            const rows = await prisma.automation.findMany({
                where: { userId, archivedAt: null },
                orderBy: { updatedAt: 'desc' },
                include: { runs: { take: 1, orderBy: { createdAt: 'desc' }, select: { status: true, createdAt: true } } },
            });
            return rows.map((row) => serialise(row, row.runs[0] ?? null));
        }
    );

    read(
        'get_automation',
        'Get one automation by id, including its script, trigger config, variables, and secret key names.',
        { id: z.string().trim().min(1) },
        async (input: any) => {
            const row = await prisma.automation.findFirst({
                where: { id: input.id, userId, archivedAt: null },
                include: { runs: { take: 1, orderBy: { createdAt: 'desc' }, select: { status: true, createdAt: true } } },
            });
            if (!row) throw new LedgerError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
            return serialise(row, row.runs[0] ?? null);
        }
    );

    read(
        'get_automation_templates',
        'List starter FinScript automation templates.',
        {},
        async () => AUTOMATION_TEMPLATES
    );

    read(
        'get_automation_settings',
        'Check whether automations are globally paused (kill switch) for this user.',
        {},
        async () => {
            const user = await prisma.user.findUnique({ where: { id: userId }, select: { automationPaused: true } });
            return { automationPaused: Boolean(user?.automationPaused) };
        }
    );

    write(
        'update_automation_settings',
        'Pause or resume all automations globally (kill switch).',
        { paused: z.boolean() },
        async (input: any) => {
            const user = await prisma.user.update({
                where: { id: userId },
                data: { automationPaused: input.paused },
                select: { automationPaused: true },
            });
            return { automationPaused: user.automationPaused, _summary: user.automationPaused ? 'paused all automations' : 'resumed automations' };
        }
    );

    read(
        'eval_finscript',
        'Dry-run/rehearse a FinScript snippet against your ledger without writing any transactions.',
        {
            script: z.string().trim().min(1).max(20_000),
            variables: z.record(z.string(), z.union([z.string().max(200), z.number()])).optional(),
        },
        async (input: any) => {
            if (!isFinScript(input.script)) {
                throw new LedgerError(400, 'NOT_FINSCRIPT', 'Start the script with #finScript');
            }
            const syntax = checkFinScript(input.script);
            if (!syntax.ok) {
                throw new Error(syntax.error);
            }
            return rehearseFinScript(userId, input.script, { variables: input.variables ?? {} });
        }
    );

    write(
        'create_automation',
        'Create a FinScript automation (MANUAL, SCHEDULE, EVENT, or WEBHOOK). Always starts inactive unless is_active=true.',
        {
            name: z.string().trim().min(1).max(80),
            description: z.string().trim().max(500).optional(),
            trigger_type: triggerTypeSchema.optional(),
            trigger_config: z.record(z.string(), z.unknown()).optional(),
            script: z.string().trim().min(1).max(20_000),
            variables: z.record(z.string(), z.union([z.string().max(200), z.number()])).optional(),
            is_active: z.boolean().optional(),
        },
        async (input: any) => {
            const triggerType = input.trigger_type ?? 'MANUAL';
            const triggerConfig = (input.trigger_config ?? {}) as Record<string, unknown>;
            validateTrigger(triggerType, triggerConfig);
            if (!isFinScript(input.script)) {
                throw new LedgerError(400, 'NOT_FINSCRIPT', 'Start the script with #finScript');
            }
            const syntax = checkFinScript(input.script);
            if (!syntax.ok) throw new Error(syntax.error);
            const created = await prisma.automation.create({
                data: {
                    userId,
                    name: input.name,
                    description: input.description ?? null,
                    triggerType,
                    triggerConfig: triggerConfig as Prisma.InputJsonValue,
                    script: input.script,
                    variables: (input.variables ?? {}) as Prisma.InputJsonValue,
                    isActive: input.is_active === true,
                },
            });
            invalidateScheduleAutomationCache();
            return { ...serialise(created), _summary: `created automation ${created.name}` };
        }
    );

    write(
        'update_automation',
        'Update an existing FinScript automation.',
        {
            id: z.string().trim().min(1),
            name: z.string().trim().min(1).max(80).optional(),
            description: z.string().trim().max(500).nullable().optional(),
            trigger_type: triggerTypeSchema.optional(),
            trigger_config: z.record(z.string(), z.unknown()).optional(),
            script: z.string().trim().min(1).max(20_000).optional(),
            variables: z.record(z.string(), z.union([z.string().max(200), z.number()])).optional(),
            is_active: z.boolean().optional(),
        },
        async (input: any) => {
            const existing = await prisma.automation.findFirst({ where: { id: input.id, userId, archivedAt: null } });
            if (!existing) throw new LedgerError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
            const nextTriggerType = input.trigger_type ?? existing.triggerType;
            const nextTriggerConfig = (input.trigger_config ?? existing.triggerConfig ?? {}) as Record<string, unknown>;
            validateTrigger(nextTriggerType, nextTriggerConfig);
            if (input.script !== undefined) {
                if (!isFinScript(input.script)) throw new LedgerError(400, 'NOT_FINSCRIPT', 'Start the script with #finScript');
                const syntax = checkFinScript(input.script);
                if (!syntax.ok) throw new Error(syntax.error);
            }
            const updated = await prisma.automation.update({
                where: { id: existing.id },
                data: {
                    ...(input.name !== undefined ? { name: input.name } : {}),
                    ...(input.description !== undefined ? { description: input.description } : {}),
                    ...(input.trigger_type !== undefined ? { triggerType: nextTriggerType } : {}),
                    ...(input.trigger_config !== undefined ? { triggerConfig: nextTriggerConfig as Prisma.InputJsonValue } : {}),
                    ...(input.script !== undefined ? { script: input.script } : {}),
                    ...(input.variables !== undefined ? { variables: input.variables as Prisma.InputJsonValue } : {}),
                    ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
                },
            });
            invalidateScheduleAutomationCache();
            return { ...serialise(updated), _summary: `updated automation ${updated.name}` };
        }
    );

    write(
        'delete_automation',
        'Archive an automation so it stops running.',
        { id: z.string().trim().min(1) },
        async (input: any) => {
            const existing = await prisma.automation.findFirst({ where: { id: input.id, userId, archivedAt: null } });
            if (!existing) throw new LedgerError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
            await prisma.automation.update({ where: { id: existing.id }, data: { archivedAt: new Date(), isActive: false } });
            invalidateScheduleAutomationCache();
            return { deleted: existing.name, _summary: `archived automation ${existing.name}` };
        }
    );

    write(
        'run_automation_now',
        'Run a FinScript automation now (set dry_run=true to rehearse without posting).',
        {
            id: z.string().trim().min(1),
            dry_run: z.boolean().optional(),
        },
        async (input: any) => {
            const existing = await prisma.automation.findFirst({ where: { id: input.id, userId, archivedAt: null } });
            if (!existing) throw new LedgerError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
            const result = await runAutomation({
                automationId: existing.id,
                userId,
                trigger: input.dry_run ? 'DRY_RUN' : 'MANUAL',
                dryRun: input.dry_run === true,
            });
            return { ...result, _summary: `${input.dry_run ? 'dry-ran' : 'ran'} automation ${existing.name}` };
        }
    );

    read(
        'list_automation_runs',
        'List recent execution runs and logs for one automation.',
        {
            id: z.string().trim().min(1),
            limit: z.number().int().min(1).max(100).optional(),
        },
        async (input: any) => {
            const existing = await prisma.automation.findFirst({ where: { id: input.id, userId } });
            if (!existing) throw new LedgerError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
            const runs = await prisma.automationRun.findMany({
                where: { automationId: existing.id },
                orderBy: { createdAt: 'desc' },
                take: input.limit ?? 20,
            });
            return runs;
        }
    );
}
void encryptSecrets;
