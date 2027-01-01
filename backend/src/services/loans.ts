import { prisma } from '../lib/prisma';
import { formatPaise } from '../lib/money';
import { featureKeys, subTypesForKeys } from '../lib/categories';
import { zonedDateParts } from '../lib/dates';
import { LedgerError } from './ledger';

/** Phase 9: loans and credit cards, derived from liability balances plus the terms on the account. */

export interface ScheduleRow {
    month: number;
    dueDate: string;
    emi: string;
    interest: string;
    principal: string;
    balance: string;
}

export interface LoanSummary {
    accountId: number;
    name: string;
    subType: string | null;
    outstanding: string;
    /** Amount overpaid beyond the outstanding balance (an asset), '0.00' when none. */
    creditBalance: string;
    principal: string;
    interestRate: number | null;
    tenureMonths: number | null;
    emi: string;
    monthsPaid: number | null;
    monthsRemaining: number | null;
    interestRemaining: string | null;
    payoffDate: string | null;
    nextDue: string | null;
    daysToDue: number | null;
    progressPercent: number;
    schedule: ScheduleRow[];
}

export interface CardSummary {
    accountId: number;
    name: string;
    outstanding: string;
    /** Amount overpaid beyond the outstanding balance (an asset), '0.00' when none. */
    creditBalance: string;
    creditLimit: string | null;
    utilisationPercent: number | null;
    available: string | null;
    dueDay: number | null;
    statementDay: number | null;
    /** Most recent statement generation date (YYYY-MM-DD), when statementDay is set. */
    statementDate: string | null;
    /** Balance generated on the last statement date (till generation date), when statementDay is set. */
    statementBalance: string | null;
    /** Remaining bill due for the last generated statement (statement balance less payments made since). */
    statementDue: string;
    /** Spends posted after the last statement date (belong to the next cycle). */
    unbilled: string;
    nextDue: string | null;
    daysToDue: number | null;
    minimumDue: string | null;
    health: 'low' | 'medium' | 'high' | 'unknown';
}

/** Contractual EMI for a principal/rate/tenure triple. */
export const monthlyAmount = (principalPaise: bigint, annualRatePercent: number, months: number): bigint => {
    const r = annualRatePercent / 100 / 12;
    if (r === 0) return principalPaise / BigInt(months);
    const factor = Math.pow(1 + r, months);
    const emi = (Number(principalPaise) * r * factor) / (factor - 1);
    return BigInt(Math.round(emi));
};

export interface RawScheduleRow {
    month: number;
    dueDate: string;
    emiPaise: bigint;
    interestPaise: bigint;
    principalPaise: bigint;
    balancePaise: bigint;
}

const dueDateFor = (start: Date, monthOffset: number, dueDay: number): string => {
    const base = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + monthOffset, 1));
    const lastDay = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Math.min(dueDay, lastDay))).toISOString().slice(0, 10);
};

export function amortiseRaw(principalPaise: bigint, annualRatePercent: number, months: number, limit = 240, extraPaise = 0n): RawScheduleRow[] {
    const rows: RawScheduleRow[] = [];
    let balance = principalPaise;
    const emi = monthlyAmount(principalPaise, annualRatePercent, months);
    const r = annualRatePercent / 100 / 12;
    const today = new Date();
    const totalMonths = Math.min(months, limit);
    for (let month = 1; month <= totalMonths && balance > 0n; month += 1) {
        const interest = BigInt(Math.round(Number(balance) * r));
        let principalPaid = emi - interest + (extraPaise > 0n ? extraPaise : 0n);
        // The final instalment absorbs EMI rounding so the balance ends at exactly 0.
        if (month === totalMonths || principalPaid > balance) principalPaid = balance;
        if (principalPaid < 0n) principalPaid = 0n;
        balance -= principalPaid;
        rows.push({
            month,
            dueDate: dueDateFor(today, month, 1),
            emiPaise: principalPaid + interest,
            interestPaise: interest,
            principalPaise: principalPaid,
            balancePaise: balance,
        });
    }
    return rows;
}

/**
 * Amortise from (outstanding, rate, contractual EMI), solving for the remaining
 * term. Every instalment except the last equals the contractual EMI (plus any
 * extra payment); the final instalment is adjusted so the balance ends at 0.
 * `amortises` is false when the EMI does not cover monthly interest.
 */
