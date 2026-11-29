import type { Account, Transaction } from '../hooks/useQueries';
import { majorToMinor, minor, minorDigits, Paise, splitEvenly, sumPaise } from './money';

/**
 * Simple-mode legs, mirroring the web dialog: From is credited, To is debited, and an investment
 * sale is split at its average cost with the gain or loss going to a Realized Gain/Loss account.
 */
export const INVESTMENT_SUBTYPES = ['mutual-fund', 'stock', 'crypto', 'investment', 'gold', 'bond', 'etf'];

export const REALIZED_GAIN_ACCOUNT = 'Realized Gain/Loss';

/** Preview id for the gain leg until that account exists; swapped for the real id on save. */
export const REALIZED_GAIN_PREVIEW_ID = -1;

export function isInvestmentAccount(account?: Account): boolean {
  return account?.type === 'ASSET' && INVESTMENT_SUBTYPES.includes((account.subType ?? '').toLowerCase());
}

export interface PostedSplit {
  accountId: number;
  amount: Paise;
  units?: number;
}

export interface SimpleLegsInput {
  fromId: number;
  toId: number;
  /** Money that moves, positive. */
  amount: Paise;
  /** Units sold or bought; the magnitude is used. */
  units?: number;
  fromAccount?: Account;
  toAccount?: Account;
  /** Realized Gain/Loss account id, or the preview id when it is about to be created. */
  gainAccountId?: number;
}

export function simpleLegs({
  fromId,
  toId,
  amount,
  units,
  fromAccount,
  toAccount,
  gainAccountId,
}: SimpleLegsInput): PostedSplit[] {
  const unitsValue = units !== undefined && Number.isFinite(units) && units > 0 ? units : undefined;
  const averageBuyPrice = fromAccount?.averageBuyPrice;
  const selling = isInvestmentAccount(fromAccount) && unitsValue !== undefined;

  if (selling && typeof averageBuyPrice === 'number' && averageBuyPrice > 0) {
    const costBasis = BigInt(Math.round(unitsValue * averageBuyPrice));
    const gain = amount - costBasis;
    const legs: PostedSplit[] = [
      { accountId: toId, amount, units: isInvestmentAccount(toAccount) ? unitsValue : undefined },
      { accountId: fromId, amount: -costBasis, units: -unitsValue },
    ];
    if (gain !== 0n) {
      const id = gainAccountId ?? REALIZED_GAIN_PREVIEW_ID;
      legs.push({ accountId: id, amount: -gain });
    }
    return legs;
  }

  return [
    { accountId: toId, amount, units: isInvestmentAccount(toAccount) ? unitsValue : undefined },
    {
      accountId: fromId,
      amount: -amount,
      units: isInvestmentAccount(fromAccount) ? (unitsValue === undefined ? undefined : -unitsValue) : undefined,
    },
  ];
}

/**
 * The entry journal. Every transaction is stored as balanced double-entry splits (debit positive,
 * credit negative), so the mobile entry screen builds that journal first and lets the UI show both
 * sides while the amount is being typed. Nothing here touches React, which keeps it testable.
 */
export type EntryKind = 'EXPENSE' | 'INCOME' | 'TRANSFER';

export type JournalSide = 'DR' | 'CR';

export interface DraftLine {
  /** Stable identity for keys and keypad focus. */
  key: string;
  /** Category account for expense/income; unused for transfers. */
  accountId: number | null;
  /** Positive magnitude in minor units. */
  amount: Paise;
}

export interface JournalRow {
  key: string;
  accountId: number | null;
  amount: Paise;
  side: JournalSide;
  /** The balancing leg the sheet fills in automatically. */
  auto: boolean;
}

export interface Journal {
  rows: JournalRow[];
  debits: JournalRow[];
  credits: JournalRow[];
  debitTotal: Paise;
  creditTotal: Paise;
  balanced: boolean;
  difference: Paise;
}

export interface JournalInput {
  kind: EntryKind;
  total: Paise;
  sourceAccountId: number | null;
  /** Single-category mode. */
  categoryAccountId?: number | null;
  /** Multi-category mode; when present it wins over `categoryAccountId`. */
  lines?: readonly DraftLine[];
  transferTo?: number | null;
}

const magnitude = (value: Paise): Paise => (value < 0n ? -value : value);

export function lineTotal(lines: readonly DraftLine[]): Paise {
  return sumPaise(lines.map((line) => magnitude(line.amount)));
}

/** The lines that actually post: every line with an account and a positive amount. */
export function postedLines(input: JournalInput): DraftLine[] {
  if (input.kind === 'TRANSFER') return [];
  if (input.lines && input.lines.length > 0) {
    return input.lines.filter((line) => line.accountId !== null && line.amount > 0n);
  }
  if (input.categoryAccountId === null || input.categoryAccountId === undefined) return [];
  if (input.total <= 0n) return [];
  return [{ key: 'single', accountId: input.categoryAccountId, amount: input.total }];
}

