import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Platform } from 'react-native';
import api, { getRefreshToken } from '../lib/api';
import { generateIdempotencyKey } from '../lib/idempotency';
import * as SecureStore from '../lib/secureStore';
import { enqueueOutbox } from '../services/outbox';
import { minor, Paise } from '../lib/money';
import { normalizeTransactionSource } from '../lib/transactionSources';
import { DEFAULT_PUSH_PREFERENCES, PushPreferences } from '../services/pushPreferences';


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
  symbol?: string;
  units?: number;
  averageBuyPrice?: number;
  lastMarketPrice?: string | number; // Decimal in DB, string/number in JSON
  lastMarketUpdate?: string;
  loanPrincipalPaise?: string | number | null;
  tenureMonths?: number | null;
  emiPaise?: string | number | null;
  creditLimitPaise?: string | number | null;
  statementDay?: number | null;
  dueDay?: number | null;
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

export interface TransactionSplit {
  id: number;
  amount: string;
  accountId: number;
  units?: number | string | null;
  account?: Account;
}

export interface Transaction {
  id: number;
  date: string;
  description: string;
  splits: TransactionSplit[];
  status: 'COMPLETED' | 'DRAFT' | 'VOIDED';
  tags?: string[];
  /** Canonical posting origin: MANUAL, RECURRING, AUTOMATION, MCP, IMPORT, SPLIT, GOAL, TRANSFER, OPENING */
  source?: string;
  sourceId?: string | null;
}

// Account Queries


export function useGetLedger(accountId: number, filters?: { startDate?: string; endDate?: string }) {
  return useQuery({
    queryKey: ['ledger', accountId, filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters?.startDate) params.append('startDate', filters.startDate);
      if (filters?.endDate) params.append('endDate', filters.endDate);

      const res = await api.get(`/accounts/${accountId}/ledger?${params.toString()}`);
      return res.data;
    },
    enabled: !!accountId,
  });
}

