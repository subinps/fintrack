import { featureFor } from '../../lib/categories';
import { AccountDoc, Db, SplitDoc, TransactionDoc, money, mutate, nextId, paise, load } from './store';
import { ApiError, accountBalance, buildLedgerIndex, computeInvestmentPosition, localTodayIsoDay } from './ledger';

const DAY = 24 * 60 * 60 * 1000;

/** A credit card is any liability whose category the cards feature owns - never a name match. */
export const isCard = (account: AccountDoc): boolean => featureFor(account.type, account.subType ?? null) === 'Credit cards';

/** Reports, insights and tax serialise money as rupee decimals, unlike the ledger's paise. */
export function decimal(value: number | string | null | undefined): string {
    const numeric = Number(value ?? 0);
    return (Number.isFinite(numeric) ? numeric / 100 : 0).toFixed(2);
}

function computeSignedAccountTotals(data: Db, range?: { from: Date; to: Date }): Map<number, number> {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const totals = new Map<number, number>();
    const fromTime = range?.from.getTime();
    const toTime = range?.to.getTime();
    for (const split of data.splits) {
        const transaction = txById.get(split.transactionId);
        if (!transaction || transaction.status === 'VOIDED') continue;
        // An opening balance is the account's starting position, not a movement on the day it was
        // typed in, so it belongs to every report window that ends after the account existed.
        if (range && String(transaction.source ?? '').toUpperCase() !== 'OPENING') {
            const time = new Date(transaction.date).getTime();
            if (time < fromTime! || time > toTime!) continue;
        }
        totals.set(split.accountId, (totals.get(split.accountId) ?? 0) + split.amount);
    }
    return totals;
}

function bounds(from?: string, to?: string) {
    const start = from ? new Date(`${from.slice(0, 10)}T00:00:00`) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const end = to ? new Date(`${to.slice(0, 10)}T23:59:59.999`) : new Date();
    return { start, end };
}

function pnlLines(data: Db, type: 'INCOME' | 'EXPENSE', range: { start: Date; end: Date }, totalsMap?: Map<number, number>) {
    const totals = totalsMap ?? computeSignedAccountTotals(data, { from: range.start, to: range.end });
    return data.accounts
        .filter((account) => account.type === type && !account.isArchived)
        .map((account) => {
            const raw = totals.get(account.id) ?? 0;
            return {
                accountId: account.id,
                name: account.name,
                type,
                subType: account.subType ?? null,
                amount: decimal(type === 'INCOME' ? -raw : raw),
            };
        })
        .filter((line) => Number(line.amount) !== 0);
}

export async function profitAndLoss(from: string, to: string, compare: boolean) {
    const data = await load();
    const range = bounds(from, to);
    const totals = computeSignedAccountTotals(data, { from: range.start, to: range.end });
    const income = pnlLines(data, 'INCOME', range, totals);
    const expenses = pnlLines(data, 'EXPENSE', range, totals);
    const totalIncome = income.reduce((sum, line) => sum + Number(line.amount), 0);
    const totalExpenses = expenses.reduce((sum, line) => sum + Number(line.amount), 0);
    const netProfit = totalIncome - totalExpenses;

    let prior = null;
    if (compare) {
        const span = range.end.getTime() - range.start.getTime();
        const priorRange = { start: new Date(range.start.getTime() - span - 1), end: new Date(range.start.getTime() - 1) };
        const priorTotals = computeSignedAccountTotals(data, { from: priorRange.start, to: priorRange.end });
        const priorIncome = pnlLines(data, 'INCOME', priorRange, priorTotals).reduce((sum, line) => sum + Number(line.amount), 0);
        const priorExpenses = pnlLines(data, 'EXPENSE', priorRange, priorTotals).reduce((sum, line) => sum + Number(line.amount), 0);
        prior = {
            totalIncome: priorIncome.toFixed(2),
            totalExpenses: priorExpenses.toFixed(2),
            netProfit: (priorIncome - priorExpenses).toFixed(2),
        };
    }

    return {
        from: range.start.toISOString().slice(0, 10),
        to: range.end.toISOString().slice(0, 10),
        income,
        expenses,
        totalIncome: totalIncome.toFixed(2),
        totalExpenses: totalExpenses.toFixed(2),
        netProfit: netProfit.toFixed(2),
        marginPercent: totalIncome > 0 ? Math.round((netProfit / totalIncome) * 1000) / 10 : null,
        prior,
    };
}

export async function balanceSheet(asOf: string) {
    const data = await load();
    const end = new Date(`${asOf.slice(0, 10)}T23:59:59.999`);
    const endTime = end.getTime();
    const range = { from: new Date(0), to: end };
    const totals = computeSignedAccountTotals(data, range);
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));

    const lines = (type: 'ASSET' | 'LIABILITY' | 'EQUITY') =>
        data.accounts
            .filter((account) => account.type === type && !account.isArchived)
            .map((account) => {
                let raw = totals.get(account.id) ?? 0;
                if (type === 'ASSET') raw = liveAccountValuationPaise(data, account, raw);
                return {
                    accountId: account.id,
                    name: account.name,
                    type,
                    subType: account.subType ?? null,
                    amount: decimal(type === 'ASSET' ? raw : -raw),
                };
            })
            .filter((line) => Number(line.amount) !== 0);

    const rawAssets: { accountId: number; name: string; type: 'ASSET' | 'LIABILITY' | 'EQUITY'; subType: string | null; amount: string }[] = [];
    const rawLiabilities: { accountId: number; name: string; type: 'ASSET' | 'LIABILITY' | 'EQUITY'; subType: string | null; amount: string }[] = [];
    for (const account of data.accounts) {
        if (account.isArchived) continue;
        if (account.type === 'ASSET') {
            const raw = liveAccountValuationPaise(data, account, totals.get(account.id) ?? 0);
            if (raw === 0) continue;
            const isReceivable = (account.subType ?? '').toLowerCase().includes('receivable');
            if (isReceivable && raw < 0) {
                rawLiabilities.push({
                    accountId: account.id,
                    name: account.name,
                    type: 'LIABILITY',
                    subType: 'Payable',
                    amount: decimal(-raw),
                });
            } else {
                rawAssets.push({
                    accountId: account.id,
                    name: account.name,
                    type: 'ASSET',
                    subType: account.subType ?? null,
                    amount: decimal(raw),
                });
            }
        } else if (account.type === 'LIABILITY') {
            const raw = totals.get(account.id) ?? 0;
            if (raw === 0) continue;
            if (raw > 0) {
                rawAssets.push({
                    accountId: account.id,
                    name: `${account.name} (credit balance)`,
                    type: 'ASSET',
                    subType: 'Credit balance',
                    amount: decimal(raw),
                });
            } else {
                rawLiabilities.push({
                    accountId: account.id,
                    name: account.name,
                    type: 'LIABILITY',
                    subType: account.subType ?? null,
                    amount: decimal(-raw),
                });
            }
        }
    }
    const assets = rawAssets;
    const liabilities = rawLiabilities;
    const equity = lines('EQUITY');
    let incomeAll = 0;
    let expenseAll = 0;
    for (const split of data.splits) {
        const account = accountById.get(split.accountId);
        const transaction = txById.get(split.transactionId);
        if (!account || !transaction || transaction.status === 'VOIDED') continue;
        if (account.type !== 'INCOME' && account.type !== 'EXPENSE') continue;
        if (new Date(transaction.date).getTime() > endTime) continue;
        if (account.type === 'INCOME') incomeAll -= split.amount;
        else expenseAll += split.amount;
    }

    const totalAssets = assets.reduce((sum, line) => sum + Number(line.amount), 0);
    const totalLiabilities = liabilities.reduce((sum, line) => sum + Number(line.amount), 0);
    const totalEquity = equity.reduce((sum, line) => sum + Number(line.amount), 0);
    const retained = (incomeAll - expenseAll) / 100;

    return {
        asOf: end.toISOString().slice(0, 10),
        assets,
        liabilities,
        equity,
        totalAssets: totalAssets.toFixed(2),
        totalLiabilities: totalLiabilities.toFixed(2),
        totalEquity: totalEquity.toFixed(2),
        retainedEarnings: retained.toFixed(2),
        totalLiabilitiesAndEquity: (totalLiabilities + totalEquity + retained).toFixed(2),
        balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity + retained)) < 0.01,
    };
}