export function amortiseFromEmi(
    outstandingPaise: bigint,
    annualRatePercent: number,
    emiPaise: bigint,
    options: { extraPaise?: bigint; start?: Date; dueDay?: number; limit?: number } = {},
): { rows: RawScheduleRow[]; amortises: boolean } {
    const rows: RawScheduleRow[] = [];
    if (outstandingPaise <= 0n || emiPaise <= 0n) return { rows, amortises: outstandingPaise <= 0n };
    const r = annualRatePercent / 100 / 12;
    const extra = options.extraPaise && options.extraPaise > 0n ? options.extraPaise : 0n;
    const start = options.start ?? new Date();
    const dueDay = options.dueDay ?? 1;
    const limit = options.limit ?? 600;
    let balance = outstandingPaise;
    let amortises = true;
    for (let month = 1; month <= limit && balance > 0n; month += 1) {
        const interest = BigInt(Math.round(Number(balance) * r));
        let principalPaid = emiPaise + extra - interest;
        if (principalPaid <= 0n) {
            amortises = false;
            break;
        }
        let emi = emiPaise + extra;
        if (principalPaid >= balance) {
            principalPaid = balance;
            emi = balance + interest;
        }
        balance -= principalPaid;
        rows.push({
            month,
            dueDate: dueDateFor(start, month, dueDay),
            emiPaise: emi,
            interestPaise: interest,
            principalPaise: principalPaid,
            balancePaise: balance,
        });
    }
    if (balance > 0n) amortises = false;
    return { rows, amortises };
}

/** Whole calendar months from `start` to `now` (schedule-date based months paid). */
export function monthsElapsed(start: Date, now: Date): number {
    let months = (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + (now.getUTCMonth() - start.getUTCMonth());
    if (now.getUTCDate() < start.getUTCDate()) months -= 1;
    return Math.max(0, months);
}

/**
 * Minimum due from the statement-cycle balance: 5% of the balance at the last
 * statement date (floor ₹500, capped at that balance), less payments made since.
 */
export function minimumDueFor(statementBalancePaise: bigint, paidSinceStatementPaise: bigint): bigint {
    if (statementBalancePaise <= 0n) return 0n;
    const fivePercent = (statementBalancePaise * 5n) / 100n;
    const floor = 500_00n;
    const due = fivePercent > floor ? fivePercent : floor < statementBalancePaise ? floor : statementBalancePaise;
    const remaining = due - paidSinceStatementPaise;
    return remaining > 0n ? remaining : 0n;
}

/** Signed liability position: amount owed and any overpaid credit balance. */
export const liabilityPosition = (balancePaise: bigint): { outstanding: bigint; creditBalance: bigint } => ({
    outstanding: balancePaise < 0n ? -balancePaise : 0n,
    creditBalance: balancePaise > 0n ? balancePaise : 0n,
});

export function amortise(principalPaise: bigint, annualRatePercent: number, months: number, limit = 240, extraPaise = 0n): ScheduleRow[] {
    return amortiseRaw(principalPaise, annualRatePercent, months, limit, extraPaise).map((row) => ({
        month: row.month,
        dueDate: row.dueDate,
        emi: formatPaise(row.emiPaise),
        interest: formatPaise(row.interestPaise),
        principal: formatPaise(row.principalPaise),
        balance: formatPaise(row.balancePaise),
    }));
}

/**
 * Next occurrence of `day` on or after today, as a calendar date.
 * Clamped to the month's last day so a due day of 31 lands on 28 February,
 * and compared by date rather than instant so "due today" stays today.
 */
export const nextDueDate = (day: number, now: Date = new Date(), timeZone = 'UTC'): { due: string; days: number } => {
    // "Today" is the user's calendar day, not the UTC day.
    const parts = zonedDateParts(now, timeZone);
    const today = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
    const clamp = (year: number, month: number) => Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate());
    const monthOf = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), clamp(date.getUTCFullYear(), date.getUTCMonth() + 1));
    let due = monthOf(today);
    if (due < today.getTime()) {
        const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
        due = monthOf(nextMonth);
    }
    const days = Math.round((due - today.getTime()) / 86_400_000);
    return { due: new Date(due).toISOString().slice(0, 10), days };
};

