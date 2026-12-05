// Scratch file kept from the settlement fix; the API path is covered by
// splits-settlement.test.ts, the pure derivation is pinned here.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { balancesFor, settlePlan } from '../src/services/splits';

const members = [
    { id: 'a', name: 'Me', email: 'me@example.com', isMe: true },
    { id: 'b', name: 'Rohan', email: null, isMe: false },
];

const dinner = {
    paidById: 'a',
    amountPaise: 100000n,
    shares: [
        { memberId: 'a', amountPaise: 50000n },
        { memberId: 'b', amountPaise: 50000n },
    ],
};

describe('settlement derivation', () => {
    it('clears the debt once the whole share is settled', () => {
        const balances = balancesFor(members, [dinner], [{ fromId: 'b', toId: 'a', amountPaise: 50000n }]);
        assert.equal(balances.find((row) => row.id === 'a')!.netPaise, '0');
        assert.equal(balances.find((row) => row.id === 'b')!.netPaise, '0');
        assert.deepEqual(settlePlan(balances.map((row) => ({ id: row.id, name: row.name, netPaise: BigInt(row.netPaise) }))), []);
    });

    it('leaves the remainder after a partial settlement', () => {
        const balances = balancesFor(members, [dinner], [{ fromId: 'b', toId: 'a', amountPaise: 20000n }]);
        assert.equal(balances.find((row) => row.id === 'b')!.settledPaise, '20000');
        const plan = settlePlan(balances.map((row) => ({ id: row.id, name: row.name, netPaise: BigInt(row.netPaise) })));
        assert.equal(plan.length, 1);
        assert.equal(plan[0].fromId, 'b');
        assert.equal(plan[0].toId, 'a');
        assert.equal(plan[0].amountPaise, '30000');
    });
});