export function useGetAccounts() {
  return useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: async () => {
      const res = await api.get('/accounts');
      return res.data;
    },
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
  const liquidSubtypes = new Set([
    'bank',
    'bank-account',
    'savings',
    'savings-account',
    'current',
    'current-account',
    'checking',
    'cash',
    'wallet',
    'other',
  ]);
  const bankAccounts = accounts?.filter(a => {
    const sub = (a.subType || '').trim().toLowerCase().replace(/\s+/g, '-');
    return (
      (a.type === 'ASSET' && liquidSubtypes.has(sub)) ||
      (a.type === 'LIABILITY' && sub === 'credit-card')
    );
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
  const receivables = accounts?.filter(a => a.type === 'ASSET' && (a.subType || '').toLowerCase() === 'receivable') || [];
  return { data: receivables, ...rest };
}

const INVESTMENT_SUBTYPES = new Set([
  'stock',
  'stocks',
  'equity',
  'mutual-fund',
  'mutual fund',
  'crypto',
  'bond',
  'bonds',
  'etf',
  'gold',
  'fd',
  'fixed-deposit',
  'fixed deposit',
  'recurring-deposit',
  'pf',
  'epf',
  'ppf',
  'provident-fund',
  'provident fund',
  'nps',
  'other-investment',
  'investment',
]);

export function useGetInvestments() {
  const { data: accounts, ...rest } = useGetAccounts();
  const investments = accounts?.filter(a =>
    a.type === 'ASSET' && INVESTMENT_SUBTYPES.has((a.subType || '').trim().toLowerCase())
  ) || [];
  return { data: investments, ...rest };
}

export interface Category {
  id: number;
  name: string;
  type: string;
  /** Canonical key a feature matches on; `name` is only its label. */
  key?: string | null;
  /** A feature owns this row: renaming or deleting it would break that screen. */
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

export function useUpdateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, name, type }: { id: number; name?: string; type?: string }) => {
      const res = await api.patch(`/categories/${id}`, {
        ...(name !== undefined ? { name } : {}),
        ...(type !== undefined ? { type } : {}),
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['categories'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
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

// Transaction Queries
export interface TransactionPageInfo {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  nextCursor: string | null;
  truncated: boolean;
}

export function useGetTransactions(
  status: 'COMPLETED' | 'DRAFT' | 'VOIDED' = 'COMPLETED',
  limit = 50,
) {
  const boundedLimit = Math.min(Math.max(limit, 1), 200);
  return useQuery<Transaction[]>({
    queryKey: ['transactions', status, boundedLimit],
    queryFn: async () => {
      const res = await api.get('/transactions', { params: { status, limit: boundedLimit } });
      const payload = res.data;
      if (Array.isArray(payload)) return payload;
      if (Array.isArray(payload?.data)) return payload.data;
      return [];
    },
  });
}

export interface TransactionQuery {
  status?: 'COMPLETED' | 'DRAFT' | 'VOIDED' | 'ALL';
  tag?: string;
  tags?: string[];
  source?: string | null;
  sources?: string[];
  limit?: number;
  cursor?: string | null;
  /** Client-side (the API has no text search): payee, note, amount or account name. */
  search?: string;
  from?: string;
  to?: string;
  accountId?: number | null;
  accountIds?: number[];
  type?: 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'ALL';
  types?: ('INCOME' | 'EXPENSE' | 'TRANSFER')[];
  minAmount?: Paise | null;
  maxAmount?: Paise | null;
  enabled?: boolean;
}

/**
 * One page of the ledger with the web app's filters. The API filters by status, tag and cursor;
 * search, date range, account and amount are applied here over the loaded page, exactly like the
 * web client does.
 */
export function useTransactionPage(query: TransactionQuery = {}) {
  const { status = 'COMPLETED', tag, limit = 50, cursor, enabled = true } = query;
  return useQuery<{ items: Transaction[]; pagination: TransactionPageInfo }>({
    queryKey: ['transactions', 'page', status, tag ?? '', limit, cursor ?? ''],
    queryFn: async () => {
      const res = await api.get('/transactions', {
        params: { status, limit, ...(tag ? { tag } : {}), ...(cursor ? { cursor } : {}) },
      });
      const payload = res.data ?? {};
      const items: Transaction[] = Array.isArray(payload) ? payload : payload.data ?? [];
      return {
        items,
        pagination: payload.pagination ?? {
          total: items.length,
          page: 1,
          limit,
          totalPages: 1,
          nextCursor: null,
          truncated: false,
        },
      };
    },
    enabled,
  });
}

/** The feed: one page of rows (not the 500-row cap), filtered in memory exactly like the web app. */
export function useTransactionFeed(query: Omit<TransactionQuery, 'cursor'> = {}) {
  const { enabled = true, limit = 120, ...filters } = query;
  const request = useGetTransactions(
    filters.status === 'VOIDED' ? 'VOIDED' : filters.status === 'DRAFT' ? 'DRAFT' : 'COMPLETED',
    limit,
  );
  const items = useMemo(() => {
    const rows = request.data ?? [];
    const term = filters.search?.trim().toLowerCase() ?? '';
    const accountIdFilter = filters.accountIds?.length
      ? new Set(filters.accountIds)
      : filters.accountId
        ? new Set([filters.accountId])
        : null;
    const typeFilter = filters.types?.length
      ? new Set(filters.types)
      : filters.type && filters.type !== 'ALL'
        ? new Set([filters.type])
        : null;
    const sourceFilter = filters.sources?.length
      ? new Set(filters.sources.map((s) => normalizeTransactionSource(s)))
      : filters.source
        ? new Set([normalizeTransactionSource(filters.source)])
        : null;
    const tagFilter = filters.tags?.length
      ? new Set(filters.tags.map((t) => t.toLowerCase()))
      : filters.tag
        ? new Set([filters.tag.toLowerCase()])
        : null;

    return rows.filter((row) => {
      if (accountIdFilter) {
        const matchesAccount = row.splits.some((split) => accountIdFilter.has(split.accountId));
        if (!matchesAccount) return false;
      }
      if (filters.from && new Date(row.date) < new Date(filters.from)) return false;
      if (filters.to && new Date(row.date) > new Date(`${filters.to}T23:59:59`)) return false;
      if (typeFilter && !typeFilter.has(transactionKind(row))) return false;
      if (sourceFilter && !sourceFilter.has(normalizeTransactionSource(row.source))) {
        return false;
      }
      if (tagFilter && !(row.tags ?? []).some((t) => tagFilter.has(t.toLowerCase()))) {
        return false;
      }
      const total = transactionAmount(row);
      if (filters.minAmount !== undefined && filters.minAmount !== null && absolute(total) < filters.minAmount) return false;
      if (filters.maxAmount !== undefined && filters.maxAmount !== null && absolute(total) > filters.maxAmount) return false;
      if (term) {
        const haystack = `${row.description} ${row.splits.map((split) => split.account?.name ?? '').join(' ')} ${(row.tags ?? []).join(' ')} ${total}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [
    request.data,
    filters.search,
    filters.accountId,
    filters.accountIds,
    filters.from,
    filters.to,
    filters.type,
    filters.types,
    filters.source,
    filters.sources,
    filters.tag,
    filters.tags,
    filters.minAmount,
    filters.maxAmount,
  ]);

  return { ...request, data: enabled ? items : [], all: request.data ?? [] };
}

const absolute = (value: Paise): Paise => (value < 0n ? -value : value);

/** Income, expense or transfer, derived from the split accounts (the API stores no type field). */
export function transactionKind(row: Transaction): 'INCOME' | 'EXPENSE' | 'TRANSFER' {
  const kinds = row.splits.map((split) => split.account?.type);
  if (kinds.includes('INCOME')) return 'INCOME';
  if (kinds.includes('EXPENSE')) return 'EXPENSE';
  return 'TRANSFER';
}

/** The transaction's headline amount, in minor units, always positive (sign lives in `kind`). */
export function transactionAmount(row: Transaction): Paise {
  const expense = row.splits
    .filter((split) => split.account?.type === 'EXPENSE')
    .reduce((total, split) => total + minor(split.amount), 0n);
  if (expense !== 0n) return expense;
  const income = row.splits
    .filter((split) => split.account?.type === 'INCOME')
    .reduce((total, split) => total - minor(split.amount), 0n);
  if (income !== 0n) return income;
  // A transfer has two asset legs (+X and -X); report the moved amount once.
  return row.splits.reduce((largest, split) => {
    const value = absolute(minor(split.amount));
    return value > largest ? value : largest;
  }, 0n);
}

export function useTransactionTags() {
  return useQuery<{ name: string; count: number }[]>({
    queryKey: ['transactions', 'tags'],
    queryFn: async () => {
      const res = await api.get('/transactions/tags');
      return res.data?.data ?? (Array.isArray(res.data) ? res.data : []);
    },
    staleTime: 60_000,
  });
}

export interface TransactionSourceCount {
  source: string;
  label: string;
  count: number;
}

export function useTransactionSources(options?: { enabled?: boolean }) {
  return useQuery<TransactionSourceCount[]>({
    queryKey: ['transactions', 'sources'],
    queryFn: async () => {
      const res = await api.get('/transactions/sources');
      return (res.data?.data ?? []) as TransactionSourceCount[];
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

export function useTransactionDrafts(options?: { enabled?: boolean }) {
  return useQuery<TransactionDrafts>({
    queryKey: ['transactions', 'drafts'],
    queryFn: async () => {
      const res = await api.get('/transactions/drafts');
      return {
        data: (res.data?.data ?? []) as Transaction[],
        total: res.data?.total ?? 0,
        bySource: (res.data?.bySource ?? []) as TransactionSourceCount[],
      };
    },
    enabled: options?.enabled,
  });
}

export function useGetTransaction(id: number) {
  return useQuery<Transaction>({
    queryKey: ['transaction', id],
    queryFn: async () => {
      const res = await api.get(`/transactions/${id}`);
      return res.data;
    },
    enabled: !!id,
  });
}

export interface TransactionSplitInput {
  accountId: number;
  /** Minor units, already balanced by the caller. */
  amount: string;
  units?: string;
}

export interface TransactionInput {
  description: string;
  date: Date | string;
  splits: TransactionSplitInput[];
  status?: 'COMPLETED' | 'DRAFT';
  tags?: string[];
  /** Per-submission key: minted by the entry screen so confirm-resends reuse it. */
  idempotencyKey?: string;
  /** Set after the user confirms a ₹10 lakh+ entry. */
  confirmLargeAmount?: boolean;
  /** Set after the user confirms taking a cash/bank account below zero. */
  confirmOverdraft?: boolean;
}

function transactionPayload(data: TransactionInput) {
  return {
    description: data.description,
    date: typeof data.date === 'string' ? data.date : data.date.toISOString(),
    status: data.status ?? 'COMPLETED',
    tags: data.tags,
    ...(data.confirmLargeAmount ? { confirmLargeAmount: true } : {}),
    ...(data.confirmOverdraft ? { confirmOverdraft: true } : {}),
    splits: data.splits.map((split) => ({
      accountId: split.accountId,
      amount: split.amount,
      ...(split.units ? { units: split.units } : {}),
    })),
  };
}

/** True when the request never got a response (offline, DNS, timeout) - the outbox case. */
function isNetworkFailure(error: unknown): boolean {
  const candidate = error as { response?: unknown; code?: string };
  if (candidate?.response) return false;
  return true;
}

async function isLocalMode(): Promise<boolean> {
  return (await SecureStore.getItemAsync('app_mode').catch(() => null)) === 'local';
}

export function useAddTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: TransactionInput) => {
      const idempotencyKey = data.idempotencyKey ?? generateIdempotencyKey('tx');
      const payload = transactionPayload(data);
      try {
        const res = await api.post('/transactions', payload, {
          headers: { 'Idempotency-Key': idempotencyKey },
        });
        return res.data;
      } catch (error) {
        // in server mode a network failure queues the entry on-device
        // instead of losing it; the idempotency key makes replay safe even
        // when the original request committed before timing out.
        if (isNetworkFailure(error) && !(await isLocalMode())) {
          await enqueueOutbox({
            kind: 'transaction-create',
            method: 'post',
            url: '/transactions',
            body: payload,
            idempotencyKey,
          });
          return { queued: true, idempotencyKey };
        }
        throw error;
      }
    },
    onSuccess: () => invalidateLedgerViews(queryClient),
  });
}

export function useEditTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: TransactionInput & { id: number }) => {
      const idempotencyKey = data.idempotencyKey ?? generateIdempotencyKey('tx');
      const payload = transactionPayload(data);
      try {
        const res = await api.put(`/transactions/${data.id}`, payload, {
          headers: { 'Idempotency-Key': idempotencyKey },
        });
        return res.data;
      } catch (error) {
        if (isNetworkFailure(error) && !(await isLocalMode())) {
          await enqueueOutbox({
            kind: 'transaction-update',
            method: 'put',
            url: `/transactions/${data.id}`,
            body: payload,
            idempotencyKey,
          });
          return { queued: true, idempotencyKey };
        }
        throw error;
      }
    },
    onSuccess: () => invalidateLedgerViews(queryClient),
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.delete(`/transactions/${id}`);
      return res.data;
    },
    onMutate: async (id: number) => {
      await queryClient.cancelQueries({ queryKey: ['transactions'] });
      const prevLists = queryClient.getQueriesData<unknown>({ queryKey: ['transactions'] });
      queryClient.setQueriesData({ queryKey: ['transactions'] }, (old: unknown) => {
        if (Array.isArray(old)) {
          return (old as Transaction[]).filter((tx) => tx.id !== id);
        }
        if (old && typeof old === 'object' && 'data' in old && Array.isArray((old as TransactionDrafts).data)) {
          const cur = old as TransactionDrafts;
          const nextRows = cur.data.filter((tx) => tx.id !== id);
          return {
            ...cur,
            data: nextRows,
            total: nextRows.length < cur.data.length ? Math.max(0, cur.total - 1) : cur.total,
          };
        }
        return old;
      });
      return { prevLists };
    },
    onError: (_err, _id, context) => {
      for (const [key, data] of context?.prevLists ?? []) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => invalidateLedgerViews(queryClient),
  });
}

export function useApproveTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const res = await api.put(`/transactions/${id}/approve`);
      return res.data;
    },
    onMutate: async (id: number) => {
      await queryClient.cancelQueries({ queryKey: ['transactions'] });
      const prevLists = queryClient.getQueriesData<unknown>({ queryKey: ['transactions'] });
      const prevTx = queryClient.getQueryData<Transaction>(['transaction', id]);
      let approvedTx: Transaction | undefined = prevTx;

      const draftsCache = queryClient.getQueryData<TransactionDrafts>(['transactions', 'drafts']);
      if (draftsCache?.data) {
        approvedTx = approvedTx ?? draftsCache.data.find((tx) => tx.id === id);
      }

      queryClient.setQueriesData({ queryKey: ['transactions'] }, (old: unknown) => {
        if (old && typeof old === 'object' && 'data' in old && Array.isArray((old as TransactionDrafts).data)) {
          const cur = old as TransactionDrafts;
          const nextRows = cur.data.filter((tx) => tx.id !== id);
          return {
            ...cur,
            data: nextRows,
            total: nextRows.length < cur.data.length ? Math.max(0, cur.total - 1) : cur.total,
          };
        }
        return old;
      });
      if (approvedTx) {
        queryClient.setQueryData<Transaction>(['transaction', id], { ...approvedTx, status: 'COMPLETED' });
      }
      return { prevLists, prevTx };
    },
    onError: (_err, id, context) => {
      for (const [key, data] of context?.prevLists ?? []) {
        queryClient.setQueryData(key, data);
      }
      if (context?.prevTx) {
        queryClient.setQueryData(['transaction', id], context.prevTx);
      }
    },
    onSettled: () => invalidateLedgerViews(queryClient),
  });
}

/**
 * CSV/OFX import in one call: preview (server maps columns and flags duplicates) then commit the
 * rows the user kept. Replaces the old `POST /transactions/import` route, which no longer exists.
 */
export function useImportTransactions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { accountId: string; file: { uri: string; name?: string; mimeType?: string }; rows?: unknown[] }) => {
      const formData = new FormData();
      formData.append('accountId', data.accountId);
      formData.append('file', {
        uri: data.file.uri,
        name: data.file.name || 'import.csv',
        type: data.file.mimeType || 'text/csv',
      } as unknown as Blob);

      const preview = await api.post('/import/preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (data.rows) {
        const res = await api.post('/import/commit', { accountId: data.accountId, rows: data.rows });
        return res.data;
      }
      return preview.data;
    },
    onSuccess: () => invalidateLedgerViews(queryClient),
  });
}

export const useGetUser = () => {
  return useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const { data } = await api.get('/auth/me');
      return data;
    },
  });
};

export const useChangePassword = () => {
  return useMutation({
    mutationFn: async (data: any) => {
      const { data: response } = await api.post('/auth/change-password', data);
      return response;
    },
  });
};

export interface SensitiveActionAuthInput {
  password?: string;
  otp?: string;
  challengeToken?: string;
}

export const useResetData = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: SensitiveActionAuthInput | void) => {
      const { data } = await api.post('/auth/reset-data', input ?? {});
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
    },
  });
};

export const useSendResetDataOtp = () => {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<{
        message: string;
        challengeToken: string;
        maskedEmail: string;
        expiresInSeconds: number;
      }>('/auth/reset-data/send-otp');
      return data;
    },
  });
};

export const useSendDeleteAccountOtp = () => {
  return useMutation({
    mutationFn: async () => {
      const { data } = await api.post<{
        message: string;
        challengeToken: string;
        maskedEmail: string;
        expiresInSeconds: number;
      }>('/auth/delete-account/send-otp');
      return data;
    },
  });
};

export const useDeleteUser = () => {
  return useMutation({
    mutationFn: async (input?: SensitiveActionAuthInput) => {
      const { data } = await api.delete('/auth/delete-account', input ? { data: input } : undefined);
      return data;
    },
  });
};

export interface Session {
  id: string;
  device: string;
  ip: string;
  lastActive: string;
  createdAt: string;
  isCurrent: boolean;
}

export const useGetSessions = () => {
  return useQuery<Session[]>({
    queryKey: ['sessions'],
    queryFn: async () => {
      const currentRefreshToken = await getRefreshToken();
      const { data } = await api.get('/auth/sessions', {
        headers: currentRefreshToken ? { 'x-refresh-token': currentRefreshToken } : undefined,
      });
      return data;
    },
  });
};

export const useRevokeSession = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId: string) => {
      const { data } = await api.delete(`/auth/sessions/${sessionId}`);
      return data;
    },
    onSuccess: (_, sessionId) => {
      queryClient.setQueryData(['sessions'], (old: Session[] | undefined) =>
        old ? old.filter(s => s.id !== sessionId) : []
      );
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
};

export const useRevokeOtherSessions = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: string | { password?: string; confirm?: string }) => {
      const currentRefreshToken = await getRefreshToken();
      const payload = typeof input === 'string' ? { password: input } : input;
      const { data } = await api.delete('/auth/sessions/others', {
        data: {
          ...payload,
          ...(currentRefreshToken ? { currentRefreshToken } : {}),
        },
      });
      return data;
    },
    onSuccess: () => {
      queryClient.setQueryData(['sessions'], (old: Session[] | undefined) =>
        old ? old.filter(s => s.isCurrent) : []
      );
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
};

// Legacy hooks placeholders (to prevent errors in other files until updated)
export function useAddInvestment() { return useAddAccount(); }
export function useEditInvestment() { return useEditAccount(); }
export function useDeleteInvestment() { return useDeleteAccount(); }

export function useAddDebt() { return useAddAccount(); }
export function useEditDebt() { return useEditAccount(); }
export function useDeleteDebt() { return useDeleteAccount(); }



export function useGetPaymentModes() {
  // Payment modes are now Asset accounts
  return useGetBankAccounts();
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
export interface NetWorthSnapshot {
  date: string;
  netWorth: number;
  assets: number;
  liabilities: number;
  monthlyIncome?: number;
  monthlyExpense?: number;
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

export interface NetWorthBreakdownRow {
  id: number;
  name: string;
  type: string;
  subType: string | null;
  balance: number;
}

export interface NetWorthBreakdown {
  assets: number;
  liabilities: number;
  netWorth: number;
  accounts: NetWorthBreakdownRow[];
}

export function useGetNetWorthTimeline(months = 6) {
  return useQuery<NetWorthTimeline>({
    queryKey: ['netWorthTimeline', months],
    queryFn: async () => {
      const res = await api.get(`/networth/timeline?months=${months}`);
      return res.data;
    },
  });
}

export function useGetNetWorthBreakdown(date?: string) {
  return useQuery<NetWorthBreakdown>({
    queryKey: ['netWorthBreakdown', date ?? 'live'],
    queryFn: async () => {
      const res = await api.get(date ? `/networth/breakdown?date=${encodeURIComponent(date)}` : '/networth/breakdown');
      return res.data;
    },
  });
}

// ── Trash, restore and bulk actions ──

function invalidateLedgerViews(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ['transactions'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['transaction'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['transactionHistory'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['trash'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['accounts'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['netWorthHistory'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['netWorthTimeline'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['netWorthBreakdown'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['budgets'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['budget-plans'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['safe-to-spend'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['reports'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['digest'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['insights'], refetchType: 'all' });
  void queryClient.invalidateQueries({ queryKey: ['notifications'], refetchType: 'all' });
}

export function useGetTrash() {
  return useQuery<Transaction[]>({
    queryKey: ['trash'],
    queryFn: async () => {
      const all: Transaction[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page += 1) {
        const res = await api.get('/transactions', {
          params: { status: 'VOIDED', limit: 200, ...(cursor ? { cursor } : {}) },
        });
        const payload = res.data;
        const rows: Transaction[] = Array.isArray(payload) ? payload : payload?.data ?? [];
        all.push(...rows);
        const next = payload?.pagination?.nextCursor;
        if (!next || rows.length === 0) break;
        cursor = next;
      }
      return all;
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
    onSuccess: () => invalidateLedgerViews(queryClient),
  });
}

export function useBulkTransactionAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { ids: number[]; action: 'void' | 'restore' }) => {
      const res = await api.post('/transactions/bulk', data);
      return res.data;
    },
    onSuccess: () => invalidateLedgerViews(queryClient),
  });
}

export interface TransactionHistoryEntry {
  id: number;
  action: string;
  actor?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  createdAt: string;
  user?: { name?: string | null; email?: string | null } | null;
}

export function useGetTransactionHistory(id: number) {
  return useQuery<TransactionHistoryEntry[]>({
    queryKey: ['transactionHistory', id],
    queryFn: async () => {
      const res = await api.get(`/transactions/${id}/history`);
      return Array.isArray(res.data) ? res.data : [];
    },
    enabled: !!id,
  });
}

// ── Server notifications ──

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
      const res = await api.get('/notifications', { params: { limit: 30 } });
      if (Array.isArray(res.data)) {
        const items = res.data as AppNotification[];
        return { items, unread: items.filter((n) => !n.readAt).length };
      }
      return { items: res.data?.items ?? [], unread: res.data?.unread ?? 0 };
    },
    refetchInterval: 180_000,
  });
}

export function usePushPreferences() {
  return useQuery<PushPreferences>({
    queryKey: ['notifications', 'preferences'],
    queryFn: async () => {
      const res = await api.get('/notifications/preferences');
      return { ...DEFAULT_PUSH_PREFERENCES, ...(res.data ?? {}) };
    },
  });
}

export function useUpdatePushPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<PushPreferences>) => {
      const res = await api.put('/notifications/preferences', patch);
      return { ...DEFAULT_PUSH_PREFERENCES, ...(res.data ?? {}) } as PushPreferences;
    },
    onSuccess: (prefs) => {
      queryClient.setQueryData(['notifications', 'preferences'], prefs);
      queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
    },
  });
}

export interface PushStatusSummary {
  tokenCount: number;
  activeTokenCount: number;
  latestError: string | null;
  lastSentAt: string | null;
}

export function usePushStatus(enabled: boolean = true) {
  return useQuery<PushStatusSummary>({
    queryKey: ['notifications', 'push-status'],
    enabled,
    queryFn: async () => {
      const res = await api.get('/notifications/push-status');
      return (
        res.data ?? {
          tokenCount: 0,
          activeTokenCount: 0,
          latestError: null,
          lastSentAt: null,
        }
      );
    },
  });
}

export function useSendTestPush() {
  const queryClient = useQueryClient();
  return useMutation<{ tokens: number; sent: number; failed: number; errors?: string[]; local?: boolean }>({
    mutationFn: async () => {
      const res = await api.post('/notifications/test-push');
      return res.data ?? { tokens: 0, sent: 0, failed: 0, errors: [] };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications', 'push-status'] });
    },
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
  return useMutation<{ deleted?: number }>({
    mutationFn: async () => {
      const res = await api.delete('/notifications');
      return res.data ?? {};
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Attachments & Receipts
// ---------------------------------------------------------------------------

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

export interface MobilePickedFile {
  uri: string;
  name: string;
  mimeType?: string;
  size?: number;
}

export function useTransactionAttachments(transactionId: number | null, enabled = true) {
  return useQuery<TransactionAttachment[]>({
    queryKey: ['attachments', 'transaction', transactionId],
    queryFn: async () => {
      const res = await api.get('/attachments', { params: { transactionId } });
      return (res.data || []) as TransactionAttachment[];
    },
    enabled: enabled && transactionId != null && transactionId > 0,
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
    mutationFn: async (input: { file: MobilePickedFile | File; transactionId?: number | null }) => {
      const formData = new FormData();
      if (Platform.OS === 'web' && typeof File !== 'undefined' && input.file instanceof File) {
        formData.append('file', input.file);
      } else {
        const nativeFile = input.file as MobilePickedFile;
        formData.append('file', {
          uri: nativeFile.uri,
          name: nativeFile.name || 'receipt',
          type: nativeFile.mimeType || 'application/octet-stream',
        } as unknown as Blob);
      }
      if (input.transactionId != null) {
        formData.append('transactionId', String(input.transactionId));
      }
      const res = await api.post('/attachments', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data as TransactionAttachment;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['attachments'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      if (created.transactionId != null) {
        queryClient.invalidateQueries({ queryKey: ['transaction', created.transactionId] });
      }
    },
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
        queryClient.invalidateQueries({ queryKey: ['transaction', updated.transactionId] });
      }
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
