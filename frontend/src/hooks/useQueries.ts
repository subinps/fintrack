import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import api from '../lib/api';
import { CARD_KEYS, INVESTMENT_KEYS, RECEIVABLE_KEYS, isOneOf } from '../lib/categories';
import { compressReceiptFile } from '../lib/image-compress';
import { invalidateLedgerCaches, qk } from '../lib/query-keys';

// New Types
export interface Account {
  id: number;
  name: string;
  type: string; // ASSET, LIABILITY, INCOME, EXPENSE, EQUITY
  subType?: string;
  balance: string;
  deletedAt?: string | null;
  hardDeletedAt?: string | null;
  // Extended fields
  interestRate?: number;
  dueDate?: string;
  symbol?: string | null;
  units?: number;
  averageBuyPrice?: number;
  lastMarketPrice?: string | number; // Decimal in DB, string/number in JSON
  lastMarketUpdate?: string;
  // Loans and cards (Phase 9)
  loanPrincipalPaise?: string | number | null;
  tenureMonths?: number | null;
  emiPaise?: string | number | null;
  creditLimitPaise?: string | number | null;
  statementDay?: number | null;
  dueDay?: number | null;
}

export interface TransactionSplit {
  id: number;
  amount: string;
  accountId: number;
  account?: Account;
  units?: number;
}

export interface Transaction {
  id: number;
  date: string;
  description: string;
  splits: TransactionSplit[];
  tags?: string[];
  status?: string;
  /** Where the posting came from: MANUAL, RECURRING, AUTOMATION, MCP, IMPORT, … */
  source?: string;
  sourceId?: string | null;
  attachmentCount?: number;
}

// Account Queries
export function useGetAccounts(options?: { enabled?: boolean }) {
  return useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: async () => {
      const res = await api.get('/accounts');
      return res.data;
    },
    enabled: options?.enabled,
  });
}

export function useGetArchivedAccounts(enabled = true) {
  return useQuery<Account[]>({
    queryKey: ['accounts', 'archived'],
    enabled,
    queryFn: async () => {
      const res = await api.get('/accounts', { params: { includeArchived: 'true' } });
      const list = Array.isArray(res.data) ? (res.data as Account[]) : [];
      return list.filter((a) => Boolean(a.deletedAt) && !a.hardDeletedAt);
    },
  });
}

export function useRestoreAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => (await api.post(`/accounts/${id}/restore`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['accounts', 'archived'] });
      queryClient.invalidateQueries({ queryKey: ['netWorth'] });
    },
  });
}

export interface AccountInputPayload extends Partial<Omit<Account, 'interestRate' | 'symbol' | 'units' | 'lastMarketPrice' | 'tenureMonths' | 'statementDay' | 'dueDay'>> {
  openingBalance?: string;
  interestRate?: number | null;
  symbol?: string | null;
  units?: number | null;
  lastMarketPrice?: number | null;
  loanPrincipal?: string | number | null;
  loanPrincipalRupees?: string | number | null;
  emiRupees?: string | number | null;
  creditLimitRupees?: string | number | null;
  tenureMonths?: number | null;
  emi?: string | number | null;
  creditLimit?: string | number | null;
  statementDay?: number | null;
  dueDay?: number | null;
}

export function useAddAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: AccountInputPayload) => {
      const res = await api.post('/accounts', data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.invalidateQueries({ queryKey: ['cards'] });
    },
  });
}

