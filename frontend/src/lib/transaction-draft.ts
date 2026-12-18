import { startOfDay } from 'date-fns';
import { parseRupeesToPaiseDetailed, toPaiseBigInt } from './money';

export {
  parseRupeesToPaise,
  parseRupeesToPaiseDetailed,
  parseRupeesToPaiseString,
  PARSE_RUPEES_MESSAGES,
  type ParseRupeesReason,
  type ParseRupeesResult,
} from './money';

export type DraftSplit = {
  accountId: string;
  debit: string;
  credit: string;
  units: string;
};

export const emptySplit = (): DraftSplit => ({ accountId: '', debit: '', credit: '', units: '' });

/** Integer paise to the rupees string a split field expects (string arithmetic, L24). */
export function paiseToField(paise: number | bigint | string): string {
  const value = toPaiseBigInt(paise);
  if (value === 0n) return '';
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = (abs / 100n).toString();
  const frac = Number(abs % 100n);
  const body = frac === 0 ? rupees : `${rupees}.${String(frac).padStart(2, '0')}`;
  return negative ? `-${body}` : body;
}

function lenientPaise(input: string): number {
  const result = parseRupeesToPaiseDetailed(input);
  return result.ok ? Number(result.paise) : 0;
}

export type SplitTotals = {
  debitPaise: number;
  creditPaise: number;
  differencePaise: number;
  balanced: boolean;
};

export function splitTotals(splits: DraftSplit[]): SplitTotals {
  let debitPaise = 0;
  let creditPaise = 0;
  for (const split of splits) {
    debitPaise += lenientPaise(split.debit);
    creditPaise += lenientPaise(split.credit);
  }
  const differencePaise = debitPaise - creditPaise;
  return {
    debitPaise,
    creditPaise,
    differencePaise,
    balanced: differencePaise === 0 && debitPaise > 0,
  };
}

export type Remainder = {
  index: number;
  field: 'debit' | 'credit';
  paise: number;
  /** 'fill' writes an empty row; 'adjust' changes the largest same-side posting; 'add' appends a row. */
  action: 'fill' | 'adjust' | 'add';
};

/**
 * How to balance the sheet whenever |difference| > 0 (P2-11): fill an
 * empty posting if one exists, otherwise adjust the largest posting on
 * the short side (or append a posting when no same-side row can absorb
 * the difference without going negative). Null only when balanced.
 */
export function balanceRemainder(splits: DraftSplit[]): Remainder | null {
  const { differencePaise } = splitTotals(splits);
  if (differencePaise === 0) return null;
  const field: 'debit' | 'credit' = differencePaise < 0 ? 'debit' : 'credit';
  const paise = Math.abs(differencePaise);
  const emptyIndex = splits.findIndex((split) => !lenientPaise(split.debit) && !lenientPaise(split.credit));
  if (emptyIndex !== -1) return { index: emptyIndex, field, paise, action: 'fill' };
  // Adjust the largest posting on the side that must grow.
  let best = -1;
  let bestValue = -1;
  splits.forEach((split, index) => {
    const value = lenientPaise(split[field]);
    if (value > bestValue) { bestValue = value; best = index; }
  });
  if (best !== -1 && bestValue > 0) {
    return { index: best, field, paise: bestValue + paise, action: 'adjust' };
  }
  // No same-side posting to grow (e.g. shrink the opposite side instead):
  // reduce the largest opposite-side posting when it stays positive.
  const opposite: 'debit' | 'credit' = field === 'debit' ? 'credit' : 'debit';
  let oppBest = -1;
  let oppValue = -1;
  splits.forEach((split, index) => {
    const value = lenientPaise(split[opposite]);
    if (value > oppValue) { oppValue = value; oppBest = index; }
  });
  if (oppBest !== -1 && oppValue > paise) {
    return { index: oppBest, field: opposite, paise: oppValue - paise, action: 'adjust' };
  }
  return { index: splits.length, field, paise, action: 'add' };
}

/** Applies the balancing action. Used by the "Balance it" helper next to the imbalance note. */
export function applyRemainder(splits: DraftSplit[]): DraftSplit[] {
  const remainder = balanceRemainder(splits);
  if (!remainder) return splits;
  const next = splits.map((split) => ({ ...split }));
  if (remainder.action === 'add') next.push(emptySplit());
  next[remainder.index][remainder.field] = paiseToField(remainder.paise);
  if (remainder.field === 'debit') next[remainder.index].credit = '';
  if (remainder.field === 'credit') next[remainder.index].debit = '';
  return next;
}