/**
 * Debit side first, credit second. The balancing leg (the account money leaves, or arrives in)
 * is computed from the posted lines so a multi-line entry can never be saved unbalanced.
 */
export function buildJournal(input: JournalInput): Journal {
  const rows: JournalRow[] = [];
  const total = magnitude(input.total);

  if (input.kind === 'TRANSFER') {
    if (input.transferTo !== null && input.transferTo !== undefined && total > 0n) {
      rows.push({ key: 'to', accountId: input.transferTo, amount: total, side: 'DR', auto: false });
    }
    if (input.sourceAccountId !== null && input.sourceAccountId !== undefined && total > 0n) {
      rows.push({ key: 'from', accountId: input.sourceAccountId, amount: total, side: 'CR', auto: false });
    }
  } else {
    const lines = postedLines(input);
    const posted = sumPaise(lines.map((line) => line.amount));
    const entrySide: JournalSide = input.kind === 'EXPENSE' ? 'DR' : 'CR';
    const balanceSide: JournalSide = input.kind === 'EXPENSE' ? 'CR' : 'DR';
    for (const line of lines) {
      rows.push({
        key: `line-${line.key}`,
        accountId: line.accountId,
        amount: line.amount,
        side: entrySide,
        auto: false,
      });
    }
    // The funding leg is the amount the user typed, never just what the lines cover yet: an
    // under-assigned split then reads as unbalanced instead of silently posting part of the entry.
    if (input.sourceAccountId !== null && input.sourceAccountId !== undefined && (posted > 0n || (input.lines?.length ?? 0) > 0)) {
      rows.push({
        key: 'balance',
        accountId: input.sourceAccountId,
        amount: total,
        side: balanceSide,
        auto: lines.length > 1,
      });
    }
  }

  const debits = rows.filter((row) => row.side === 'DR');
  const credits = rows.filter((row) => row.side === 'CR');
  const debitTotal = sumPaise(debits.map((row) => row.amount));
  const creditTotal = sumPaise(credits.map((row) => row.amount));
  return {
    rows,
    debits,
    credits,
    debitTotal,
    creditTotal,
    balanced: debitTotal > 0n && debitTotal === creditTotal,
    difference: debitTotal - creditTotal,
  };
}

/** Split a total across `count` lines as evenly as the minor unit allows. */
export function evenSplit(total: Paise, count: number): Paise[] {
  return splitEvenly(total, count).map(magnitude);
}

/** What is still unassigned when the lines do not cover the amount the user typed. */
export function unassigned(total: Paise, lines: readonly DraftLine[]): Paise {
  return magnitude(total) - lineTotal(lines);
}

/**
 * How much of the typed amount the journal cannot post yet: lines with no category are counted as
 * missing even when their amounts add up, which is what stops a half-filled split from saving.
 */
export function unposted(total: Paise, lines: readonly DraftLine[]): Paise {
  const postable = postedLines({ kind: 'EXPENSE', total: magnitude(total), sourceAccountId: null, lines });
  return magnitude(total) - sumPaise(postable.map((line) => line.amount));
}

// ---------------------------------------------------------------------------------------------
// Keypad. Amounts are never typed into a TextInput: a reducer over discrete keys keeps the field
// free of IME work, which is what made the old form stutter on a mid-range phone.
// ---------------------------------------------------------------------------------------------

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | '00' | 'back' | 'clear';

const MAX_WHOLE_DIGITS = 9;

function hasRoom(text: string, chunk: string, digits: number): boolean {
  const [whole = '', fraction] = text.split('.');
  if (fraction === undefined && chunk.includes('.')) return digits > 0;
  if (fraction === undefined) {
    return whole.replace('-', '').length + chunk.length <= MAX_WHOLE_DIGITS;
  }
  return fraction.length + chunk.length <= digits;
}

function append(text: string, chunk: string): string {
  const next = `${text}${chunk}`;
  // "0" followed by a digit should replace the placeholder zero, "0." keeps it.
  if (/^0\d/.test(next)) return next.slice(1).replace(/^0+(?=\d)/, '');
  return next;
}

