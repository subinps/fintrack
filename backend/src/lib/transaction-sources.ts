/**
 * Where a transaction came from. Every write path sets one, so the app can say
 * "Recurring rule · Rent" instead of presenting an automatic posting as if a
 * person had typed it. Stored in `Transaction.source` (free text column).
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

export const TRANSACTION_SOURCE_KEYS = Object.keys(TRANSACTION_SOURCES) as TransactionSourceKey[];

/** Human label for a stored source; unknown values are title-cased, never blank. */
export function transactionSourceLabel(source?: string | null): string {
    if (!source) return TRANSACTION_SOURCES.MANUAL.label;
    const known = TRANSACTION_SOURCES[source as TransactionSourceKey];
    if (known) return known.label;
    const lower = source.trim().toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function isTransactionSource(value: unknown): value is TransactionSourceKey {
    return typeof value === 'string' && value in TRANSACTION_SOURCES;
}