export function useEditAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: AccountInputPayload & { id: number }) => {
      const res = await api.put(`/accounts/${data.id}`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['loans'] });
      queryClient.invalidateQueries({ queryKey: ['cards'] });
    },
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (accountId: number) => {
      const res = await api.delete(`/accounts/${accountId}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useArchiveAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (accountId: number) => {
      const res = await api.post(`/accounts/${accountId}/archive`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export interface HardDeleteAccountPayload {
  accountId: number;
  confirmName: string;
  password?: string;
  otp?: string;
  challengeToken?: string;
}

export function useSendHardDeleteOtp() {
  return useMutation({
    mutationFn: async (accountId: number) => {
      const res = await api.post(`/accounts/${accountId}/hard-delete/send-otp`);
      return res.data as { challengeToken: string; maskedEmail: string; expiresInSeconds: number };
    },
  });
}

export function useHardDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ accountId, ...body }: HardDeleteAccountPayload) => {
      const res = await api.delete(`/accounts/${accountId}`, { data: { mode: 'hard', ...body } });
      return res.data as { message: string; voidedTransactions?: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
}

// Helper hooks to maintain compatibility or ease of use
export function useGetBankAccounts() {
  const { data: accounts, ...rest } = useGetAccounts();
  const bankAccounts = accounts?.filter((a) => {
    if (a.type === 'ASSET') return !isOneOf(a.subType, INVESTMENT_KEYS);
    return a.type === 'LIABILITY' && isOneOf(a.subType, CARD_KEYS);
  }) || [];
  return { data: bankAccounts, ...rest };
}

export function useGetDebts() {
  const { data: accounts, ...rest } = useGetAccounts();
  const debts = accounts?.filter(a => a.type === 'LIABILITY') || [];
  return { data: debts, ...rest };
}

export function useGetReceivables() {
  const { data: accounts, ...rest } = useGetAccounts();
  // Receivables are Assets (money owed to us). 
  // We need a way to distinguish them. Maybe subType 'receivable'?
  const receivables = accounts?.filter(a => a.type === 'ASSET' && isOneOf(a.subType, RECEIVABLE_KEYS)) || [];
  return { data: receivables, ...rest };
}

export function useGetInvestments() {
  const { data: accounts, ...rest } = useGetAccounts();
  const investments = accounts?.filter(a =>
    a.type === 'ASSET' && isOneOf(a.subType, INVESTMENT_KEYS)
  ) || [];
  return { data: investments, ...rest };
}

export interface BalanceHistoryPoint {
  date: string;
  balance: number;
}

export function useGetAccountBalanceHistory(accountId: number, period: 'day' | 'month' = 'day') {
  return useQuery<BalanceHistoryPoint[]>({
    queryKey: ['balanceHistory', accountId, period],
    queryFn: async () => {
      const res = await api.get(`/analytics/balance-history/${accountId}?period=${period}`);
      return res.data;
    },
    enabled: !!accountId,
  });
}

// Transaction Queries
export interface TransactionPage {
  data: Transaction[];
  pagination: { total: number; page: number; limit: number; totalPages: number; nextCursor?: string | null; truncated?: boolean };
}

export interface TransactionFilterParams {
  limit?: number;
  page?: number;
  cursor?: string;
  status?: 'COMPLETED' | 'DRAFT' | 'VOIDED' | 'ALL';
  accountId?: string | number;
  startDate?: string;
  endDate?: string;
  q?: string;
  minAmount?: string;
  maxAmount?: string;
  type?: string;
  tag?: string;
  source?: string;
}

const cleanTransactionParams = (params?: TransactionFilterParams) => {
  const query: Record<string, string | number> = {};
  if (!params) return query;
  if (params.limit !== undefined) query.limit = Math.min(Math.max(params.limit, 1), 200);
  if (params.page !== undefined) query.page = params.page;
  if (params.cursor) query.cursor = params.cursor;
  if (params.status) query.status = params.status;
  if (params.accountId !== undefined && params.accountId !== 'all' && params.accountId !== '') query.accountId = params.accountId;
  if (params.startDate) query.startDate = params.startDate;
  if (params.endDate) query.endDate = params.endDate;
  if (params.q && params.q.trim()) query.q = params.q.trim();
  if (params.minAmount && params.minAmount.trim()) query.minAmount = params.minAmount.trim();
  if (params.maxAmount && params.maxAmount.trim()) query.maxAmount = params.maxAmount.trim();
  if (params.type && params.type !== 'all') query.type = params.type;
  if (params.tag && params.tag !== 'all') query.tag = params.tag;
  if (params.source && params.source !== 'all') query.source = params.source;
  return query;
};

/** Loops bounded cursor pages (limit <= 200) for explicit user exports and full lists like Trash. */
export async function fetchAllTransactionPages(
  params?: Omit<TransactionFilterParams, 'limit' | 'page' | 'cursor'>,
): Promise<{ data: Transaction[]; pagination: { total: number } }> {
  const all: Transaction[] = [];
  let cursor: string | undefined;
  let total = 0;
  for (let page = 0; page < 100; page += 1) {
    const res = await api.get('/transactions', {
      params: cleanTransactionParams({ ...params, limit: 200, cursor }),
    });
    const payload = res.data;
    const rows: Transaction[] = Array.isArray(payload) ? payload : payload?.data ?? [];
    if (page === 0) total = payload?.pagination?.total ?? rows.length;
    all.push(...rows);
    const next = payload?.pagination?.nextCursor;
    if (!next || rows.length === 0) break;
    cursor = next;
  }
  return { data: all, pagination: { total: Math.max(total, all.length) } };
}

/** One bounded page of transactions (max 200 rows per request). */
export function useGetTransactionPage(params?: TransactionFilterParams, options?: { enabled?: boolean }) {
  return useQuery<TransactionPage>({
    queryKey: ['transactions', params],
    queryFn: async () => {
      const limit = Math.min(Math.max(params?.limit ?? 50, 1), 200);
      const page = params?.page ?? 1;
      const res = await api.get('/transactions', {
        params: cleanTransactionParams({ ...params, limit, page }),
      });
      return res.data.data
        ? res.data
        : { data: res.data, pagination: { total: res.data.length ?? 0, page, limit, totalPages: 1 } };
    },
    enabled: options?.enabled,
  });
}

export function useGetTransactions(params?: TransactionFilterParams, options?: { enabled?: boolean }) {
  const query = useGetTransactionPage(params, options);
  return { ...query, data: query.data?.data as Transaction[] | undefined };
}

export function useTransactionTags() {
  return useQuery<{ name: string; count: number }[]>({
    queryKey: ['transactions', 'tags'],
    queryFn: async () => {
      const res = await api.get('/transactions/tags');
      return res.data.data || [];
    },
    staleTime: 60_000,
  });
}

export interface TransactionSourceCount {
  source: string;
  label: string;
  count: number;
}

/** Posting counts per source, for the ledger's "entered by" filter. */
export function useTransactionSources(options?: { enabled?: boolean }) {
  return useQuery<TransactionSourceCount[]>({
    queryKey: ['transactions', 'sources'],
    queryFn: async () => {
      const res = await api.get('/transactions/sources');
      return (res.data.data || []) as TransactionSourceCount[];
    },
    staleTime: 60_000,
    enabled: options?.enabled,
  });
}

export interface TransactionDrafts {
  data: Transaction[];
  total: number;
  bySource: TransactionSourceCount[];
}

/** Every draft waiting for a human, from any module, with per-source counts. */
export function useTransactionDrafts(options?: { enabled?: boolean }) {
  return useQuery<TransactionDrafts>({
    queryKey: ['transactions', 'drafts'],
    queryFn: async () => {
      const res = await api.get('/transactions/drafts');
      return { data: res.data.data || [], total: res.data.total ?? 0, bySource: res.data.bySource || [] };
    },
    enabled: options?.enabled,
  });
}

/** Days that already have postings ("2026-11-15"), for the date picker's dot markers. */
export function useTransactionDates(from: string, to: string, enabled = true) {
  return useQuery<{ date: string; count: number }[]>({
    queryKey: ['transactions', 'dates', from, to],
    queryFn: async () => {
      const res = await api.get(`/transactions/dates?from=${from}&to=${to}`);
      return res.data.data || [];
    },
    staleTime: 60_000,
    enabled,
  });
}

export interface TransactionDetail extends Transaction {
  history?: { id: number; action: string; actor: string | null; createdAt: string }[];
}

export interface TransactionHistoryEntry {
  id: number;
  transactionId?: number;
  action: string;
  actor?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  createdAt: string;
  user?: { name?: string | null; email?: string | null } | null;
}

export function useGetTransactionHistory(id: number | null, options?: { enabled?: boolean }) {
  return useQuery<TransactionHistoryEntry[]>({
    queryKey: ['transactions', 'history', id],
    queryFn: async () => {
      const res = await api.get(`/transactions/${id}/history`);
      const payload = res.data?.data ?? res.data;
      return Array.isArray(payload) ? (payload as TransactionHistoryEntry[]) : [];
    },
    enabled: id != null && (options?.enabled ?? true),
  });
}

export function useGetTransaction(id: number | null) {
  return useQuery<TransactionDetail>({
    queryKey: ['transactions', 'detail', id],
    queryFn: async () => {
      const res = await api.get(`/transactions/${id}`);
      return (res.data.data ?? res.data) as TransactionDetail;
    },
    enabled: id != null,
  });
}

export function useGetTransactionsInfinite(
  limit = 50,
  filtersOrOptions?: Omit<TransactionFilterParams, 'limit' | 'page' | 'cursor'> | { enabled?: boolean },
  options?: { enabled?: boolean },
) {
  const hasFiltersArg = filtersOrOptions && !('enabled' in filtersOrOptions && Object.keys(filtersOrOptions).length === 1);
  const filters = (hasFiltersArg ? filtersOrOptions : undefined) as Omit<TransactionFilterParams, 'limit' | 'page' | 'cursor'> | undefined;
  const resolvedOptions = hasFiltersArg ? options : (filtersOrOptions as { enabled?: boolean } | undefined);
  const boundedLimit = Math.min(Math.max(limit, 1), 200);
  return useInfiniteQuery({
    queryKey: ['transactions', 'infinite', boundedLimit, filters ?? null],
    queryFn: async ({ pageParam }) => {
      const res = await api.get('/transactions', {
        params: cleanTransactionParams({
          ...filters,
          limit: boundedLimit,
          cursor: pageParam,
        }),
      });
      return res.data;
    },
    getNextPageParam: (lastPage: any) => lastPage.pagination?.nextCursor ?? undefined,
    initialPageParam: undefined as string | undefined,
    enabled: resolvedOptions?.enabled,
  });
}

export function useAddTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { description: string; date: Date | string; splits: { accountId: number; amount: number; units?: number }[]; tags?: string[]; idempotencyKey?: string; confirmLargeAmount?: boolean; confirmOverdraft?: boolean }) => {
      const payload = {
        description: data.description,
        date: typeof data.date === 'string' ? data.date : data.date.toISOString(),
        splits: data.splits.map(s => ({
          accountId: s.accountId,
          amount: s.amount.toString(), // Backend expects BigInt string
          units: s.units,
        })),
        tags: data.tags ?? [],
        ...(data.confirmLargeAmount ? { confirmLargeAmount: true } : {}),
        ...(data.confirmOverdraft ? { confirmOverdraft: true } : {}),
      };
      const res = await api.post('/transactions', payload, {
        headers: data.idempotencyKey ? { 'Idempotency-Key': data.idempotencyKey } : undefined,
      });
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export function useEditTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { id: number; description: string; date: Date | string; splits: { accountId: number; amount: number; units?: number }[]; tags?: string[]; confirmLargeAmount?: boolean; confirmOverdraft?: boolean }) => {
      const payload = {
        description: data.description,
        date: typeof data.date === 'string' ? data.date : data.date.toISOString(),
        splits: data.splits.map(s => ({
          accountId: s.accountId,
          amount: s.amount.toString(),
          units: s.units,
        })),
        tags: data.tags ?? [],
        ...(data.confirmLargeAmount ? { confirmLargeAmount: true } : {}),
        ...(data.confirmOverdraft ? { confirmOverdraft: true } : {}),
      };
      const res = await api.put(`/transactions/${data.id}`, payload);
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.delete(`/transactions/${id}`);
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export function useRestoreTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.post(`/transactions/${id}/restore`);
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export function useApproveTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.put(`/transactions/${id}/approve`);
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export function useGetTrash() {
  return useQuery<{ data: Transaction[]; pagination: { total: number } }>({
    queryKey: ['trash'],
    queryFn: () => fetchAllTransactionPages({ status: 'VOIDED' }),
  });
}

export interface AppNotification {
  id: number;
  type: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export function useGetNotifications() {
  return useQuery<{ items: AppNotification[]; unread: number }>({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await api.get('/notifications', { params: { limit: 20 } });
      return res.data;
    },
    refetchInterval: 180_000,
  });
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.post('/notifications/read');
      return res.data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: qk.notifications() });
      const previous = queryClient.getQueryData<{ items: AppNotification[]; unread: number }>(qk.notifications());
      if (previous) {
        queryClient.setQueryData(qk.notifications(), {
          unread: 0,
          items: previous.items.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })),
        });
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(qk.notifications(), context.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: qk.notifications() });
    },
  });
}

export function useClearNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id?: number) => {
      const res = id ? await api.delete(`/notifications/${id}`) : await api.delete('/notifications');
      return res.data as { deleted: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useImportTransactions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { accountId: string; file: File }) => {
      const formData = new FormData();
      formData.append('accountId', data.accountId);
      formData.append('file', data.file);

      const res = await api.post('/transactions/import', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return res.data;
    },
    onSuccess: () => invalidateLedgerCaches(queryClient),
  });
}

export interface SensitiveActionAuthPayload {
  password?: string;
  otp?: string;
  challengeToken?: string;
}

export function useResetData() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload?: SensitiveActionAuthPayload) => {
      const res = await api.post('/auth/reset-data', payload ?? {});
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
}

// Investment Queries (Placeholder/Legacy support if needed, or remove if Investments are just Accounts)
// If Investments are separate in schema (I removed them), then this will fail. 
// Assuming Investments are now ASSET accounts.

// Export data
export function useExportData() {
  return useMutation({
    mutationFn: async () => {
      return {};
    },
  });
}

// Legacy hooks placeholders (to prevent errors in other files until updated)
export function useAddInvestment() { return useAddAccount(); }
export function useEditInvestment() { return useEditAccount(); }
export function useDeleteInvestment() { return useDeleteAccount(); }

export function useAddDebt() { return useAddAccount(); }
export function useEditDebt() { return useEditAccount(); }
export function useDeleteDebt() { return useDeleteAccount(); }

export interface Category {
  id: number;
  name: string;
  type: string;
  /** Canonical key a feature matches on (`mutual-fund`); `name` is only its label. */
  key?: string | null;
  /** Set for categories a feature owns: renaming or deleting them would break it. */
  isSystem?: boolean;
}

export function useGetCategories() {
  return useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: async () => {
      const res = await api.get('/categories');
      return res.data;
    },
  });
}

export function useAddCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { name: string; type: string }) => {
      const res = await api.post('/categories', data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
  });
}

export function useEditCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: number; name?: string; type?: string }) => {
      const res = await api.patch(`/categories/${id}`, data);
      return res.data;
    },
    onSuccess: () => {
      invalidateLedgerCaches(queryClient);
    },
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.delete(`/categories/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
  });
}

