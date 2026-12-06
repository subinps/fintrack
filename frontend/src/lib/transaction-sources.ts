/**
 * Client mirror of backend/src/lib/transaction-sources.ts. Labels and short
 * explanations for where a posting came from, so the ledger can say who or what
 * wrote each line.
 */
export const TRANSACTION_SOURCES = {
    MANUAL: { label: 'Manual', detail: 'Typed in the web app or phone app' },
    IMPORT: { label: 'Import', detail: 'Read from a CSV, Excel or OFX file' },
    RECURRING: { label: 'Recurring', detail: 'Posted by a recurring rule' },
    AUTOMATION: { label: 'Automation', detail: 'Posted by an automation script' },
    MCP: { label: 'MCP / API', detail: 'Posted through an MCP token or the API' },
    SPLIT: { label: 'Shared expense', detail: 'Your share of a shared expense' },
    GOAL: { label: 'Goal', detail: 'Contribution to a savings goal' },
    TRANSFER: { label: 'Transfer', detail: 'Moved between two of your accounts' },
    OPENING: { label: 'Opening balance', detail: 'Balance an account started with' },
} as const;

export type TransactionSourceKey = keyof typeof TRANSACTION_SOURCES;

export function transactionSourceLabel(source?: string | null): string {
    if (!source) return TRANSACTION_SOURCES.MANUAL.label;
    const known = TRANSACTION_SOURCES[source as TransactionSourceKey];
    if (known) return known.label;
    const lower = source.trim().toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function transactionSourceTone(source?: string | null): 'manual' | 'automatic' | 'external' {
    if (!source || source === 'MANUAL') return 'manual';
    if (source === 'MCP' || source === 'IMPORT') return 'external';
    return 'automatic';
}
