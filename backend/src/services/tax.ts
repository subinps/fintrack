import { prisma } from '../lib/prisma';
import { formatPaise, rupeesToPaise } from '../lib/money';
import { cashAccounts } from './reporting';
import { zonedDateParts } from '../lib/dates';
import { capitalGainsStatement } from './capital-gains';
import { canonicalSubType } from '../lib/categories';

/** Phase 6: tax workspace. Figures are estimates for planning, not filing advice. */

export interface Slab {
    upto: bigint | null;
    rate: number;
}

export interface TaxTable {
    /** Financial-year start year, e.g. 2025 for FY 2025-26. */
    fyStartYear: number;
    lastReviewed: string;
    newRegimeSlabs: Slab[];
    oldRegimeSlabs: Slab[];
    standardDeduction: { new: bigint; old: bigint };
    rebate87A: { new: { limit: bigint; threshold: bigint }; old: { limit: bigint; threshold: bigint } };
    capitalGains: {
        /** §111A equity STCG rate (%). */
        equityStcgRate: number;
        /** §112A equity LTCG rate (%) above the yearly exemption. */
        equityLtcgRate: number;
        equityLtcgExemption: bigint;
        /** §112 non-equity LTCG rate (%). */
        otherLtcgRate: number;
        /** §115BBH VDA rate (%). */
        vdaRate: number;
    };
    cessRate: number;
}

/**
 * FY-versioned slab/rebate tables. Update `lastReviewed` whenever a Finance Act
 * changes these figures; the date is surfaced in the API so the UI can show how
 * current the estimate is.
 */
export const TAX_TABLES: TaxTable[] = [
    {
        fyStartYear: 2025,
        lastReviewed: '2026-12-18',
        newRegimeSlabs: [
            { upto: 400_000_00n, rate: 0 },
            { upto: 800_000_00n, rate: 5 },
            { upto: 1_200_000_00n, rate: 10 },
            { upto: 1_600_000_00n, rate: 15 },
            { upto: 2_000_000_00n, rate: 20 },
            { upto: 2_400_000_00n, rate: 25 },
            { upto: null, rate: 30 },
        ],
        oldRegimeSlabs: [
            { upto: 250_000_00n, rate: 0 },
            { upto: 500_000_00n, rate: 5 },
            { upto: 1_000_000_00n, rate: 20 },
            { upto: null, rate: 30 },
        ],
        standardDeduction: { new: 75_000_00n, old: 50_000_00n },
        rebate87A: {
            new: { limit: 60_000_00n, threshold: 1_200_000_00n },
            old: { limit: 12_500_00n, threshold: 500_000_00n },
        },
        capitalGains: {
            equityStcgRate: 20,
            equityLtcgRate: 12.5,
            equityLtcgExemption: 125_000_00n,
            otherLtcgRate: 12.5,
            vdaRate: 30,
        },
        cessRate: 4,
    },
];

export const taxTableFor = (fyStartYear: number): TaxTable => {
    const sorted = [...TAX_TABLES].sort((a, b) => a.fyStartYear - b.fyStartYear);
    let chosen = sorted[0];
    for (const table of sorted) {
        if (table.fyStartYear <= fyStartYear) chosen = table;
    }
    return chosen;
};

export const slabTaxFor = (income: bigint, slabs: Slab[]): bigint => {
    let remaining = income;
    let previous = 0n;
    let tax = 0n;
    for (const slab of slabs) {
        if (remaining <= 0n) break;
        const width = slab.upto === null ? remaining : slab.upto - previous;
        const slice = remaining < width ? remaining : width;
        tax += (slice * BigInt(slab.rate)) / 100n;
        remaining -= slice;
        if (slab.upto !== null) previous = slab.upto;
    }
    return tax;
};

const percentOf = (amount: bigint, rate: number): bigint => (amount * BigInt(Math.round(rate * 100))) / 10_000n;

