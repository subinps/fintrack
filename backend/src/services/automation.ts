import crypto from 'node:crypto';
import { prisma } from '../lib/prisma';
import { DEFAULT_USER_TIMEZONE, normalizeTimeZone, zonedDayKey } from '../lib/dates';
import { logger } from '../lib/logger';
import { onLedgerEvent, type LedgerEventType } from '../lib/events';
import { parseDecimalToPaise } from '../lib/money';
import { overdraftWarnings, postTransaction, type TransactionStatusValue } from './ledger';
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
    /** True when every post already existed under this run's idempotency keys. */
    deduplicated?: boolean;
    /** True when some entries posted before a later one failed. */
    partial?: boolean;
    /** Entries newly posted by this run (excludes deduplicated ones). */
    postedCount?: number;
}

const HKDF_INFO = Buffer.from('fynd-secrets-aes256gcm-v1', 'utf8');
const HKDF_SALT = Buffer.alloc(0);

function hkdfKey(secret: string): Buffer {
    return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), HKDF_SALT, HKDF_INFO, 32));
}

/**
 * Secrets encryption: AES-256-GCM with HKDF-SHA256, now with
 *  - AAD binding each ciphertext to its record context (`user:<id>`,
 *    `automation:<id>`, `webhook:<id>`...), so a ciphertext copied into
 *    another row fails decryption instead of swapping credentials;
 *  - key versioning: ciphertexts carry `v2:<keyId>:` and retired keys stay
 *    decryptable via ENCRYPTION_KEY_PREVIOUS="oldId:oldKey,..." during rotation;
 *  - loud failure: decrypt errors throw SecretsDecryptError and log an
 *    alertable line instead of silently returning {}.
 * Legacy v1 ciphertexts (no prefix, no AAD) still decrypt.
 */
export class SecretsDecryptError extends Error {
    constructor(message = 'Stored secrets could not be decrypted') {
        super(message);
        this.name = 'SecretsDecryptError';
    }
}

function keyRing(): Map<string, Buffer> {
    const ikm = process.env.ENCRYPTION_KEY;
    if (!ikm) {
        throw new Error('ENCRYPTION_KEY environment variable is required');
    }
    const ring = new Map<string, Buffer>();
    ring.set(currentKeyId(), hkdfKey(ikm));
    for (const entry of (process.env.ENCRYPTION_KEY_PREVIOUS ?? '').split(',')) {
        const trimmed = entry.trim();
        if (!trimmed) continue;
        const sep = trimmed.indexOf(':');
        if (sep > 0) ring.set(trimmed.slice(0, sep), hkdfKey(trimmed.slice(sep + 1)));
    }
    return ring;
}

function currentKeyId(): string {
    return (process.env.ENCRYPTION_KEY_ID ?? 'v1').trim() || 'v1';
}

function encryptionKey(): Buffer {
    return keyRing().get(currentKeyId())!;
}

const aadFor = (context: string) => Buffer.from(`fynd-secrets:${context}`, 'utf8');

