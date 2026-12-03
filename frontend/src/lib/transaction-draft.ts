import { startOfDay } from 'date-fns';

export type DraftSplit = {
  accountId: string;
  debit: string;
  credit: string;
  units: string;
};

export const emptySplit = (): DraftSplit => ({ accountId: '', debit: '', credit: '', units: '' });

/** Rupees as typed by a person ("1,250.5", "₹1 250") to integer paise. Null when unusable. */
export function parseRupeesToPaise(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  if (!/^\d*\.?\d{0,2}$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/** Integer paise to the rupees string a split field expects. */
export function paiseToField(paise: number): string {
  if (!paise) return '';
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

function lenientPaise(input: string): number {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (!cleaned || !/^\d*\.?\d{0,2}$/.test(cleaned)) return 0;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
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

export type Remainder = { index: number; field: 'debit' | 'credit'; paise: number };

/** The first blank row that would balance the sheet, or null when it already balances. */
export function balanceRemainder(splits: DraftSplit[]): Remainder | null {
  const { differencePaise } = splitTotals(splits);
  if (differencePaise === 0) return null;
  const field: 'debit' | 'credit' = differencePaise < 0 ? 'debit' : 'credit';
  const index = splits.findIndex((split) => !lenientPaise(split.debit) && !lenientPaise(split.credit));
  if (index === -1) return null;
  return { index, field, paise: Math.abs(differencePaise) };
}

/** Fills the balancing leg. Used by the "Put it here" helper next to the imbalance note. */
export function applyRemainder(splits: DraftSplit[]): DraftSplit[] {
  const remainder = balanceRemainder(splits);
  if (!remainder) return splits;
  const next = splits.map((split) => ({ ...split }));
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
  if (!fromName && !toName) return `${format(amountPaise)} — choose the two accounts`;
  if (!fromName) return `${format(amountPaise)} into ${toName}`;
  if (!toName) return `${format(amountPaise)} out of ${fromName}`;
  return `${format(amountPaise)} from ${fromName} → ${toName}`;
}
