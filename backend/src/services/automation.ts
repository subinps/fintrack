import crypto from 'node:crypto';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { onLedgerEvent, type LedgerEventType } from '../lib/events';
import { postTransaction, type TransactionStatusValue } from './ledger';
import { resolveAccountsOrThrow } from './account-resolver';
import { budgetOverview } from './budgets';
import { goalList } from './goals';
import { cardSummaries, loanSummaries } from './loans';
import { investmentAnalytics } from './investments';
import { computeNetWorth } from './networth';
import { createNotification } from './notifications';
import { parseTemplate, templateTotalPaise } from './recurring';
import {
    isFinScript,
    runFinScriptInWorker,
    type FinScriptCard,
    type FinScriptEnv,
    type FinScriptGoal,
    type FinScriptHolding,
    type FinScriptLoan,
    type FinScriptRecurring,
} from './finscript';

export const MAX_POSTS_PER_RUN = 100;
export const MAX_LOGS_PER_RUN = 200;
export const SCRIPT_TIMEOUT_MS = 5000;
export const MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
/** The interpreter's real guard rail: every statement and loop pass costs one step. */
export const MAX_STEPS_PER_RUN = 100_000;

export interface AutomationLine {
    account: string;
    amount: number | string;
}

export interface PendingPost {
    description: string;
    date?: string;
    status?: TransactionStatusValue;
    lines: { account: string; amountPaise: bigint }[];
}

export interface PlannedPost {
    description: string;
    date: string;
    lines: { account: string; amountPaise: number }[];
}

export interface RunResult {
    status: 'OK' | 'FAILED' | 'DRY_RUN' | 'SKIPPED';
    logs: string[];
    error: string | null;
    transactionIds: number[];
    durationMs: number;
    /** What a dry run would have posted. */
    planned: PlannedPost[];
}

const HKDF_INFO = Buffer.from('fynd-secrets-aes256gcm-v1', 'utf8');
const HKDF_SALT = Buffer.alloc(0);

function hkdfKey(secret: string): Buffer {
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), HKDF_SALT, HKDF_INFO, 32));
}

function primaryEncryptionKey(): Buffer {
    const ikm = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET;
    if (!ikm) {
        throw new Error('ENCRYPTION_KEY or JWT_SECRET environment variable must be configured');
    }
    return hkdfKey(ikm);
}

function candidateDecryptionKeys(): Buffer[] {
    const keys: Buffer[] = [];
    const seen = new Set<string>();
    const add = (buf: Buffer) => {
        const hex = buf.toString('hex');
        if (!seen.has(hex)) {
            seen.add(hex);
            keys.push(buf);
        }
    };

    if (process.env.ENCRYPTION_KEY) {
        add(hkdfKey(process.env.ENCRYPTION_KEY));
    }
    if (process.env.JWT_SECRET) {
        // Domain-separated HKDF fallback when ENCRYPTION_KEY is unset or newly introduced.
        add(hkdfKey(process.env.JWT_SECRET));
        // Legacy pre-HKDF SHA-256 derivation so existing encrypted DB rows remain readable.
        add(crypto.createHash('sha256').update(process.env.JWT_SECRET).digest());
    }
    return keys;
}

export function encryptSecrets(plain: Record<string, string>): { encryptedSecrets: string; secretsIv: string } {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', primaryEncryptionKey(), iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        encryptedSecrets: Buffer.concat([body, tag]).toString('base64'),
        secretsIv: iv.toString('base64'),
    };
}

export function decryptSecrets(encrypted: string | null, iv: string | null): Record<string, string> {
    if (!encrypted || !iv) return {};
    const keys = candidateDecryptionKeys();
    if (keys.length === 0) {
        logger.error('cannot decrypt secrets: ENCRYPTION_KEY or JWT_SECRET must be set');
        return {};
    }
    try {
        const raw = Buffer.from(encrypted, 'base64');
        const ivBuf = Buffer.from(iv, 'base64');
        const tag = raw.subarray(raw.length - 16);
        const body = raw.subarray(0, raw.length - 16);

        let lastError: unknown;
        for (const key of keys) {
            try {
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, ivBuf);
                decipher.setAuthTag(tag);
                const plain = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
                return JSON.parse(plain);
            } catch (err) {
                lastError = err;
            }
        }
        throw lastError;
    } catch (error) {
        logger.error({ err: error }, 'could not decrypt automation secrets');
        return {};
    }
}

