import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateLedgerCaches, qk } from '../lib/query-keys';
import api from '../lib/api';
import { stepUpHeaders, type StepUpGrant } from '../lib/step-up';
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
  oauth?: {
    issuer: string;
    authorizationUrl: string;
    tokenUrl: string;
    registrationUrl: string;
    resourceMetadataUrl: string;
  };
  tools: { name: string; access: McpScope; pack?: string }[];
  toolPacks?: McpToolPack[];
}

export interface McpOAuthClientCreated {
  clientId: string;
  clientSecret: string;
  clientName: string;
  redirectUris: string[];
  authorizationUrl: string;
  tokenUrl: string;
  registrationUrl: string;
  scope: string;
}

export interface CreateTokenPayload {
  name: string;
  scopes: McpScope[];
  writeMode: McpWriteMode;
  toolMode?: McpToolMode;
  toolPacks?: string[];
  /** Default 90 days, max 365 days, or null for never expiring. */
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

export function useMcpTokens() {
  return useQuery<McpToken[]>({
    queryKey: ['mcp', 'tokens'],
    queryFn: async () => (await api.get('/mcp/tokens')).data.data as McpToken[],
  });
}

export function useMcpSetup() {
  return useQuery<McpSetup>({
    queryKey: ['mcp', 'setup'],
    queryFn: async () => (await api.get('/mcp/setup')).data.data as McpSetup,
  });
}

export interface McpToolCatalog {
  tools: { name: string; access: McpScope }[];
  counts: { total: number; read: number; write: number };
}

/**
 * The tool list the running server registers, read from the public catalog
 * endpoint. The reference page compares it with its own table so a tool added
 * or removed on the server cannot leave the docs stale.
 */
export function useMcpToolCatalog() {
  return useQuery<McpToolCatalog>({
    queryKey: ['mcp', 'catalog'],
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () =>
      (await api.get('/catalog/mcp-tools', { signal: AbortSignal.timeout(8000) })).data.data as McpToolCatalog,
  });
}

export function useMcpAudit(limit = 50) {
  return useQuery<McpAuditEntry[]>({
    queryKey: ['mcp', 'audit', limit],
    queryFn: async () => (await api.get('/mcp/audit', { params: { limit } })).data.data as McpAuditEntry[],
  });
}

export function useMcpSettings() {
  return useQuery<McpSettings>({
    queryKey: ['mcp', 'settings'],
    queryFn: async () => (await api.get('/mcp/settings')).data.data as McpSettings,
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
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.mcpDrafts() });
      invalidateLedgerCaches(queryClient);
    },
  });
}

export function useCreateMcpOAuthClient() {
  return useMutation({
    mutationFn: async (input?: { name?: string; redirectUris?: string[]; stepUp?: StepUpGrant }) => {
      const { stepUp, ...payload } = input ?? {};
      return (await api.post('/mcp/oauth-clients', payload, { headers: stepUpHeaders(stepUp) })).data.data as McpOAuthClientCreated;
    },
  });
}
