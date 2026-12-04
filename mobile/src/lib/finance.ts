import { minor, Paise, percentChange, ratio } from './money';
import type { Account, NetWorthSnapshot, Transaction } from '../hooks/useQueries';

/** Account balance in minor units (the API sends `balance` as a paise string). */
export function accountBalance(account: Pick<Account, 'balance'>): Paise {
  return minor(account.balance);
}

export function isLiability(account: Pick<Account, 'type'>): boolean {
  return account.type === 'LIABILITY';
}

export interface NetWorthTotals {
  assets: Paise;
  liabilities: Paise;
  netWorth: Paise;
  liquid: Paise;
}

const LIQUID_SUBTYPES = new Set(['bank', 'cash']);
const INVEST_SUBTYPES = new Set(['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment']);

/** One source of truth for the net-worth maths, mirroring the backend's `computeNetWorth`. */
export function netWorthTotals(accounts: Account[]): NetWorthTotals {
  let assets = 0n;
  let liabilities = 0n;
  let liquid = 0n;
  for (const account of accounts) {
    const sub = (account.subType ?? '').toLowerCase();
    let balance = accountBalance(account);
    if (account.type === 'ASSET') {
      if (INVEST_SUBTYPES.has(sub) && account.units && account.lastMarketPrice) {
        const price = Number(account.lastMarketPrice);
        if (Number.isFinite(price) && price > 0) {
          balance = BigInt(Math.round(Number(account.units) * price * 100));
        }
      }
      assets += balance;
      if (LIQUID_SUBTYPES.has(sub)) {
        liquid += balance;
      }
    } else if (account.type === 'LIABILITY') {
      liabilities += balance < 0n ? -balance : balance;
    }
  }
  return { assets, liabilities, netWorth: assets - liabilities, liquid };
}

export function snapshotNetWorth(history: NetWorthSnapshot[] | undefined): NetWorthTotals {
  const last = history?.[history.length - 1];
  if (!last) return { assets: 0n, liabilities: 0n, netWorth: 0n, liquid: 0n };
  return {
    assets: minor(last.assets),
    liabilities: minor(last.liabilities),
    netWorth: minor(last.netWorth),
    liquid: 0n,
  };
}

export interface CashFlow {
  income: Paise;
  expense: Paise;
  net: Paise;
}

/**
 * Income and expense for a period, read from split accounts exactly like the ledger does:
 * income accounts are credits (negative), expense accounts are debits (positive).
 */
export function cashFlow(
  transactions: Transaction[],
  from?: Date,
  to?: Date,
): CashFlow {
  let income = 0n;
  let expense = 0n;
  for (const transaction of transactions) {
    const date = new Date(transaction.date);
    if (from && date < from) continue;
    if (to && date > to) continue;
    for (const split of transaction.splits) {
      const type = split.account?.type;
      if (type === 'INCOME') income -= minor(split.amount);
      else if (type === 'EXPENSE') expense += minor(split.amount);
    }
  }
  return { income, expense, net: income - expense };
}

export function monthBounds(offset = 0, now = new Date()): { from: Date; to: Date } {
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1, 0, 0, 0, 0);
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999);
  return { from, to };
}

