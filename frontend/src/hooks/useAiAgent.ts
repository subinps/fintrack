import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../lib/api';

export type WebLlmProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';
export type AiWritePolicy = 'CONFIRM' | 'AUTO';
export type AiWriteMode = 'DRAFT' | 'DIRECT';

export interface WebProviderPreset {
  id: WebLlmProviderId;
  label: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  supportsBaseUrl: boolean;
  defaultBaseUrl?: string;
  hint: string;
}

export interface WebAiToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  access: 'read' | 'write:transactions';
}

export interface ExecutedToolTrace {
  id: string;
  tool: string;
  access: 'read' | 'write:transactions';
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
}

export interface PendingWriteAction {
  id: string;
  tool: string;
  arguments: Record<string, unknown>;
  description?: string;
}

export interface AiAgentTurnResponse {
  reply: string;
  provider: WebLlmProviderId;
  model: string;
  executedTools: ExecutedToolTrace[];
  pendingActions: PendingWriteAction[];
}

export interface StoredProviderEntry {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface StoredAiAgentConfig {
  provider: WebLlmProviderId;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  entries: Record<WebLlmProviderId, StoredProviderEntry>;
}

const STORAGE_KEY = 'fintrack_ai_agent_config';
const THREAD_STORAGE_KEY = 'fintrack_ai_thread';

export interface AiChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  executedTools?: ExecutedToolTrace[];
  pendingActions?: PendingWriteAction[];
  resolvedIds?: string[];
  skippedIds?: string[];
}

export const INITIAL_AI_MESSAGES: AiChatItem[] = [
  {
    id: 'welcome',
    role: 'assistant',
    content:
      'Ask FinTrack AI to record expenses, check safe-to-spend, or summarize your books using your connected API key.',
  },
];

export function loadAiThread(): AiChatItem[] {
  try {
    const raw = sessionStorage.getItem(THREAD_STORAGE_KEY);
    if (!raw) return INITIAL_AI_MESSAGES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as AiChatItem[]) : INITIAL_AI_MESSAGES;
  } catch {
    return INITIAL_AI_MESSAGES;
  }
}

export function saveAiThread(items: AiChatItem[]): void {
  try {
    sessionStorage.setItem(THREAD_STORAGE_KEY, JSON.stringify(items.slice(-40)));
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_WEB_PROVIDERS: WebProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    requiresApiKey: true,
    supportsBaseUrl: false,
    hint: 'Fast tool calling with Google AI Studio keys.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    requiresApiKey: true,
    supportsBaseUrl: false,
    hint: 'OpenAI Chat Completions with native tool calling.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-4-20250514',
    suggestedModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
    requiresApiKey: true,
    supportsBaseUrl: false,
    hint: 'Claude Messages API with native tool use.',
  },
  {
    id: 'openai_compatible',
    label: 'Custom / OpenAI-Compatible',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'deepseek-chat', 'qwen2.5:7b'],
    requiresApiKey: false,
    supportsBaseUrl: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    hint: 'OpenRouter, Groq, DeepSeek, Together, Mistral, LM Studio, or Ollama.',
  },
];

export function defaultStoredAiConfig(): StoredAiAgentConfig {
  return {
    provider: 'gemini',
    writePolicy: 'CONFIRM',
    writeMode: 'DRAFT',
    entries: {
      gemini: { apiKey: '', model: 'gemini-2.5-flash', baseUrl: '' },
      openai: { apiKey: '', model: 'gpt-4o-mini', baseUrl: '' },
      anthropic: { apiKey: '', model: 'claude-sonnet-4-20250514', baseUrl: '' },
      openai_compatible: {
        apiKey: '',
        model: 'llama-3.3-70b-versatile',
        baseUrl: 'https://openrouter.ai/api/v1',
      },
    },
  };
}

export function loadStoredAiConfig(): StoredAiAgentConfig {
  const base = defaultStoredAiConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<StoredAiAgentConfig>;
    const provider =
      parsed.provider && parsed.provider in base.entries ? parsed.provider : base.provider;
    return {
      provider,
      writePolicy: parsed.writePolicy === 'AUTO' ? 'AUTO' : 'CONFIRM',
      writeMode: parsed.writeMode === 'DIRECT' ? 'DIRECT' : 'DRAFT',
      entries: {
        gemini: { ...base.entries.gemini, ...(parsed.entries?.gemini ?? {}) },
        openai: { ...base.entries.openai, ...(parsed.entries?.openai ?? {}) },
        anthropic: { ...base.entries.anthropic, ...(parsed.entries?.anthropic ?? {}) },
        openai_compatible: {
          ...base.entries.openai_compatible,
          ...(parsed.entries?.openai_compatible ?? {}),
        },
      },
    };
  } catch {
    return base;
  }
}

export function saveStoredAiConfig(config: StoredAiAgentConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function useAiProviders() {
  return useQuery<WebProviderPreset[]>({
    queryKey: ['ai', 'providers'],
    queryFn: async () => {
      const res = await api.get<{ data: WebProviderPreset[] }>('/ai/providers');
      return res.data.data;
    },
    initialData: DEFAULT_WEB_PROVIDERS,
    staleTime: 5 * 60_000,
  });
}

export function useAiTools() {
  return useQuery<WebAiToolDef[]>({
    queryKey: ['ai', 'tools'],
    queryFn: async () => {
      const res = await api.get<{ data: WebAiToolDef[] }>('/ai/tools');
      return res.data.data;
    },
    staleTime: 60_000,
  });
}

function invalidateLedgerCaches(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['transactions'] });
  void qc.invalidateQueries({ queryKey: ['accounts'] });
  void qc.invalidateQueries({ queryKey: ['budgets'] });
  void qc.invalidateQueries({ queryKey: ['splits'] });
  void qc.invalidateQueries({ queryKey: ['goals'] });
  void qc.invalidateQueries({ queryKey: ['debts'] });
  void qc.invalidateQueries({ queryKey: ['networth'] });
  void qc.invalidateQueries({ queryKey: ['mcp', 'audit'] });
}

export function useTestAiProvider() {
  return useMutation({
    mutationFn: async (input: {
      provider: WebLlmProviderId;
      apiKey?: string;
      model?: string;
      baseUrl?: string;
    }) => {
      const res = await api.post<{ data: { ok: boolean; provider: string; model: string; reply: string } }>(
        '/ai/test',
        input,
      );
      return res.data.data;
    },
  });
}

export function useRunAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      provider: WebLlmProviderId;
      apiKey?: string;
      model?: string;
      baseUrl?: string;
      messages: Array<{ role: 'user' | 'assistant'; content: string }>;
      writePolicy: AiWritePolicy;
      writeMode: AiWriteMode;
    }) => {
      const res = await api.post<{ data: AiAgentTurnResponse }>('/ai/agent', input);
      return res.data.data;
    },
    onSuccess: (data) => {
      if (data.executedTools.some((t) => t.access === 'write:transactions' && !t.isError)) {
        invalidateLedgerCaches(qc);
      }
    },
  });
}

export function useExecuteAiTool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      tool: string;
      arguments: Record<string, unknown>;
      writeMode: AiWriteMode;
    }) => {
      const res = await api.post<{ data: ExecutedToolTrace }>('/ai/tools/execute', input);
      return res.data.data;
    },
    onSuccess: (data) => {
      if (!data.isError && data.access === 'write:transactions') {
        invalidateLedgerCaches(qc);
      }
    },
  });
}
