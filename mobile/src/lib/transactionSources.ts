/**
 * Mirror of backend/src/lib/transaction-sources.ts and frontend/src/lib/transaction-sources.ts.
 * Labels and visual tones for where each transaction posting originated.
 */
export const TRANSACTION_SOURCES = {
  MANUAL: { label: 'Manual', detail: 'Entered manually in the app or web' },
  IMPORT: { label: 'Import', detail: 'Read from a CSV, Excel or OFX statement' },
  RECURRING: { label: 'Recurring', detail: 'Posted by a scheduled recurring rule' },
  AUTOMATION: { label: 'Automation', detail: 'Captured from a notification or AI rule' },
  MCP: { label: 'MCP / API', detail: 'Submitted through an MCP token or external API' },
  SPLIT: { label: 'Shared expense', detail: 'Your share of a split expense' },
  GOAL: { label: 'Goal', detail: 'Contribution toward a savings goal' },
  TRANSFER: { label: 'Account move', detail: 'Moved between two of your accounts (card payment, cash withdrawal, or savings)' },
  OPENING: { label: 'Opening balance', detail: 'Starting balance when an account was added' },
} as const;

export type TransactionSourceKey = keyof typeof TRANSACTION_SOURCES;

const LEGACY_SOURCE_ALIASES: Record<string, TransactionSourceKey> = {
  manual: 'MANUAL',
  import: 'IMPORT',
  recurring: 'RECURRING',
  automation: 'AUTOMATION',
  mcp: 'MCP',
  split: 'SPLIT',
  splits: 'SPLIT',
  goal: 'GOAL',
  transfer: 'TRANSFER',
  opening: 'OPENING',
};

export function normalizeTransactionSource(source?: string | null): string {
  if (!source) return 'MANUAL';
  const trimmed = source.trim();
  if (!trimmed) return 'MANUAL';
  const alias = LEGACY_SOURCE_ALIASES[trimmed.toLowerCase()];
  return alias ?? trimmed.toUpperCase();
}

export function transactionSourceLabel(source?: string | null): string {
  const key = normalizeTransactionSource(source);
  const known = TRANSACTION_SOURCES[key as TransactionSourceKey];
  if (known) return known.label;
  const lower = key.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function transactionSourceDetail(source?: string | null): string {
  const key = normalizeTransactionSource(source);
  const known = TRANSACTION_SOURCES[key as TransactionSourceKey];
  return known?.detail ?? 'Recorded in your ledger';
}

export function transactionSourceTone(source?: string | null): 'manual' | 'automatic' | 'external' {
  const key = normalizeTransactionSource(source);
  if (key === 'MANUAL') return 'manual';
  if (key === 'MCP' || key === 'IMPORT') return 'external';
  return 'automatic';
}