export async function cashFlow(from: string, to: string) {
    const data = await load();
    const range = bounds(from, to);
    const endOfToday = new Date(`${localTodayIsoDay()}T23:59:59.999`);
    const effectiveEndMs = Math.min(range.end.getTime(), endOfToday.getTime());
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    const sections = {
        operating: { inflow: 0, outflow: 0, items: new Map<string, number>() },
        investing: { inflow: 0, outflow: 0, items: new Map<string, number>() },
        financing: { inflow: 0, outflow: 0, items: new Map<string, number>() },
    };

    let net = 0;
    const opening = data.splits.reduce((sum, split) => {
        const account = accountById.get(split.accountId);
        const transaction = txById.get(split.transactionId);
        if (!account || !transaction || account.type !== 'ASSET' || transaction.status === 'VOIDED') return sum;
        return new Date(transaction.date).getTime() < range.start.getTime() ? sum + split.amount : sum;
    }, 0);
    let closing = opening;

    const splitsByTxId = new Map<number, SplitDoc[]>();
    for (const split of data.splits) {
        let bucket = splitsByTxId.get(split.transactionId);
        if (!bucket) {
            bucket = [];
            splitsByTxId.set(split.transactionId, bucket);
        }
        bucket.push(split);
    }

    for (const transaction of data.transactions) {
        if (transaction.status === 'VOIDED') continue;
        const time = new Date(transaction.date).getTime();
        if (time < range.start.getTime() || time > effectiveEndMs) continue;
        const splits = splitsByTxId.get(transaction.id) ?? [];
        const assetLines = splits.filter((split) => accountById.get(split.accountId)?.type === 'ASSET');
        if (assetLines.length === 0) continue;
        const cash = assetLines.reduce((sum, split) => sum + split.amount, 0);
        const others = splits.filter((split) => accountById.get(split.accountId)?.type !== 'ASSET');
        const hasIncomeExpense = others.some((split) => ['INCOME', 'EXPENSE'].includes(accountById.get(split.accountId)?.type ?? ''));
        const bucket = hasIncomeExpense ? sections.operating : others.length > 0 && others.every((split) => ['LIABILITY', 'EQUITY'].includes(accountById.get(split.accountId)?.type ?? '')) ? sections.financing : sections.investing;
        if (cash >= 0) bucket.inflow += cash;
        else bucket.outflow += -cash;
        const key = transaction.description || 'Other';
        bucket.items.set(key, (bucket.items.get(key) ?? 0) + cash);
        net += cash;
        closing += cash;
    }

    const shape = (section: (typeof sections)['operating']) => ({
        inflow: decimal(section.inflow),
        outflow: decimal(section.outflow),
        net: decimal(section.inflow - section.outflow),
        items: [...section.items.entries()].map(([name, amount]) => ({ name, amount: decimal(amount) })).sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount))).slice(0, 20),
    });

    return {
        from: range.start.toISOString().slice(0, 10),
        to: range.end.toISOString().slice(0, 10),
        opening: decimal(opening),
        closing: decimal(closing),
        net: decimal(net),
        operating: shape(sections.operating),
        investing: shape(sections.investing),
        financing: shape(sections.financing),
    };
}

export async function trialBalance(asOf: string) {
    const data = await load();
    const end = new Date(`${asOf.slice(0, 10)}T23:59:59.999`);
    const totals = computeSignedAccountTotals(data, { from: new Date(0), to: end });
    const rows = data.accounts
        .filter((account) => !account.isArchived)
        .map((account) => {
            const raw = totals.get(account.id) ?? 0;
            return {
                accountId: account.id,
                name: account.name,
                type: account.type,
                subType: account.subType ?? null,
                debit: raw > 0 ? decimal(raw) : '0.00',
                credit: raw < 0 ? decimal(-raw) : '0.00',
            };
        })
        .filter((row) => row.debit !== '0.00' || row.credit !== '0.00');
    const totalDebit = rows.reduce((sum, row) => sum + Number(row.debit), 0);
    const totalCredit = rows.reduce((sum, row) => sum + Number(row.credit), 0);
    return {
        asOf: end.toISOString().slice(0, 10),
        rows,
        totalDebit: totalDebit.toFixed(2),
        totalCredit: totalCredit.toFixed(2),
        balanced: Math.abs(totalDebit - totalCredit) < 0.01,
    };
}

function fiscalYearBounds(startMonth: number, now = new Date()) {
    const month = Math.min(12, Math.max(1, startMonth || 4)) - 1;
    let start = new Date(Date.UTC(now.getUTCFullYear(), month, 1));
    if (start.getTime() > now.getTime()) start = new Date(Date.UTC(now.getUTCFullYear() - 1, month, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear() + 1, month, 0, 23, 59, 59, 999));
    return { start, end };
}

function slabTax(taxable: number, slabs: { upTo: number; rate: number }[]) {
    let tax = 0;
    let previous = 0;
    for (const slab of slabs) {
        if (taxable <= previous) break;
        const slice = Math.min(taxable, slab.upTo) - previous;
        tax += slice * slab.rate;
        previous = slab.upTo;
    }
    return Math.max(0, Math.round(tax));
}

export const TAX_DISCLAIMER = 'An estimate from your own ledger only: it ignores salary structure, exemptions outside this app and surcharge. Confirm with a tax professional.';

export async function getTaxProfile() {
    const data = await load();
    return (
        data.taxProfile ?? {
            regime: 'NEW',
            fiscalYearStartMonth: 4,
            deductions: [],
            notes: null,
        }
    );
}

export async function taxSummary() {
    const data = await load();
    const profile = data.taxProfile ?? { regime: 'NEW', fiscalYearStartMonth: 4, deductions: [], notes: null };
    const { start, end } = fiscalYearBounds(profile.fiscalYearStartMonth);
    const range = { from: start, to: end };
    const incomeLines = pnlLines(data, 'INCOME', { start, end });
    const totalIncome = Math.round(incomeLines.reduce((sum, line) => sum + Number(line.amount), 0) * 100);
    const totalExpenses = Math.round(pnlLines(data, 'EXPENSE', { start, end }).reduce((sum, line) => sum + Number(line.amount), 0) * 100);

    const deductions = profile.deductions.map((deduction) => {
        const limit = money(deduction.limitPaise);
        const used = data.transactions
            .filter((transaction) => transaction.status !== 'VOIDED' && (transaction.tags ?? []).includes(deduction.tag))
            .filter((transaction) => {
                const time = new Date(transaction.date).getTime();
                return time >= start.getTime() && time <= end.getTime();
            })
            .reduce((sum, transaction) => {
                const expense = data.splits
                    .filter((split) => split.transactionId === transaction.id)
                    .reduce((legs, split) => {
                        const account = data.accounts.find((row) => row.id === split.accountId);
                        return account?.type === 'EXPENSE' ? legs + split.amount : legs;
                    }, 0);
                return sum + Math.max(0, expense);
            }, 0);
        return {
            label: deduction.label,
            tag: deduction.tag,
            limit: decimal(limit),
            used: decimal(used),
            remaining: decimal(Math.max(0, limit - used)),
            over: used > limit,
        };
    });

    const newRegime = profile.regime !== 'OLD';
    const standardDeduction = newRegime ? 75000_00 : 50000_00;
    const deductionTotal = deductions.reduce((sum, deduction) => sum + Math.min(money(deduction.used) * 100, money(deduction.limit)), 0);
    const taxable = Math.max(0, totalIncome - standardDeduction - (newRegime ? 0 : deductionTotal));
    const slabs = newRegime
        ? [
              { upTo: 400000_00, rate: 0 },
              { upTo: 800000_00, rate: 0.05 },
              { upTo: 1200000_00, rate: 0.1 },
              { upTo: 1600000_00, rate: 0.15 },
              { upTo: 2000000_00, rate: 0.2 },
              { upTo: 2400000_00, rate: 0.25 },
              { upTo: Number.MAX_SAFE_INTEGER, rate: 0.3 },
          ]
        : [
              { upTo: 250000_00, rate: 0 },
              { upTo: 500000_00, rate: 0.05 },
              { upTo: 1000000_00, rate: 0.2 },
              { upTo: Number.MAX_SAFE_INTEGER, rate: 0.3 },
          ];
    let tax = slabTax(taxable, slabs);
    if (newRegime && taxable <= 1200000_00) tax = 0;
    if (!newRegime && taxable <= 500000_00) tax = 0;
    const cess = Math.round(tax * 0.04);
    tax += cess;

    const gains = capitalGainsFor(data, start, end);
    const capitalGains = {
        proceeds: gains.totals.proceeds,
        estimatedCost: gains.totals.cost,
        estimatedGain: gains.totals.gain,
        shortTerm: gains.totals.shortTerm,
        longTerm: gains.totals.longTerm,
        note: gains.note,
    };

    const dueDates = [
        { month: 5, day: 15, label: 'First instalment', cumulativePercent: 15 },
        { month: 8, day: 15, label: 'Second instalment', cumulativePercent: 45 },
        { month: 11, day: 15, label: 'Third instalment', cumulativePercent: 75 },
        { month: 2, day: 15, label: 'Final instalment', cumulativePercent: 100 },
    ];
    const advanceTax = dueDates.map((row) => {
        const year = start.getFullYear() + (row.month < profile.fiscalYearStartMonth ? 1 : 0);
        const due = new Date(year, row.month, row.day);
        const paid = data.transactions
            .filter((transaction) => transaction.status !== 'VOIDED' && (transaction.tags ?? []).includes('advance-tax'))
            .filter((transaction) => new Date(transaction.date).getTime() <= due.getTime())
            .reduce((sum, transaction) => {
                return (
                    sum +
                    data.splits
                        .filter((split) => split.transactionId === transaction.id)
                        .reduce((legs, split) => {
                            const account = data.accounts.find((engineAccount) => engineAccount.id === split.accountId);
                            return account?.type === 'EXPENSE' ? legs + split.amount : legs;
                        }, 0)
                );
            }, 0);
        return { due: due.toISOString().slice(0, 10), label: row.label, cumulativePercent: row.cumulativePercent, amount: decimal(Math.round((tax * row.cumulativePercent) / 100)), paidSoFar: decimal(paid) };
    });

    return {
        fiscalYear: {
            label: `FY ${start.getUTCFullYear()}-${String((start.getUTCFullYear() + 1) % 100).padStart(2, '0')}`,
            from: start.toISOString().slice(0, 10),
            to: end.toISOString().slice(0, 10),
        },
        profile,
        income: incomeLines.map((line) => ({ name: line.name, amount: line.amount })),
        totalIncome: decimal(totalIncome),
        totalExpenses: decimal(totalExpenses),
        deductions,
        capitalGains,
        standardDeduction: decimal(standardDeduction),
        estimatedTaxableIncome: decimal(taxable),
        estimatedTax: decimal(tax),
        effectiveRatePercent: totalIncome > 0 ? Math.round((tax / totalIncome) * 1000) / 10 : null,
        advanceTax,
        disclaimer: TAX_DISCLAIMER,
    };
}

