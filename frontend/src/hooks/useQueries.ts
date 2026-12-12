import { useMutation, useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import api from '../lib/api';
import { CARD_KEYS, INVESTMENT_KEYS, RECEIVABLE_KEYS, isOneOf } from '../lib/categories';
import { compressReceiptFile } from '../lib/image-compress';

// New Types
export interface Account {
  id: number;
  name: string;
  type: string; // ASSET, LIABILITY, INCOME, EXPENSE, EQUITY
  subType?: string;
  balance: string;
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

export interface AccountInputPayload extends Partial<Omit<Account, 'interestRate' | 'symbol' | 'units' | 'lastMarketPrice' | 'tenureMonths' | 'statementDay' | 'dueDay'>> {
  openingBalance?: string;
  interestRate?: number | null;
  symbol?: string | null;
  units?: number | null;
  lastMarketPrice?: number | null;
  loanPrincipal?: string | number | null;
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
  pagination: { total: number; page: number; limit: number; totalPages: number; truncated?: boolean };
}

/** The list envelope, for callers that need to know the server capped the result. */
export function useGetTransactionPage(params?: { limit?: number; page?: number; history?: 'all' }, options?: { enabled?: boolean }) {
  return useQuery<TransactionPage>({
    queryKey: ['transactions', params],
    queryFn: async () => {
      const limit = params?.limit ?? -1;
      const page = params?.page ?? 1;
      const history = params?.history === 'all' ? '&history=all' : '';
      const res = await api.get(`/transactions?limit=${limit}&page=${page}${history}`);
      return res.data.data
        ? res.data
        : { data: res.data, pagination: { total: res.data.length ?? 0, page, limit, totalPages: 1 } };
    },
    enabled: options?.enabled,
  });
}

export function useGetTransactions(params?: { limit?: number; page?: number }, options?: { enabled?: boolean }) {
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

export function useGetTransactionsInfinite(limit = 50, options?: { enabled?: boolean }) {
  return useInfiniteQuery({
    queryKey: ['transactions', 'infinite', limit],
    queryFn: async ({ pageParam }) => {
      const res = await api.get('/transactions', {
        params: pageParam ? { limit, cursor: pageParam } : { limit },
      });
      return res.data;
    },
    getNextPageParam: (lastPage: any) => lastPage.pagination?.nextCursor ?? undefined,
    initialPageParam: undefined as string | undefined,
    enabled: options?.enabled,
  });
}

export function useAddTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { description: string; date: Date; splits: { accountId: number; amount: number; units?: number }[]; tags?: string[] }) => {
      const payload = {
        description: data.description,
        date: data.date.toISOString(),
        splits: data.splits.map(s => ({
          accountId: s.accountId,
          amount: s.amount.toString(), // Backend expects BigInt string
          units: s.units,
        })),
        tags: data.tags ?? [],
      };
      const res = await api.post('/transactions', payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useEditTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { id: number; description: string; date: Date; splits: { accountId: number; amount: number; units?: number }[]; tags?: string[] }) => {
      const payload = {
        description: data.description,
        date: data.date.toISOString(),
        splits: data.splits.map(s => ({
          accountId: s.accountId,
          amount: s.amount.toString(),
          units: s.units,
        })),
        tags: data.tags ?? [],
      };
      const res = await api.put(`/transactions/${data.id}`, payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.delete(`/transactions/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useRestoreTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.post(`/transactions/${id}/restore`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['trash'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useApproveTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.put(`/transactions/${id}/approve`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['budgets'] });
      queryClient.invalidateQueries({ queryKey: ['goals'] });
      queryClient.invalidateQueries({ queryKey: ['networth'] });
    },
  });
}

export function useGetTrash() {
  return useQuery<{ data: Transaction[]; pagination: { total: number } }>({
    queryKey: ['trash'],
    queryFn: async () => {
      const res = await api.get('/transactions', { params: { status: 'VOIDED', limit: 50 } });
      return res.data;
    },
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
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
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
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
    queryKey: ['netWorthHistory'],
    queryFn: async () => {
      const res = await api.get('/analytics/net-worth-history');
      return res.data;
    },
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
    queryKey: ['netWorthTimeline', months],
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
    queryKey: ['netWorthBreakdown', date],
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
  maxBytes: number;
  maxFileBytes: number;
  count: number;
  provider: 'r2' | 'disk';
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
