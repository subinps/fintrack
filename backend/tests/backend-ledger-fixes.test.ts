import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { decimalProductToPaise, formatPaise, parseDecimalToPaise, rupeesToPaise } from '../src/lib/money';
import { allocateByWeights, assertBalanced, assertLargeAmountConfirmed, LedgerError } from '../src/services/ledger';
import { rolloverCarry, windowContaining } from '../src/services/budgets';
import { balancesFor, computeCrossNetPlan, scaleSharesProportionally, splitEqually } from '../src/services/splits';
import { importKey, parseStatementAmount } from '../src/services/statements';
import { dueDatesForRule, firstDueOnOrAfter } from '../src/services/recurring';
import { unitsFromLegs } from '../src/services/investments';
import { linkedProgress } from '../src/services/goals';
import { paiseFromRupeeString, parseCronField, shouldRunCron, validatePendingPosts } from '../src/services/automation';
import { matchAccount, normaliseAccountName } from '../src/services/account-resolver';
import { literalContains } from '../src/services/insights';
import { resolveRangeBounds } from '../src/mcp/lib';

/**
 * Pure-unit regression tests for the backend-ledger fix stream (H1/H5-H9,
 * M11-M47, L6/L12-L22, P2-6/P2-12). DB-backed behaviour (posting, void/
 * restore, reconciliation, backup round-trips) is covered by the DB suites
 * and must run against a real Postgres; these tests pin the money maths and
 * decision logic that used to lose paise or misfire.
 */

describe('M17 exact decimal parsing', () => {
    it('rounds half away from zero exactly, never via float', () => {
        assert.equal(parseDecimalToPaise('1.005'), 101n);
        assert.equal(parseDecimalToPaise('-1.005'), -101n);
        assert.equal(parseDecimalToPaise('1.004'), 100n);
        assert.equal(parseDecimalToPaise('0.1'), 10n);
    });

    it('round-trips amounts beyond float53 precision', () => {
        const paise = parseDecimalToPaise('90071992547409.93');
        assert.equal(paise, 9007199254740993n);
        assert.equal(formatPaise(paise), '90071992547409.93');
    });

    it('is comma-safe for Indian grouping', () => {
        assert.equal(parseDecimalToPaise('1,23,456.78'), 12345678n);
    });

    it('rupeesToPaise parses number text exactly', () => {
        assert.equal(rupeesToPaise('450.50'), 45050n);
        assert.equal(rupeesToPaise(19.99), 1999n);
    });

    it('decimalProductToPaise multiplies units x price exactly', () => {
        assert.equal(decimalProductToPaise('10', '105.555'), 105555n);
        assert.equal(decimalProductToPaise('0.1', '0.1'), 1n);
    });
});

describe('H1 ledger guards', () => {
    it('rejects all-zero split sets', () => {
        assert.throws(
            () => assertBalanced([{ accountId: 1, amount: 0n }, { accountId: 2, amount: 0n }]),
            (error: unknown) => error instanceof LedgerError && error.code === 'ALL_ZERO_TRANSACTION'
        );
    });

    it('rejects more than 100 lines', () => {
        const lines = Array.from({ length: 101 }, (_, index) => ({ accountId: index + 1, amount: index === 0 ? -100n : 1n }));
        assert.throws(
            () => assertBalanced(lines),
            (error: unknown) => error instanceof LedgerError && error.code === 'TOO_MANY_LINES'
        );
    });

    it('requires confirmation at Rs 10 lakh', () => {
        const lines = [{ accountId: 1, amount: 100_000_000n }, { accountId: 2, amount: -100_000_000n }];
        assert.throws(
            () => assertLargeAmountConfirmed(lines, false),
            (error: unknown) =>
                error instanceof LedgerError &&
                error.statusCode === 409 &&
                error.code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED'
        );
        assert.doesNotThrow(() => assertLargeAmountConfirmed(lines, true));
        assert.doesNotThrow(() =>
            assertLargeAmountConfirmed([{ accountId: 1, amount: 99_999_999n }, { accountId: 2, amount: -99_999_999n }], false)
        );
    });
});