export function keypadReduce(current: string, key: KeypadKey, currency = 'INR'): string {
  const digits = minorDigits(currency);
  if (key === 'clear') return '';
  if (key === 'back') return current.slice(0, -1);
  // A key may carry several characters (the pad's double-zero key); each one runs through the
  // same single-key rules in order, so no key needs its own branch.
  if (key.length > 1) {
    return [...key].reduce<string>(
      (text, character) => keypadReduce(text, character as KeypadKey, currency),
      current,
    );
  }
  if (key === '.') {
    if (digits === 0 || current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }
  if (current === '' || current === '0') return key;
  if (!hasRoom(current, key, digits)) return current;
  return append(current, key);
}

/** `"1234567"` typed with no decimal point reads as ₹12,34,567 — not ₹1,234,567. */
export function groupWhole(whole: string, locale = 'en-IN'): string {
  const digits = whole.replace(/\D/g, '');
  if (digits.length <= 3) return digits;
  const indian = /-IN$/i.test(locale) || /^hi/i.test(locale);
  if (!indian) return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const last = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last}`;
}

/** Live display text for the amount hero: grouped whole part, the fraction exactly as typed. */
export function entryDisplay(text: string, locale = 'en-IN'): string {
  if (text === '') return '0';
  const [whole = '', fraction] = text.split('.');
  const grouped = groupWhole(whole || '0', locale);
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

export function entryAmount(text: string, currency = 'INR'): Paise {
  return text === '' ? 0n : majorToMinor(text, currency);
}

/** Seed the sheet from an existing transaction so editing keeps the original journal. */
export function draftFromTransaction(transaction: Transaction, currency = 'INR'): {
  kind: EntryKind;
  total: Paise;
  sourceAccountId: number | null;
  categoryAccountId: number | null;
  lines: DraftLine[];
  transferTo: number | null;
} {
  const splits = transaction.splits.map((split) => ({
    accountId: split.accountId,
    amount: minor(split.amount),
    type: split.account?.type ?? 'ASSET',
  }));
  const debitSplits = splits.filter((split) => split.amount > 0n);
  const creditSplits = splits.filter((split) => split.amount < 0n);
  const categorySplits = splits.filter((split) => split.type === 'EXPENSE' || split.type === 'INCOME');

  if (categorySplits.length > 0) {
    const kind: EntryKind = categorySplits.some((split) => split.type === 'EXPENSE') ? 'EXPENSE' : 'INCOME';
    const lines = (kind === 'EXPENSE' ? debitSplits : creditSplits)
      .filter((split) => split.type === 'EXPENSE' || split.type === 'INCOME')
      .map((split, index) => ({
        key: `edit-${index}`,
        accountId: split.accountId,
        amount: magnitude(split.amount),
      }));
    const source = (kind === 'EXPENSE' ? creditSplits : debitSplits).find(
      (split) => split.type !== 'EXPENSE' && split.type !== 'INCOME',
    );
    return {
      kind,
      total: lineTotal(lines),
      sourceAccountId: source?.accountId ?? null,
      categoryAccountId: lines.length === 1 ? lines[0].accountId : null,
      lines: lines.length > 1 ? lines : [],
      transferTo: null,
    };
  }

  const source = splits.find((split) => split.amount < 0n);
  const target = splits.find((split) => split.amount > 0n);
  return {
    kind: 'TRANSFER',
    total: magnitude(source?.amount ?? target?.amount ?? 0n),
    sourceAccountId: source?.accountId ?? null,
    categoryAccountId: null,
    lines: [],
    transferTo: target?.accountId ?? null,
  };
}

/** Live journal straight from API-shaped splits: positive is a debit, negative a credit. */
export function journalFromSplits(splits: readonly { accountId: number; amount: Paise }[]): Journal {
  const rows: JournalRow[] = splits
    .filter((split) => split.amount !== 0n)
    .map((split, index) => ({
      key: `split-${index}`,
      accountId: split.accountId,
      amount: magnitude(split.amount),
      side: (split.amount < 0n ? 'CR' : 'DR') as JournalSide,
      auto: false,
    }));
  const debits = rows.filter((row) => row.side === 'DR');
  const credits = rows.filter((row) => row.side === 'CR');
  const debitTotal = sumPaise(debits.map((row) => row.amount));
  const creditTotal = sumPaise(credits.map((row) => row.amount));
  return {
    rows,
    debits,
    credits,
    debitTotal,
    creditTotal,
    balanced: debitTotal > 0n && debitTotal === creditTotal,
    difference: debitTotal - creditTotal,
  };
}

/** Every split of an existing transaction as a DR/CR journal, for the activity row expansion. */
export function journalFromTransaction(transaction: Transaction): Journal {
  const rows: JournalRow[] = transaction.splits.map((split, index) => {
    const amount = minor(split.amount);
    return {
      key: String(split.id ?? index),
      accountId: split.accountId,
      amount: amount < 0n ? -amount : amount,
      side: amount < 0n ? 'CR' : 'DR',
      auto: false,
    };
  });
  const debits = rows.filter((row) => row.side === 'DR');
  const credits = rows.filter((row) => row.side === 'CR');
  const debitTotal = sumPaise(debits.map((row) => row.amount));
  const creditTotal = sumPaise(credits.map((row) => row.amount));
  return {
    rows,
    debits,
    credits,
    debitTotal,
    creditTotal,
    balanced: debitTotal > 0n && debitTotal === creditTotal,
    difference: debitTotal - creditTotal,
  };
}

/** The API wants integer minor units; debit positive, credit negative. */
export function journalToSplits(journal: Journal): { accountId: number; amount: string }[] {
  return journal.rows
    .filter((row) => row.accountId !== null && row.amount > 0n)
    .map((row) => ({
      accountId: row.accountId as number,
      amount: (row.side === 'DR' ? row.amount : -row.amount).toString(),
    }));
}