export interface CapitalGainsTaxInput {
    /** §111A equity STCG (net). */
    equityShortTerm: bigint;
    /** §112A equity LTCG (net). */
    equityLongTerm: bigint;
    /** Gains taxed at slab (debt-fund STCG, other short-term). */
    slabRate: bigint;
    /** §112 non-equity LTCG (net). */
    otherLongTerm: bigint;
    /** §115BBH VDA gains (net; losses cannot offset other income). */
    vda: bigint;
}

export interface TaxComputationInput {
    regime: 'new' | 'old';
    fyStartYear: number;
    salaryIncome: bigint;
    businessIncome: bigint;
    /** Expenses tagged as business expenses, deducted from business income. */
    businessExpenses: bigint;
    otherIncome: bigint;
    /** Chapter VI-A deductions actually used (old regime only). */
    deductionsUsed: bigint;
    capitalGains: CapitalGainsTaxInput;
}

export interface TaxComputation {
    standardDeduction: bigint;
    standardDeductionLimit: bigint;
    businessExpensesDeducted: bigint;
    slabTaxableIncome: bigint;
    slabTax: bigint;
    rebate87A: bigint;
    marginalRelief: bigint;
    capitalGainsTax: bigint;
    capitalGainsBreakdown: { equityStcgTax: bigint; equityLtcgTax: bigint; equityLtcgTaxable: bigint; otherLtcgTax: bigint; vdaTax: bigint };
    cess: bigint;
    totalTax: bigint;
}

/**
 * Pure tax computation over paise amounts. The §87A rebate (with marginal relief
 * just above the threshold) applies to slab tax only; special-rate capital-gains
 * tax (§111A/§112A/§112/§115BBH) is computed separately and is not rebated.
 * Loss set-off is simplified: a net equity STCG loss offsets equity LTCG first,
 * then other LTCG; slab-rate losses offset other LTCG; VDA losses offset nothing.
 * No carry-forward is modelled.
 */