describe('M17/L22 allocation maths', () => {
    it('allocateByWeights is exact for negatives and large totals', () => {
        const parts = allocateByWeights(-100n, [1, 1, 1]);
        assert.equal(parts.reduce((sum, part) => sum + part, 0n), -100n);
        const big = allocateByWeights(9007199254740993n, [1, 2, 3]);
        assert.equal(big.reduce((sum, part) => sum + part, 0n), 9007199254740993n);
        assert.deepEqual(allocateByWeights(100n, [1, 1]), [50n, 50n]);
    });

    it('splitEqually sums exactly for negative amounts', () => {
        const parts = splitEqually(-100n, 3);
        assert.equal(parts.reduce((sum, part) => sum + part, 0n), -100n);
        assert.equal(parts.length, 3);
    });

    it('scaleSharesProportionally preserves proportions and the total', () => {
        const scaled = scaleSharesProportionally([100n, 300n], 200n);
        assert.equal(scaled.reduce((sum, part) => sum + part, 0n), 200n);
        assert.deepEqual(scaled, [50n, 150n]);
        const odd = scaleSharesProportionally([1n, 1n, 1n], 100n);
        assert.equal(odd.reduce((sum, part) => sum + part, 0n), 100n);
    });
});

describe('M21/M22 budgets', () => {
    it('rolloverCarry replays periods chronologically', () => {
        // Base 100: Jan spends 0 (carry 100), Feb spends 250 against 200 -> carry 0.
        assert.equal(rolloverCarry(100n, [0n, 250n], null), 0n);
        // Chronological order matters: overspend first, then underspend.
        assert.equal(rolloverCarry(100n, [250n, 0n], null), 100n);
        assert.equal(rolloverCarry(100n, [50n], null), 50n);
        assert.equal(rolloverCarry(100n, [0n, 0n], 150n), 150n);
    });

    it('CUSTOM window includes its last day', () => {
        const window = windowContaining('CUSTOM', new Date('2026-12-10T00:00:00Z'), {
            startDate: new Date('2026-12-01T00:00:00Z'),
            endDate: new Date('2026-12-10T00:00:00Z'),
        });
        assert.equal(window.start.toISOString().slice(0, 10), '2026-12-01');
        assert.equal(window.end.toISOString().slice(0, 10), '2026-12-11');
    });
});

describe('M40 split zero-sum with absent members', () => {
    const members = [
        { id: 'a', name: 'Asha', email: null, isMe: true },
        { id: 'b', name: 'Bala', email: null, isMe: false },
    ];
    // 'gone' declined after paying for an expense shared by all three.
    const expenses = [
        {
            paidById: 'gone',
            amountPaise: 900n,
            shares: [
                { memberId: 'a', amountPaise: 300n },
                { memberId: 'b', amountPaise: 300n },
                { memberId: 'gone', amountPaise: 300n },
            ],
        },
        {
            paidById: 'a',
            amountPaise: 200n,
            shares: [
                { memberId: 'a', amountPaise: 100n },
                { memberId: 'gone', amountPaise: 100n },
            ],
        },
    ];

    it('balancesFor present nets sum to zero', () => {
        const balances = balancesFor(members, expenses, []);
        const total = balances.reduce((sum, balance) => sum + BigInt(balance.netPaise), 0n);
        assert.equal(total, 0n);
    });

    it('cross-net nets match balancesFor nets', () => {
        const balances = balancesFor(members, expenses, []);
        const plan = computeCrossNetPlan(members, expenses, []);
        const planNets = new Map(plan.memberNets.map((net) => [net.memberId, BigInt(net.netPaise)]));
        for (const balance of balances) {
            assert.equal(planNets.get(balance.id), BigInt(balance.netPaise), `net mismatch for ${balance.id}`);
        }
        const planTotal = plan.memberNets.reduce((sum, net) => sum + BigInt(net.netPaise), 0n);
        assert.equal(planTotal, 0n);
    });
});