export function useGetPaymentModes() {
  // Payment modes are now Asset accounts
  return useGetBankAccounts();
}

export interface NetWorthSnapshot {
  date: string;
  netWorth: number;
  assets: number;
  liabilities: number;
}

export function useGetNetWorthHistory() {
  return useQuery<NetWorthSnapshot[]>({
    queryKey: qk.netWorthHistory(),
    queryFn: async () => {
      const res = await api.get('/analytics/net-worth-history');
      return res.data;
    },
  });
}

export interface OverviewAnalyticsResponse {
  cashflow: { key: string; label: string; fullLabel: string; income: number; expense: number; net: number }[];
  incomeCategories: { name: string; value: number }[];
  categorySlices: { slices: { name: string; total: number; previous: number; change: number; share: number; colorIndex: number }[]; total: number };
  recurring: { id: string; merchant: string; category: string; amount: number; previousAmount: number; occurrences: number; lastDate: string; nextDate: string; cadence: 'monthly' }[];
  activity: Transaction[];
  liabilityCycles: Record<string, { due: string; days: number; paidPaise: number; expectedPaise: number; lastPaidOn: string | null; lastPaidPaise: number } | null>;
}

export function useGetOverviewAnalytics(months = 12) {
  return useQuery<OverviewAnalyticsResponse>({
    queryKey: ['analytics', 'overview', months],
    queryFn: async () => (await api.get('/analytics/overview', { params: { months } })).data,
    staleTime: 60_000,
  });
}