/** Cash flow per calendar month for the last `months` months, oldest first. */
export function monthlyCashFlow(
  transactions: Transaction[],
  months = 6,
  now = new Date(),
): { key: string; label: string; income: Paise; expense: Paise; net: Paise }[] {
  const buckets: { key: string; label: string; income: Paise; expense: Paise; net: Paise }[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const { from, to } = monthBounds(-offset, now);
    const flow = cashFlow(transactions, from, to);
    buckets.push({
      key: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`,
      label: from.toLocaleString('en-IN', { month: 'short' }),
      ...flow,
    });
  }
  return buckets;
}

/** Spend per expense/income account in a period, biggest first. */
export function categoryTotals(
  transactions: Transaction[],
  accounts: Account[],
  options: { from?: Date; to?: Date; type?: 'EXPENSE' | 'INCOME' } = {},
): { account: Account; total: Paise; share: number }[] {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const totals = new Map<number, Paise>();
  for (const transaction of transactions) {
    const date = new Date(transaction.date);
    if (options.from && date < options.from) continue;
    if (options.to && date > options.to) continue;
    for (const split of transaction.splits) {
      const account = byId.get(split.accountId);
      const type = split.account?.type ?? account?.type;
      if (!account || !type) continue;
      if (options.type && type !== options.type) continue;
      if (type !== 'EXPENSE' && type !== 'INCOME') continue;
      const value = type === 'INCOME' ? -minor(split.amount) : minor(split.amount);
      totals.set(account.id, (totals.get(account.id) ?? 0n) + value);
    }
  }
  const list = [...totals.entries()]
    .map(([id, total]) => {
      const account = byId.get(id)!;
      return { account, total };
    })
    .filter((row) => row.total > 0n)
    .sort((a, b) => Number(b.total - a.total));
  const sum = list.reduce((total, row) => total + row.total, 0n);
  return list.map((row) => ({ ...row, share: ratio(row.total, sum) }));
}

/** Assets split by subtype, for the allocation donut. */
export function allocationByType(accounts: Account[]): { label: string; value: Paise; share: number }[] {
  const assets = accounts.filter((account) => account.type === 'ASSET');
  const totals = new Map<string, Paise>();
  for (const account of assets) {
    const key = account.subType ?? 'other';
    const value = accountBalance(account);
    if (value <= 0n) continue;
    totals.set(key, (totals.get(key) ?? 0n) + value);
  }
  const sum = [...totals.values()].reduce((total, value) => total + value, 0n);
  const labels: Record<string, string> = {
    bank: 'Bank',
    cash: 'Cash',
    wallet: 'Wallet',
    stock: 'Stocks',
    'mutual-fund': 'Mutual funds',
    crypto: 'Crypto',
    bond: 'Bonds',
    etf: 'ETFs',
    'fixed-deposit': 'Fixed deposits',
    property: 'Property',
    gold: 'Gold',
  };
  return [...totals.entries()]
    .map(([key, value]) => ({ label: labels[key] ?? key.replace(/-/g, ' '), value, share: ratio(value, sum) }))
    .sort((a, b) => Number(b.value - a.value));
}

export type BudgetPace = 'ON_TRACK' | 'WATCH' | 'OVER';

/**
 * Budget pace: how far ahead of an even spend the user is. `WATCH` means they are burning faster
 * than the month, `OVER` means the limit is gone.
 */
export function budgetPaceStatus(
  spent: Paise,
  limit: Paise,
  options: { from: Date; to: Date; now?: Date } = { from: new Date(), to: new Date() },
): { pace: BudgetPace; ratioUsed: number; ratioTime: number; safeDaily: Paise; daysLeft: number } {
  const now = options.now ?? new Date();
  const totalDays = Math.max(1, Math.ceil((options.to.getTime() - options.from.getTime()) / 86_400_000));
  const elapsed = Math.min(
    totalDays,
    Math.max(1, Math.ceil((now.getTime() - options.from.getTime()) / 86_400_000)),
  );
  const daysLeft = Math.max(0, totalDays - elapsed);
  const ratioUsed = limit > 0n ? Number(spent) / Number(limit) : 0;
  const ratioTime = elapsed / totalDays;
  const remaining = limit > spent ? limit - spent : 0n;
  const safeDaily = daysLeft > 0 ? remaining / BigInt(daysLeft) : 0n;
  const pace: BudgetPace = ratioUsed >= 1 ? 'OVER' : ratioUsed > ratioTime + 0.15 ? 'WATCH' : 'ON_TRACK';
  return { pace, ratioUsed, ratioTime, safeDaily, daysLeft };
}

/** Month-over-month change of expenses (percent), for the delta chip on the dashboard. */
export function expenseTrend(transactions: Transaction[], now = new Date()): number | null {
  const current = cashFlow(transactions, monthBounds(0, now).from, monthBounds(0, now).to).expense;
  const previous = cashFlow(transactions, monthBounds(-1, now).from, monthBounds(-1, now).to).expense;
  return percentChange(previous, current);
}

/** Height of one trend bar in pixels of a `track` tall chart, clamped to a 4px minimum so an empty or flat month still draws. */
export function trendBarHeight(value: number, max: number, track: number, minimum = 4): number {
  const safeTrack = Number.isFinite(track) && track > 0 ? track : 0;
  const safeMax = Number.isFinite(max) && max > 0 ? Math.abs(max) : 1;
  const safeValue = Number.isFinite(value) ? Math.abs(value) : 0;
  return Math.min(safeTrack, Math.max(Math.min(minimum, safeTrack), (safeValue / safeMax) * safeTrack));
}
