import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';
import { stepUpHeaders, type StepUpGrant } from '../lib/stepUp';
import type { Transaction } from './useQueries';

export type McpScope = 'read' | 'write:transactions';
export type McpWriteMode = 'DRAFT' | 'DIRECT';
export type McpToolMode = 'COMPACT' | 'FULL';

export interface McpToolPack {
  id: string;
  label: string;
  description: string;
}

export interface McpToken {
  id: string;
  name: string;
  prefix: string;
  scopes: McpScope[];
  writeMode: McpWriteMode;
  toolMode?: McpToolMode;
  toolPacks?: string[];
  accountAllowList: number[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface McpTokenCreated extends McpToken {
  token: string;
  setup: {
    url: string;
    claudeDesktop: { mcpServers: Record<string, { url: string; headers: Record<string, string> }> } | string;
    claudeCode: string;
    generic: { transport: string; headers: Record<string, string> };
  };
}

export interface McpAuditEntry {
  id: string;
  tool: string;
  status: 'OK' | 'ERROR' | 'DENIED';
  summary: string | null;
  error: string | null;
  durationMs: number | null;
  tokenName: string | null;
  createdAt: string;
}

export interface McpSetup {
  url: string;
  transport: string;
  auth: string;
  tools: { name: string; access: McpScope; pack?: string }[];
  toolPacks?: McpToolPack[];
}

export interface CreateTokenPayload {
  name: string;
  scopes: McpScope[];
  writeMode: McpWriteMode;
  toolMode?: McpToolMode;
  toolPacks?: string[];
  expiresInDays?: number | null;
  accountAllowList?: number[];
  stepUp?: StepUpGrant;
}

export interface UpdateTokenPayload {
  id: string;
  name?: string;
  scopes?: McpScope[];
  writeMode?: McpWriteMode;
  toolMode?: McpToolMode;
  toolPacks?: string[];
  expiresInDays?: number | null;
  accountAllowList?: number[];
  stepUp?: StepUpGrant;
}

export interface McpSettings {
  auditEnabled: boolean;
  auditCount: number;
}

export function useMcpTokens(enabled = true) {
  return useQuery<McpToken[]>({
    queryKey: ['mcp', 'tokens'],
    queryFn: async () => (await api.get('/mcp/tokens')).data.data as McpToken[],
    enabled,
  });
}

export function useMcpSetup(enabled = true) {
  return useQuery<McpSetup>({
    queryKey: ['mcp', 'setup'],
    queryFn: async () => (await api.get('/mcp/setup')).data.data as McpSetup,
    enabled,
  });
}

export function useMcpAudit(limit = 50, enabled = true) {
  return useQuery<McpAuditEntry[]>({
    queryKey: ['mcp', 'audit', limit],
    queryFn: async () => (await api.get('/mcp/audit', { params: { limit } })).data.data as McpAuditEntry[],
    enabled,
  });
}

export function useMcpSettings(enabled = true) {
  return useQuery<McpSettings>({
    queryKey: ['mcp', 'settings'],
    queryFn: async () => (await api.get('/mcp/settings')).data.data as McpSettings,
    enabled,
  });
}

export function useUpdateMcpSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { auditEnabled: boolean }) =>
      (await api.patch('/mcp/settings', payload)).data.data as McpSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp', 'settings'] }),
  });
}

export function useClearMcpAudit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.delete('/mcp/audit')).data.data as { ok: boolean; deletedCount: number },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mcp', 'audit'] });
      queryClient.invalidateQueries({ queryKey: ['mcp', 'settings'] });
    },
  });
}

export function useCreateMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ stepUp, ...payload }: CreateTokenPayload) =>
      (await api.post('/mcp/tokens', payload, { headers: stepUpHeaders(stepUp) })).data.data as McpTokenCreated,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp', 'tokens'] }),
  });
}

export function useUpdateMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stepUp, ...payload }: UpdateTokenPayload) =>
      (await api.patch(`/mcp/tokens/${id}`, payload, { headers: stepUpHeaders(stepUp) })).data.data as McpToken,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp', 'tokens'] }),
  });
}

export function useRevokeMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/mcp/tokens/${id}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mcp', 'tokens'] }),
  });
}

export function useDeleteMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: string | { id: string; stepUp?: StepUpGrant }) => {
      const { id, stepUp } = typeof input === 'string' ? { id: input, stepUp: undefined } : input;
      return (await api.delete(`/mcp/tokens/${id}`, { params: { permanent: true }, headers: stepUpHeaders(stepUp) })).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mcp', 'tokens'] });
      queryClient.invalidateQueries({ queryKey: ['mcp', 'audit'] });
    },
  });
}

export function useDraftTransactions() {
  return useQuery<Transaction[]>({
    queryKey: ['mcp', 'drafts'],
    queryFn: async () => {
      const drafts: Transaction[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page += 1) {
        const res = await api.get('/transactions', { params: { status: 'DRAFT', limit: 200, ...(cursor ? { cursor } : {}) } });
        const rows = (res.data?.data || res.data || []) as Transaction[];
        drafts.push(...rows);
        const next = res.data?.pagination?.nextCursor;
        if (!next || rows.length === 0) break;
        cursor = next;
      }
      return drafts;
    },
  });
}

export function useBulkTransactionAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, action }: { ids: number[]; action: 'approve' | 'void' }) =>
      (await api.post('/transactions/bulk', { ids, action })).data,
    onMutate: async ({ ids }) => {
      const idSet = new Set(ids);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['mcp', 'drafts'] }),
        queryClient.cancelQueries({ queryKey: ['transactions', 'drafts'] }),
      ]);
      const prevMcpDrafts = queryClient.getQueryData<Transaction[]>(['mcp', 'drafts']);
      const prevTxDrafts = queryClient.getQueryData<{
        data: Transaction[];
        total: number;
        bySource: unknown[];
      }>(['transactions', 'drafts']);

      if (Array.isArray(prevMcpDrafts)) {
        queryClient.setQueryData<Transaction[]>(
          ['mcp', 'drafts'],
          prevMcpDrafts.filter((tx) => !idSet.has(tx.id)),
        );
      }
      if (prevTxDrafts && Array.isArray(prevTxDrafts.data)) {
        const nextRows = prevTxDrafts.data.filter((tx) => !idSet.has(tx.id));
        const removedCount = prevTxDrafts.data.length - nextRows.length;
        queryClient.setQueryData(['transactions', 'drafts'], {
          ...prevTxDrafts,
          data: nextRows,
          total: Math.max(0, prevTxDrafts.total - removedCount),
        });
      }
      return { prevMcpDrafts, prevTxDrafts };
    },
    onError: (_err, _vars, context) => {
      if (context?.prevMcpDrafts !== undefined) {
        queryClient.setQueryData(['mcp', 'drafts'], context.prevMcpDrafts);
      }
      if (context?.prevTxDrafts !== undefined) {
        queryClient.setQueryData(['transactions', 'drafts'], context.prevTxDrafts);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['mcp', 'drafts'], refetchType: 'all' });
      void queryClient.invalidateQueries({ queryKey: ['transactions'], refetchType: 'all' });
      void queryClient.invalidateQueries({ queryKey: ['accounts'], refetchType: 'all' });
      void queryClient.invalidateQueries({ queryKey: ['budgets'], refetchType: 'all' });
      void queryClient.invalidateQueries({ queryKey: ['budget-plans'], refetchType: 'all' });
      void queryClient.invalidateQueries({ queryKey: ['safe-to-spend'], refetchType: 'all' });
    },
  });
}