describe('M29/M30 statement parsing', () => {
    it('Dr is money out, Cr is money in, trailing minus is negative', () => {
        assert.equal(parseStatementAmount('1,234.56 Dr'), '-1234.56');
        assert.equal(parseStatementAmount('1,234.56 Cr'), '1234.56');
        assert.equal(parseStatementAmount('500.00-'), '-500.00');
        assert.equal(parseStatementAmount('-250'), '-250.00');
        assert.equal(parseStatementAmount('250'), '250.00');
    });

    it('importKey distinguishes identical legitimate rows by occurrence', () => {
        const row = { date: '2026-12-01', amount: '-100.00', description: 'Coffee' };
        assert.notEqual(importKey(7, row, 0), importKey(7, row, 1));
        assert.equal(importKey(7, row, 0), importKey(7, row, 0));
        assert.notEqual(importKey(7, row, 0), importKey(8, row, 0));
    });

    it('importKey hashes long bases instead of truncating', () => {
        const row = { date: '2026-12-01', amount: '-100.00', description: 'x'.repeat(400) };
        const key = importKey(7, row, 0);
        assert.ok(key.length <= 220);
        assert.ok(key.includes(':h:'));
    });
});

describe('M47/P2-12 recurring dates', () => {
    const rule = {
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=31',
        startDate: new Date('2026-01-31T00:00:00Z'),
        endDate: null,
    };

    it('month-end rules clamp to the last day of short months', () => {
        const dates = dueDatesForRule(rule, new Date('2026-01-01T00:00:00Z'), new Date('2026-05-01T00:00:00Z'));
        const keys = dates.map((date) => date.toISOString().slice(0, 10));
        assert.deepEqual(keys, ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    });

    it('firstDueOnOrAfter includes the start date itself', () => {
        const first = firstDueOnOrAfter(rule, new Date('2026-01-31T00:00:00Z'));
        assert.equal(first?.toISOString().slice(0, 10), '2026-01-31');
    });
});

describe('H8/M25 units and goal baselines', () => {
    it('unitsFromLegs derives from legs without double-counting the opening', () => {
        assert.equal(unitsFromLegs([{ units: 10 }, { units: 5 }, { units: -3 }], 10), 12);
        // Legacy opening leg without units: stored opening units count once.
        assert.equal(unitsFromLegs([{ units: null, description: 'Opening balance' }, { units: 5 }], 10), 15);
        assert.equal(unitsFromLegs([], 7), 7);
    });

    it('linkedProgress measures from the link-time baseline', () => {
        assert.equal(linkedProgress(150_000n, 100_000n), 50_000n);
        assert.equal(linkedProgress(80_000n, 100_000n), 0n);
        assert.equal(linkedProgress(80_000n, null), 80_000n);
    });
});

describe('H9/M43 automation', () => {
    it('paiseFromRupeeString converts rupee text to true paise', () => {
        assert.equal(paiseFromRupeeString('100000.00'), 10_000_000);
        assert.equal(paiseFromRupeeString('-123.45'), -12345);
        assert.equal(paiseFromRupeeString(null), 0);
        assert.equal(paiseFromRupeeString('0.00'), 0);
    });

    it('validatePendingPosts rejects bad statuses and unbalanced posts', () => {
        const good = [{ description: 'ok', lines: [{ account: 'A', amountPaise: 100n }, { account: 'B', amountPaise: -100n }] }];
        assert.equal(validatePendingPosts(good), null);
        const badStatus = [{ description: 'x', status: 'VOIDED' as never, lines: good[0].lines }];
        assert.match(validatePendingPosts(badStatus) ?? '', /unsupported status/);
        const unbalanced = [{ description: 'x', lines: [{ account: 'A', amountPaise: 100n }, { account: 'B', amountPaise: -99n }] }];
        assert.match(validatePendingPosts(unbalanced) ?? '', /does not balance/);
        const allZero = [{ description: 'x', lines: [{ account: 'A', amountPaise: 0n }, { account: 'B', amountPaise: 0n }] }];
        assert.match(validatePendingPosts(allZero) ?? '', /all zeros/);
    });

    it('parseCronField handles steps, ranges and lists', () => {
        assert.deepEqual([...(parseCronField('*/15', 0, 59) ?? [])], [0, 15, 30, 45]);
        assert.deepEqual([...(parseCronField('1-5', 0, 6) ?? [])], [1, 2, 3, 4, 5]);
        assert.deepEqual([...(parseCronField('9,17', 0, 23) ?? [])], [9, 17]);
        assert.equal(parseCronField('*', 0, 59), null);
        assert.deepEqual([...(parseCronField('2/3', 1, 31) ?? [])], [2, 5, 8, 11, 14, 17, 20, 23, 26, 29]);
    });

    it('cron DOM/DOW uses the POSIX OR rule', () => {
        // 2026-12-18 is a Friday. "0 9 1 * 5" = 09:00 on the 1st OR any Friday.
        const friday = new Date('2026-12-18T09:00:00Z');
        assert.equal(shouldRunCron('0 9 1 * 5', friday, 'UTC'), true);
        const thursday = new Date('2026-12-17T09:00:00Z');
        assert.equal(shouldRunCron('0 9 1 * 5', thursday, 'UTC'), false);
        const first = new Date('2026-12-01T09:00:00Z');
        assert.equal(shouldRunCron('0 9 1 * 5', first, 'UTC'), true);
        // Only DOW restricted: Fridays only.
        assert.equal(shouldRunCron('0 9 * * 5', thursday, 'UTC'), false);
    });

    it('cron evaluates in the user time zone', () => {
        // 03:30 UTC = 09:00 IST.
        const instant = new Date('2026-12-18T03:30:00Z');
        assert.equal(shouldRunCron('0 9 * * *', instant, 'Asia/Kolkata'), true);
        assert.equal(shouldRunCron('0 9 * * *', instant, 'UTC'), false);
    });
});

describe('L21/L15/M44 matching and ranges', () => {
    const accounts = [
        { id: 1, name: 'HDFC Savings', type: 'ASSET', subType: 'SAVINGS' },
        { id: 2, name: 'HDFC Bank Savings', type: 'ASSET', subType: 'SAVINGS' },
        { id: 3, name: 'Groceries', type: 'EXPENSE', subType: null },
    ];

    it('write matching requires an exact/alias name and returns candidates otherwise', () => {
        const exact = matchAccount(accounts, 'hdfc-savings', true);
        assert.equal(exact.kind, 'found');
        const fuzzy = matchAccount(accounts, 'HDFC', true);
        assert.equal(fuzzy.kind, 'missing');
        assert.ok(fuzzy.kind === 'missing' && fuzzy.candidates.length >= 1);
        const read = matchAccount(accounts, 'HDFC', false);
        assert.equal(read.kind, 'ambiguous');
    });

    it('normaliseAccountName collapses case, spacing and punctuation', () => {
        assert.equal(normaliseAccountName('  HDFC--Savings '), 'hdfc savings');
    });

    it('literalContains treats % and _ as text', () => {
        assert.equal(literalContains('100% organic', '100%'), true);
        assert.equal(literalContains('1000 items', '100%'), false);
        assert.equal(literalContains('a_b', 'a_b'), true);
        assert.equal(literalContains('acb', 'a_b'), false);
    });

    it('resolveRangeBounds echoes bounds and honours one-sided ranges', () => {
        const both = resolveRangeBounds({ from: '2026-12-01', to: '2026-12-10' }, 'Asia/Kolkata');
        assert.equal(both.from, '2026-12-01');
        assert.equal(both.to, '2026-12-10');
        assert.equal(both.defaulted, false);
        const fromOnly = resolveRangeBounds({ from: '2026-11-15' }, 'Asia/Kolkata');
        assert.equal(fromOnly.from, '2026-11-15');
        assert.equal(fromOnly.to, '2026-11-30');
        const none = resolveRangeBounds({}, 'Asia/Kolkata');
        assert.equal(none.defaulted, true);
        assert.throws(() => resolveRangeBounds({ from: '2026-12-10', to: '2026-12-01' }, 'Asia/Kolkata'));
    });
});
