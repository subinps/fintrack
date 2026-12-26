import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildStarterBudgetAllocation,
  buildStarterTemplateCsv,
  ONBOARDED_STORAGE_KEY,
  ONBOARDING_PERSONAS,
  readWebOnboarded,
  STARTER_TEMPLATES,
  SUGGESTED_LEDGERS,
  writeWebOnboarded,
} from '../onboarding';

describe('web onboarding helpers', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    store.clear();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
        clear: () => {
          store.clear();
        },
      },
    };
  });

  afterEach(() => {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('persists and clears the web onboarded flag', () => {
    expect(readWebOnboarded()).toBe(false);
    writeWebOnboarded(true);
    expect(store.get(ONBOARDED_STORAGE_KEY)).toBe('1');
    expect(readWebOnboarded()).toBe(true);
    writeWebOnboarded(false);
    expect(readWebOnboarded()).toBe(false);
  });

  it('builds a valid CSV matching POST /api/import/accounts columns', () => {
    const csv = buildStarterTemplateCsv('freelancer');
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Name,Group,Type,Opening balance');
    expect(lines.some((line) => line.includes('Business Current Account,Asset,Bank'))).toBe(true);
    expect(lines.some((line) => line.includes('Freelance,Income,freelance'))).toBe(true);
  });

  it('keeps all starter pack ledger references valid', () => {
    const ids = new Set(SUGGESTED_LEDGERS.map((item) => item.id));
    for (const pack of STARTER_TEMPLATES) {
      expect(pack.accounts.length).toBeGreaterThan(0);
      for (const id of pack.ledgerIds) {
        expect(ids.has(id)).toBe(true);
      }
    }
  });

  it('keeps all persona ledger references valid and non-empty', () => {
    const ids = new Set(SUGGESTED_LEDGERS.map((item) => item.id));
    expect(ONBOARDING_PERSONAS.length).toBeGreaterThanOrEqual(4);
    for (const persona of ONBOARDING_PERSONAS) {
      expect(persona.accounts.length).toBeGreaterThan(0);
      for (const id of persona.ledgerIds) {
        expect(ids.has(id)).toBe(true);
      }
    }
  });

  it('computes a balanced 50/30/20 starter budget in integer paise', () => {
    expect(buildStarterBudgetAllocation('')).toBeNull();
    expect(buildStarterBudgetAllocation('0')).toBeNull();
    const alloc = buildStarterBudgetAllocation('100000');
    expect(alloc).not.toBeNull();
    expect(alloc!.needsPaise).toBe('5000000');
    expect(alloc!.wantsPaise).toBe('3000000');
    expect(alloc!.savingsPaise).toBe('2000000');
    const sum = BigInt(alloc!.needsPaise) + BigInt(alloc!.wantsPaise) + BigInt(alloc!.savingsPaise);
    expect(sum).toBe(10000000n);
  });
});