export async function loanSummaries(userId: string): Promise<LoanSummary[]> {
    const [accounts, balanceRows, firstSplits, user] = await Promise.all([
        prisma.account.findMany({
            where: { userId, type: 'LIABILITY' },
            orderBy: { name: 'asc' },
        }),
        prisma.transactionSplit.groupBy({
            by: ['accountId'],
            where: { account: { userId, type: 'LIABILITY' }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
            _sum: { amount: true },
        }),
        prisma.transactionSplit.findMany({
            where: { account: { userId, type: 'LIABILITY' }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
            select: { accountId: true, transaction: { select: { date: true } } },
            orderBy: { transaction: { date: 'asc' } },
        }),
        prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    ]);
    const balanceMap = new Map(balanceRows.map((row) => [row.accountId, row._sum.amount ?? 0n]));
    const firstSplitDate = new Map<number, Date>();
    for (const split of firstSplits) {
        if (!firstSplitDate.has(split.accountId)) firstSplitDate.set(split.accountId, split.transaction.date);
    }
    const zone = user?.timezone ?? 'Asia/Kolkata';
    const now = new Date();

    return accounts.map((account) => {
        const balancePaise = balanceMap.get(account.id) ?? 0n;
        const { outstanding, creditBalance } = liabilityPosition(balancePaise);
        const principal = account.loanPrincipalPaise ?? outstanding;
        const rate = account.interestRate ?? null;
        const tenure = account.tenureMonths ?? null;
        // Contractual EMI: the stored EMI, or the EMI the sanctioned principal implies.
        const emi = account.emiPaise ?? (rate !== null && tenure ? monthlyAmount(principal, rate, tenure) : 0n);
        const dueDay = account.dueDay ?? (account.dueDate ? account.dueDate.getUTCDate() : null);

        let schedule: ScheduleRow[] = [];
        let interestRemaining: string | null = null;
        let payoffDate: string | null = null;
        let monthsRemaining: number | null = null;
        if (rate !== null && emi > 0n && outstanding > 0n) {
            const { rows } = amortiseFromEmi(outstanding, rate, emi, { dueDay: dueDay ?? 1, limit: 600 });
            monthsRemaining = rows.length;
            schedule = rows.slice(0, 24).map((row) => ({
                month: row.month,
                dueDate: row.dueDate,
                emi: formatPaise(row.emiPaise),
                interest: formatPaise(row.interestPaise),
                principal: formatPaise(row.principalPaise),
                balance: formatPaise(row.balancePaise),
            }));
            interestRemaining = formatPaise(rows.reduce((sum, row) => sum + row.interestPaise, 0n));
            payoffDate = rows.length ? rows[rows.length - 1].dueDate : null;
        }

        // Months paid comes from schedule dates (elapsed time since the loan's
        // first ledger entry), not from principal repaid - early EMIs are
        // interest-heavy and understate elapsed time.
        const start = firstSplitDate.get(account.id);
        let monthsPaid: number | null = null;
        if (start) monthsPaid = tenure ? Math.min(tenure, monthsElapsed(start, now)) : monthsElapsed(start, now);
        else if (tenure && monthsRemaining !== null) monthsPaid = Math.max(0, tenure - monthsRemaining);

        const next = dueDay ? nextDueDate(dueDay, now, zone) : null;

        return {
            accountId: account.id,
            name: account.name,
            subType: account.subType,
            outstanding: formatPaise(outstanding),
            creditBalance: formatPaise(creditBalance),
            principal: formatPaise(principal),
            interestRate: rate,
            tenureMonths: tenure,
            emi: formatPaise(emi),
            monthsPaid,
            monthsRemaining,
            interestRemaining,
            payoffDate,
            nextDue: next?.due ?? null,
            daysToDue: next?.days ?? null,
            progressPercent: principal > 0n ? Math.min(100, Math.round((Number(principal - outstanding) / Number(principal)) * 1000) / 10) : 0,
            schedule,
        };
    });
}

/**
 * Most recent occurrence of `statementDay` on or before the user's local calendar
 * day, clamped to month length (e.g. 31 lands on Feb 28/29) at 23:59:59.999 UTC
 * so all transactions dated on the statement generation day are included.
 */
export function lastStatementDateFor(statementDay: number, now: Date = new Date(), timeZone = 'UTC'): Date {
    const parts = zonedDateParts(now, timeZone);
    const todayUtcEnd = Date.UTC(parts.year, parts.month - 1, parts.day, 23, 59, 59, 999);
    const clamp = (year: number, month: number) => Math.min(statementDay, new Date(Date.UTC(year, month, 0)).getUTCDate());
    let statementDate = new Date(Date.UTC(parts.year, parts.month - 1, clamp(parts.year, parts.month), 23, 59, 59, 999));
    if (statementDate.getTime() > todayUtcEnd) {
        const prev = new Date(Date.UTC(parts.year, parts.month - 2, 1));
        statementDate = new Date(
            Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth(), clamp(prev.getUTCFullYear(), prev.getUTCMonth() + 1), 23, 59, 59, 999),
        );
    }
    return statementDate;
}

export interface StatementCycle {
    statementDate: string | null;
    statementOwedPaise: bigint | null;
    paidSinceStatementPaise: bigint;
    /** Bill due till the last generation date, minus payments made since. */
    statementDuePaise: bigint;
    /** New spends posted after the generation date (belong to next bill). */
    unbilledPaise: bigint;
    minimumDuePaise: bigint;
}

/**
 * Computes credit card statement cycle totals from completed splits.
 * When `statementDay` is null, falls back to the full current outstanding balance.
 */
export function computeStatementCycle(
    splits: { amount: bigint; date: Date }[],
    statementDay: number | null | undefined,
    now: Date = new Date(),
    timeZone = 'UTC',
): StatementCycle {
    const balance = splits.reduce((sum, split) => sum + split.amount, 0n);
    const { outstanding } = liabilityPosition(balance);
    if (!statementDay || statementDay < 1 || statementDay > 31) {
        return {
            statementDate: null,
            statementOwedPaise: null,
            paidSinceStatementPaise: 0n,
            statementDuePaise: outstanding,
            unbilledPaise: 0n,
            minimumDuePaise: minimumDueFor(outstanding, 0n),
        };
    }

    const statementDate = lastStatementDateFor(statementDay, now, timeZone);
    const cutoffMs = statementDate.getTime();
    let statementBalance = 0n;
    let paidSince = 0n;
    for (const split of splits) {
        if (split.date.getTime() <= cutoffMs) {
            statementBalance += split.amount;
        } else if (split.amount > 0n) {
            paidSince += split.amount;
        }
    }
    const statementOwed = statementBalance < 0n ? -statementBalance : 0n;
    const statementDue = statementOwed > paidSince ? statementOwed - paidSince : 0n;
    const unbilled = outstanding > statementDue ? outstanding - statementDue : 0n;

    return {
        statementDate: statementDate.toISOString().slice(0, 10),
        statementOwedPaise: statementOwed,
        paidSinceStatementPaise: paidSince,
        statementDuePaise: statementDue,
        unbilledPaise: unbilled,
        minimumDuePaise: minimumDueFor(statementOwed, paidSince),
    };
}

export async function cardSummaries(userId: string): Promise<CardSummary[]> {
    const accounts = await prisma.account.findMany({
        where: {
            userId,
            type: 'LIABILITY',
            subType: { in: subTypesForKeys(featureKeys('Credit cards')) },
        },
        orderBy: { name: 'asc' },
    });
    if (accounts.length === 0) return [];
    const [splits, user] = await Promise.all([
        prisma.transactionSplit.findMany({
            where: { accountId: { in: accounts.map((account) => account.id) }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
            select: { accountId: true, amount: true, transaction: { select: { date: true } } },
            orderBy: { transaction: { date: 'asc' } },
        }),
        prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
    ]);
    const zone = user?.timezone ?? 'Asia/Kolkata';
    const now = new Date();

    return accounts.map((account) => {
        const accountSplits = splits.filter((split) => split.accountId === account.id);
        const balance = accountSplits.reduce((sum, split) => sum + split.amount, 0n);
        const { outstanding, creditBalance } = liabilityPosition(balance);
        const limit = account.creditLimitPaise ?? null;
        const utilisation = limit && limit > 0n ? Math.round((Number(outstanding) / Number(limit)) * 1000) / 10 : null;
        const dueDay = account.dueDay ?? (account.dueDate ? account.dueDate.getUTCDate() : null);
        const next = dueDay ? nextDueDate(dueDay, now, zone) : null;
        const cycle = computeStatementCycle(
            accountSplits.map((split) => ({ amount: split.amount, date: split.transaction.date })),
            account.statementDay,
            now,
            zone,
        );

        return {
            accountId: account.id,
            name: account.name,
            outstanding: formatPaise(outstanding),
            creditBalance: formatPaise(creditBalance),
            creditLimit: limit ? formatPaise(limit) : null,
            utilisationPercent: utilisation,
            available: limit ? formatPaise(limit - outstanding + creditBalance) : null,
            dueDay,
            statementDay: account.statementDay,
            statementDate: cycle.statementDate,
            statementBalance: cycle.statementOwedPaise !== null ? formatPaise(cycle.statementOwedPaise) : null,
            statementDue: formatPaise(cycle.statementDuePaise),
            unbilled: formatPaise(cycle.unbilledPaise),
            nextDue: next?.due ?? null,
            daysToDue: next?.days ?? null,
            minimumDue: formatPaise(cycle.minimumDuePaise),
            health: utilisation === null ? 'unknown' : utilisation >= 70 ? 'high' : utilisation >= 30 ? 'medium' : 'low',
        };
    });
}

export interface LoanSchedule {
    accountId: number;
    name: string;
    outstanding: string;
    principal: string;
    interestRate: number;
    tenureMonths: number;
    extraPayment: string;
    totalInterest: string;
    payoffDate: string | null;
    months: number;
    schedule: ScheduleRow[];
}

/** Repayment plan for one loan, with an optional extra monthly payment. */
export async function loanSchedule(userId: string, accountId: number, extraPaise = 0n, limit = 60): Promise<LoanSchedule> {
    const account = await prisma.account.findFirst({
        where: { id: accountId, userId, type: 'LIABILITY' },
        select: { id: true, name: true, interestRate: true, tenureMonths: true, loanPrincipalPaise: true, emiPaise: true, dueDay: true, dueDate: true },
    });
    if (!account) throw new LedgerError(404, 'LOAN_NOT_FOUND', 'Loan not found.');

    const totals = await prisma.transactionSplit.aggregate({
        where: { accountId, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    const balance = totals._sum.amount ?? 0n;
    const { outstanding } = liabilityPosition(balance);
    const principal = account.loanPrincipalPaise ?? outstanding;
    // A sanctioned loan with nothing posted yet amortises its full principal.
    const basis = outstanding > 0n ? outstanding : principal;
    const rate = account.interestRate ?? 0;
    const tenure = account.tenureMonths ?? 12;
    // Solve the remaining term from the contractual EMI instead of re-amortising
    // the outstanding balance over the original tenure.
    const contractualEmi = account.emiPaise ?? monthlyAmount(principal > 0n ? principal : basis, rate, Math.max(1, Math.min(tenure, 600)));
    const dueDay = account.dueDay ?? (account.dueDate ? account.dueDate.getUTCDate() : 1);
    const { rows } = amortiseFromEmi(basis, rate, contractualEmi, { extraPaise, dueDay, limit: 600 });
    const interest = rows.reduce((sum, row) => sum + row.interestPaise, 0n);

    return {
        accountId,
        name: account.name,
        outstanding: formatPaise(outstanding),
        principal: formatPaise(principal),
        interestRate: rate,
        tenureMonths: tenure,
        extraPayment: formatPaise(extraPaise),
        totalInterest: formatPaise(interest),
        payoffDate: rows.length ? rows[rows.length - 1].dueDate : null,
        months: rows.length,
        schedule: rows.slice(0, limit).map((row) => ({
            month: row.month,
            dueDate: row.dueDate,
            emi: formatPaise(row.emiPaise),
            interest: formatPaise(row.interestPaise),
            principal: formatPaise(row.principalPaise),
            balance: formatPaise(row.balancePaise),
        })),
    };
}