export function encryptSecrets(
    plain: Record<string, string>,
    context = 'global',
): { encryptedSecrets: string; secretsIv: string } {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
    cipher.setAAD(aadFor(context));
    const body = Buffer.concat([cipher.update(JSON.stringify(plain), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        encryptedSecrets: `v2:${currentKeyId()}:${Buffer.concat([body, tag]).toString('base64')}`,
        secretsIv: iv.toString('base64'),
    };
}

function tryDecrypt(key: Buffer, ivBuf: Buffer, raw: Buffer, aad: Buffer | null): string {
    const tag = raw.subarray(raw.length - 16);
    const body = raw.subarray(0, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, ivBuf, { authTagLength: 16 });
    if (aad) decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

export function decryptSecrets(
    encrypted: string | null,
    iv: string | null,
    context = 'global',
): Record<string, string> {
    if (!encrypted || !iv) return {};
    try {
        const ivBuf = Buffer.from(iv, 'base64');
        const v2 = /^v2:([^:]+):(.+)$/.exec(encrypted);
        if (v2) {
            const key = keyRing().get(v2[1]);
            if (!key) throw new Error(`unknown encryption key id ${v2[1]}`);
            const raw = Buffer.from(v2[2], 'base64');
            return JSON.parse(tryDecrypt(key, ivBuf, raw, aadFor(context)));
        }
        // Legacy v1: no key id, no AAD. Try every key in the ring.
        const raw = Buffer.from(encrypted, 'base64');
        let lastError: unknown = null;
        for (const key of keyRing().values()) {
            try {
                return JSON.parse(tryDecrypt(key, ivBuf, raw, null));
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError instanceof Error ? lastError : new Error('decrypt failed');
    } catch (error) {
        logger.error(
            { err: error, context, alert: 'secrets_decrypt_failed' },
            'could not decrypt encrypted secrets',
        );
        throw new SecretsDecryptError();
    }
}

/** Tries several AAD contexts (record id first, then owner) for migrated rows. */
export function decryptSecretsAny(
    encrypted: string | null,
    iv: string | null,
    contexts: string[],
): Record<string, string> {
    if (!encrypted || !iv) return {};
    let lastError: unknown = null;
    for (const context of contexts) {
        try {
            return decryptSecrets(encrypted, iv, context);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError instanceof Error ? lastError : new SecretsDecryptError();
}

/** Single-value variant for AES-256-GCM encrypted webhook signing secrets. */
export function encryptSecretValue(value: string, context: string): { encrypted: string; iv: string } {
    const { encryptedSecrets, secretsIv } = encryptSecrets({ value }, context);
    return { encrypted: encryptedSecrets, iv: secretsIv };
}

export function decryptSecretValue(encrypted: string, iv: string | null, context: string): string {
    if (!iv) throw new SecretsDecryptError();
    const out = decryptSecrets(encrypted, iv, context);
    if (typeof out.value !== 'string') throw new SecretsDecryptError();
    return out.value;
}

async function accountSnapshot(userId: string) {
    const accounts = await prisma.account.findMany({
        where: { userId, deletedAt: null },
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
 * Loan/card/investment summaries carry rupee decimal strings (formatPaise output).
 * FinScript *Paise fields must be true paise, so convert exactly instead of
 * Number()-ing the rupee text (which understated every amount 100x).
 */
export function paiseFromRupeeString(value: string | null | undefined): number {
    if (value == null || value === '') return 0;
    try {
        return Number(parseDecimalToPaise(value));
    } catch {
        return 0;
    }
}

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
        prisma.account.findMany({ where: { userId, deletedAt: null }, select: { id: true, name: true, type: true } }).catch(() => []),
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
            principalPaise: paiseFromRupeeString(loan.principal),
            outstandingPaise: paiseFromRupeeString(loan.outstanding),
            interestRate: loan.interestRate ?? 0,
            emiPaise: paiseFromRupeeString(loan.emi),
            monthsRemaining: loan.monthsRemaining ?? 0,
            nextDue: loan.nextDue,
            daysToDue: loan.daysToDue,
            progressPercent: loan.progressPercent,
        })),
        cards: cards.map((card) => ({
            name: card.name,
            outstandingPaise: paiseFromRupeeString(card.outstanding),
            creditLimitPaise: paiseFromRupeeString(card.creditLimit),
            availablePaise: paiseFromRupeeString(card.available),
            utilisationPercent: card.utilisationPercent ?? 0,
            minimumDuePaise: paiseFromRupeeString(card.minimumDue),
            statementDate: card.statementDate,
            statementBalancePaise: card.statementBalance !== null ? paiseFromRupeeString(card.statementBalance) : null,
            statementDuePaise: paiseFromRupeeString(card.statementDue),
            unbilledPaise: paiseFromRupeeString(card.unbilled),
            nextDue: card.nextDue,
            daysToDue: card.daysToDue,
        })),
        investments: (investments?.holdings ?? []).map((holding) => ({
            name: holding.name,
            symbol: holding.symbol ?? '',
            units: holding.units,
            investedPaise: paiseFromRupeeString(holding.invested),
            valuePaise: paiseFromRupeeString(holding.marketValue),
            gainPaise: paiseFromRupeeString(holding.unrealised),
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
    /** For SCHEDULE runs: the cron minute this run is for (catch-up safe). */
    scheduledFor?: Date;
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

    const user = await prisma.user.findUnique({
        where: { id: options.userId },
        select: { automationPaused: true, timezone: true },
    });
    if (user?.automationPaused) {
        return { status: 'SKIPPED', logs: [], error: 'Automation is paused', transactionIds: [], durationMs: 0, planned: [] };
    }
    const userTimeZone = normalizeTimeZone(user?.timezone ?? DEFAULT_USER_TIMEZONE);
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
    // Idempotency scope per trigger kind:
    // - EVENT: one run per (automation, event type, transaction) so a create+complete
    //   flow cannot double-post, while distinct events still each run.
    // - SCHEDULE: one run per scheduled minute, so sweep retries dedupe but a
    //   minutely cron still posts every minute.
    // - MANUAL/WEBHOOK: a fresh nonce per invocation, so two runs in the same hour
    //   both post instead of the second silently deduplicating.
    const trigger = options.trigger ?? (options.event ? `EVENT:${options.event.type}` : 'MANUAL');
    const minuteKey = (date: Date) => date.toISOString().slice(0, 16);
    const runKey = options.event
        ? `${automation.id}:event:${options.event.type}:tx:${options.event.transactionId ?? 'none'}`
        : trigger === 'SCHEDULE'
          ? `${automation.id}:schedule:${minuteKey(options.scheduledFor ?? now)}`
          : `${automation.id}:${trigger.toLowerCase()}:${crypto.randomUUID()}`;
    let failure: string | null = null;
    let truncatedPosts = 0;

    if (!isFinScript(automation.script)) {
        failure = 'Start the script with #finScript on the first line - finScript is the only automation language now.';
    } else {
        const wealth = await wealthSnapshot(options.userId, now);
        const result = await runFinScriptInWorker(
            automation.script,
            buildScriptEnv(
                {
                    vars: (automation.variables ?? {}) as Record<string, string | number>,
                    secrets: decryptSecretsAny(automation.encryptedSecrets, automation.secretsIv, [`automation:${automation.id}`, `user:${automation.userId}`, 'global']),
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
                        if (pending.length >= MAX_POSTS_PER_RUN) {
                            truncatedPosts += 1;
                            return;
                        }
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
    if (!failure && truncatedPosts > 0) {
        failure = `Script tried to post ${pending.length + truncatedPosts} entries; the limit is ${MAX_POSTS_PER_RUN} per run. Nothing was posted.`;
    }
    if (!failure) {
        failure = validatePendingPosts(pending);
    }

    const transactionIds: number[] = [];
    let dedupedPosts = 0;
    if (!failure && !dryRun) {
        try {
            const selectors = [...new Set(pending.flatMap((entry) => entry.lines.map((line) => line.account)))];
            const accounts = await resolveAccountsOrThrow(options.userId, selectors, { write: true });
            // Posts that already exist under this run's keys (sweep retry, duplicate
            // event delivery) are reported as deduplicated instead of re-posted.
            const existing = await prisma.transaction.findMany({
                where: { userId: options.userId, idempotencyKey: { in: pending.map((_, index) => `automation:${runKey}:${index}`) } },
                select: { id: true, idempotencyKey: true },
            });
            const existingByKey = new Map(existing.map((row) => [row.idempotencyKey, row.id]));
            for (const [index, entry] of pending.entries()) {
                const priorId = existingByKey.get(`automation:${runKey}:${index}`);
                if (priorId != null) {
                    dedupedPosts += 1;
                    transactionIds.push(priorId);
                    continue;
                }
                const lineInputs = entry.lines.map((line) => {
                    const account = accounts.get(line.account);
                    if (!account) throw new Error(`No account matches "${line.account}".`);
                    return { accountId: account.id, amount: line.amountPaise };
                });
                const warnings =
                    (entry.status ?? 'COMPLETED') === 'COMPLETED'
                        ? await overdraftWarnings(prisma, options.userId, lineInputs)
                        : [];
                const created = await postTransaction({
                    userId: options.userId,
                    description: entry.description,
                    date: entry.date ?? zonedDayKey(now, userTimeZone),
                    timeZone: userTimeZone,
                    lines: lineInputs,
                    status: entry.status ?? 'COMPLETED',
                    source: 'AUTOMATION',
                    sourceId: automation.id,
                    idempotencyKey: `automation:${runKey}:${index}`,
                    actor: 'AUTOMATION',
                    // Standing user-authored instruction, like a recurring
                    // template: post and let the run log carry any warning
                    // instead of failing on the overdraft confirmation.
                    confirmOverdraft: true,
                });
                for (const warning of warnings) {
                    const balance = (Number(warning.balanceAfterPaise) / 100).toLocaleString('en-IN', {
                        style: 'currency',
                        currency: 'INR',
                    });
                    if (logs.length < MAX_LOGS_PER_RUN) {
                        logs.push(`warning: "${warning.accountName}" went to ${balance} after "${entry.description}"`);
                    }
                }
                transactionIds.push(created.id);
            }
        } catch (error) {
            failure = error instanceof Error ? error.message : String(error);
        }
    }

    const deduplicated = pending.length > 0 && dedupedPosts === pending.length;
    const partial = failure !== null && transactionIds.length > dedupedPosts;
    if (!failure && !deduplicated) {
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

    if (partial && !dryRun) {
        await createNotification({
            userId: options.userId,
            type: 'AUTOMATION_FAILED',
            title: `Automation "${automation.name}" partially completed`,
            body: `${transactionIds.length - dedupedPosts} of ${pending.length} entries posted before an error: ${failure}`,
            href: '/?tab=automations',
        }).catch((error: unknown) => {
            logger.warn({ err: error }, 'could not store automation partial-failure notification');
        });
    }

    const durationMs = Date.now() - started;
    const status: RunResult['status'] = dryRun && !failure ? 'DRY_RUN' : failure ? 'FAILED' : 'OK';

    await prisma.automationRun
        .create({
            data: {
                automationId: automation.id,
                runDate: new Date(now.toISOString().slice(0, 10)),
                isDryRun: dryRun,
                trigger,
                status,
                logs: [
                    ...(trigger === 'SCHEDULE' ? [`scheduledFor=${(options.scheduledFor ?? now).toISOString()}`] : []),
                    ...(deduplicated ? ['deduplicated: posts already existed for this run'] : []),
                    ...logs,
                    ...(dryRun ? pending.map((entry) => `would post: ${entry.description}`) : []),
                ],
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
        const newFailCount = failure ? await failCountOf(automation.id) : 0;
        const disabling = failure !== null && newFailCount >= 3;
        await prisma.automation.update({
            where: { id: automation.id },
            data: {
                lastRunAt: now,
                failCount: failure ? { increment: 1 } : 0,
                ...(disabling ? { isActive: false } : {}),
            },
        });
        if (disabling) {
            await createNotification({
                userId: options.userId,
                type: 'AUTOMATION_DISABLED',
                title: `Automation "${automation.name}" was switched off`,
                body: `It failed ${newFailCount} runs in a row. Last error: ${failure}`,
                href: '/?tab=automations',
            }).catch((error: unknown) => {
                logger.warn({ err: error }, 'could not store automation disabled notification');
            });
        }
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
        deduplicated,
        partial,
        postedCount: transactionIds.length - dedupedPosts,
    };
}

async function failCountOf(automationId: string) {
    const row = await prisma.automation.findUnique({ where: { id: automationId }, select: { failCount: true } });
    return (row?.failCount ?? 0) + 1;
}

/**
 * Parses one cron field into the set of matching values, or null when the field
 * is unrestricted (`*`). Supports lists, ranges, steps (`*\/n`, `a-b/n`, `a/n`)
 * and the day-of-week 7 = Sunday alias. Returns an empty set for garbage.
 */
export function parseCronField(field: string, min: number, max: number): Set<number> | null {
    if (field === '*') return null;
    const values = new Set<number>();
    for (const chunk of field.split(',')) {
        const [base, stepText] = chunk.split('/');
        const step = stepText === undefined ? 1 : Number(stepText);
        if (!Number.isInteger(step) || step <= 0) return new Set();
        let lo: number;
        let hi: number;
        if (base === '*') {
            lo = min;
            hi = max;
        } else if (/^\d+-\d+$/.test(base)) {
            const [a, b] = base.split('-').map(Number);
            lo = a;
            hi = b;
        } else if (/^\d+$/.test(base)) {
            lo = Number(base);
            hi = stepText === undefined ? lo : max;
        } else {
            return new Set();
        }
        if (lo < min || hi > max || lo > hi) return new Set();
        for (let value = lo; value <= hi; value += step) values.add(value);
    }
    return values;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const cronFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedCronParts(date: Date, timeZone: string): { minute: number; hour: number; dayOfMonth: number; month: number; dayOfWeek: number } {
    let formatter = cronFormatters.get(timeZone);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hourCycle: 'h23',
            minute: '2-digit',
            hour: '2-digit',
            day: '2-digit',
            month: '2-digit',
            weekday: 'short',
        });
        cronFormatters.set(timeZone, formatter);
    }
    const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
    return {
        minute: Number(parts.minute),
        hour: Number(parts.hour) % 24,
        dayOfMonth: Number(parts.day),
        month: Number(parts.month),
        dayOfWeek: WEEKDAY_INDEX[parts.weekday] ?? 0,
    };
}

/**
 * Standard cron semantics in the given time zone: minute/hour/month must match;
 * when both day-of-month and day-of-week are restricted, either one matching is
 * enough (the POSIX OR rule); otherwise both must match.
 */
export function shouldRunCron(expression: string, date: Date, timeZone: string = 'UTC'): boolean {
    const parts = expression.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    const [minuteField, hourField, domField, monthField, dowField] = parts;
    const minutes = parseCronField(minuteField, 0, 59);
    const hours = parseCronField(hourField, 0, 23);
    const dom = parseCronField(domField, 1, 31);
    const months = parseCronField(monthField, 1, 12);
    const dowRaw = parseCronField(dowField, 0, 7);
    const dow = dowRaw === null ? null : new Set([...dowRaw].map((value) => (value === 7 ? 0 : value)));
    if ([minutes, hours, dom, months, dow].some((set) => set !== null && set.size === 0)) return false;

    const zoned = zonedCronParts(date, timeZone);
    const inSet = (set: Set<number> | null, value: number) => set === null || set.has(value);
    if (!inSet(minutes, zoned.minute) || !inSet(hours, zoned.hour) || !inSet(months, zoned.month)) return false;
    const domMatch = inSet(dom, zoned.dayOfMonth);
    const dowMatch = inSet(dow, zoned.dayOfWeek);
    if (dom !== null && dow !== null) return domMatch || dowMatch;
    return domMatch && dowMatch;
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

    const owners = await prisma.user.findMany({
        where: { id: { in: [...new Set(automations.map((automation) => automation.userId))] } },
        select: { id: true, timezone: true },
    });
    const timeZoneByUser = new Map(owners.map((owner) => [owner.id, normalizeTimeZone(owner.timezone)]));

    // Catch-up: a sweep that was delayed (deploy, restart) still runs minutes it
    // missed. Each scheduled minute is its own idempotency scope, and run records
    // carry a scheduledFor marker so a minute never runs twice.
    const CATCH_UP_MINUTES = 5;
    const floorMinute = (date: Date) => new Date(Math.floor(date.getTime() / 60_000) * 60_000);
    const recentRuns = await prisma.automationRun.findMany({
        where: {
            automationId: { in: automations.map((automation) => automation.id) },
            trigger: 'SCHEDULE',
            createdAt: { gte: new Date(now.getTime() - (CATCH_UP_MINUTES + 1) * 60_000) },
        },
        select: { automationId: true, logs: true },
    });
    const alreadyRan = new Set<string>();
    for (const run of recentRuns) {
        const logs = Array.isArray(run.logs) ? run.logs : [];
        for (const line of logs) {
            if (typeof line === 'string' && line.startsWith('scheduledFor=')) {
                alreadyRan.add(`${run.automationId}:${line.slice('scheduledFor='.length)}`);
            }
        }
    }

    let ran = 0;
    let failed = 0;
    for (const automation of automations) {
        const config = (automation.triggerConfig ?? {}) as { cron?: string };
        if (!config.cron) continue;
        const timeZone = timeZoneByUser.get(automation.userId) ?? DEFAULT_USER_TIMEZONE;
        for (let offset = CATCH_UP_MINUTES - 1; offset >= 0; offset -= 1) {
            const scheduledFor = floorMinute(new Date(now.getTime() - offset * 60_000));
            if (!shouldRunCron(config.cron, scheduledFor, timeZone)) continue;
            if (alreadyRan.has(`${automation.id}:${scheduledFor.toISOString()}`)) continue;
            try {
                const result = await runAutomation({
                    automationId: automation.id,
                    userId: automation.userId,
                    trigger: 'SCHEDULE',
                    now,
                    scheduledFor,
                });
                ran += 1;
                if (result.status === 'FAILED') failed += 1;
            } catch (error) {
                failed += 1;
                logger.error({ err: error, automationId: automation.id }, 'automation run failed');
            }
        }
    }
    return { ran, failed };
}

/** Statuses a script may post with; anything else fails the run before posting. */
export const SCRIPT_POST_STATUSES = ['COMPLETED', 'DRAFT'] as const;

/**
 * Pre-flight check over everything a script queued, so common failures (bad
 * status, unbalanced or all-zero lines) abort the run before any entry posts
 * instead of leaving a half-applied batch behind.
 */
export function validatePendingPosts(pending: PendingPost[]): string | null {
    for (const entry of pending) {
        if (entry.status !== undefined && !(SCRIPT_POST_STATUSES as readonly string[]).includes(entry.status)) {
            return `Script post "${entry.description}" used unsupported status "${String(entry.status)}". Use COMPLETED or DRAFT.`;
        }
        if (entry.lines.length < 2) {
            return `Script post "${entry.description}" has fewer than two lines; a balanced entry needs at least two.`;
        }
        if (entry.lines.length > 100) {
            return `Script post "${entry.description}" has ${entry.lines.length} lines; the limit is 100.`;
        }
        const total = entry.lines.reduce((sum, line) => sum + line.amountPaise, 0n);
        if (total !== 0n) {
            return `Script post "${entry.description}" does not balance (lines sum to ${total} paise).`;
        }
        if (entry.lines.every((line) => line.amountPaise === 0n)) {
            return `Script post "${entry.description}" is all zeros; nothing would move.`;
        }
    }
    return null;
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
        // Duplicate event delivery (create+complete emits, retries) must not re-run
        // the script: the run's idempotency keys would dedupe posts, but the script
        // itself (logs, notifications) would repeat.
        if (event.transactionId != null) {
            const prior = await prisma.transaction.findFirst({
                where: {
                    userId,
                    idempotencyKey: { startsWith: `automation:${automation.id}:event:${event.type}:tx:${event.transactionId}:` },
                },
                select: { id: true },
            });
            if (prior) continue;
        }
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
