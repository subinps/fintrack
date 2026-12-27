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

const LIQUID_SUBTYPES = new Set([
  'bank',
  'bank-account',
  'savings',
  'savings-account',
  'current',
  'current-account',
  'checking',
  'cash',
  'wallet',
]);
const INVEST_SUBTYPES = new Set([
  'stock',
  'mutual-fund',
  'crypto',
  'bond',
  'etf',
  'other-investment',
  'gold',
  'fd',
  'pf',
  'epf',
  'fixed-deposit',
  'recurring-deposit',
  'nps',
  'ppf',
  'real-estate',
  'equity',
  'property',
]);

function effectiveAssetBalance(account: Account): Paise {
  const sub = (account.subType ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  let balance = accountBalance(account);
  if (INVEST_SUBTYPES.has(sub) && account.units && account.lastMarketPrice) {
    const price = Number(account.lastMarketPrice);
    if (Number.isFinite(price) && price > 0) {
      balance = BigInt(Math.round(Number(account.units) * price * 100));
    }
  }
  return balance;
}

/** True only for liquid ASSET accounts (bank, savings, current, cash, wallet). Credit cards are never liquid cash. */
export function isLiquidAssetAccount(account: { type: Account['type'] | string; subType?: string | null }): boolean {
  if (account.type !== 'ASSET') return false;
  const sub = (account.subType ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  return LIQUID_SUBTYPES.has(sub);
}

/** One source of truth for the net-worth maths, mirroring the backend's `computeNetWorth`. */
export function netWorthTotals(accounts: Account[]): NetWorthTotals {
  let assets = 0n;
  let liabilities = 0n;
  let liquid = 0n;
  for (const account of accounts) {
    if ((account as Account & { isArchived?: boolean }).isArchived) continue;
    if (account.type === 'ASSET') {
      const balance = effectiveAssetBalance(account);
      assets += balance;
      if (isLiquidAssetAccount(account)) {
        liquid += balance;
      }
    } else if (account.type === 'LIABILITY') {
      const balance = accountBalance(account);
      liabilities += -balance;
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

/** True when a calendar date (`YYYY-MM-DD` or ISO) is strictly after local today. */
export function isFutureDate(raw: string | Date, now = new Date()): boolean {
  const day = raw instanceof Date
    ? `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(raw.getDate()).padStart(2, '0')}`
    : String(raw).slice(0, 10);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return day > today;
}

/**
 * Income and expense for a period, read from split accounts exactly like the ledger does:
 * income accounts are credits (negative), expense accounts are debits (positive).
 * Future-dated entries are excluded from current period totals until their date arrives.
 */
export function cashFlow(
  transactions: Transaction[],
  from?: Date,
  to?: Date,
  options?: { includeFuture?: boolean; now?: Date },
): CashFlow {
  let income = 0n;
  let expense = 0n;
  const now = options?.now ?? new Date();
  const includeFuture = options?.includeFuture ?? false;
  for (const transaction of transactions) {
    if (!includeFuture && isFutureDate(transaction.date, now)) continue;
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
export function allocationByType(accounts: Account[]): { key: string; label: string; value: Paise; share: number }[] {
  const assets = accounts.filter((account) => account.type === 'ASSET');
  const totals = new Map<string, Paise>();
  for (const account of assets) {
    const key = (account.subType ?? 'other').toLowerCase();
    const value = effectiveAssetBalance(account);
    if (value <= 0n) continue;
    totals.set(key, (totals.get(key) ?? 0n) + value);
  }
  const sum = [...totals.values()].reduce((total, value) => total + value, 0n);
  const labels: Record<string, string> = {
    bank: 'Bank',
    savings: 'Savings',
    current: 'Current',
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
    .map(([key, value]) => ({ key, label: labels[key] ?? key.replace(/-/g, ' '), value, share: ratio(value, sum) }))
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
  const pace: BudgetPace =
    ratioUsed > 1
      ? 'OVER'
      : ratioUsed >= 0.85 || (ratioTime > 0.1 && ratioUsed > ratioTime * 1.25 && ratioUsed >= 0.6)
        ? 'WATCH'
        : 'ON_TRACK';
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

/**
 * The two sides of the balance sheet for drill-ins, matching `netWorthTotals`:
 * only `ASSET` accounts holding value (either positive balance or live investment valuation),
 * and every `LIABILITY`. Income, expense, and equity accounts are excluded regardless of sign.
 */
export function balanceSheetAccounts(accounts: Account[]): { assets: Account[]; liabilities: Account[] } {
  const assets: Account[] = [];
  const liabilities: Account[] = [];
  for (const account of accounts) {
    if (account.type === 'ASSET') {
      const balance = effectiveAssetBalance(account);
      if (balance !== 0n) assets.push(account);
    } else if (account.type === 'LIABILITY') {
      liabilities.push(account);
    }
  }
  return { assets, liabilities };
}

export type FlowKind = 'income' | 'expense';

export interface FlowEntry {
  id: string;
  txId: number;
  date: string;
  day: string;
  month: string;
  description: string;
  category: string;
  categoryId: number;
  counterpart: string;
  amount: number;
}

export interface FlowCategory {
  name: string;
  amount: number;
  count: number;
  share: number;
  lastDate: string;
}

export interface FlowStats {
  total: number;
  count: number;
  averagePerMonth: number;
  averageTicket: number;
  largest: FlowEntry | null;
  topThreeShare: number;
  monthOverMonthPct: number;
  categories: FlowCategory[];
}

function dayKeyLocal(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return String(raw).slice(0, 10);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function flowEntries(transactions: Transaction[], kind: FlowKind): FlowEntry[] {
  const target = kind === 'income' ? 'INCOME' : 'EXPENSE';
  const entries: FlowEntry[] = [];
  for (const tx of transactions) {
    const counterpart =
      tx.splits?.find((split) => split.account?.type === 'ASSET' || split.account?.type === 'LIABILITY')?.account?.name ??
      '-';
    for (const split of tx.splits ?? []) {
      if (split.account?.type !== target) continue;
      const raw = Number(minor(split.amount));
      const amount = kind === 'income' ? -raw : raw;
      if (!amount) continue;
      const day = dayKeyLocal(tx.date);
      entries.push({
        id: `${tx.id}:${split.id}`,
        txId: tx.id,
        date: tx.date,
        day,
        month: day.slice(0, 7),
        description: tx.description,
        category: split.account?.name ?? (kind === 'income' ? 'Other income' : 'Uncategorised'),
        categoryId: split.accountId,
        counterpart,
        amount,
      });
    }
  }
  return entries.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

export function flowWindow(entries: FlowEntry[], months: number, now = new Date()): FlowEntry[] {
  if (months <= 0) return entries;
  const oldest = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  return entries.filter((entry) => {
    const [y, m, d] = entry.day.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1) >= oldest;
  });
}

export function flowCategories(entries: FlowEntry[]): FlowCategory[] {
  const map = new Map<string, { amount: number; count: number; lastDate: string }>();
  for (const entry of entries) {
    const bucket = map.get(entry.category) ?? { amount: 0, count: 0, lastDate: entry.day };
    bucket.amount += entry.amount;
    bucket.count += 1;
    if (entry.day > bucket.lastDate) bucket.lastDate = entry.day;
    map.set(entry.category, bucket);
  }
  const rows = Array.from(map.entries())
    .map(([name, bucket]) => ({ name, ...bucket }))
    .sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.amount), 0);
  return rows.map((row) => ({
    ...row,
    share: total > 0 ? (Math.max(0, row.amount) / total) * 100 : 0,
  }));
}

export function flowMonthSeries(entries: FlowEntry[], months: number, now = new Date()) {
  const series: { key: string; label: string; amount: number }[] = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    series.push({
      key,
      label: date.toLocaleDateString('en-IN', { month: 'short' }),
      amount: 0,
    });
  }
  const byKey = new Map(series.map((point) => [point.key, point]));
  for (const entry of entries) {
    const point = byKey.get(entry.month);
    if (point) point.amount += entry.amount;
  }
  return series;
}

export function flowStats(entries: FlowEntry[], months: number, now = new Date()): FlowStats {
  const windowed = flowWindow(entries, months, now);
  const positive = windowed.filter((entry) => entry.amount > 0);
  const total = positive.reduce((sum, entry) => sum + entry.amount, 0);
  const categories = flowCategories(windowed);
  const monthsWithData = new Set(positive.map((entry) => entry.month)).size;
  const monthly = flowMonthSeries(entries, Math.max(2, months || 2), now);
  const current = monthly[monthly.length - 1]?.amount ?? 0;
  const previous = monthly[monthly.length - 2]?.amount ?? 0;
  const monthOverMonthPct = !previous ? (current === 0 ? 0 : 100) : ((current - previous) / Math.abs(previous)) * 100;

  return {
    total,
    count: positive.length,
    averagePerMonth: monthsWithData ? total / monthsWithData : 0,
    averageTicket: positive.length ? total / positive.length : 0,
    largest: positive.reduce<FlowEntry | null>((best, entry) => (!best || entry.amount > best.amount ? entry : best), null),
    topThreeShare: categories.slice(0, 3).reduce((sum, category) => sum + category.share, 0),
    monthOverMonthPct,
    categories,
  };
}
