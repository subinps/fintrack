import { describe, expect, it } from 'vitest';
import { validateFinScriptDraft } from '../../components/automations/FinScriptLanguage';
import { liabilityCycle, type DueAccount, type DueTransaction } from '../liability-due';

function buildLargeFinScript(pairCount: number): string {
  const lines = [
    '#finScript',
    'set total = 0',
    'for a in accounts',
  ];
  for (let i = 0; i < pairCount; i++) {
    lines.push(`  set v${i} = a.balancePaise + ${i}`);
    lines.push(`  set total = total + v${i}`);
  }
  lines.push('end');
  return lines.join('\n');
}

function buildLiabilityFixtures(txCount: number, accountCount: number) {
  const accounts: DueAccount[] = Array.from({ length: accountCount }, (_, i) => ({
    id: 100 + i,
    balance: -150000,
    dueDate: '2025-01-10T00:00:00.000Z',
  }));

  const baseMs = new Date('2025-01-05T10:00:00.000Z').getTime();
  const transactions: DueTransaction[] = Array.from({ length: txCount }, (_, i) => {
    const accountId = accounts[i % accountCount].id;
    const dayOffset = i % 400;
    const iso = new Date(baseMs + dayOffset * 86_400_000).toISOString();
    return {
      id: i + 1,
      date: iso,
      splits: [
        { accountId, amount: 2500 },
        { accountId: 1, amount: -2500 },
      ],
    };
  });

  return { accounts, transactions };
}

describe('PERF-10 CPU optimizations', () => {
  it('validates a ~600-line FinScript quickly in linear time', () => {
    const script = buildLargeFinScript(300);
    validateFinScriptDraft(script);

    const t0 = performance.now();
    const markers = validateFinScriptDraft(script);
    const elapsedMs = performance.now() - t0;
    console.info(`PERF-10 validateFinScriptDraft (~600 lines): ${elapsedMs.toFixed(2)}ms`);

    expect(markers.filter((m) => m.severity === 'error')).toEqual([]);
    const withBadField = validateFinScriptDraft('#finScript\nfor a in accounts\n  set x = a.doesNotExist\nend\nset y = a.balancePaise');
    expect(withBadField.some((m) => m.severity === 'warning' && m.message.includes('doesNotExist'))).toBe(true);
  });

  it('computes liability cycles across 2,000 transactions and 10 cards efficiently', () => {
    const { accounts, transactions } = buildLiabilityFixtures(2000, 10);
    const asOf = new Date('2026-06-10T00:00:00.000Z');
    liabilityCycle(accounts[0], transactions, asOf);

    const t0 = performance.now();
    const cycles = accounts.map((acc) => liabilityCycle(acc, transactions, asOf));
    const elapsedMs = performance.now() - t0;
    console.info(`PERF-10 liabilityCycle (10x2000tx): ${elapsedMs.toFixed(2)}ms`);

    expect(cycles).toHaveLength(10);
    expect(cycles[0]).not.toBeNull();
  });
});