export function computeTax(input: TaxComputationInput): TaxComputation {
    const table = taxTableFor(input.fyStartYear);
    const slabs = input.regime === 'new' ? table.newRegimeSlabs : table.oldRegimeSlabs;
    const standardDeductionLimit = input.regime === 'new' ? table.standardDeduction.new : table.standardDeduction.old;
    // Standard deduction is a salary-only relief, capped at salary actually earned.
    const standardDeduction = input.salaryIncome > 0n
        ? (input.salaryIncome < standardDeductionLimit ? input.salaryIncome : standardDeductionLimit)
        : 0n;

    const businessExpensesDeducted = input.businessExpenses < 0n ? 0n : input.businessExpenses;
    const netBusiness = input.businessIncome - businessExpensesDeducted;

    // Capital-gains set-off (simplified, documented above).
    let equitySt = input.capitalGains.equityShortTerm;
    let equityLt = input.capitalGains.equityLongTerm;
    let slabCg = input.capitalGains.slabRate;
    let otherLt = input.capitalGains.otherLongTerm;
    const vda = input.capitalGains.vda;
    if (equitySt < 0n) {
        const offset = -equitySt < equityLt ? -equitySt : (equityLt > 0n ? equityLt : 0n);
        equityLt -= offset;
        equitySt += offset;
    }
    if (equitySt < 0n && otherLt > 0n) {
        const offset = -equitySt < otherLt ? -equitySt : otherLt;
        otherLt -= offset;
        equitySt += offset;
    }
    if (slabCg < 0n && otherLt > 0n) {
        const offset = -slabCg < otherLt ? -slabCg : otherLt;
        otherLt -= offset;
        slabCg += offset;
    }

    const salaryTaxable = input.salaryIncome - standardDeduction;
    // A business loss cannot offset salary; it can reduce other (non-salary) income.
    // An unabsorbed slab-rate capital loss offsets capital gains only, never other income.
    const nonSalary = input.otherIncome + netBusiness + (slabCg > 0n ? slabCg : 0n);
    let slabTaxable = (salaryTaxable > 0n ? salaryTaxable : 0n) + nonSalary;
    if (input.regime === 'old') slabTaxable -= input.deductionsUsed;
    if (slabTaxable < 0n) slabTaxable = 0n;

    const grossSlabTax = slabTaxFor(slabTaxable, slabs);
    const rebateRule = input.regime === 'new' ? table.rebate87A.new : table.rebate87A.old;
    let rebate = 0n;
    let marginalRelief = 0n;
    let slabTax = grossSlabTax;
    if (slabTaxable <= rebateRule.threshold) {
        rebate = grossSlabTax < rebateRule.limit ? grossSlabTax : rebateRule.limit;
        slabTax = grossSlabTax - rebate;
    } else {
        // Marginal relief: tax payable never exceeds the income above the threshold.
        const excess = slabTaxable - rebateRule.threshold;
        if (grossSlabTax > excess) {
            marginalRelief = grossSlabTax - excess;
            slabTax = excess;
        }
    }

    const cg = table.capitalGains;
    const equityStcgTax = equitySt > 0n ? percentOf(equitySt, cg.equityStcgRate) : 0n;
    const equityLtcgTaxable = equityLt > cg.equityLtcgExemption ? equityLt - cg.equityLtcgExemption : 0n;
    const equityLtcgTax = percentOf(equityLtcgTaxable, cg.equityLtcgRate);
    const otherLtcgTax = otherLt > 0n ? percentOf(otherLt, cg.otherLtcgRate) : 0n;
    const vdaTax = vda > 0n ? percentOf(vda, cg.vdaRate) : 0n;
    const capitalGainsTax = equityStcgTax + equityLtcgTax + otherLtcgTax + vdaTax;

    const cess = percentOf(slabTax + capitalGainsTax, table.cessRate);
    return {
        standardDeduction,
        standardDeductionLimit,
        businessExpensesDeducted,
        slabTaxableIncome: slabTaxable,
        slabTax,
        rebate87A: rebate,
        marginalRelief,
        capitalGainsTax,
        capitalGainsBreakdown: { equityStcgTax, equityLtcgTax, equityLtcgTaxable, otherLtcgTax, vdaTax },
        cess,
        totalTax: slabTax + capitalGainsTax + cess,
    };
}

export interface DeductionInput {
    label: string;
    tag: string;
    /** Integer paise when `unit` is 'paise'; legacy rows without the marker hold rupees. */
    limitPaise: string;
    unit?: 'paise';
}

/** Stored deduction limit in paise, honouring the legacy rupees encoding. */
export function deductionLimitPaise(deduction: DeductionInput): bigint {
    if (!deduction.limitPaise) return 0n;
    if (deduction.unit === 'paise') return /^\d+$/.test(deduction.limitPaise) ? BigInt(deduction.limitPaise) : rupeesToPaise(deduction.limitPaise);
    return rupeesToPaise(deduction.limitPaise);
}

/** Canonical stored form: integer paise with the unit marker. */
export function normalizeDeduction(deduction: DeductionInput): DeductionInput {
    return { label: deduction.label, tag: deduction.tag, limitPaise: deductionLimitPaise(deduction).toString(), unit: 'paise' };
}

export interface TaxSummary {
    fiscalYear: { label: string; from: string; to: string };
    profile: { regime: string; fiscalYearStartMonth: number; deductions: DeductionInput[]; notes: string | null };
    income: { name: string; amount: string }[];
    totalIncome: string;
    totalExpenses: string;
    deductions: { label: string; tag: string; limit: string; used: string; remaining: string; over: boolean }[];
    capitalGains: {
        proceeds: string;
        estimatedCost: string;
        estimatedGain: string;
        shortTerm: string;
        longTerm: string;
        equityShortTerm: string;
        equityLongTerm: string;
        slabRate: string;
        otherLongTerm: string;
        vda: string;
        tax: string;
        note: string;
    };
    standardDeduction: string;
    standardDeductionLimit: string;
    salaryIncome: string;
    businessIncome: string;
    businessExpensesDeducted: string;
    estimatedTaxableIncome: string;
    slabTax: string;
    rebate87A: string;
    marginalRelief: string;
    capitalGainsTax: string;
    cess: string;
    estimatedTax: string;
    effectiveRatePercent: number | null;
    advanceTaxPaid: string;
    advanceTax: { due: string; label: string; cumulativePercent: number; amount: string; paidSoFar: string }[];
    taxTable: { fiscalYear: string; lastReviewed: string; regime: string; standardDeduction: string; rebateLimit: string; rebateThreshold: string };
    disclaimer: string;
}