const LONG_TERM_DAYS = 365;

function holdingTerm(buyDate: Date | null, saleDate: Date): 'STCG' | 'LTCG' {
    if (!buyDate) return 'STCG';
    const days = Math.floor((saleDate.getTime() - buyDate.getTime()) / DAY);
    return days > LONG_TERM_DAYS ? 'LTCG' : 'STCG';
}

function fifoCapitalGains(
    accountId: number,
    accountName: string,
    legs: { transactionId: number; date: Date; amount: number; units: number | null }[],
) {
    const lots: {
        accountId: number;
        accountName: string;
        transactionId: number;
        saleDate: Date;
        buyDate: Date | null;
        units: number;
        proceedsPaise: number;
        costPaise: number;
    }[] = [];
    let skippedLegs = 0;
    const open: { date: Date; units: number; costPaise: number; transactionId: number }[] = [];

    for (const leg of legs) {
        const unitsDelta = leg.units ?? 0;
        if (unitsDelta > 0) {
            open.push({ date: leg.date, units: unitsDelta, costPaise: Math.abs(leg.amount), transactionId: leg.transactionId });
            continue;
        }
        if (unitsDelta === 0) {
            skippedLegs += 1;
            continue;
        }

        const soldTotal = -unitsDelta;
        const proceedsTotal = Math.abs(leg.amount);
        const availableUnits = open.reduce((sum, lot) => sum + lot.units, 0);
        if (availableUnits <= 0) {
            lots.push({
                accountId,
                accountName,
                transactionId: leg.transactionId,
                saleDate: leg.date,
                buyDate: null,
                units: soldTotal,
                proceedsPaise: proceedsTotal,
                costPaise: 0,
            });
            continue;
        }

        let proceedsLeft = proceedsTotal;
        let remaining = soldTotal;
        let matched = 0;
        for (const lot of open) {
            if (remaining <= 0) break;
            if (lot.units <= 0) continue;
            const sold = Math.min(lot.units, remaining);
            const proceedsPaise = Math.round(proceedsTotal * (sold / soldTotal));
            const costPaise = Math.round(lot.costPaise * (sold / lot.units));
            lots.push({
                accountId,
                accountName,
                transactionId: leg.transactionId,
                saleDate: leg.date,
                buyDate: lot.date,
                units: sold,
                proceedsPaise,
                costPaise,
            });
            proceedsLeft -= proceedsPaise;
            const oldUnits = lot.units;
            const oldCost = lot.costPaise;
            lot.units = oldUnits - sold;
            lot.costPaise = Math.round(oldCost * (lot.units / oldUnits));
            remaining -= sold;
            matched += 1;
        }
        if (matched > 0 && proceedsLeft !== 0) {
            lots[lots.length - 1].proceedsPaise += proceedsLeft;
        }
        for (let i = open.length - 1; i >= 0; i -= 1) {
            if (open[i].units <= 0) open.splice(i, 1);
        }
    }

    return { lots, skippedLegs };
}

function capitalGainsFor(data: Db, from: Date, to: Date) {
    const investments = data.accounts
        .filter((account) => account.type === 'ASSET' && !account.isArchived && account.units != null)
        .sort((a, b) => a.name.localeCompare(b.name));
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const sales: {
        transactionId: number;
        accountId: number;
        accountName: string;
        saleDate: string;
        buyDate: string | null;
        units: number;
        proceeds: string;
        cost: string;
        gain: string;
        holdingDays: number;
        term: 'STCG' | 'LTCG';
    }[] = [];
    let skippedLegs = 0;

    for (const account of investments) {
        const accountLegs = data.splits
            .filter((split) => split.accountId === account.id)
            .map((split) => ({ split, tx: txById.get(split.transactionId) }))
            .filter((entry): entry is { split: (typeof data.splits)[number]; tx: TransactionDoc } => Boolean(entry.tx && entry.tx.status !== 'VOIDED'))
            .sort((a, b) => a.tx.date.localeCompare(b.tx.date))
            .map(({ split, tx }) => ({
                transactionId: split.transactionId,
                date: new Date(tx.date),
                amount: split.amount,
                units: split.units ?? null,
            }));
        if (accountLegs.length === 0) continue;
        const matched = fifoCapitalGains(account.id, account.name, accountLegs);
        skippedLegs += matched.skippedLegs;
        for (const lot of matched.lots.filter((item) => item.saleDate.getTime() >= from.getTime() && item.saleDate.getTime() <= to.getTime())) {
            const holdingDays = lot.buyDate ? Math.floor((lot.saleDate.getTime() - lot.buyDate.getTime()) / DAY) : 0;
            sales.push({
                transactionId: lot.transactionId,
                accountId: lot.accountId,
                accountName: lot.accountName,
                saleDate: lot.saleDate.toISOString().slice(0, 10),
                buyDate: lot.buyDate ? lot.buyDate.toISOString().slice(0, 10) : null,
                units: Math.round(lot.units * 1e6) / 1e6,
                proceeds: decimal(lot.proceedsPaise),
                cost: decimal(lot.costPaise),
                gain: decimal(lot.proceedsPaise - lot.costPaise),
                holdingDays,
                term: holdingTerm(lot.buyDate, lot.saleDate),
            });
        }
    }

    const totalProceeds = sales.reduce((sum, row) => sum + Math.round(Number(row.proceeds) * 100), 0);
    const totalCost = sales.reduce((sum, row) => sum + Math.round(Number(row.cost) * 100), 0);
    const shortTerm = sales.filter((row) => row.term === 'STCG').reduce((sum, row) => sum + Math.round(Number(row.gain) * 100), 0);
    const longTerm = sales.filter((row) => row.term === 'LTCG').reduce((sum, row) => sum + Math.round(Number(row.gain) * 100), 0);

    return {
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
        sales,
        totals: {
            proceeds: decimal(totalProceeds),
            cost: decimal(totalCost),
            gain: decimal(shortTerm + longTerm),
            shortTerm: decimal(shortTerm),
            longTerm: decimal(longTerm),
        },
        skippedLegs,
        note: 'FIFO lot-wise gains from investment sale legs; holding periods over 365 days count as long-term.',
    };
}

export async function capitalGainsStatement(from?: string, to?: string) {
    const data = await load();
    const profile = data.taxProfile ?? { regime: 'NEW', fiscalYearStartMonth: 4, deductions: [], notes: null };
    const fiscal = fiscalYearBounds(profile.fiscalYearStartMonth);
    const start = from ? new Date(`${from.slice(0, 10)}T00:00:00.000Z`) : fiscal.start;
    const end = to ? new Date(`${to.slice(0, 10)}T23:59:59.999Z`) : fiscal.end;
    return capitalGainsFor(data, start, end);
}