export interface AnalyticsFlowCategory {
  accountId: number;
  name: string;
  amount: number;
  count: number;
  share: number;
  lastDate: string;
  colorIndex: number;
}

export interface AnalyticsFlowStats {
  total: number;
  count: number;
  averagePerMonth: number;
  averageTicket: number;
  largest: {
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
    tags: string[];
  } | null;
  topThreeShare: number;
  monthOverMonthPct: number;
  categories: AnalyticsFlowCategory[];
}

export interface IncomeExpenseAnalyticsResponse {
  cashflow: { key: string; label: string; fullLabel: string; income: number; expense: number; net: number }[];
  income: AnalyticsFlowStats;
  expense: AnalyticsFlowStats;
  movers: { name: string; current: number; previous: number; delta: number; pct: number }[];
}

export function useGetIncomeExpenseAnalytics(months = 6) {
  return useQuery<IncomeExpenseAnalyticsResponse>({
    queryKey: ['analytics', 'income-expense', months],
    queryFn: async () => (await api.get('/analytics/income-expense', { params: { months } })).data,
    staleTime: 60_000,
  });
}

export function useGetBankCashflow(months = 6) {
  return useQuery<{ key: string; label: string; inflow: number; outflow: number }[]>({
    queryKey: ['analytics', 'bank-cashflow', months],
    queryFn: async () => (await api.get('/analytics/bank-cashflow', { params: { months } })).data,
    staleTime: 60_000,
  });
}

