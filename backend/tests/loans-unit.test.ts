import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextDueDate } from '../src/services/loans';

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