const fiscalRange = (startMonth: number, today = new Date(), timeZone = 'Asia/Kolkata') => {
    // The financial year turns over on the user's calendar, not at 05:30 IST.
    const { year: todayYear, month: todayMonth } = zonedDateParts(today, timeZone);
    const year = todayMonth >= startMonth ? todayYear : todayYear - 1;
    const from = new Date(Date.UTC(year, startMonth - 1, 1));
    const to = new Date(Date.UTC(year + 1, startMonth - 1, 0, 23, 59, 59));
    const label = startMonth === 4 ? `FY ${year}-${String((year + 1) % 100).padStart(2, '0')}` : `${from.toISOString().slice(0, 10)} → ${to.toISOString().slice(0, 10)}`;
    return { from, to, label, fyStartYear: year };
};

const TAX_PAYMENT_TAGS = new Set(['tax-payment', 'tax payment', 'advance-tax', 'advance tax', 'advance_tax', 'tax_payment']);
const BUSINESS_TAGS = new Set(['business', 'business-expense', 'business expense', 'business_expenses']);

export async function getProfile(userId: string) {
    // Upsert, not find-then-create: the tax screen fires summary, profile and
    // capital-gains together, and the loser of a create race used to 500.
    // Postgres can still surface a unique violation from a concurrent upsert, so
    // the loser reads the row the winner just wrote.
    try {
        return await prisma.taxProfile.upsert({ where: { userId }, update: {}, create: { userId } });
    } catch (error) {
        if ((error as { code?: string }).code === 'P2002') {
            const existing = await prisma.taxProfile.findUnique({ where: { userId } });
            if (existing) return existing;
        }
        throw error;
    }
}

