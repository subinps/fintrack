import { formatPaise, minor } from './money';

export interface HistorySplitSnapshot {
  accountId: number;
  amount: string | number;
  units?: string | number | null;
}

export interface HistoryFieldDiff {
  description?: string;
  date?: string;
  status?: string;
  tags?: string[];
  voidReason?: string | null;
  splits?: HistorySplitSnapshot[];
}

export interface TransactionHistoryEntryLike {
  id: number;
  action: string;
  actor?: string | null;
  before?: HistoryFieldDiff | Record<string, unknown> | null;
  after?: HistoryFieldDiff | Record<string, unknown> | null;
  createdAt: string;
  user?: { name?: string | null; email?: string | null } | null;
}

export interface HistoryChangeRow {
  field: string;
  before: string;
  after: string;
}

export function historyActionLabel(action: string): string {
  switch (action.toUpperCase()) {
    case 'CREATE':
    case 'CREATED':
      return 'Created';
    case 'UPDATE':
    case 'EDITED':
      return 'Edited';
    case 'VOID':
    case 'DELETED':
      return 'Moved to trash';
    case 'RESTORE':
    case 'RESTORED':
      return 'Restored';
    case 'APPROVED':
      return 'Approved';
    default:
      return action;
  }
}

export function historyActorLabel(entry: TransactionHistoryEntryLike): string | undefined {
  const actor = (entry.actor ?? '').toUpperCase();
  if (actor && actor !== 'USER') {
    if (actor === 'AUTOMATION') return 'Automation';
    if (actor === 'RECURRING') return 'Recurring';
    if (actor === 'SYSTEM') return 'System';
    return actor.charAt(0) + actor.slice(1).toLowerCase();
  }
  return entry.user?.name || entry.user?.email || (actor === 'USER' ? 'You' : undefined);
}

function formatTagsValue(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return 'None';
  return value.map((tag) => `#${String(tag)}`).join(', ');
}

function formatStatusValue(value: unknown): string {
  if (!value) return 'None';
  const raw = String(value);
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

function formatSplitsValue(
  value: unknown,
  accountNames: Map<number, string>,
  currency: string,
  locale: string,
): string {
  if (!Array.isArray(value) || value.length === 0) return 'None';
  return (value as HistorySplitSnapshot[])
    .map((split) => {
      const name = accountNames.get(Number(split.accountId)) ?? `Account #${split.accountId}`;
      const paiseVal = minor(String(split.amount ?? '0'));
      const absStr = formatPaise(paiseVal < 0n ? -paiseVal : paiseVal, { currency, locale });
      const sign = paiseVal >= 0n ? '+' : '-';
      const unitsStr = split.units != null && split.units !== '' ? ` (${split.units} units)` : '';
      return `${name}: ${sign}${absStr}${unitsStr}`;
    })
    .join('\n');
}

export function formatHistoryChanges(
  entry: TransactionHistoryEntryLike,
  accountNames: Map<number, string>,
  options: { currency?: string; locale?: string } = {},
): HistoryChangeRow[] {
  const currency = options.currency ?? 'INR';
  const locale = options.locale ?? 'en-IN';
  const before = (entry.before ?? {}) as Record<string, unknown>;
  const after = (entry.after ?? {}) as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));

  const rows: HistoryChangeRow[] = [];
  for (const key of keys) {
    const prev = before[key];
    const next = after[key];
    if (key === 'description') {
      rows.push({
        field: 'Note',
        before: prev ? String(prev) : 'Empty',
        after: next ? String(next) : 'Empty',
      });
    } else if (key === 'date') {
      rows.push({
        field: 'Date',
        before: prev ? String(prev).slice(0, 10) : 'None',
        after: next ? String(next).slice(0, 10) : 'None',
      });
    } else if (key === 'status') {
      rows.push({
        field: 'Status',
        before: formatStatusValue(prev),
        after: formatStatusValue(next),
      });
    } else if (key === 'tags') {
      rows.push({
        field: 'Tags',
        before: formatTagsValue(prev),
        after: formatTagsValue(next),
      });
    } else if (key === 'voidReason') {
      rows.push({
        field: 'Reason',
        before: prev ? String(prev) : 'None',
        after: next ? String(next) : 'None',
      });
    } else if (key === 'splits') {
      rows.push({
        field: 'Postings',
        before: formatSplitsValue(prev, accountNames, currency, locale),
        after: formatSplitsValue(next, accountNames, currency, locale),
      });
    }
  }
  return rows;
}