export async function updateTaxProfile(body: Record<string, unknown>) {
    return mutate((data) => {
        const current = data.taxProfile ?? { regime: 'NEW', fiscalYearStartMonth: 4, deductions: [], notes: null };
        data.taxProfile = {
            regime: body.regime === 'OLD' ? 'OLD' : 'NEW',
            fiscalYearStartMonth: Number(body.fiscalYearStartMonth ?? current.fiscalYearStartMonth ?? 4),
            deductions: Array.isArray(body.deductions)
                ? (body.deductions as { label: string; tag: string; limitPaise: string }[]).map((row) => ({
                      label: String(row.label ?? ''),
                      tag: String(row.tag ?? '').replace(/^#/, ''),
                      limitPaise: paise(row.limitPaise),
                  }))
                : current.deductions,
            notes: body.notes === undefined ? current.notes : body.notes === null ? null : String(body.notes),
        };
        return data.taxProfile;
    });
}

function monthRange(offset = 0) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999);
    return { start, end };
}

function incomeExpense(data: Db, range: { start: Date; end: Date }) {
    const txById = new Map(data.transactions.map((transaction) => [transaction.id, transaction]));
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));
    let income = 0;
    let expense = 0;
    const perAccount = new Map<number, number>();
    for (const split of data.splits) {
        const transaction = txById.get(split.transactionId);
        const account = accountById.get(split.accountId);
        if (!transaction || !account || transaction.status === 'VOIDED') continue;
        const time = new Date(transaction.date).getTime();
        if (time < range.start.getTime() || time > range.end.getTime()) continue;
        if (account.type === 'INCOME') income -= split.amount;
        if (account.type === 'EXPENSE') {
            expense += split.amount;
            perAccount.set(account.id, (perAccount.get(account.id) ?? 0) + split.amount);
        }
    }
    return { income, expense, perAccount, accountById };
}

export async function digest() {
    const data = await load();
    const current = incomeExpense(data, monthRange(0));
    const previous = incomeExpense(data, monthRange(-1));
    const topCategories = [...current.perAccount.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([accountId, amount]) => ({ name: current.accountById.get(accountId)?.name ?? 'Category', amount: decimal(amount) }));
    const now = new Date();
    return {
        month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
        income: decimal(current.income),
        expense: decimal(current.expense),
        net: decimal(current.income - current.expense),
        previousExpense: decimal(previous.expense),
        changePercent: previous.expense > 0 ? Math.round(((current.expense - previous.expense) / previous.expense) * 1000) / 10 : null,
        topCategories,
    };
}

export async function insights() {
    const data = await load();
    const current = incomeExpense(data, monthRange(0));
    const previous = incomeExpense(data, monthRange(-1));
    const items: { id: string; tone: 'positive' | 'neutral' | 'warning'; title: string; detail: string; action?: { label: string; tab: string }; amount?: string }[] = [];

    if (current.income > 0) {
        const rate = Math.round(((current.income - current.expense) / current.income) * 1000) / 10;
        items.push({
            id: 'savings-rate',
            tone: rate >= 20 ? 'positive' : rate >= 0 ? 'neutral' : 'warning',
            title: rate >= 20 ? `You are saving ${rate}% of income this month` : rate >= 0 ? `Savings rate is ${rate}% this month` : `You are spending more than you earn`,
            detail: `${decimal(current.income)} came in and ${decimal(current.expense)} went out this month.`,
            action: { label: 'Open reports', tab: 'reports' },
        });
    }

    const movers = [...current.perAccount.entries()]
        .map(([accountId, amount]) => ({ accountId, amount, before: previous.perAccount.get(accountId) ?? 0 }))
        .filter((row) => row.before > 0 && row.amount > row.before * 1.25 && row.amount - row.before > 500_00)
        .sort((a, b) => b.amount - b.before - (a.amount - a.before))
        .slice(0, 2);
    for (const mover of movers) {
        items.push({
            id: `spike-${mover.accountId}`,
            tone: 'warning',
            title: `${current.accountById.get(mover.accountId)?.name ?? 'A category'} is up ${Math.round(((mover.amount - mover.before) / mover.before) * 100)}%`,
            detail: `${decimal(mover.amount)} this month against ${decimal(mover.before)} last month.`,
            amount: decimal(mover.amount - mover.before),
            action: { label: 'See transactions', tab: 'transactions' },
        });
    }

    const budgets = await load().then((state) => state.budgets);
    for (const budget of budgets.slice(0, 2)) {
        const itemsInBudget = data.budgetItems.filter((item) => item.budgetId === budget.id && item.accountId);
        for (const item of itemsInBudget) {
            const spent = current.perAccount.get(item.accountId as number) ?? 0;
            const limit = money(item.amountPaise);
            if (limit > 0 && spent > limit) {
                items.push({
                    id: `budget-${item.id}`,
                    tone: 'warning',
                    title: `${item.name} is over budget`,
                    detail: `${decimal(spent)} spent against a limit of ${decimal(limit)}.`,
                    amount: decimal(spent - limit),
                    action: { label: 'Open plan', tab: 'plan' },
                });
            }
        }
    }

    if (items.length === 0) {
        items.push({
            id: 'starter',
            tone: 'neutral',
            title: 'Log a few weeks of spending to unlock insights',
            detail: 'Insights compare this month with the last one and flag budget overruns.',
            action: { label: 'Add a transaction', tab: 'add' },
        });
    }
    return { insights: items.slice(0, 4), generatedAt: new Date().toISOString() };
}

export async function search(term: string) {
    const data = await load();
    const rawTerm = String(term ?? '').trim();
    const query = rawTerm.toLowerCase();
    if (query.length < 2) return { query: term, transactions: [], accounts: [], totals: { transactions: 0, accounts: 0 } };
    const accountById = new Map(data.accounts.map((account) => [account.id, account]));

    // Parse optional signed/decimal amount query (e.g. "850", "-850.50", "₹1,234.00", "+500").
    const cleanedNum = rawTerm.replace(/[₹$,€£\s,]/g, '');
    const numericMatch = /^([+-])?(\d+(?:\.\d{1,2})?)$/.exec(cleanedNum);
    const amountQueryPaise = numericMatch ? Math.round(Number(numericMatch[2]) * 100) : null;
    const amountQuerySign = numericMatch?.[1] ?? null;

    const transactions = data.transactions
        .filter((transaction) => transaction.status !== 'VOIDED')
        .map((transaction) => {
            const splits = data.splits.filter((split) => split.transactionId === transaction.id);
            const accounts = splits.map((split) => accountById.get(split.accountId)?.name ?? '').join(' ');
            const hasIncome = splits.some((split) => accountById.get(split.accountId)?.type === 'INCOME');
            const hasExpense = splits.some((split) => accountById.get(split.accountId)?.type === 'EXPENSE');
            let signedTotal = 0;
            if (hasIncome) {
                signedTotal = splits.reduce((sum, split) => sum + (accountById.get(split.accountId)?.type === 'INCOME' ? -split.amount : 0), 0);
            } else if (hasExpense) {
                signedTotal = -splits.reduce((sum, split) => sum + (accountById.get(split.accountId)?.type === 'EXPENSE' ? split.amount : 0), 0);
            } else {
                signedTotal = splits.reduce((sum, split) => (split.amount > 0 ? sum + split.amount : sum), 0);
            }
            const amountMatches =
                amountQueryPaise !== null &&
                (amountQuerySign === '-'
                    ? signedTotal === -amountQueryPaise
                    : amountQuerySign === '+'
                      ? signedTotal === amountQueryPaise
                      : Math.abs(signedTotal) === amountQueryPaise);
            return { transaction, accounts, total: signedTotal, amountMatches };
        })
        .filter(
            (row) =>
                row.amountMatches ||
                row.transaction.description.toLowerCase().includes(query) ||
                row.accounts.toLowerCase().includes(query) ||
                (row.transaction.tags ?? []).some((tag) => tag.toLowerCase().includes(query)),
        )
        .sort((a, b) => b.transaction.date.localeCompare(a.transaction.date))
        .slice(0, 25)
        .map((row) => ({
            id: row.transaction.id,
            date: row.transaction.date,
            description: row.transaction.description,
            amount: paise(row.total),
            accountName: row.accounts.split(' ')[0] || null,
            tags: row.transaction.tags ?? [],
        }));

    const accounts = data.accounts
        .filter((account) => !account.isArchived && account.name.toLowerCase().includes(query))
        .slice(0, 10)
        .map((account) => ({ id: account.id, name: account.name, type: account.type, balance: paise(accountBalance(data, account.id)) }));

    return { query: term, transactions, accounts, totals: { transactions: transactions.length, accounts: accounts.length } };
}