export function useGetLiabilityCycles() {
  return useQuery<Record<string, { due: string; days: number; paidPaise: number; expectedPaise: number; lastPaidOn: string | null; lastPaidPaise: number } | null>>({
    queryKey: ['analytics', 'liability-cycles'],
    queryFn: async () => (await api.get('/analytics/liability-cycles')).data,
    staleTime: 60_000,
  });
}
export interface NetWorthTimelinePoint {
  month: string;
  label: string;
  assets: number;
  liabilities: number;
  netWorth: number;
}

export interface NetWorthTimeline {
  points: NetWorthTimelinePoint[];
  liveValuation: boolean;
  firstMonth: string | null;
}

export function useGetNetWorthTimeline(months: number) {
  return useQuery<NetWorthTimeline>({
    queryKey: qk.netWorthTimeline(months),
    queryFn: async () => {
      const res = await api.get('/networth/timeline', { params: { months } });
      return res.data;
    },
    staleTime: 60_000,
  });
}

export interface NetWorthBreakdownRow {
  id: number;
  name: string;
  type: string;
  subType: string | null;
  /** paise, signed as the ledger holds it */
  balance: number;
}

export interface NetWorthBreakdown {
  assets: number;
  liabilities: number;
  netWorth: number;
  accounts: NetWorthBreakdownRow[];
}

