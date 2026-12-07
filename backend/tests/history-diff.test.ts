import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diffTransactionSnapshots } from '../src/services/ledger';

const baseTx = {
    description: 'Coffee',
    date: new Date('2026-12-07T00:00:00.000Z'),
    status: 'COMPLETED',
    source: 'MANUAL',
    sourceId: null,
    tags: ['cafe'],
    voidReason: null,
    splits: [
        { accountId: 10, amount: -25000n, units: null },
        { accountId: 20, amount: 25000n, units: null },
    ],
};

describe('diffTransactionSnapshots', () => {
    it('records only changed fields when editing description', () => {
        const diff = diffTransactionSnapshots(baseTx, {
            ...baseTx,
            description: 'Filter Coffee',
        });
        assert.equal(diff.hasChanges, true);
        assert.deepEqual(diff.before, { description: 'Coffee' });
        assert.deepEqual(diff.after, { description: 'Filter Coffee' });
    });

    it('detects no changes when splits are identical regardless of order', () => {
        const diff = diffTransactionSnapshots(baseTx, {
            ...baseTx,
            splits: [baseTx.splits[1], baseTx.splits[0]],
        });
        assert.equal(diff.hasChanges, false);
        assert.deepEqual(diff.before, {});
        assert.deepEqual(diff.after, {});
    });

    it('records only status and voidReason on void/restore', () => {
        const voidDiff = diffTransactionSnapshots(baseTx, {
            ...baseTx,
            status: 'VOIDED',
            voidReason: 'Duplicate entry',
        });
        assert.deepEqual(voidDiff.before, { status: 'COMPLETED', voidReason: null });
        assert.deepEqual(voidDiff.after, { status: 'VOIDED', voidReason: 'Duplicate entry' });
    });

    it('records split diffs when amounts change without duplicating untouched fields', () => {
        const splitDiff = diffTransactionSnapshots(baseTx, {
            ...baseTx,
            splits: [
                { accountId: 10, amount: -30000n, units: null },
                { accountId: 20, amount: 30000n, units: null },
            ],
        });
        assert.equal(splitDiff.hasChanges, true);
        assert.deepEqual(Object.keys(splitDiff.before), ['splits']);
        assert.deepEqual(Object.keys(splitDiff.after), ['splits']);
    });
});