export async function listNotifications() {
    const data = await load();
    return data.notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((row) => ({ ...row }));
}

export async function markNotificationRead(id: number) {
    return mutate((data) => {
        const row = data.notifications.find((item) => item.id === id);
        if (row) row.readAt = row.readAt ?? new Date().toISOString();
        return { success: true };
    });
}

export async function markAllNotificationsRead() {
    return mutate((data) => {
        const now = new Date().toISOString();
        data.notifications.forEach((row) => {
            row.readAt = row.readAt ?? now;
        });
        return { success: true };
    });
}

export async function deleteNotification(id: number) {
    return mutate((data) => {
        data.notifications = data.notifications.filter((row) => row.id !== id);
        return { success: true };
    });
}

export async function clearNotifications() {
    return mutate((data) => {
        const deleted = data.notifications.length;
        data.notifications = [];
        return { deleted };
    });
}

function amortise(outstanding: number, annualRate: number, emi: number, maxMonths = 600) {
    const schedule: { month: number; dueDate: string; emi: string; interest: string; principal: string; balance: string }[] = [];
    let balance = outstanding;
    const monthlyRate = annualRate / 100 / 12;
    const start = new Date();
    for (let month = 1; month <= maxMonths && balance > 0.5; month += 1) {
        const interest = Math.round(balance * monthlyRate);
        let principal = emi - interest;
        if (principal <= 0) break;
        if (principal > balance) principal = balance;
        balance -= principal;
        schedule.push({
            month,
            dueDate: new Date(start.getFullYear(), start.getMonth() + month, Math.min(start.getDate(), 28)).toISOString().slice(0, 10),
            emi: decimal(principal + interest),
            interest: decimal(interest),
            principal: decimal(principal),
            balance: decimal(balance),
        });
    }
    return schedule;
}

function loanMonthlyPaise(principalPaise: number, annualRate: number, months: number): number {
    if (principalPaise <= 0 || months <= 0) return 0;
    const r = annualRate / 100 / 12;
    if (r === 0) return Math.round(principalPaise / months);
    const factor = Math.pow(1 + r, months);
    return Math.round((principalPaise * r * factor) / (factor - 1));
}

function nextOccurrenceForDay(day: number): { due: string; days: number } {
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const clamp = (year: number, monthIndex: number) => Math.min(day, new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate());
    let due = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), clamp(now.getUTCFullYear(), now.getUTCMonth()));
    if (due < today) {
        const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
        due = Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), clamp(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth()));
    }
    return { due: new Date(due).toISOString().slice(0, 10), days: Math.round((due - today) / DAY) };
}

export async function listLoans() {
    const data = await load();
    const idx = buildLedgerIndex(data);
    return data.accounts
        .filter((account) => account.type === 'LIABILITY' && !account.isArchived && !isCard(account))
        .map((account) => {
            const outstandingRaw = -(idx.balancesByAccountId.get(account.id) ?? 0);
            const outstanding = Math.max(0, outstandingRaw);
            const principal = account.loanPrincipalPaise ?? Math.max(outstanding, account.creditLimit ?? 0);
            const rate = account.interestRate ?? null;
            const tenure = account.tenureMonths ?? null;
            const emi = account.emiPaise ?? account.minimumDue ?? (rate !== null && tenure ? loanMonthlyPaise(principal, rate, tenure) : 0);
            const schedule = rate !== null && emi > 0 ? amortise(outstanding, rate, emi) : [];
            const interestRemaining = schedule.reduce((sum, row) => sum + Math.round(Number(row.interest) * 100), 0);
            const dueDay = account.dueDay ?? (account.dueDate ? new Date(account.dueDate).getUTCDate() : null);
            const next = dueDay ? nextOccurrenceForDay(dueDay) : null;
            const monthsPaid = emi > 0 && tenure ? Math.max(0, Math.min(tenure, Math.round((principal - outstanding) / emi))) : null;
            return {
                accountId: account.id,
                name: account.name,
                subType: account.subType ?? null,
                outstanding: decimal(outstanding),
                principal: decimal(principal),
                interestRate: rate,
                tenureMonths: tenure ?? (schedule.length || null),
                emi: decimal(emi),
                monthsPaid,
                monthsRemaining: schedule.length || null,
                interestRemaining: schedule.length ? decimal(interestRemaining) : null,
                payoffDate: schedule.length ? schedule[schedule.length - 1].dueDate : null,
                nextDue: next?.due ?? null,
                daysToDue: next?.days ?? null,
                progressPercent: principal > 0 ? Math.min(100, Math.round(((principal - outstanding) / principal) * 1000) / 10) : 0,
                schedule: schedule.slice(0, 12),
            };
        });
}

export async function loanSchedule(accountId: number, extraRupees = 0) {
    const data = await load();
    const account = data.accounts.find((row) => row.id === accountId && row.type === 'LIABILITY');
    if (!account) throw new ApiError(404, 'Loan not found');
    const outstanding = Math.max(0, -accountBalance(data, account.id));
    const principal = account.loanPrincipalPaise ?? Math.max(outstanding, account.creditLimit ?? 0);
    const rate = account.interestRate ?? 0;
    const baseEmi = account.emiPaise ?? account.minimumDue ?? (account.tenureMonths ? loanMonthlyPaise(principal, rate, account.tenureMonths) : 0);
    const emi = Math.max(baseEmi, Math.round(extraRupees * 100)) + (baseEmi > 0 ? Math.round(extraRupees * 100) : 0);
    const schedule = rate >= 0 && emi > 0 ? amortise(outstanding, rate, emi) : [];
    const totalInterest = schedule.reduce((sum, row) => sum + Math.round(Number(row.interest) * 100), 0);
    return {
        accountId,
        outstanding: decimal(outstanding),
        principal: decimal(principal),
        interestRate: rate,
        tenureMonths: account.tenureMonths ?? (schedule.length || 12),
        extraPayment: decimal(Math.round(extraRupees * 100)),
        totalInterest: decimal(totalInterest),
        schedule: schedule.slice(0, 60),
    };
}

/**
 * Most recent occurrence of `statementDay` on or before the device's local
 * calendar day, clamped to month length (e.g. 31 lands on Feb 28/29), at
 * 23:59:59.999 UTC so all entries dated on the generation day are included.
 */
export function localLastStatementDateFor(statementDay: number, todayIso = localTodayIsoDay()): Date {
    const [yearStr, monthStr, dayStr] = todayIso.slice(0, 10).split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    const todayUtcEnd = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
    const clamp = (y: number, m: number) => Math.min(statementDay, new Date(Date.UTC(y, m, 0)).getUTCDate());
    let statementDate = new Date(Date.UTC(year, month - 1, clamp(year, month), 23, 59, 59, 999));
    if (statementDate.getTime() > todayUtcEnd) {
        const prev = new Date(Date.UTC(year, month - 2, 1));
        statementDate = new Date(
            Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth(), clamp(prev.getUTCFullYear(), prev.getUTCMonth() + 1), 23, 59, 59, 999),
        );
    }
    return statementDate;
}

export interface LocalCardCycle {
    statementDate: string | null;
    statementOwedPaise: number | null;
    paidSinceStatementPaise: number;
    statementDuePaise: number;
    unbilledPaise: number;
    minimumDuePaise: number;
}

function minimumDuePaiseFor(statementOwedPaise: number, paidSincePaise: number): number {
    if (statementOwedPaise <= 0) return 0;
    const fivePercent = Math.floor((statementOwedPaise * 5) / 100);
    const floor = 500_00;
    const base = fivePercent > floor ? fivePercent : Math.min(floor, statementOwedPaise);
    return Math.max(0, base - paidSincePaise);
}

/**
 * Computes credit card bill due till the previous statement generation date
 * (less payments made after that date). Unbilled spends after the generation
 * date are excluded from `statementDuePaise`.
 */