export function useGetNetWorthBreakdown(date: string) {
  return useQuery<NetWorthBreakdown>({
    queryKey: qk.netWorthBreakdown(date),
    queryFn: async () => {
      const res = await api.get('/networth/breakdown', { params: date ? { date } : undefined });
      return res.data;
    },
    staleTime: 30_000,
  });
}
export interface LedgerRow {
  id: string; // Changed to string because we use composite IDs now
  transactionId: number;
  date: string;
  description: string;
  accountInvolved: string;
  accountInvolvedId?: number | null;
  debit: string;
  credit: string;
  balance: string;
  isOpening?: boolean;
}

export function useGetLedger(accountId: number | null, startDate?: Date, endDate?: Date) {
  return useQuery<LedgerRow[]>({
    queryKey: ['ledger', accountId, startDate, endDate],
    queryFn: async () => {
      if (!accountId) return [];
      const params = new URLSearchParams();
      if (startDate) params.append('startDate', startDate.toISOString());
      if (endDate) params.append('endDate', endDate.toISOString());

      const res = await api.get(`/accounts/${accountId}/ledger?${params.toString()}`);
      return res.data;
    },
    enabled: !!accountId,
  });
}

export interface TransactionAttachment {
  id: string;
  transactionId: number | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export interface AttachmentUsage {
  usedBytes: number;
  maxBytes: number | null;
  externalUsedBytes?: number | null;
  externalMaxBytes?: number | null;
  maxFileBytes: number;
  count: number;
  provider: 'r2' | 'disk' | 'google_drive' | 'telegram';
  activeProvider?: 'platform' | 'google_drive' | 'telegram';
}

export function useTransactionAttachments(transactionId: number | null) {
  return useQuery<TransactionAttachment[]>({
    queryKey: ['attachments', 'transaction', transactionId],
    queryFn: async () => {
      const res = await api.get('/attachments', { params: { transactionId } });
      return (res.data || []) as TransactionAttachment[];
    },
    enabled: transactionId != null,
  });
}

export function useAllAttachments(enabled = true) {
  return useQuery<TransactionAttachment[]>({
    queryKey: ['attachments', 'all'],
    queryFn: async () => {
      const res = await api.get('/attachments', { params: { limit: 500 } });
      return (res.data || []) as TransactionAttachment[];
    },
    enabled,
  });
}

export function useAttachmentsInfinite(pageSize = 24, options?: { unlinked?: boolean; enabled?: boolean }) {
  const limit = Math.min(Math.max(pageSize, 1), 100);
  const unlinked = options?.unlinked ?? false;
  return useInfiniteQuery<TransactionAttachment[]>({
    queryKey: ['attachments', 'paged', limit, unlinked],
    queryFn: async ({ pageParam }) => {
      const page = typeof pageParam === 'number' ? pageParam : 1;
      const res = await api.get('/attachments', {
        params: { page, limit, ...(unlinked ? { unlinked: '1' } : {}) },
      });
      return (res.data || []) as TransactionAttachment[];
    },
    getNextPageParam: (lastPage, allPages) => (lastPage.length >= limit ? allPages.length + 1 : undefined),
    initialPageParam: 1,
    enabled: options?.enabled ?? true,
  });
}

export function useUnlinkedAttachments(enabled = true) {
  return useQuery<TransactionAttachment[]>({
    queryKey: ['attachments', 'unlinked'],
    queryFn: async () => {
      const res = await api.get('/attachments', { params: { unlinked: '1', limit: 500 } });
      return (res.data || []) as TransactionAttachment[];
    },
    enabled,
  });
}

export function useUpdateAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; filename?: string; transactionId?: number | null }) => {
      const res = await api.patch(`/attachments/${input.id}`, {
        ...(input.filename !== undefined ? { filename: input.filename } : {}),
        ...(input.transactionId !== undefined ? { transactionId: input.transactionId } : {}),
      });
      return res.data as TransactionAttachment;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      if (updated.transactionId != null) {
        queryClient.invalidateQueries({ queryKey: ['transactions', 'detail', updated.transactionId] });
      }
    },
  });
}

export function useAttachmentUsage(enabled = true) {
  return useQuery<AttachmentUsage>({
    queryKey: ['attachments', 'usage'],
    queryFn: async () => {
      const res = await api.get('/attachments/usage');
      return res.data as AttachmentUsage;
    },
    enabled,
  });
}

export function useUploadAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { file: File; transactionId?: number | null }) => {
      const { file: prepared, originalBytes, finalBytes, compressed } = await compressReceiptFile(input.file);
      const formData = new FormData();
      formData.append('file', prepared);
      if (input.transactionId != null) {
        formData.append('transactionId', String(input.transactionId));
      }
      const res = await api.post('/attachments', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return {
        attachment: res.data as TransactionAttachment,
        compressed,
        originalBytes,
        finalBytes,
      };
    },
    onSuccess: (_result, variables) => {
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
      if (variables.transactionId != null) {
        queryClient.invalidateQueries({ queryKey: ['transactions', 'detail', variables.transactionId] });
      }
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
}

export function useDeleteAttachment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/attachments/${id}`);
      return res.data as { deleted: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
}
