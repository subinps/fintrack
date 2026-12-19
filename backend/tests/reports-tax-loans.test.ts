import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeTax, deductionLimitPaise, normalizeDeduction, taxTableFor } from '../src/services/tax';
import { assetClassFor, endOfDayInclusive, fifoCapitalGains, holdingTerm, taxClassFor } from '../src/services/capital-gains';
import { balanceSheetFromBalances, trialBalanceFromBalances, type BalanceRow } from '../src/services/reporting';
import { netWorthTotalsFromBalances } from '../src/services/networth';
import { computeBalanceHolding, computeUnitHolding, isPriceStale, xirr } from '../src/services/investments';
import { amortiseFromEmi, amortiseRaw, liabilityPosition, minimumDueFor, monthlyAmount, monthsElapsed, nextDueDate } from '../src/services/loans';
import { netBankCashflow, netCategorySlices } from '../src/services/dashboard-analytics';
import { parsePaiseField } from '../src/routes/loans';

const R = (rupees: number) => BigInt(Math.round(rupees * 100));
const noCg = { equityShortTerm: 0n, equityLongTerm: 0n, slabRate: 0n, otherLongTerm: 0n, vda: 0n };

describe('H10 tax estimator', () => {
    it('salary ₹12L under the new regime owes no tax (§87A rebate)', () => {
        const result = computeTax({
            regime: 'new', fyStartYear: 2025,
            salaryIncome: R(1_200_000), businessIncome: 0n, businessExpenses: 0n, otherIncome: 0n,
            deductionsUsed: 0n, capitalGains: noCg,
        });
        assert.equal(result.slabTaxableIncome, R(1_125_000));
        assert.equal(result.rebate87A, R(52_500));
        assert.equal(result.totalTax, 0n);
    });

    it('salary ₹20L + ₹3L equity LTCG taxes the gain above ₹1.25L at 12.5%', () => {
        const result = computeTax({
            regime: 'new', fyStartYear: 2025,
            salaryIncome: R(2_000_000), businessIncome: 0n, businessExpenses: 0n, otherIncome: 0n,
            deductionsUsed: 0n, capitalGains: { ...noCg, equityLongTerm: R(300_000) },
        });
        assert.equal(result.capitalGainsBreakdown.equityLtcgTaxable, R(175_000));
        assert.equal(result.capitalGainsBreakdown.equityLtcgTax, R(21_875));
        assert.equal(result.capitalGainsTax, R(21_875));
        assert.ok(result.totalTax > result.slabTax);
    });

    it('marginal relief caps tax at the income above ₹12L', () => {
        const result = computeTax({
            regime: 'new', fyStartYear: 2025,
            salaryIncome: R(1_285_000), businessIncome: 0n, businessExpenses: 0n, otherIncome: 0n,
            deductionsUsed: 0n, capitalGains: noCg,
        });
        // Taxable ₹12,10,000: slab tax ₹61,500, relief caps it at ₹10,000.
        assert.equal(result.slabTaxableIncome, R(1_210_000));
        assert.equal(result.slabTax, R(10_000));
        assert.ok(result.marginalRelief > 0n);
    });

    it('old regime uses its own slabs and ₹50k standard deduction; regimes differ', () => {
        const base = {
            fyStartYear: 2025, salaryIncome: R(1_500_000), businessIncome: 0n, businessExpenses: 0n,
            otherIncome: 0n, deductionsUsed: R(150_000), capitalGains: noCg,
        };
        const oldRegime = computeTax({ ...base, regime: 'old' });
        const newRegime = computeTax({ ...base, regime: 'new' });
        assert.equal(oldRegime.standardDeduction, R(50_000));
        assert.equal(newRegime.standardDeduction, R(75_000));
        assert.equal(oldRegime.slabTaxableIncome, R(1_300_000));
        assert.notEqual(oldRegime.totalTax, newRegime.totalTax);
    });

    it('standard deduction is salary-only and business expenses are deducted', () => {
        const result = computeTax({
            regime: 'new', fyStartYear: 2025,
            salaryIncome: 0n, businessIncome: R(800_000), businessExpenses: R(200_000), otherIncome: 0n,
            deductionsUsed: 0n, capitalGains: noCg,
        });
        assert.equal(result.standardDeduction, 0n);
        assert.equal(result.businessExpensesDeducted, R(200_000));
        assert.equal(result.slabTaxableIncome, R(600_000));
    });

    it('§111A equity STCG is taxed at 20% and VDA at 30%', () => {
        const result = computeTax({
            regime: 'new', fyStartYear: 2025,
            salaryIncome: R(2_000_000), businessIncome: 0n, businessExpenses: 0n, otherIncome: 0n,
            deductionsUsed: 0n, capitalGains: { ...noCg, equityShortTerm: R(100_000), vda: R(100_000) },
        });
        assert.equal(result.capitalGainsBreakdown.equityStcgTax, R(20_000));
        assert.equal(result.capitalGainsBreakdown.vdaTax, R(30_000));
    });

    it('tax table is FY-versioned with a last-reviewed date', () => {
        const table = taxTableFor(2025);
        assert.equal(table.fyStartYear, 2025);
        assert.match(table.lastReviewed, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(table.rebate87A.new.limit, R(60_000));
    });
});

describe('M14 symmetric paise boundary', () => {
    it('a GET *Paise value echoed into PATCH is unchanged', () => {
        const stored = 50_000_000n;
        assert.equal(parsePaiseField(stored.toString()), stored);
    });

    it('deduction limits: paise marker wins, legacy rows read as rupees', () => {
        assert.equal(deductionLimitPaise({ label: '80C', tag: '80c', limitPaise: '15000000', unit: 'paise' }), R(150_000));
        assert.equal(deductionLimitPaise({ label: '80C', tag: '80c', limitPaise: '150000' }), R(150_000));
        const normalized = normalizeDeduction({ label: '80C', tag: '80c', limitPaise: '150000' });
        assert.deepEqual(normalized, { label: '80C', tag: '80c', limitPaise: '15000000', unit: 'paise' });
    });
});

const golden = JSON.parse(readFileSync(new URL('./fixtures/reports-golden.json', import.meta.url), 'utf8'));
const goldenRows: BalanceRow[] = [
    { accountId: 1, name: 'Bank', type: 'ASSET', subType: 'savings', amount: 10_000_000n },
    { accountId: 2, name: 'Salary', type: 'INCOME', subType: 'salary', amount: -5_000_000n },
    { accountId: 3, name: 'Food', type: 'EXPENSE', subType: 'food', amount: 4_500_000n },
    { accountId: 4, name: 'Card', type: 'LIABILITY', subType: 'credit-card', amount: 500_000n },
    { accountId: 5, name: 'Opening', type: 'EQUITY', subType: 'opening-balance', amount: -10_000_000n },
];

describe('M34 trial balance and statements (golden file)', () => {
    it('trial balance from raw signed splits balances on a healthy ledger', () => {
        const result = trialBalanceFromBalances(goldenRows);
        assert.equal(result.totalDebit.toString(), golden.trialBalance.totalDebit);
        assert.equal(result.totalCredit.toString(), golden.trialBalance.totalCredit);
        assert.equal(result.balanced, golden.trialBalance.balanced);
        assert.deepEqual(
            result.rows.map((row) => ({ ...row, debit: row.debit.toString(), credit: row.credit.toString() })),
            golden.trialBalance.rows,
        );
    });

    it('balance sheet totals are signed and match the golden file', () => {
        const result = balanceSheetFromBalances(goldenRows);
        assert.equal(result.totalAssets.toString(), golden.balanceSheet.totalAssets);
        assert.equal(result.totalLiabilities.toString(), golden.balanceSheet.totalLiabilities);
        assert.equal(result.totalEquity.toString(), golden.balanceSheet.totalEquity);
        assert.equal(result.retainedEarnings.toString(), golden.balanceSheet.retainedEarnings);
        assert.equal(result.balanced, golden.balanceSheet.balanced);
        assert.deepEqual(result.assets.map((row) => row.name).sort(), golden.balanceSheet.assetNames);
        assert.deepEqual(result.liabilities.map((row) => row.name), golden.balanceSheet.liabilityNames);
    });
});

describe('M35 overpaid liabilities', () => {
    it('a card overpaid by ₹5,000 raises net worth by ₹5,000', () => {
        const accounts = [
            { id: 1, type: 'ASSET' },
            { id: 2, type: 'LIABILITY' },
        ];
        const zero = netWorthTotalsFromBalances(accounts, new Map([[1, 1_000_000], [2, 0]]));
        const overpaid = netWorthTotalsFromBalances(accounts, new Map([[1, 1_000_000], [2, 500_000]]));
        const owed = netWorthTotalsFromBalances(accounts, new Map([[1, 1_000_000], [2, -500_000]]));
        assert.equal(overpaid.netWorth - zero.netWorth, 500_000);
        assert.equal(overpaid.assets, 1_500_000);
        assert.equal(overpaid.liabilities, 0);
        assert.equal(owed.netWorth, 500_000);
    });

    it('liabilityPosition splits owed vs credit balance', () => {
        assert.deepEqual(liabilityPosition(-500_000n), { outstanding: 500_000n, creditBalance: 0n });
        assert.deepEqual(liabilityPosition(500_000n), { outstanding: 0n, creditBalance: 500_000n });
    });
});

describe('M36 capital-gains classification', () => {
    it('debt MF sold after 400 days stays STCG at slab rates', () => {
        const buy = new Date('2024-01-01T00:00:00Z');
        const sell = new Date('2025-02-04T00:00:00Z'); // 400 days later
        const assetClass = assetClassFor('mutual-fund', 'HDFC Liquid Fund');
        assert.equal(assetClass, 'debt-mf');
        const term = holdingTerm(buy, sell, assetClass);
        assert.equal(term, 'STCG');
        assert.equal(taxClassFor(assetClass, term), 'slab');
    });

    it('equity sold on the 1-year anniversary is LTCG (calendar dates)', () => {
        const buy = new Date('2024-02-29T00:00:00Z');
        const anniversary = new Date('2025-02-28T00:00:00Z');
        assert.equal(holdingTerm(buy, anniversary, 'listed-equity'), 'LTCG');
        assert.equal(holdingTerm(buy, new Date('2025-02-27T00:00:00Z'), 'listed-equity'), 'STCG');
        assert.equal(taxClassFor('listed-equity', 'LTCG'), 'equity-112a');
    });

    it('gold needs 24 months and VDA is flat-taxed', () => {
        const buy = new Date('2024-01-15T00:00:00Z');
        assert.equal(holdingTerm(buy, new Date('2025-06-15T00:00:00Z'), 'gold'), 'STCG');
        assert.equal(holdingTerm(buy, new Date('2026-01-15T00:00:00Z'), 'gold'), 'LTCG');
        assert.equal(taxClassFor('vda', 'STCG'), 'vda-115bbh');
    });

    it('oversell becomes an explicit zero-basis lot with a warning', () => {
        const { lots, warnings } = fifoCapitalGains(1, 'Fund', [
            { transactionId: 1, date: new Date('2024-01-01T00:00:00Z'), amount: -R(10_000), units: 100 },
            { transactionId: 2, date: new Date('2025-06-01T00:00:00Z'), amount: R(18_000), units: -150 },
        ]);
        assert.equal(lots.length, 2);
        const zeroBasis = lots.find((lot) => lot.buyDate === null);
        assert.ok(zeroBasis);
        assert.equal(zeroBasis.units, 50);
        assert.equal(zeroBasis.costPaise, 0n);
        assert.equal(zeroBasis.proceedsPaise, R(6_000));
        assert.ok(zeroBasis.warning);
        assert.equal(warnings.length, 1);
        const totalProceeds = lots.reduce((sum, lot) => sum + lot.proceedsPaise, 0n);
        assert.equal(totalProceeds, R(18_000));
    });

    it('a sale on the `to` date is included (end-of-day bound)', () => {
        const to = endOfDayInclusive(new Date('2025-03-31T00:00:00.000Z'));
        const sale = new Date('2025-03-31T00:00:00.000Z');
        assert.ok(sale.getTime() <= to.getTime());
        assert.equal(to.toISOString(), '2025-03-31T23:59:59.999Z');
    });
});

describe('M37/M38/L23 investments', () => {
    it('a fully-sold position keeps realised ₹2,000 and both XIRR flows', () => {
        const result = computeUnitHolding(
            [
                { date: new Date('2024-01-01T00:00:00Z'), amount: R(10_000), units: 100 },
                { date: new Date('2025-01-01T00:00:00Z'), amount: -R(12_000), units: -100 },
            ],
            120,
            new Date('2025-06-01T00:00:00Z'),
        );
        assert.equal(result.closed, true);
        assert.equal(result.realised, R(2_000));
        assert.equal(result.invested, 0n);
        assert.equal(result.marketPaise, 0n);
        assert.equal(result.flows.length, 2);
        // 366 calendar days at 365-day years: (1.2)^(365/366) - 1 ≈ 19.94%.
        assert.equal(xirr(result.flows), 19.94);
    });

    it('FD ₹1,00,000 + ₹7,000 interest closed: realised ₹7,000, invested ₹0', () => {
        const result = computeBalanceHolding(
            [
                { date: new Date('2024-01-01T00:00:00Z'), amount: R(100_000), units: null },
                { date: new Date('2024-07-01T00:00:00Z'), amount: R(7_000), units: null, hasIncomeCounterpart: true },
                { date: new Date('2025-01-01T00:00:00Z'), amount: -R(107_000), units: null },
            ],
            new Date('2025-06-01T00:00:00Z'),
        );
        assert.equal(result.realised, R(7_000));
        assert.equal(result.invested, 0n);
        assert.equal(result.marketPaise, 0n);
        assert.equal(result.closed, true);
        // The interest credit is not an external flow.
        assert.equal(result.flows.length, 2);
    });

    it('open FD: accrued interest is unrealised, principal stays invested', () => {
        const result = computeBalanceHolding(
            [
                { date: new Date('2024-01-01T00:00:00Z'), amount: R(100_000), units: null },
                { date: new Date('2024-07-01T00:00:00Z'), amount: R(7_000), units: null, hasIncomeCounterpart: true },
            ],
            new Date('2025-01-01T00:00:00Z'),
        );
        assert.equal(result.invested, R(100_000));
        assert.equal(result.realised, 0n);
        assert.equal(result.marketPaise, R(107_000));
    });

    it('XIRR uses 365-day years like Excel', () => {
        const rate = xirr([
            { date: new Date('2023-01-01T00:00:00Z'), amount: -100_000 },
            { date: new Date('2024-01-01T00:00:00Z'), amount: 110_000 },
        ]);
        assert.equal(rate, 10);
    });

    it('price staleness flags prices older than 7 days', () => {
        const asOf = new Date('2025-06-15T00:00:00Z');
        assert.equal(isPriceStale(new Date('2025-06-14T00:00:00Z'), asOf), false);
        assert.equal(isPriceStale(new Date('2025-06-01T00:00:00Z'), asOf), true);
        assert.equal(isPriceStale(null, asOf), false);
    });
});

describe('M39 loan schedule', () => {
    it('₹10L @ 9% / 60mo after 12 EMIs: contractual EMI, 48 months left, final balance 0', () => {
        const principal = R(1_000_000);
        const emi = monthlyAmount(principal, 9, 60);
        const original = amortiseRaw(principal, 9, 60, 600);
        assert.equal(original[original.length - 1].balancePaise, 0n);
        const outstandingAfter12 = original[11].balancePaise;
        const { rows, amortises } = amortiseFromEmi(outstandingAfter12, 9, emi, { start: new Date('2025-01-01T00:00:00Z') });
        assert.equal(amortises, true);
        assert.equal(rows.length, 48);
        assert.equal(rows[0].emiPaise, emi);
        assert.equal(rows[rows.length - 1].balancePaise, 0n);
    });

    it('amortiseRaw final instalment zeroes the balance despite EMI rounding', () => {
        const rows = amortiseRaw(R(123_456), 11.5, 37, 600);
        assert.equal(rows[rows.length - 1].balancePaise, 0n);
    });

    it('monthsPaid comes from schedule dates, not principal repaid', () => {
        assert.equal(monthsElapsed(new Date('2024-01-15T00:00:00Z'), new Date('2025-01-14T00:00:00Z')), 11);
        assert.equal(monthsElapsed(new Date('2024-01-15T00:00:00Z'), new Date('2025-01-15T00:00:00Z')), 12);
    });

    it('minimum due uses the statement balance less payments since', () => {
        assert.equal(minimumDueFor(R(100_000), 0n), R(5_000));
        assert.equal(minimumDueFor(R(100_000), R(2_000)), R(3_000));
        assert.equal(minimumDueFor(R(100_000), R(9_000)), 0n);
        assert.equal(minimumDueFor(R(300), 0n), R(300));
        assert.equal(minimumDueFor(0n, 0n), 0n);
    });

    it('nextDueDate resolves today in the user zone', () => {
        // 2026-04-10T20:00Z is already 2026-04-11 in Asia/Kolkata.
        const now = new Date('2026-04-10T20:00:00.000Z');
        assert.equal(nextDueDate(11, now, 'Asia/Kolkata').due, '2026-04-11');
        assert.equal(nextDueDate(11, now, 'Asia/Kolkata').days, 0);
        assert.equal(nextDueDate(11, now).days, 1);
    });
});

describe('M59 dashboard aggregates', () => {
    it('net category slices sum to the headline, including a net-negative category', () => {
        const { slices, total } = netCategorySlices(new Map([
            ['Food', { current: 50_000, previous: 40_000 }],
            ['Travel', { current: 30_000, previous: 10_000 }],
            ['Shopping', { current: -5_000, previous: 20_000 }],
        ]));
        assert.equal(total, 75_000);
        assert.equal(slices.reduce((sum, slice) => sum + slice.total, 0), total);
        const shopping = slices.find((slice) => slice.name === 'Shopping');
        assert.equal(shopping?.total, -5_000);
        assert.ok((shopping?.share ?? 0) < 0);
    });

    it('a transfer between two own bank accounts nets to zero in cashflow', () => {
        const map = netBankCashflow([
            { monthKey: '2025-06', netPaise: 0 },
            { monthKey: '2025-06', netPaise: 100_000 },
            { monthKey: '2025-06', netPaise: -40_000 },
        ]);
        assert.deepEqual(map.get('2025-06'), { inflow: 100_000, outflow: 40_000 });
    });
});