async function accountSnapshot(userId: string) {
    const accounts = await prisma.account.findMany({
        where: { userId },
        select: { id: true, name: true, type: true, subType: true },
        orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
    const grouped = await prisma.transactionSplit.groupBy({
        by: ['accountId'],
        where: { account: { userId }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    const balances = new Map(grouped.map((row) => [row.accountId, row._sum.amount ?? 0n]));
    return accounts.map((account) => {
        const raw = balances.get(account.id) ?? 0n;
        const natural = account.type === 'ASSET' || account.type === 'EXPENSE' ? raw : -raw;
        return { ...account, balancePaise: Number(natural) };
    });
}

async function transactionSnapshot(userId: string, days = 90) {
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await prisma.transaction.findMany({
        where: { userId, status: 'COMPLETED', deletedAt: null, date: { gte: since } },
        orderBy: { date: 'desc' },
        take: 500,
        select: {
            id: true,
            date: true,
            description: true,
            splits: { select: { amount: true, account: { select: { name: true } } } },
        },
    });
    return rows.map((row) => ({
        id: row.id,
        date: row.date.toISOString().slice(0, 10),
        description: row.description,
        lines: row.splits.map((split) => ({ account: split.account.name, amountPaise: Number(split.amount) })),
    }));
}

export interface WealthSnapshot {
    goals: FinScriptGoal[];
    loans: FinScriptLoan[];
    cards: FinScriptCard[];
    investments: FinScriptHolding[];
    recurring: FinScriptRecurring[];
    netWorth: { assetsPaise: number; liabilitiesPaise: number; netWorthPaise: number } | null;
}

const dayIso = (date: Date | null | undefined) => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Everything a script can read about wealth beyond the ledger itself: goals,
 * loans, cards, holdings, recurring rules and net worth. A failing domain query
 * must not fail the run, so each one falls back to an empty list.
 */
async function wealthSnapshot(userId: string, now: Date): Promise<WealthSnapshot> {
    const [goals, loans, cards, investments, netWorth, rules, accounts] = await Promise.all([
        goalList(userId, now).catch(() => []),
        loanSummaries(userId).catch(() => []),
        cardSummaries(userId).catch(() => []),
        investmentAnalytics(userId, now).catch(() => null),
        computeNetWorth(userId).catch(() => null),
        prisma.recurringRule
            .findMany({
                where: { userId, deletedAt: null },
                select: { name: true, template: true, rrule: true, nextRunAt: true, isActive: true },
                orderBy: { nextRunAt: 'asc' },
                take: 100,
            })
            .catch(() => []),
        prisma.account.findMany({ where: { userId }, select: { id: true, name: true, type: true } }).catch(() => []),
    ]);

    const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
    const assetIds = new Set(accounts.filter((account) => account.type === 'ASSET').map((account) => account.id));

    const recurring: FinScriptRecurring[] = [];
    for (const rule of rules) {
        try {
            const template = parseTemplate(rule.template);
            const cashDelta = template.lines
                .filter((line) => assetIds.has(line.accountId))
                .reduce((sum, line) => sum + BigInt(line.amountPaise), 0n);
            const firstAccount = template.lines[0] ? accountNames.get(template.lines[0].accountId) ?? null : null;
            recurring.push({
                name: rule.name,
                amountPaise: Number(cashDelta !== 0n ? cashDelta : templateTotalPaise(template)),
                frequency: /FREQ=DAILY/i.test(rule.rrule)
                    ? 'DAILY'
                    : /FREQ=WEEKLY/i.test(rule.rrule)
                      ? 'WEEKLY'
                      : /FREQ=YEARLY/i.test(rule.rrule)
                        ? 'YEARLY'
                        : 'MONTHLY',
                nextDate: dayIso(rule.nextRunAt) ?? '',
                account: firstAccount,
                active: rule.isActive,
            });
        } catch {
            // A rule with a template we cannot read is simply left out.
        }
    }

    return {
        goals: goals.map((goal) => ({
            name: goal.name,
            targetPaise: Number(goal.targetAmount),
            savedPaise: Number(goal.savedPaise),
            remainingPaise: Number(goal.remainingPaise),
            percentComplete: goal.percentComplete,
            status: goal.status,
            targetDate: dayIso(goal.targetDate),
            monthsLeft: goal.monthsLeft,
            requiredMonthlyPaise: goal.requiredMonthlyPaise === null ? null : Number(goal.requiredMonthlyPaise),
            account: goal.linkedAccountName,
        })),
        loans: loans.map((loan) => ({
            name: loan.name,
            principalPaise: Number(loan.principal),
            outstandingPaise: Number(loan.outstanding),
            interestRate: loan.interestRate ?? 0,
            emiPaise: Number(loan.emi),
            monthsRemaining: loan.monthsRemaining ?? 0,
            nextDue: loan.nextDue,
            daysToDue: loan.daysToDue,
            progressPercent: loan.progressPercent,
        })),
        cards: cards.map((card) => ({
            name: card.name,
            outstandingPaise: Number(card.outstanding),
            creditLimitPaise: Number(card.creditLimit ?? 0),
            availablePaise: Number(card.available ?? 0),
            utilisationPercent: card.utilisationPercent ?? 0,
            minimumDuePaise: Number(card.minimumDue ?? 0),
            nextDue: card.nextDue,
            daysToDue: card.daysToDue,
        })),
        investments: (investments?.holdings ?? []).map((holding) => ({
            name: holding.name,
            symbol: holding.symbol ?? '',
            units: holding.units,
            investedPaise: Number(holding.invested),
            valuePaise: Number(holding.marketValue),
            gainPaise: Number(holding.unrealised),
            gainPercent: holding.unrealisedPercent ?? 0,
            weightPercent: holding.weightPercent,
        })),
        recurring,
        netWorth: netWorth
            ? { assetsPaise: netWorth.assets, liabilitiesPaise: netWorth.liabilities, netWorthPaise: netWorth.netWorth }
            : null,
    };
}

export interface ScriptContext {
    vars: Record<string, string | number>;
    secrets: Record<string, string>;
    accounts: { name: string; type: string; subType: string | null; balancePaise: number }[];
    budgets: FinScriptEnv['budgets'];
    transactions: FinScriptEnv['transactions'];
    event: FinScriptEnv['event'];
    today: string;
}

/** Assembles the finScript environment shared by a real run and a rehearsal. */
export function buildScriptEnv(
    context: ScriptContext,
    wealth: WealthSnapshot,
    hooks: { log: (message: string) => void; post: FinScriptEnv['post']; notify?: FinScriptEnv['notify'] }
): FinScriptEnv {
    const triggeredTx =
        context.event.transaction !== undefined
            ? context.event.transaction
            : context.event.transactionId != null
              ? (context.transactions.find((row) => row.id === context.event.transactionId) ?? null)
              : null;
    return {
        vars: context.vars,
        secrets: context.secrets,
        accounts: context.accounts.map((account) => ({
            name: account.name,
            type: account.type,
            subType: account.subType ?? '',
            balancePaise: account.balancePaise,
        })),
        budgets: context.budgets,
        transactions: context.transactions,
        event: { ...context.event, transaction: triggeredTx },
        today: context.today,
        goals: wealth.goals,
        loans: wealth.loans,
        cards: wealth.cards,
        investments: wealth.investments,
        recurring: wealth.recurring,
        netWorth: wealth.netWorth ?? undefined,
        log: hooks.log,
        post: hooks.post,
        notify: hooks.notify,
    };
}

export interface RunOptions {
    automationId: string;
    userId: string;
    trigger?: string;
    dryRun?: boolean;
    now?: Date;
    /** Present for EVENT triggered runs, so a script can react to the entry that fired it. */
    event?: { type: string; transactionId?: number };
}

interface AutomationForRun {
    id: string;
    userId: string;
    name: string;
    script: string;
    variables: unknown;
    triggerConfig: unknown;
    encryptedSecrets: string | null;
    secretsIv: string | null;
    isActive: boolean;
    archivedAt: Date | null;
}

/**
 * Executes one automation through the bounded `finScript` interpreter (no file
 * system or network access; capped source size, nesting depth, string/array
 * growth, step budget, and wall-clock time). Legacy JS scripts outside `#finScript`
 * are also dispatched synchronously under host data helpers, and every write
 * goes through LedgerService so a script cannot produce an unbalanced entry.
 */
export async function runAutomation(options: RunOptions): Promise<RunResult> {
    const started = Date.now();
    const now = options.now ?? new Date();
    const dryRun = options.dryRun ?? false;

    const automation = (await prisma.automation.findFirst({
        where: { id: options.automationId, userId: options.userId },
    })) as AutomationForRun | null;

    if (!automation || automation.archivedAt) {
        return { status: 'SKIPPED', logs: [], error: 'Automation not found', transactionIds: [], durationMs: 0, planned: [] };
    }

    const user = await prisma.user.findUnique({ where: { id: options.userId }, select: { automationPaused: true } });
    if (user?.automationPaused) {
        return { status: 'SKIPPED', logs: [], error: 'Automation is paused', transactionIds: [], durationMs: 0, planned: [] };
    }
    // A dry run writes nothing, so drafts may be rehearsed before they are switched on.
    if (!automation.isActive && !options.dryRun) {
        return { status: 'SKIPPED', logs: [], error: 'Automation is paused', transactionIds: [], durationMs: 0, planned: [] };
    }

    const [accounts, transactions, budgets] = await Promise.all([
        accountSnapshot(options.userId),
        transactionSnapshot(options.userId),
        budgetOverview(options.userId, now),
    ]);

    let eventPayload: FinScriptEnv['event'] = options.event ?? { type: 'MANUAL' };
    if (options.event?.transactionId != null && !transactions.some((row) => row.id === options.event!.transactionId)) {
        const triggeredRow = await prisma.transaction.findFirst({
            where: { id: options.event.transactionId, userId: options.userId, deletedAt: null },
            select: {
                id: true,
                date: true,
                description: true,
                splits: { select: { amount: true, account: { select: { name: true } } } },
            },
        });
        if (triggeredRow) {
            eventPayload = {
                ...options.event,
                transaction: {
                    id: triggeredRow.id,
                    date: triggeredRow.date.toISOString().slice(0, 10),
                    description: triggeredRow.description,
                    lines: triggeredRow.splits.map((split) => ({
                        account: split.account.name,
                        amountPaise: Number(split.amount),
                    })),
                },
            };
        }
    }

    const budgetStatuses = budgets.map((budget) => ({
        name: budget.name,
        period: budget.period,
        spentPaise: Number(budget.totalSpentPaise),
        limitPaise: Number(budget.totalLimitPaise),
        remainingPaise: Number(budget.totalRemainingPaise),
        percentUsed: budget.percentUsed,
        daysLeft: budget.daysLeft,
        pace: budget.pace,
    }));

    const logs: string[] = [];
    const pending: PendingPost[] = [];
    const notifications: { title: string; message: string }[] = [];
    // Scope EVENT runs per event + transactionId so multiple expenses in the same hour each run.
    const runKey = options.event
        ? options.event.transactionId != null
            ? `${automation.id}:tx:${options.event.transactionId}`
            : `${automation.id}:${options.event.type}:${now.getTime()}`
        : `${automation.id}:${now.toISOString().slice(0, 13)}`;
    let failure: string | null = null;

    if (!isFinScript(automation.script)) {
        failure = 'Start the script with #finScript on the first line — finScript is the only automation language now.';
    } else {
        const wealth = await wealthSnapshot(options.userId, now);
        const result = await runFinScriptInWorker(
            automation.script,
            buildScriptEnv(
                {
                    vars: (automation.variables ?? {}) as Record<string, string | number>,
                    secrets: decryptSecrets(automation.encryptedSecrets, automation.secretsIv),
                    accounts,
                    budgets: budgetStatuses,
                    transactions,
                    event: eventPayload,
                    today: now.toISOString().slice(0, 10),
                },
                wealth,
                {
                    log: (message) => {
                        if (logs.length < MAX_LOGS_PER_RUN) logs.push(message);
                    },
                    post: (entry) => {
                        if (pending.length >= MAX_POSTS_PER_RUN) return;
                        pending.push({
                            description: entry.description,
                            date: entry.date,
                            status: (entry.status as PendingPost['status']) ?? undefined,
                            lines: entry.lines,
                        });
                    },
                    notify: (entry) => {
                        if (notifications.length < 20) notifications.push(entry);
                    },
                }
            )
        );
        if (result.error) failure = result.error;
    }

    const transactionIds: number[] = [];
    if (!failure && !dryRun) {
        try {
            const selectors = [...new Set(pending.flatMap((entry) => entry.lines.map((line) => line.account)))];
            const accounts = await resolveAccountsOrThrow(options.userId, selectors);
            for (const [index, entry] of pending.entries()) {
                const lineInputs = entry.lines.map((line) => {
                    const account = accounts.get(line.account);
                    if (!account) throw new Error(`No account matches "${line.account}".`);
                    return { accountId: account.id, amount: line.amountPaise };
                });
                const created = await postTransaction({
                    userId: options.userId,
                    description: entry.description,
                    date: entry.date ?? now.toISOString().slice(0, 10),
                    lines: lineInputs,
                    status: entry.status ?? 'COMPLETED',
                    source: 'AUTOMATION',
                    sourceId: automation.id,
                    idempotencyKey: `automation:${runKey}:${index}`,
                    actor: 'AUTOMATION',
                });
                transactionIds.push(created.id);
            }
        } catch (error) {
            failure = error instanceof Error ? error.message : String(error);
        }
    }

    if (!failure) {
        for (const entry of notifications) {
            await createNotification({
                userId: options.userId,
                type: 'AUTOMATION',
                title: entry.title,
                body: entry.message,
                href: '/?tab=automations',
            }).catch((error: unknown) => {
                logger.warn({ err: error }, 'could not store automation notification');
            });
        }
    }

    const durationMs = Date.now() - started;
    const status: RunResult['status'] = dryRun && !failure ? 'DRY_RUN' : failure ? 'FAILED' : 'OK';

    await prisma.automationRun
        .create({
            data: {
                automationId: automation.id,
                runDate: new Date(now.toISOString().slice(0, 10)),
                isDryRun: dryRun,
                trigger: options.trigger ?? 'MANUAL',
                status,
                logs: [...logs, ...(dryRun ? pending.map((entry) => `would post: ${entry.description}`) : [])],
                error: failure,
                transactionIds,
                durationMs,
            },
        })
        .catch(async (error: { code?: string }) => {
            if (error.code === 'P2002') return;
            throw error;
        });

    if (!dryRun) {
        await prisma.automation.update({
            where: { id: automation.id },
            data: {
                lastRunAt: now,
                failCount: failure ? { increment: 1 } : 0,
                ...(failure && (await failCountOf(automation.id)) >= 3 ? { isActive: false } : {}),
            },
        });
    }

    const planned = pending.map((entry) => ({
        description: entry.description,
        date: entry.date ?? now.toISOString().slice(0, 10),
        lines: entry.lines.map((line) => ({ account: line.account, amountPaise: Number(line.amountPaise) })),
    }));

    return {
        status,
        logs: dryRun ? [...logs, ...planned.map((entry) => `would post: ${entry.description}`)] : logs,
        error: failure,
        transactionIds,
        durationMs,
        planned,
    };
}

async function failCountOf(automationId: string) {
    const row = await prisma.automation.findUnique({ where: { id: automationId }, select: { failCount: true } });
    return (row?.failCount ?? 0) + 1;
}

export function shouldRunCron(expression: string, date: Date): boolean {
    const parts = expression.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
    const match = (field: string, value: number, max: number) => {
        if (field === '*') return true;
        for (const chunk of field.split(',')) {
            const stepMatch = chunk.match(/^(?:\*|(\d+))\/(\d+)$/);
            if (stepMatch) {
                const start = stepMatch[1] ? Number(stepMatch[1]) : 0;
                if (value >= start && (value - start) % Number(stepMatch[2]) === 0) return true;
                continue;
            }
            const rangeMatch = chunk.match(/^(\d+)-(\d+)$/);
            if (rangeMatch) {
                if (value >= Number(rangeMatch[1]) && value <= Number(rangeMatch[2])) return true;
                continue;
            }
            if (Number(chunk) === value) return true;
        }
        return value >= 0 && value <= max ? false : false;
    };
    return (
        match(minute, date.getUTCMinutes(), 59) &&
        match(hour, date.getUTCHours(), 23) &&
        match(dayOfMonth, date.getUTCDate(), 31) &&
        match(month, date.getUTCMonth() + 1, 12) &&
        match(dayOfWeek, date.getUTCDay(), 6)
    );
}

export function isCronExpression(expression: string): boolean {
    const parts = expression.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    return parts.every((part) => /^[\d*,\-/]+$/.test(part));
}

export interface RehearsalResult {
    logs: string[];
    error: string | null;
    planned: PlannedPost[];
    notifications: { title: string; message: string }[];
}

/**
 * Runs a script against the user's real data and reports what it would post,
 * without writing anything. Used by the in-app rehearsal and the manual's
 * sandbox; secrets are never exposed here.
 */
export async function rehearseFinScript(
    userId: string,
    script: string,
    options: { now?: Date; variables?: Record<string, string | number>; event?: { type: string; transactionId?: number } } = {}
): Promise<RehearsalResult> {
    const now = options.now ?? new Date();
    const [accounts, transactions, budgets, wealth] = await Promise.all([
        accountSnapshot(userId),
        transactionSnapshot(userId),
        budgetOverview(userId, now),
        wealthSnapshot(userId, now),
    ]);
    const planned: PendingPost[] = [];
    const notified: { title: string; message: string }[] = [];
    const result = await runFinScriptInWorker(
        script,
        buildScriptEnv(
            {
                vars: options.variables ?? {},
                secrets: {},
                accounts,
                budgets: budgets.map((budget) => ({
                    name: budget.name,
                    period: budget.period,
                    spentPaise: Number(budget.totalSpentPaise),
                    limitPaise: Number(budget.totalLimitPaise),
                    remainingPaise: Number(budget.totalRemainingPaise),
                    percentUsed: budget.percentUsed,
                    daysLeft: budget.daysLeft,
                    pace: budget.pace,
                })),
                transactions,
                event: options.event ?? { type: 'MANUAL' },
                today: now.toISOString().slice(0, 10),
            },
            wealth,
            {
                log: () => {},
                post: (entry) => {
                    if (planned.length >= MAX_POSTS_PER_RUN) return;
                    planned.push({
                        description: entry.description,
                        date: entry.date,
                        status: (entry.status as PendingPost['status']) ?? undefined,
                        lines: entry.lines,
                    });
                },
                notify: (entry) => {
                    notified.push(entry);
                },
            }
        )
    );
    return {
        logs: result.logs,
        error: result.error,
        notifications: notified,
        planned: planned.map((entry) => ({
            description: entry.description,
            date: entry.date ?? now.toISOString().slice(0, 10),
            lines: entry.lines.map((line) => ({ account: line.account, amountPaise: Number(line.amountPaise) })),
        })),
    };
}

let scheduleSweepCache: { hasAny: boolean; checkedAt: number } | null = null;
const SCHEDULE_CACHE_TTL_MS = 120_000;

export function invalidateScheduleAutomationCache(): void {
    scheduleSweepCache = null;
}

/** Every minute: run the schedule-triggered automations that are due now. */
export async function runAutomationSweep(
    now: Date = new Date(),
    options?: { bypassCache?: boolean; userId?: string }
): Promise<{ ran: number; failed: number }> {
    const userId = options?.userId;
    const cached = scheduleSweepCache;
    if (!userId && !options?.bypassCache && cached && !cached.hasAny && now.getTime() - cached.checkedAt < SCHEDULE_CACHE_TTL_MS) {
        return { ran: 0, failed: 0 };
    }

    const automations = await prisma.automation.findMany({
        where: {
            ...(userId ? { userId } : {}),
            isActive: true,
            archivedAt: null,
            triggerType: 'SCHEDULE',
        },
        select: { id: true, userId: true, triggerConfig: true },
    });
    if (!userId) {
        scheduleSweepCache = { hasAny: automations.length > 0, checkedAt: now.getTime() };
    }
    if (automations.length === 0) return { ran: 0, failed: 0 };

    let ran = 0;
    let failed = 0;
    for (const automation of automations) {
        const config = (automation.triggerConfig ?? {}) as { cron?: string };
        if (!config.cron || !shouldRunCron(config.cron, now)) continue;
        try {
            const result = await runAutomation({ automationId: automation.id, userId: automation.userId, trigger: 'SCHEDULE', now });
            ran += 1;
            if (result.status === 'FAILED') failed += 1;
        } catch (error) {
            failed += 1;
            logger.error({ err: error, automationId: automation.id }, 'automation run failed');
        }
    }
    return { ran, failed };
}

/** Ledger-event triggered automations, called from the ledger event bus. */
export async function runEventAutomations(userId: string, event: { type: LedgerEventType; transactionId?: number }) {
    const automations = await prisma.automation.findMany({
        where: { userId, isActive: true, archivedAt: null, triggerType: 'EVENT' },
        select: { id: true, triggerConfig: true },
    });
    for (const automation of automations) {
        const config = (automation.triggerConfig ?? {}) as { events?: string[] };
        if (!config.events?.includes(event.type)) continue;
        await runAutomation({
            automationId: automation.id,
            userId,
            trigger: `EVENT:${event.type}`,
            event: { type: event.type, transactionId: event.transactionId },
        }).catch((error) => logger.error({ err: error, automationId: automation.id }, 'event automation failed'));
    }
}

/** Subscribe the automation engine to the ledger bus; call once when the API boots. */
export function registerAutomationEventHandlers(): void {
    onLedgerEvent((event) => {
        // Prevent feedback loops when an automation posts a transaction of its own.
        if (event.actor === 'AUTOMATION') return;
        void runEventAutomations(event.userId, { type: event.type, transactionId: event.transactionId });
    });
}