export async function taxSummary(userId: string): Promise<TaxSummary> {
    const profile = await getProfile(userId);
    const zone = (await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } }))?.timezone ?? 'Asia/Kolkata';
    const { from, to, label, fyStartYear } = fiscalRange(profile.fiscalYearStartMonth, new Date(), zone);
    const storedDeductions = (Array.isArray(profile.deductions) ? profile.deductions : []) as unknown as DeductionInput[];
    const deductions = storedDeductions.map(normalizeDeduction);
    const regime: 'new' | 'old' = profile.regime === 'old' ? 'old' : 'new';
    const table = taxTableFor(fyStartYear);

    const splits = await prisma.transactionSplit.findMany({
        where: { transaction: { userId, status: 'COMPLETED', date: { gte: from, lte: to } } },
        select: {
            amount: true,
            transactionId: true,
            account: { select: { name: true, type: true, subType: true } },
            transaction: { select: { tags: true, description: true, date: true } },
        },
    });

    const incomeMap = new Map<string, bigint>();
    let totalIncome = 0n;
    let totalExpenses = 0n;
    let salaryIncome = 0n;
    let businessIncome = 0n;
    let otherIncome = 0n;
    let businessExpenses = 0n;
    // Dedupe: a split carrying two deduction tags counts once, under the first
    // matching deduction in profile order.
    const deductionUsed = deductions.map(() => 0n);
    const deductionTags = deductions.map((deduction) => deduction.tag.toLowerCase());
    // Advance-tax payments: tax-payment-tagged transactions, counted once each.
    const taxPaymentsByTx = new Map<number, { date: Date; amount: bigint }>();

    for (const split of splits) {
        const tags = split.transaction.tags.map((tag: string) => tag.toLowerCase());
        if (split.account.type === 'INCOME') {
            const amount = -split.amount;
            incomeMap.set(split.account.name, (incomeMap.get(split.account.name) ?? 0n) + amount);
            totalIncome += amount;
            const key = canonicalSubType('INCOME', split.account.subType) ?? '';
            if (key === 'salary' || split.account.name.toLowerCase().includes('salary')) salaryIncome += amount;
            else if (key === 'business' || key === 'freelance') businessIncome += amount;
            else otherIncome += amount;
        } else if (split.account.type === 'EXPENSE') {
            totalExpenses += split.amount;
            if (tags.some((tag: string) => BUSINESS_TAGS.has(tag))) businessExpenses += split.amount;
            const matchIndex = deductionTags.findIndex((tag: string) => tags.includes(tag));
            if (matchIndex >= 0) deductionUsed[matchIndex] += split.amount;
            if (tags.some((tag: string) => TAX_PAYMENT_TAGS.has(tag)) && split.amount > 0n) {
                const entry = taxPaymentsByTx.get(split.transactionId) ?? { date: split.transaction.date, amount: 0n };
                entry.amount += split.amount;
                taxPaymentsByTx.set(split.transactionId, entry);
            }
        } else if (split.account.type === 'ASSET' && split.amount > 0n && tags.some((tag: string) => TAX_PAYMENT_TAGS.has(tag))) {
            // Advance tax parked in an asset account (Dr Advance Tax / Cr Bank):
            // count it only when the transaction has no expense leg already counted.
            if (!taxPaymentsByTx.has(split.transactionId)) {
                taxPaymentsByTx.set(split.transactionId, { date: split.transaction.date, amount: split.amount });
            }
        }
    }

    const deductionRows = deductions.map((deduction, index) => {
        const used = deductionUsed[index];
        const limit = deductionLimitPaise(deduction);
        const cappedUsed = limit > 0n && used > limit ? limit : used;
        return {
            label: deduction.label,
            tag: deduction.tag,
            limit: formatPaise(limit),
            used: formatPaise(cappedUsed),
            remaining: formatPaise(limit > 0n ? limit - cappedUsed : 0n),
            over: limit > 0n && used > limit,
        };
    });
    const totalDeductions = deductionRows.reduce((sum, row) => sum + rupeesToPaise(row.used), 0n);

    // Capital gains: FIFO lot-wise over investment sale legs in the window.
    const gains = await capitalGainsStatement(userId, from, to);
    const proceeds = rupeesToPaise(gains.totals.proceeds);
    const cost = rupeesToPaise(gains.totals.cost);

    const computed = computeTax({
        regime,
        fyStartYear,
        salaryIncome,
        businessIncome,
        businessExpenses,
        otherIncome,
        deductionsUsed: totalDeductions,
        capitalGains: {
            equityShortTerm: rupeesToPaise(gains.totals.equityShortTerm),
            equityLongTerm: rupeesToPaise(gains.totals.equityLongTerm),
            slabRate: rupeesToPaise(gains.totals.slabRate),
            otherLongTerm: rupeesToPaise(gains.totals.otherLongTerm),
            vda: rupeesToPaise(gains.totals.vda),
        },
    });
    const totalTax = computed.totalTax;

    const taxPayments = [...taxPaymentsByTx.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
    const advanceTaxPaid = taxPayments.reduce((sum, payment) => sum + payment.amount, 0n);

    const quarters = [
        { due: `${from.getUTCFullYear()}-06-15`, label: 'Q1 advance tax', cumulativePercent: 15 },
        { due: `${from.getUTCFullYear()}-09-15`, label: 'Q2 advance tax', cumulativePercent: 45 },
        { due: `${from.getUTCFullYear()}-12-15`, label: 'Q3 advance tax', cumulativePercent: 75 },
        { due: `${to.getUTCFullYear()}-03-15`, label: 'Q4 advance tax', cumulativePercent: 100 },
    ];

    let previousCumulative = 0n;
    const advanceTax = quarters.map((quarter) => {
        const cumulative = (totalTax * BigInt(quarter.cumulativePercent)) / 100n;
        const amount = cumulative - previousCumulative;
        previousCumulative = cumulative;
        const dueEnd = new Date(`${quarter.due}T23:59:59.999Z`).getTime();
        const paidSoFar = taxPayments.filter((payment) => payment.date.getTime() <= dueEnd).reduce((sum, payment) => sum + payment.amount, 0n);
        return { ...quarter, amount: formatPaise(amount), paidSoFar: formatPaise(paidSoFar) };
    });

    const rebateRule = regime === 'new' ? table.rebate87A.new : table.rebate87A.old;
    return {
        fiscalYear: { label, from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
        profile: { regime: profile.regime, fiscalYearStartMonth: profile.fiscalYearStartMonth, deductions, notes: profile.notes },
        income: [...incomeMap.entries()]
            .map(([name, amount]) => ({ name, amount: formatPaise(amount) }))
            .sort((a, b) => Number(b.amount) - Number(a.amount)),
        totalIncome: formatPaise(totalIncome),
        totalExpenses: formatPaise(totalExpenses),
        deductions: deductionRows,
        capitalGains: {
            proceeds: formatPaise(proceeds),
            estimatedCost: formatPaise(cost),
            estimatedGain: formatPaise(proceeds - cost),
            shortTerm: gains.totals.shortTerm,
            longTerm: gains.totals.longTerm,
            equityShortTerm: gains.totals.equityShortTerm,
            equityLongTerm: gains.totals.equityLongTerm,
            slabRate: gains.totals.slabRate,
            otherLongTerm: gains.totals.otherLongTerm,
            vda: gains.totals.vda,
            tax: formatPaise(computed.capitalGainsTax),
            note: 'FIFO lot-wise gains from investment sale legs. Equity STCG is taxed at 20% (§111A), equity LTCG at 12.5% above the ₹1.25L yearly exemption (§112A), debt-fund gains at slab rates, other LTCG at 12.5% (§112) and VDA gains at 30% (§115BBH).',
        },
        standardDeduction: formatPaise(computed.standardDeduction),
        standardDeductionLimit: formatPaise(computed.standardDeductionLimit),
        salaryIncome: formatPaise(salaryIncome),
        businessIncome: formatPaise(businessIncome),
        businessExpensesDeducted: formatPaise(computed.businessExpensesDeducted),
        estimatedTaxableIncome: formatPaise(computed.slabTaxableIncome),
        slabTax: formatPaise(computed.slabTax),
        rebate87A: formatPaise(computed.rebate87A),
        marginalRelief: formatPaise(computed.marginalRelief),
        capitalGainsTax: formatPaise(computed.capitalGainsTax),
        cess: formatPaise(computed.cess),
        estimatedTax: formatPaise(totalTax),
        effectiveRatePercent: totalIncome === 0n ? null : Math.round(Number((totalTax * 10000n) / totalIncome)) / 100,
        advanceTaxPaid: formatPaise(advanceTaxPaid),
        advanceTax,
        taxTable: {
            fiscalYear: label,
            lastReviewed: table.lastReviewed,
            regime,
            standardDeduction: formatPaise(computed.standardDeductionLimit),
            rebateLimit: formatPaise(rebateRule.limit),
            rebateThreshold: formatPaise(rebateRule.threshold),
        },
        disclaimer: 'Planning estimate only. Confirm slabs, exemptions and capital gains with your CA before filing.',
    };
}

export async function saveCashPosition(userId: string) {
    const ids = await cashAccounts(userId);
    if (ids.length === 0) return formatPaise(0n);
    const agg = await prisma.transactionSplit.aggregate({
        where: { accountId: { in: ids }, transaction: { userId, status: 'COMPLETED', deletedAt: null } },
        _sum: { amount: true },
    });
    return formatPaise(agg._sum.amount ?? 0n);
}
