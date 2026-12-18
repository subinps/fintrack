import type { QueryClient } from '@tanstack/react-query';

/**
 * Query-key factory (H16). Every query and every invalidation must build
 * its key here so a typo like ['networth'] can never silently match
 * nothing again. Prefix invalidation is segment-exact and case-sensitive.
 */
export const qk = {
  accounts: () => ['accounts'] as const,
  categories: () => ['categories'] as const,
  transactions: () => ['transactions'] as const,
  trash: () => ['trash'] as const,
  analytics: () => ['analytics'] as const,
  budgets: () => ['budgets'] as const,
  budgetPlans: () => ['budget-plans'] as const,
  goals: () => ['goals'] as const,
  splits: () => ['splits'] as const,
  debts: () => ['debts'] as const,
  loans: () => ['loans'] as const,
  cards: () => ['cards'] as const,
  notifications: () => ['notifications'] as const,
  recurring: () => ['recurring'] as const,
  automations: () => ['automations'] as const,
  ledger: (accountId?: unknown) =>
    accountId === undefined ? (['ledger'] as const) : (['ledger', accountId] as const),
  balanceHistory: (accountId?: unknown) =>
    accountId === undefined ? (['balanceHistory'] as const) : (['balanceHistory', accountId] as const),
  netWorthHistory: () => ['netWorthHistory'] as const,
  netWorthTimeline: (months?: number) =>
    months === undefined ? (['netWorthTimeline'] as const) : (['netWorthTimeline', months] as const),
  netWorthBreakdown: (date?: string) =>
    date === undefined ? (['netWorthBreakdown'] as const) : (['netWorthBreakdown', date] as const),
  reconLines: () => ['recon-lines'] as const,
  reconSummary: () => ['recon-summary'] as const,
  investments: () => ['investments'] as const,
  portfolioAnalytics: () => ['portfolio-analytics'] as const,
  insights: () => ['insights'] as const,
  digest: () => ['digest'] as const,
  reports: () => ['report-pnl'] as const,
  taxSummary: () => ['tax-summary'] as const,
  mcpAudit: () => ['mcp', 'audit'] as const,
  mcpDrafts: () => ['mcp', 'drafts'] as const,
} as const;

/** Roots whose data derives from ledger postings (H17). */
export const LEDGER_QUERY_ROOTS = [
  'transactions',
  'accounts',
  'categories',
  'analytics',
  'budgets',
  'budget-plans',
  'goals',
  'splits',
  'debts',
  'loans',
  'cards',
  'netWorthHistory',
  'netWorthTimeline',
  'netWorthBreakdown',
  'ledger',
  'balanceHistory',
  'trash',
  'notifications',
  'recurring',
  'recon-lines',
  'recon-summary',
  'investments',
  'portfolio-analytics',
  'insights',
  'digest',
  'report-pnl',
  'report-balance',
  'report-cashflow',
  'report-trial',
  'tax-summary',
  'tax-capital-gains',
  'attachments',
  'global-search',
] as const;

/**
 * Invalidate every cache a ledger write can stale (H17). Call from every
 * ledger-writing mutation: transactions, splits postings, recurring runs,
 * imports, draft approvals, automation runs, account changes.
 */
export function invalidateLedgerCaches(queryClient: QueryClient): void {
  for (const root of LEDGER_QUERY_ROOTS) {
    void queryClient.invalidateQueries({ queryKey: [root] });
  }
}

/** Predicate form for net-worth families, used by tests and narrow refreshes. */
export const isNetWorthKey = (queryKey: readonly unknown[]): boolean =>
  typeof queryKey[0] === 'string' && /^netWorth/.test(queryKey[0]);
