import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { invalidateLedgerCaches, isNetWorthKey, LEDGER_QUERY_ROOTS, qk } from '../query-keys';

describe('invalidateLedgerCaches (H16/H17)', () => {
  it('invalidates net-worth, budgets, goals, ledger and balance history', async () => {
    const client = new QueryClient();
    const keys = [
      qk.netWorthHistory(),
      qk.netWorthTimeline(6),
      qk.netWorthBreakdown('2026-12-18'),
      qk.budgets(),
      qk.goals(),
      qk.ledger(7),
      qk.balanceHistory(7),
      qk.transactions(),
      qk.accounts(),
    ];
    for (const key of keys) client.setQueryData(key, { seeded: true });
    invalidateLedgerCaches(client);
    for (const key of keys) {
      expect(client.getQueryState(key)?.isInvalidated, `key ${key.join('/')}`).toBe(true);
    }
  });

  it('covers every ledger-derived root exactly once', () => {
    expect(new Set(LEDGER_QUERY_ROOTS).size).toBe(LEDGER_QUERY_ROOTS.length);
    expect(LEDGER_QUERY_ROOTS).toContain('netWorthHistory');
    expect(LEDGER_QUERY_ROOTS).toContain('netWorthTimeline');
    expect(LEDGER_QUERY_ROOTS).toContain('netWorthBreakdown');
  });

  it('net-worth predicate matches the factory keys', () => {
    expect(isNetWorthKey(qk.netWorthHistory())).toBe(true);
    expect(isNetWorthKey(qk.netWorthTimeline(3))).toBe(true);
    expect(isNetWorthKey(['networth'])).toBe(false);
    expect(isNetWorthKey(['transactions'])).toBe(false);
  });
});

describe('key correspondence (H16)', () => {
  it('no source file invalidates dead keys', () => {
    const srcDir = join(process.cwd(), 'src');
    const dead = ["['networth']", "['netWorth']", "['dashboard']"];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          if (entry !== '__tests__') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry)) {
          const text = readFileSync(full, 'utf8');
          for (const key of dead) {
            if (text.includes(`queryKey: ${key}`)) offenders.push(`${full}: ${key}`);
          }
        }
      }
    };
    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});