export function computeLocalCardCycle(
    data: Db,
    account: AccountDoc,
    todayIso = localTodayIsoDay(),
    idx?: ReturnType<typeof buildLedgerIndex>,
): LocalCardCycle {
    const balance = idx ? (idx.balancesByAccountId.get(account.id) ?? 0) : accountBalance(data, account.id);
    const outstanding = Math.max(0, -balance);
    const statementDay = account.statementDay;
    if (!statementDay || statementDay < 1 || statementDay > 31) {
        const minDue = account.minimumDue != null ? account.minimumDue : minimumDuePaiseFor(outstanding, 0);
        return {
            statementDate: null,
            statementOwedPaise: null,
            paidSinceStatementPaise: 0,
            statementDuePaise: outstanding,
            unbilledPaise: 0,
            minimumDuePaise: minDue,
        };
    }

    const statementDate = localLastStatementDateFor(statementDay, todayIso);
    const cutoffMs = statementDate.getTime();
    const txById = new Map(data.transactions.map((tx) => [tx.id, tx]));
    let statementBalance = 0;
    let paidSince = 0;

    for (const split of data.splits) {
        if (split.accountId !== account.id) continue;
        const tx = txById.get(split.transactionId);
        if (!tx || tx.status !== 'COMPLETED') continue;
        const txMs = new Date(tx.date).getTime();
        if (!Number.isFinite(txMs)) continue;
        if (txMs <= cutoffMs) {
            statementBalance += split.amount;
        } else if (split.amount > 0) {
            paidSince += split.amount;
        }
    }

    const statementOwed = statementBalance < 0 ? -statementBalance : 0;
    const statementDue = Math.max(0, statementOwed - paidSince);
    const unbilled = Math.max(0, outstanding - statementDue);

    return {
        statementDate: statementDate.toISOString().slice(0, 10),
        statementOwedPaise: statementOwed,
        paidSinceStatementPaise: paidSince,
        statementDuePaise: statementDue,
        unbilledPaise: unbilled,
        minimumDuePaise: minimumDuePaiseFor(statementOwed, paidSince),
    };
}

export async function listCards() {
    const data = await load();
    const idx = buildLedgerIndex(data);
    const todayIso = localTodayIsoDay();
    return data.accounts
        .filter((account) => account.type === 'LIABILITY' && !account.isArchived && isCard(account))
        .map((account) => {
            const outstanding = Math.max(0, -(idx.balancesByAccountId.get(account.id) ?? 0));
            const limit = account.creditLimitPaise ?? account.creditLimit ?? 0;
            const utilisation = limit > 0 ? Math.round((outstanding / limit) * 1000) / 10 : null;
            const dueDay = account.dueDay ?? (account.dueDate ? new Date(account.dueDate).getUTCDate() : null);
            const next = dueDay ? nextOccurrenceForDay(dueDay) : null;
            const cycle = computeLocalCardCycle(data, account, todayIso, idx);
            return {
                accountId: account.id,
                name: account.name,
                outstanding: decimal(outstanding),
                creditLimit: limit > 0 ? decimal(limit) : null,
                utilisationPercent: utilisation,
                available: limit > 0 ? decimal(limit - outstanding) : null,
                dueDay,
                statementDay: account.statementDay ?? null,
                statementDate: cycle.statementDate,
                statementBalance: cycle.statementOwedPaise !== null ? decimal(cycle.statementOwedPaise) : null,
                statementDue: decimal(cycle.statementDuePaise),
                unbilled: decimal(cycle.unbilledPaise),
                nextDue: next?.due ?? null,
                daysToDue: next?.days ?? null,
                minimumDue: decimal(cycle.minimumDuePaise),
                health: utilisation === null ? 'unknown' : utilisation < 30 ? 'low' : utilisation < 60 ? 'medium' : 'high',
            };
        });
}

const rupeeInputToPaise = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const numeric = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    return Number.isFinite(numeric) ? Math.round(numeric * 100) : null;
};

export async function updateLoanTerms(accountId: number, body: Record<string, unknown>) {
    return mutate((data) => {
        const account = data.accounts.find((row) => row.id === accountId && row.type === 'LIABILITY');
        if (!account) throw new ApiError(404, 'Loan not found');
        if (body.interestRate !== undefined) account.interestRate = body.interestRate === null ? null : Number(body.interestRate);
        if (body.tenureMonths !== undefined) account.tenureMonths = body.tenureMonths === null ? null : Number(body.tenureMonths);
        if (body.loanPrincipalPaise !== undefined) account.loanPrincipalPaise = rupeeInputToPaise(body.loanPrincipalPaise);
        if (body.emiPaise !== undefined) {
            const val = rupeeInputToPaise(body.emiPaise);
            account.emiPaise = val;
            account.minimumDue = val;
        }
        if (body.minimumDue !== undefined) account.minimumDue = body.minimumDue === null ? null : money(body.minimumDue as string);
        if (body.creditLimitPaise !== undefined || body.creditLimit !== undefined) {
            const raw = body.creditLimitPaise !== undefined ? body.creditLimitPaise : body.creditLimit;
            const val = body.creditLimitPaise !== undefined ? rupeeInputToPaise(raw) : (raw === null ? null : money(raw as string));
            account.creditLimit = val;
            account.creditLimitPaise = val;
        }
        if (body.dueDay !== undefined) account.dueDay = body.dueDay === null ? null : Number(body.dueDay);
        if (body.statementDay !== undefined) account.statementDay = body.statementDay === null ? null : Number(body.statementDay);
        if (body.dueDate !== undefined) account.dueDate = body.dueDate ? String(body.dueDate) : null;
        return { success: true };
    });
}

const INVESTMENT_SUBTYPES = new Set(['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment']);

const INVESTMENT_CLASS_LABELS: Record<string, string> = {
    stock: 'Stocks',
    'mutual-fund': 'Mutual funds',
    crypto: 'Crypto',
    bond: 'Bonds',
    etf: 'ETFs',
    'other-investment': 'Other',
};

function investmentClassLabel(subType: string | null | undefined) {
    return INVESTMENT_CLASS_LABELS[(subType || '').toLowerCase()] || 'Other';
}

export async function portfolioAnalytics() {
    const data = await load();
    const idx = buildLedgerIndex(data);
    const rawHoldings = data.accounts
        .filter((account) => account.type === 'ASSET' && !account.isArchived && (account.units || account.symbol || INVESTMENT_SUBTYPES.has((account.subType ?? '').toLowerCase())))
        .map((account) => {
            const subType = (account.subType || 'other-investment').toLowerCase();
            const position = computeInvestmentPosition(data, account, idx);
            if (position.tracksUnits) {
                const units = position.units ?? 0;
                const invested = position.costBasisPaise;
                const averageCost = units > 0 ? invested / units / 100 : 0;
                const lastPrice = account.lastMarketPrice ?? averageCost;
                const marketValue = Math.round(units * lastPrice * 100);
                return {
                    accountId: account.id,
                    name: account.name,
                    symbol: account.symbol ?? null,
                    subType,
                    kind: 'units' as const,
                    units: Math.round(units * 1e6) / 1e6,
                    averageCost: averageCost.toFixed(2),
                    invested: decimal(invested),
                    lastPrice: lastPrice.toFixed(2),
                    marketValue: decimal(marketValue),
                    unrealised: decimal(marketValue - invested),
                    unrealisedPercent: invested > 0 ? Math.round(((marketValue - invested) / invested) * 1000) / 10 : null,
                    realised: decimal(position.realisedPaise),
                    weightPercent: 0,
                    firstBuy: position.firstBuy ? position.firstBuy.slice(0, 10) : null,
                    xirrPercent: null,
                    _marketPaise: marketValue,
                };
            }
            const bal = idx.balancesByAccountId.get(account.id) ?? 0;
            const marketValue = bal;
            const invested = bal;
            return {
                accountId: account.id,
                name: account.name,
                symbol: account.symbol ?? null,
                subType,
                kind: 'balance' as const,
                units: 0,
                averageCost: '0.00',
                invested: decimal(invested),
                lastPrice: '0.00',
                marketValue: decimal(marketValue),
                unrealised: '0.00',
                unrealisedPercent: null,
                realised: '0.00',
                weightPercent: 0,
                firstBuy: null,
                xirrPercent: null,
                _marketPaise: marketValue,
            };
        })
        .filter((row) => row._marketPaise !== 0 || Number(row.invested) !== 0);

    const totalMarketPaise = rawHoldings.reduce((sum, row) => sum + row._marketPaise, 0);
    const holdings = rawHoldings
        .map(({ _marketPaise, ...rest }) => ({
            ...rest,
            weightPercent: totalMarketPaise > 0 ? Math.round((_marketPaise / totalMarketPaise) * 10000) / 100 : 0,
        }))
        .sort((a, b) => Number(b.marketValue) - Number(a.marketValue));

    const totals = holdings.reduce(
        (sum, row) => ({
            invested: sum.invested + Math.round(Number(row.invested) * 100),
            marketValue: sum.marketValue + Math.round(Number(row.marketValue) * 100),
            unrealised: sum.unrealised + Math.round(Number(row.unrealised) * 100),
            realised: sum.realised,
        }),
        { invested: 0, marketValue: 0, unrealised: 0, realised: 0 },
    );
    const allocation = holdings.map((row) => ({ name: row.name, value: row.marketValue, weightPercent: row.weightPercent }));

    const byClass = new Map<string, { paise: number; holdings: number }>();
    for (const holding of holdings) {
        const bucket = byClass.get(holding.subType) ?? { paise: 0, holdings: 0 };
        bucket.paise += Math.round(Number(holding.marketValue) * 100);
        bucket.holdings += 1;
        byClass.set(holding.subType, bucket);
    }
    const classes = [...byClass.entries()]
        .map(([key, bucket]) => ({
            key,
            label: investmentClassLabel(key),
            value: decimal(bucket.paise),
            weightPercent: totalMarketPaise > 0 ? Math.round((bucket.paise / totalMarketPaise) * 10000) / 100 : 0,
            holdings: bucket.holdings,
        }))
        .sort((a, b) => b.weightPercent - a.weightPercent);

    const topThreePercent = Math.round(holdings.slice(0, 3).reduce((sum, holding) => sum + holding.weightPercent, 0) * 100) / 100;
    const hhi = Math.round(holdings.reduce((sum, holding) => sum + holding.weightPercent ** 2, 0));
    const level: 'low' | 'moderate' | 'high' = topThreePercent <= 60 && hhi < 2500 ? 'low' : topThreePercent <= 80 && hhi < 5000 ? 'moderate' : 'high';
    const flags = holdings.filter((holding) => holding.weightPercent >= 25).map((holding) => ({ name: holding.name, weightPercent: holding.weightPercent }));

    return {
        generatedAt: new Date().toISOString(),
        holdings,
        totals: {
            invested: decimal(totals.invested),
            marketValue: decimal(totals.marketValue),
            unrealised: decimal(totals.unrealised),
            realised: decimal(totals.realised),
            xirrPercent: null,
            count: holdings.length,
        },
        allocation,
        classes,
        concentration: flags,
        risk: {
            topHolding: holdings[0] ? { name: holdings[0].name, weightPercent: holdings[0].weightPercent } : null,
            topThreePercent,
            hhi,
            level,
            flags,
        },
        empty: holdings.length === 0,
    };
}