/** Money out of `fromAccountId`, into `toAccountId`: the credit leg comes first. */
export function simpleToDraftSplits(fromAccountId: string, toAccountId: string, amountPaise: number): DraftSplit[] {
  const rupees = paiseToField(amountPaise);
  return [
    { accountId: fromAccountId, debit: '', credit: rupees, units: '' },
    { accountId: toAccountId, debit: rupees, credit: '', units: '' },
  ];
}

/** True when the splits are exactly one credit and one debit of equal size. */
export function draftSplitsToSimple(
  splits: DraftSplit[],
): { fromAccountId: string; toAccountId: string; amountPaise: number } | null {
  if (splits.length !== 2) return null;
  const [first, second] = splits;
  if (!first.accountId || !second.accountId) return null;
  const debitOnly = (split: DraftSplit) => lenientPaise(split.debit) > 0 && lenientPaise(split.credit) === 0;
  const creditOnly = (split: DraftSplit) => lenientPaise(split.credit) > 0 && lenientPaise(split.debit) === 0;
  const from = creditOnly(first) && debitOnly(second) ? first : creditOnly(second) && debitOnly(first) ? second : null;
  if (!from) return null;
  const to = from === first ? second : first;
  const amountPaise = lenientPaise(from.credit);
  if (amountPaise !== lenientPaise(to.debit)) return null;
  return { fromAccountId: from.accountId, toAccountId: to.accountId, amountPaise };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const atMidnight = (year: number, monthIndex: number, day: number): Date | null => {
  const date = new Date(year, monthIndex, day);
  if (date.getFullYear() !== year || date.getMonth() !== monthIndex || date.getDate() !== day) return null;
  return date;
};

const monthFromName = (name: string): number => MONTHS.indexOf(name.slice(0, 3));

/**
 * Natural-language date entry: "today", "yesterday", "friday", "last friday",
 * "15 nov", "nov 15", "15/11", "15-11-2026", "2026-11-15", "15 nov 2026".
 */
export function parseDateText(raw: string, today: Date = new Date()): Date | null {
  const text = raw.trim().toLowerCase().replace(/\s+/g, ' ').replace(/,/g, '');
  if (!text) return null;
  const base = startOfDay(today);

  if (text === 'today' || text === 'tdy') return base;
  if (text === 'yesterday') return atMidnight(base.getFullYear(), base.getMonth(), base.getDate() - 1);
  if (text === 'tomorrow') return atMidnight(base.getFullYear(), base.getMonth(), base.getDate() + 1);

  const weekdayText = text.startsWith('last ') ? text.slice(5) : text;
  const weekday = WEEKDAYS.findIndex((day) => day === weekdayText || day.slice(0, 3) === weekdayText);
  if (weekday >= 0) {
    const backwards = (base.getDay() - weekday + 7) % 7;
    const offset = text.startsWith('last ') ? backwards + 7 : backwards;
    return atMidnight(base.getFullYear(), base.getMonth(), base.getDate() - offset);
  }

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return atMidnight(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const numeric = text.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/);
  if (numeric) {
    const year = numeric[3]
      ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3])
      : base.getFullYear();
    return atMidnight(year, Number(numeric[2]) - 1, Number(numeric[1]));
  }

  const dayMonth = text.match(/^(\d{1,2}) ([a-z]{3,})(?: (\d{4}))?$/);
  if (dayMonth) {
    const month = monthFromName(dayMonth[2]);
    if (month === -1) return null;
    return atMidnight(dayMonth[3] ? Number(dayMonth[3]) : base.getFullYear(), month, Number(dayMonth[1]));
  }

  const monthDay = text.match(/^([a-z]{3,}) (\d{1,2})(?: (\d{4}))?$/);
  if (monthDay) {
    const month = monthFromName(monthDay[1]);
    if (month === -1) return null;
    return atMidnight(monthDay[3] ? Number(monthDay[3]) : base.getFullYear(), month, Number(monthDay[2]));
  }

  return null;
}

export const toDateInputValue = (date: Date): string => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

/** "₹500 from HDFC → Food & Dining", or "₹500 split across 3 accounts". */
export function describeDraft(input: {
  amountPaise: number | null;
  fromName?: string;
  toName?: string;
  splitCount?: number;
  format: (paise: number) => string;
}): string {
  const { amountPaise, fromName, toName, splitCount, format } = input;
  if (!amountPaise) return 'Enter an amount to see the entry';
  if (splitCount && splitCount > 2) return `${format(amountPaise)} split across ${splitCount} accounts`;
  if (!fromName && !toName) return `${format(amountPaise)} - choose the two accounts`;
  if (!fromName) return `${format(amountPaise)} into ${toName}`;
  if (!toName) return `${format(amountPaise)} out of ${fromName}`;
  return `${format(amountPaise)} from ${fromName} → ${toName}`;
}
