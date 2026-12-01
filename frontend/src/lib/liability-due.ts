const DAY_MS = 86_400_000;

/** A posted transaction, reduced to what a liability cycle needs. */
export interface DueTransaction {
  id: number;
  date: string | Date;
  splits: { accountId: number; amount: string | number }[];
}

export interface DueAccount {
  id: number;
  balance: string | number;
  dueDate?: string | null;
}

/**
 * The earliest unpaid payment cycle of a liability account.
 *
 * `due`/`days` always describe a cycle that has not been paid, so a payment
 * that clears this month's instalment moves the answer to next month and the
 * reminder disappears immediately instead of waiting for the calendar date.
 */
export interface LiabilityCycle {
  /** Payment date of the unpaid cycle. */
  due: Date;
  /** Whole days from `today` to `due`; negative once the date has passed. */
  days: number;
  /** Paise already posted towards this cycle (a partial payment). */
  paidPaise: number;
  /** Paise the cycle is expected to take. */
  expectedPaise: number;
  /** When the previous cycle was paid, when it was. */
  lastPaidOn: Date | null;
  lastPaidPaise: number;
}

// A payment counts for a cycle when it lands up to 7 days before the due date
// (people pay early) or 5 days after it (weekends, salary delays).
export const EARLY_DAYS = 7;
export const LATE_DAYS = 5;
// 90% of the expected amount settles the cycle; the rest is treated as a
// rounding or bank-charge difference rather than an unpaid balance.
export const SETTLE_RATIO = 0.9;

const toPaise = (value: string | number | bigint | null | undefined): number => {
  if (value === null || value === undefined) return 0;
  const n = typeof value === 'bigint' ? Number(value) : Number(value);
  return Number.isFinite(n) ? Math.abs(Math.round(n)) : 0;
};

const startOfDay = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

const monthOn = (anchor: Date, months: number, dueDay: number): Date => {
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(dueDay, lastDay)));
};

const inr = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const shortDay = (date: Date): string =>
  date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Total paid into one account inside [from, to], read from the posted splits. */
export function paidWithin(
  accountId: number,
  transactions: DueTransaction[],
  from: Date,
  to: Date,
): { paid: number; last: Date | null } {
  let paid = 0;
  let last: Date | null = null;
  for (const tx of transactions) {
    const when = new Date(tx.date);
    if (Number.isNaN(when.getTime()) || when < from || when > to) continue;
    const amount = tx.splits
      .filter((split) => split.accountId === accountId)
      .reduce((sum, split) => sum + toPaise(split.amount), 0);
    if (amount === 0) continue;
    paid += amount;
    if (!last || when > last) last = when;
  }
  return { paid, last };
}

/** Paise paid into the account before `before`, oldest to newest. */
const paidBefore = (accountId: number, transactions: DueTransaction[], before: Date): number[] =>
  transactions
    .map((tx) => ({ when: new Date(tx.date), tx }))
    .filter(({ when }) => !Number.isNaN(when.getTime()) && when < before)
    .sort((a, b) => a.when.getTime() - b.when.getTime())
    .map(({ tx }) =>
      tx.splits.filter((split) => split.accountId === accountId).reduce((sum, split) => sum + toPaise(split.amount), 0),
    )
    .filter((amount) => amount > 0);

/**
 * Walk the cycles from the anchor month forward and return the first one that
 * is not settled.
 *
 * The expected amount for a cycle is the largest payment made in an earlier
 * cycle, falling back to the outstanding balance on the first cycle. That keeps
 * a half payment from lowering the bar it is measured against.
 */
export function liabilityCycle(
  account: DueAccount,
  transactions: DueTransaction[],
  today: Date = new Date(),
): LiabilityCycle | null {
  if (!account.dueDate) return null;
  const anchor = new Date(account.dueDate);
  if (Number.isNaN(anchor.getTime())) return null;
  const dueDay = anchor.getUTCDate();
  const now = startOfDay(today);
  const outstanding = toPaise(account.balance);
  // A cleared liability owes nothing, so it needs no reminder even though the
  // due date stays on the account for the next borrowing cycle.
  if (outstanding === 0) return null;
  const before = paidBefore(account.id, transactions, now);

  let lastPaidOn: Date | null = null;
  let lastPaidPaise = 0;

  for (let index = 0; index < 24; index += 1) {
    const due = monthOn(anchor, index, dueDay);
    const from = addDays(due, -EARLY_DAYS);
    const to = addDays(due, LATE_DAYS);
    const history = paidBefore(account.id, transactions, from);
    const expected = history.length > 0 ? Math.max(...history) : outstanding;
    const { paid, last } = paidWithin(account.id, transactions, from, to);
    const threshold = expected * SETTLE_RATIO;

    if (paid > 0 && (threshold === 0 || paid >= threshold)) {
      lastPaidOn = last;
      lastPaidPaise = paid;
      continue;
    }

    // Past cycles that were skipped entirely still belong to the answer only
    // until they are a month old; after that they are history, not a reminder.
    if (to < addDays(now, -31) && paid === 0) continue;

    return {
      due,
      days: Math.ceil((due.getTime() - now.getTime()) / DAY_MS),
      paidPaise: paid,
      expectedPaise: expected,
      lastPaidOn,
      lastPaidPaise,
    };
  }

  const due = monthOn(anchor, 24, dueDay);
  return {
    due,
    days: Math.ceil((due.getTime() - now.getTime()) / DAY_MS),
    paidPaise: 0,
    expectedPaise: before.length > 0 ? Math.max(...before) : outstanding,
    lastPaidOn,
    lastPaidPaise,
  };
}

/** One line of proof for the UI: what is owed, and what was paid when. */
export function describeCycle(cycle: LiabilityCycle): string {
  const settled = cycle.lastPaidOn
    ? ` Last paid ${shortDay(cycle.lastPaidOn)} (${inr(cycle.lastPaidPaise)}).`
    : '';
  if (cycle.paidPaise > 0) {
    return `Part paid: ${inr(cycle.paidPaise)} of ${inr(cycle.expectedPaise)} for ${shortDay(cycle.due)}.${settled}`;
  }
  return `No payment recorded for the ${shortDay(cycle.due)} cycle.${settled}`;
}
