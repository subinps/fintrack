import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStatementCycle, lastStatementDateFor, nextDueDate } from '../src/services/loans';

describe('loan nextDueDate calculation', () => {
    it('stays in the current month when dueDay is today', () => {
        const now = new Date('2026-04-10T18:30:00.000Z');
        const res = nextDueDate(10, now);
        assert.equal(res.due, '2026-04-10');
        assert.equal(res.days, 0);
    });

    it('advances to next month when dueDay has passed', () => {
        const now = new Date('2026-04-15T00:00:00.000Z');
        const res = nextDueDate(5, now);
        assert.equal(res.due, '2026-05-05');
        assert.equal(res.days, 20);
    });

    it('clamps dueDay 31 to the last day of short months', () => {
        const now = new Date('2026-02-01T00:00:00.000Z');
        const res = nextDueDate(31, now);
        assert.equal(res.due, '2026-02-28');
        assert.equal(res.days, 27);
    });
});

describe('credit card lastStatementDateFor calculation', () => {
    it('uses current month when statementDay has passed', () => {
        const d = lastStatementDateFor(20, new Date('2026-12-28T10:00:00.000Z'), 'Asia/Kolkata');
        assert.equal(d.toISOString(), '2026-12-20T23:59:59.999Z');
    });

    it('stays in current month when today in local timezone IS statementDay', () => {
        // 2026-12-19T20:00:00Z is 2026-12-20 01:30 IST
        const d = lastStatementDateFor(20, new Date('2026-12-19T20:00:00.000Z'), 'Asia/Kolkata');
        assert.equal(d.toISOString(), '2026-12-20T23:59:59.999Z');
    });

    it('rolls back to previous month when statementDay has not arrived yet', () => {
        const d = lastStatementDateFor(20, new Date('2026-12-10T10:00:00.000Z'), 'Asia/Kolkata');
        assert.equal(d.toISOString(), '2026-11-20T23:59:59.999Z');
    });

    it('clamps statementDay 31 to Feb 28 / Feb 29', () => {
        const nonLeap = lastStatementDateFor(31, new Date('2026-03-10T10:00:00.000Z'), 'UTC');
        assert.equal(nonLeap.toISOString().slice(0, 10), '2026-02-28');

        const leap = lastStatementDateFor(31, new Date('2024-03-10T10:00:00.000Z'), 'UTC');
        assert.equal(leap.toISOString().slice(0, 10), '2024-02-29');
    });
});

describe('credit card computeStatementCycle', () => {
    const now = new Date('2026-12-28T10:00:00.000Z');

    it('excludes unbilled post-statement spends and deducts payments since statement date', () => {
        const cycle = computeStatementCycle(
            [
                { amount: -10000_00n, date: new Date('2026-12-18T10:00:00.000Z') }, // before statement
                { amount: -2000_00n, date: new Date('2026-12-20T23:30:00.000Z') },  // on generation day (included)
                { amount: -7000_00n, date: new Date('2026-12-22T10:00:00.000Z') },  // unbilled
                { amount: 2000_00n, date: new Date('2026-12-25T10:00:00.000Z') },   // partial payment since
            ],
            20,
            now,
            'Asia/Kolkata',
        );
        assert.equal(cycle.statementDate, '2026-12-20');
        assert.equal(cycle.statementOwedPaise, 12000_00n);
        assert.equal(cycle.paidSinceStatementPaise, 2000_00n);
        assert.equal(cycle.statementDuePaise, 10000_00n);
        assert.equal(cycle.unbilledPaise, 7000_00n);
        // 5% of 12,000 = 600; minus 2,000 paid since = 0
        assert.equal(cycle.minimumDuePaise, 0n);
    });

    it('zeroes statementDuePaise when generated bill is paid in full even with new unbilled spend', () => {
        const cycle = computeStatementCycle(
            [
                { amount: -10000_00n, date: new Date('2026-12-15T10:00:00.000Z') },
                { amount: 10000_00n, date: new Date('2026-12-24T10:00:00.000Z') },
                { amount: -5500_00n, date: new Date('2026-12-26T10:00:00.000Z') },
            ],
            20,
            now,
            'Asia/Kolkata',
        );
        assert.equal(cycle.statementDate, '2026-12-20');
        assert.equal(cycle.statementOwedPaise, 10000_00n);
        assert.equal(cycle.statementDuePaise, 0n);
        assert.equal(cycle.unbilledPaise, 5500_00n);
        assert.equal(cycle.minimumDuePaise, 0n);
    });

    it('falls back to full current outstanding when statementDay is null', () => {
        const cycle = computeStatementCycle(
            [
                { amount: -10000_00n, date: new Date('2026-12-15T10:00:00.000Z') },
                { amount: -4000_00n, date: new Date('2026-12-26T10:00:00.000Z') },
            ],
            null,
            now,
            'Asia/Kolkata',
        );
        assert.equal(cycle.statementDate, null);
        assert.equal(cycle.statementOwedPaise, null);
        assert.equal(cycle.statementDuePaise, 14000_00n);
        assert.equal(cycle.unbilledPaise, 0n);
        assert.equal(cycle.minimumDuePaise, 700_00n);
    });
});