export async function netWorthSnapshots() {
    const data = await load();
    const today = localTodayIsoDay();
    const idx = buildLedgerIndex(data, { asOfDate: today });
    const accounts = data.accounts.filter((account) => !account.isArchived);
    const assets = accounts.filter((account) => account.type === 'ASSET').reduce((sum, account) => {
        if (INVESTMENT_SUBTYPES.has((account.subType ?? '').toLowerCase()) && account.units && account.lastMarketPrice) {
            return sum + Math.round(account.units * account.lastMarketPrice * 100);
        }
        return sum + (idx.balancesByAccountId.get(account.id) ?? 0);
    }, 0);
    const liabilities = accounts
        .filter((account) => account.type === 'LIABILITY')
        .reduce((sum, account) => sum + -(idx.balancesByAccountId.get(account.id) ?? 0), 0);
    const { netWorthHistory } = require('./ledger');
    const history: { date: string; netWorth: number; assets: number; liabilities: number }[] = await netWorthHistory();
    const rows = history.map((point) => ({ date: point.date, netWorth: paise(point.netWorth), assets: paise(point.assets), liabilities: paise(point.liabilities) }));
    if (rows.length === 0 || rows[rows.length - 1].date !== today) {
        rows.push({ date: today, netWorth: paise(assets - liabilities), assets: paise(assets), liabilities: paise(liabilities) });
    }
    return rows;
}

function monthKeyStr(date: Date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthKey(month: string, delta: number) {
    const [year, m] = month.split('-').map(Number);
    const date = new Date(Date.UTC(year, m - 1 + delta, 1));
    return monthKeyStr(date);
}

function monthShortLabel(month: string) {
    const [year, m] = month.split('-').map(Number);
    return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
}

function liveAccountValuationPaise(data: Db, account: Db['accounts'][number], ledgerPaise: number) {
    const sub = (account.subType ?? '').toLowerCase();
    if (account.type === 'ASSET' && INVESTMENT_SUBTYPES.has(sub) && account.units) {
        const upper = account.symbol?.trim().toUpperCase();
        const market = upper ? data.marketPrices.find((p) => p.symbol === upper)?.price : undefined;
        const price = market ?? account.lastMarketPrice;
        if (price && Number.isFinite(price)) {
            return Math.round(account.units * price * 100);
        }
    }
    return ledgerPaise;
}

export async function netWorthTimeline(months = 12) {
    const windowSize = Math.min(24, Math.max(1, Math.round(months || 12)));
    const data = await load();
    const txById = new Map(data.transactions.map((tx) => [tx.id, tx]));
    const byMonth = new Map<string, Map<number, number>>();
    let firstMonth: string | null = null;

    const todayDay = localTodayIsoDay();
    for (const split of data.splits) {
        const tx = txById.get(split.transactionId);
        if (!tx || tx.status !== 'COMPLETED') continue;
        if (String(tx.source ?? '').toUpperCase() !== 'OPENING' && String(tx.date).slice(0, 10) > todayDay) continue;
        const parsed = new Date(tx.date);
        if (Number.isNaN(parsed.getTime())) continue;
        const key = monthKeyStr(parsed);
        if (!firstMonth || key < firstMonth) firstMonth = key;
        let bucket = byMonth.get(key);
        if (!bucket) {
            bucket = new Map();
            byMonth.set(key, bucket);
        }
        bucket.set(split.accountId, (bucket.get(split.accountId) ?? 0) + split.amount);
    }

    const currentMonth = monthKeyStr(new Date());
    const windowStart = shiftMonthKey(currentMonth, -(windowSize - 1));
    const firstWalked = firstMonth && firstMonth > windowStart ? firstMonth : windowStart;

    const balances = new Map<number, number>();
    if (firstMonth && firstMonth < firstWalked) {
        for (const [month, bucket] of byMonth.entries()) {
            if (month < firstWalked) {
                for (const [accountId, amount] of bucket.entries()) {
                    balances.set(accountId, (balances.get(accountId) ?? 0) + amount);
                }
            }
        }
    }

    const points: { month: string; label: string; assets: number; liabilities: number; netWorth: number }[] = [];
    for (let month = firstWalked; month <= currentMonth; month = shiftMonthKey(month, 1)) {
        const bucket = byMonth.get(month);
        if (bucket) {
            for (const [accountId, amount] of bucket.entries()) {
                balances.set(accountId, (balances.get(accountId) ?? 0) + amount);
            }
        }
        let assets = 0;
        let liabilities = 0;
        for (const account of data.accounts) {
            if (account.isArchived) continue;
            const val = balances.get(account.id) ?? 0;
            if (account.type === 'ASSET') assets += val;
            else if (account.type === 'LIABILITY') liabilities += -val;
        }
        points.push({
            month,
            label: monthShortLabel(month),
            assets: Math.round(assets),
            liabilities: Math.round(liabilities),
            netWorth: Math.round(assets - liabilities),
        });
    }

    if (firstMonth) {
        let liveAssets = 0;
        let liveLiabilities = 0;
        for (const account of data.accounts) {
            if (account.isArchived) continue;
            const val = liveAccountValuationPaise(data, account, balances.get(account.id) ?? 0);
            if (account.type === 'ASSET') liveAssets += val;
            else if (account.type === 'LIABILITY') liveLiabilities += -val;
        }
        const live = {
            assets: Math.round(liveAssets),
            liabilities: Math.round(liveLiabilities),
            netWorth: Math.round(liveAssets - liveLiabilities),
        };
        const current = points.find((point) => point.month === currentMonth);
        if (current) Object.assign(current, live);
        else points.push({ month: currentMonth, label: monthShortLabel(currentMonth), ...live });
    }

    const liveValuation = data.accounts.some(
        (account) => account.type === 'ASSET' && INVESTMENT_SUBTYPES.has((account.subType ?? '').toLowerCase()) && Boolean(account.units),
    );

    return { points, liveValuation, firstMonth };
}

export async function netWorthBreakdown(date?: string) {
    const data = await load();
    const asOf = date ? new Date(`${date}T23:59:59.999Z`) : null;
    if (date && Number.isNaN(asOf!.getTime())) {
        throw new ApiError(400, 'date must be YYYY-MM-DD');
    }
    const cutoffDay = date ? date.slice(0, 10) : localTodayIsoDay();

    const txById = new Map(data.transactions.map((tx) => [tx.id, tx]));
    const balances = new Map<number, number>();
    for (const split of data.splits) {
        const tx = txById.get(split.transactionId);
        if (!tx || tx.status !== 'COMPLETED') continue;
        if (String(tx.source ?? '').toUpperCase() !== 'OPENING' && String(tx.date).slice(0, 10) > cutoffDay) continue;
        balances.set(split.accountId, (balances.get(split.accountId) ?? 0) + split.amount);
    }

    let assets = 0;
    let liabilities = 0;
    const accounts = data.accounts
        .filter((account) => !account.isArchived)
        .map((account) => {
            const raw = balances.get(account.id) ?? 0;
            const balance = Math.round(asOf ? raw : liveAccountValuationPaise(data, account, raw));
            if (account.type === 'ASSET') assets += balance;
            else if (account.type === 'LIABILITY') liabilities += -balance;
            return { id: account.id, name: account.name, type: account.type, subType: account.subType ?? null, balance };
        })
        .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));

    return {
        assets: Math.round(assets),
        liabilities: Math.round(liabilities),
        netWorth: Math.round(assets - liabilities),
        accounts,
    };
}

export async function reconcileLines(accountId: number, status: 'all' | 'cleared' | 'uncleared') {
    const data = await load();
    if (!data.accounts.some((account) => account.id === accountId)) throw new ApiError(404, 'Account not found');
    const reconciled = new Map(data.reconciled.map((row) => [row.splitId, row]));
    const rows = data.splits
        .filter((split) => split.accountId === accountId)
        .map((split) => ({ split, transaction: data.transactions.find((row) => row.id === split.transactionId) }))
        .filter((row) => row.transaction && row.transaction.status !== 'VOIDED')
        .sort((a, b) => new Date(b.transaction!.date).getTime() - new Date(a.transaction!.date).getTime())
        .map((row) => {
            const cleared = reconciled.get(row.split.id);
            return {
                splitId: row.split.id,
                transactionId: row.split.transactionId,
                date: row.transaction!.date,
                description: row.transaction!.description,
                amount: decimal(row.split.amount),
                status: cleared ? 'cleared' : 'uncleared',
                source: row.transaction!.source,
                tags: row.transaction!.tags ?? [],
                reconciledAt: cleared?.reconciledAt ?? null,
                statementRunId: cleared?.statementRunId ?? null,
            };
        })
        .filter((row) => status === 'all' || row.status === status);
    return rows;
}

export async function reconcileSummary(accountId: number) {
    const data = await load();
    const account = data.accounts.find((row) => row.id === accountId);
    if (!account) throw new ApiError(404, 'Account not found');
    const lines = await reconcileLines(accountId, 'all');
    const cleared = lines.filter((line) => line.status === 'cleared');
    const uncleared = lines.filter((line) => line.status === 'uncleared');
    const ledgerBalance = accountBalance(data, accountId);
    const clearedBalance = cleared.reduce((sum, line) => sum + Math.round(Number(line.amount) * 100), 0);
    return {
        accountId,
        accountName: account.name,
        ledgerBalance: decimal(ledgerBalance),
        clearedBalance: decimal(clearedBalance),
        unclearedBalance: decimal(ledgerBalance - clearedBalance),
        unclearedCount: uncleared.length,
        clearedCount: cleared.length,
        lastReconciledAt: cleared.map((line) => line.reconciledAt).filter(Boolean).sort().reverse()[0] ?? null,
    };
}

export async function completeReconcile(accountId: number, body: Record<string, unknown>) {
    const ids = Array.isArray(body.splitIds) ? (body.splitIds as unknown[]).map(Number).filter(Number.isFinite) : [];
    return mutate((data) => {
        if (!data.accounts.some((account) => account.id === accountId)) throw new ApiError(404, 'Account not found');
        const now = new Date().toISOString();
        for (const splitId of ids) {
            if (!data.splits.some((split) => split.id === splitId && split.accountId === accountId)) continue;
            const existing = data.reconciled.find((row) => row.splitId === splitId);
            if (existing) existing.reconciledAt = now;
            else data.reconciled.push({ splitId, reconciledAt: now, statementRunId: body.statementRunId ? String(body.statementRunId) : null });
        }
        const ledger = accountBalance(data, accountId);
        const cleared = data.reconciled
            .filter((row) => data.splits.some((split) => split.id === row.splitId && split.accountId === accountId))
            .reduce((sum, row) => sum + (data.splits.find((split) => split.id === row.splitId)?.amount ?? 0), 0);
        const statement = body.statementBalance === undefined || body.statementBalance === null || body.statementBalance === '' ? null : Math.round(Number(body.statementBalance) * 100);
        return {
            success: true,
            cleared: ids.length,
            ledgerBalance: decimal(ledger),
            clearedBalance: decimal(cleared),
            statementBalance: statement === null ? null : decimal(statement),
            difference: statement === null ? null : decimal(statement - cleared),
        };
    });
}

export async function undoReconcile(accountId: number, body: Record<string, unknown>) {
    const ids = Array.isArray(body.splitIds) ? (body.splitIds as unknown[]).map(Number).filter(Number.isFinite) : [];
    return mutate((data) => {
        data.reconciled = data.reconciled.filter((row) => !ids.includes(row.splitId));
        return { success: true };
    });
}

export async function reconcileAdjustment(accountId: number, statementBalance?: string) {
    const summary = await reconcileSummary(accountId);
    const statementPaise = statementBalance ? Math.round(Number(statementBalance) * 100) : 0;
    const clearedPaise = Math.round(Number(summary.clearedBalance) * 100);
    return {
        accountId,
        statementBalance: decimal(statementPaise),
        clearedBalance: summary.clearedBalance,
        difference: decimal(statementPaise - clearedPaise),
    };
}

export async function exportReportCsv(body: Record<string, unknown>) {
    const type = String(body.type ?? 'pnl');
    const from = String(body.from ?? '');
    const to = String(body.to ?? '');
    const asOf = String(body.asOf ?? new Date().toISOString().slice(0, 10));
    if (type === 'balance-sheet') {
        const sheet = await balanceSheet(asOf);
        const lines = ['Section,Name,Balance'];
        for (const r of sheet.assets) lines.push(`Asset,"${r.name}",${r.amount}`);
        for (const r of sheet.liabilities) lines.push(`Liability,"${r.name}",${r.amount}`);
        for (const r of sheet.equity) lines.push(`Equity,"${r.name}",${r.amount}`);
        return lines.join('\n');
    }
    const pnl = await profitAndLoss(from, to, false);
    const lines = ['Section,Name,Amount'];
    for (const r of pnl.income) lines.push(`Income,"${r.name}",${r.amount}`);
    for (const r of pnl.expenses) lines.push(`Expense,"${r.name}",${r.amount}`);
    return lines.join('\n');
}

export async function unreadNotificationCount() {
    const data = await load();
    return { count: data.notifications.filter((n) => !n.readAt).length };
}

const DEFAULT_LOCAL_PUSH_PREFS = {
    enabled: true,
    splits: true,
    recurring: true,
    billsDue: true,
    budgets: true,
    automation: true,
};

export async function getPushPreferences() {
    const data = await load();
    const raw = data.meta?.pushPrefs;
    if (!raw) return { ...DEFAULT_LOCAL_PUSH_PREFS };
    try {
        return { ...DEFAULT_LOCAL_PUSH_PREFS, ...(JSON.parse(raw) as Record<string, boolean>) };
    } catch {
        return { ...DEFAULT_LOCAL_PUSH_PREFS };
    }
}

export async function updatePushPreferences(patch: Record<string, unknown>) {
    return mutate((data) => {
        const current = (() => {
            try {
                return data.meta?.pushPrefs
                    ? { ...DEFAULT_LOCAL_PUSH_PREFS, ...(JSON.parse(data.meta.pushPrefs) as Record<string, boolean>) }
                    : { ...DEFAULT_LOCAL_PUSH_PREFS };
            } catch {
                return { ...DEFAULT_LOCAL_PUSH_PREFS };
            }
        })();
        const next = {
            ...current,
            ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
            ...(typeof patch.splits === 'boolean' ? { splits: patch.splits } : {}),
            ...(typeof patch.recurring === 'boolean' ? { recurring: patch.recurring } : {}),
            ...(typeof patch.billsDue === 'boolean' ? { billsDue: patch.billsDue } : {}),
            ...(typeof patch.budgets === 'boolean' ? { budgets: patch.budgets } : {}),
            ...(typeof patch.automation === 'boolean' ? { automation: patch.automation } : {}),
        };
        data.meta.pushPrefs = JSON.stringify(next);
        return next;
    });
}

export async function ensureNotification(data: Db, input: { type: string; title: string; body: string; href?: string | null }) {
    const id = nextId(data, 'notification');
    data.notifications.push({ id, type: input.type, title: input.title, body: input.body, href: input.href ?? null, readAt: null, createdAt: new Date().toISOString() });
    return id;
}
