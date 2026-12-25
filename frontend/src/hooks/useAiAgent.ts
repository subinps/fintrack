import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateLedgerCaches, qk } from '../lib/query-keys';
import api, { getAccessToken } from '../lib/api';

export type WebLlmProviderId =
  | 'gemini'
  | 'openrouter'
  | 'nvidia'
  | 'openai'
  | 'anthropic'
  | 'openai_compatible';
export type AiWritePolicy = 'CONFIRM' | 'AUTO';
export type AiWriteMode = 'DRAFT' | 'DIRECT';

export interface WebProviderPreset {
  id: WebLlmProviderId;
  label: string;
  shortLabel?: string;
  defaultModel: string;
  defaultVisionModel?: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  supportsBaseUrl: boolean;
  defaultBaseUrl?: string;
  keyUrl?: string;
  keyPortalLabel?: string;
  hint: string;
}

export interface WebProviderModelInfo {
  id: string;
  label: string;
  description?: string;
  supportsImage: boolean;
  supportsTools: boolean;
  isFree?: boolean;
  isPreset?: boolean;
}

export interface AiImageAttachment {
  mimeType: string;
  base64: string;
  dataUrl?: string;
  name?: string;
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
  label?: string;
  access: 'read' | 'write:transactions';
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
}

export interface SuggestedAccountSpec {
  name: string;
  type: 'EXPENSE' | 'INCOME' | 'ASSET' | 'LIABILITY' | 'EQUITY';
  subType?: string;
  openingBalance?: number;
  reason?: string;
}

export interface PendingWriteConfirmation {
  kind: 'overdraft' | 'large';
  field: string;
  message: string;
  warnings?: Array<{ accountId?: number; accountName?: string; balanceAfterPaise?: string }>;
}

export interface PendingWriteAction {
  id: string;
  tool: string;
  label?: string;
  arguments: Record<string, unknown>;
  description?: string;
  needsAccountSelection?: boolean;
  confirmation?: PendingWriteConfirmation;
  suggestedAccounts?: SuggestedAccountSpec[];
  followUpAction?: {
    tool: string;
    label: string;
    arguments: Record<string, unknown>;
  };
}

export interface MemoryMutation {
  action: 'save' | 'delete';
  text: string;
}

export interface AiAgentTurnResponse {
  reply: string;
  provider: WebLlmProviderId;
  model: string;
  executedTools: ExecutedToolTrace[];
  pendingActions: PendingWriteAction[];
  memoryOperations?: MemoryMutation[];
}

export interface StoredProviderEntry {
  apiKey: string;
  hasApiKey?: boolean;
  maskedApiKey?: string;
  model: string;
  visionModel: string;
  baseUrl: string;
}

export interface StoredCustomProvider extends StoredProviderEntry {
  id: string;
  name: string;
}

export interface StoredAiAgentConfig {
  provider: WebLlmProviderId;
  activeCustomProviderId?: string | null;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  entries: Record<WebLlmProviderId, StoredProviderEntry>;
  customProviders?: StoredCustomProvider[];
}

export interface SyncedAiSettings extends StoredAiAgentConfig {
  memories: string[];
  updatedAt?: string;
  /** Server probe verdict on save: READY only when the provider answered. */
  status?: 'READY' | 'SAVED_UNVERIFIED';
  providerHealth?: {
    ok?: boolean;
    message?: string;
    provider?: string;
    model?: string;
    checkedAt?: string;
  };
}

const STORAGE_KEY = 'fynd_ai_agent_config';
const LEGACY_THREAD_STORAGE_KEY = 'fynd_ai_thread';
const LEGACY_MEMORIES_STORAGE_KEY = 'fynd_ai_memories';

let inMemoryAiThread: AiChatItem[] | null = null;
let inMemoryAiMemories: string[] = [];

export interface AiChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: AiImageAttachment[];
  executedTools?: ExecutedToolTrace[];
  pendingActions?: PendingWriteAction[];
  memoryOperations?: MemoryMutation[];
  resolvedIds?: string[];
  skippedIds?: string[];
  postedDraftIds?: number[];
}

export const INITIAL_AI_MESSAGES: AiChatItem[] = [
  {
    id: 'welcome',
    role: 'assistant',
    content:
      'Ask fynd.money AI to record expenses, check safe-to-spend, or summarize your books using your connected API key.',
  },
];

export interface AiChatSessionSnapshot {
  messages: AiChatItem[];
  inFlight: boolean;
  liveStatus: string;
  lastError: string | null;
  draft: string;
  pendingImages: AiImageAttachment[];
}

const aiChatListeners = new Set<() => void>();
let aiChatState: AiChatSessionSnapshot = {
  messages: INITIAL_AI_MESSAGES,
  inFlight: false,
  liveStatus: 'Understanding your request…',
  lastError: null,
  draft: '',
  pendingImages: [],
};

function notifyAiChat(): void {
  aiChatListeners.forEach((fn) => fn());
}

function setAiChatState(patch: Partial<AiChatSessionSnapshot>): void {
  aiChatState = { ...aiChatState, ...patch };
  notifyAiChat();
}

export function subscribeAiChat(listener: () => void): () => void {
  aiChatListeners.add(listener);
  return () => {
    aiChatListeners.delete(listener);
  };
}

export function getAiChatSnapshot(): AiChatSessionSnapshot {
  return aiChatState;
}

export function setAiChatDraft(draft: string): void {
  if (aiChatState.draft === draft) return;
  setAiChatState({ draft });
}

export function setAiChatPendingImages(
  next: AiImageAttachment[] | ((prev: AiImageAttachment[]) => AiImageAttachment[]),
): void {
  const value = typeof next === 'function' ? next(aiChatState.pendingImages) : next;
  setAiChatState({ pendingImages: value.slice(0, 3) });
}

export function clearAiChatError(): void {
  if (aiChatState.lastError === null) return;
  setAiChatState({ lastError: null });
}

export function updateAiChatMessages(
  updater: AiChatItem[] | ((prev: AiChatItem[]) => AiChatItem[]),
): AiChatItem[] {
  const next = typeof updater === 'function' ? updater(aiChatState.messages) : updater;
  saveAiThread(next);
  setAiChatState({ messages: next });
  return next;
}

export function resetAiChatSession(): void {
  saveAiThread(INITIAL_AI_MESSAGES);
  setAiChatState({
    messages: INITIAL_AI_MESSAGES,
    lastError: null,
    draft: '',
    pendingImages: [],
  });
}

export function loadAiThread(): AiChatItem[] {
  if (aiChatState.messages.length > 0) return aiChatState.messages;
  return inMemoryAiThread && inMemoryAiThread.length > 0 ? inMemoryAiThread : INITIAL_AI_MESSAGES;
}

export function saveAiThread(items: AiChatItem[]): void {
  const compact = items.slice(-40).map((item) =>
    item.images?.length
      ? {
          ...item,
          images: item.images.map((img) => ({ mimeType: img.mimeType, base64: '', name: img.name })),
        }
      : item,
  );
  inMemoryAiThread = compact;
  try {
    sessionStorage.removeItem(LEGACY_THREAD_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadStoredMemories(): string[] {
  return inMemoryAiMemories;
}

export function saveStoredMemories(memories: string[]): string[] {
  const clean = Array.from(new Set(memories.map((m) => m.trim()).filter(Boolean))).slice(0, 30);
  inMemoryAiMemories = clean;
  try {
    localStorage.removeItem(LEGACY_MEMORIES_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return clean;
}

export function applyMemoryMutations(current: string[], ops?: MemoryMutation[]): string[] {
  if (!ops?.length) return current;
  let next = [...current];
  for (const op of ops) {
    const text = op.text.trim();
    if (!text) continue;
    if (op.action === 'save') {
      if (text.toLowerCase().startsWith('default paying account:')) {
        next = next.filter((m) => !m.toLowerCase().startsWith('default paying account:'));
      }
      if (!next.some((m) => m.toLowerCase() === text.toLowerCase())) {
        next.push(text);
      }
    } else if (op.action === 'delete') {
      const needle = text.toLowerCase();
      next = next.filter((m) => !m.toLowerCase().includes(needle));
    }
  }
  return saveStoredMemories(next);
}

export const DEFAULT_WEB_PROVIDERS: WebProviderPreset[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    defaultModel: 'gemini-3.8-flash',
    defaultVisionModel: 'gemini-3.8-flash',
    suggestedModels: ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite'],
    requiresApiKey: true,
    supportsBaseUrl: false,
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPortalLabel: 'Get Gemini API key',
    hint: 'Recommended: fast tool calling & native receipt vision with free Google AI Studio keys.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    defaultModel: 'openrouter/free',
    defaultVisionModel: 'openrouter/free',
    suggestedModels: [
      'openrouter/free',
      'nvidia/nemotron-3.5-super-vl:free',
      'openai/gpt-4.1-mini',
      'anthropic/claude-sonnet-4',
      'deepseek/deepseek-chat-v3-0324',
    ],
    requiresApiKey: true,
    supportsBaseUrl: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    keyPortalLabel: 'Get OpenRouter key',
    hint: 'Free Router (text & vision) + hundreds of free & paid models with one key. Visit openrouter.ai → Keys → Create Key (starts with sk-or-v1-…).',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    shortLabel: 'NVIDIA',
    defaultModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    defaultVisionModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    suggestedModels: [
      'nvidia/nemotron-3.5-super-vl-120b-a12b',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/nemotron-3-ultra-550b-a55b',
      'qwen/qwen4-35b-a3b',
      'google/gemma-3-12b-it',
    ],
    requiresApiKey: true,
    supportsBaseUrl: false,
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    keyPortalLabel: 'Get NVIDIA NIM key',
    hint: 'Fast hosted Nemotron, Qwen & Gemma models via integrate.api.nvidia.com.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    shortLabel: 'OpenAI',
    defaultModel: 'gpt-4.1-mini',
    defaultVisionModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'o4-mini'],
    requiresApiKey: true,
    supportsBaseUrl: false,
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPortalLabel: 'OpenAI API keys',
    hint: 'OpenAI Chat Completions with native tool calling & vision.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultVisionModel: 'claude-sonnet-4-20250514',
    suggestedModels: [
      'claude-sonnet-4-20250514',
      'claude-opus-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    requiresApiKey: true,
    supportsBaseUrl: false,
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPortalLabel: 'Anthropic Console',
    hint: 'Claude Messages API with native tool use & vision.',
  },
  {
    id: 'openai_compatible',
    label: 'Custom / Self-Hosted',
    shortLabel: 'Custom API',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultVisionModel: 'llama-3.2-90b-vision-preview',
    suggestedModels: ['llama-3.3-70b-versatile', 'deepseek-chat', 'deepseek-reasoner', 'qwen2.5:7b'],
    requiresApiKey: false,
    supportsBaseUrl: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    hint: 'Groq, DeepSeek, Together, Mistral, LM Studio, or local Ollama endpoints.',
  },
];

export function defaultStoredAiConfig(): StoredAiAgentConfig {
  return {
    provider: 'gemini',
    writePolicy: 'AUTO',
    writeMode: 'DRAFT',
    entries: {
      gemini: {
        apiKey: '',
        hasApiKey: false,
        model: 'gemini-3.8-flash',
        visionModel: 'gemini-3.8-flash',
        baseUrl: '',
      },
      openrouter: {
        apiKey: '',
        hasApiKey: false,
        model: 'openrouter/free',
        visionModel: 'openrouter/free',
        baseUrl: 'https://openrouter.ai/api/v1',
      },
      nvidia: {
        apiKey: '',
        hasApiKey: false,
        model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        visionModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        baseUrl: 'https://integrate.api.nvidia.com/v1',
      },
      openai: {
        apiKey: '',
        hasApiKey: false,
        model: 'gpt-4.1-mini',
        visionModel: 'gpt-4.1-mini',
        baseUrl: '',
      },
      anthropic: {
        apiKey: '',
        hasApiKey: false,
        model: 'claude-sonnet-4-20250514',
        visionModel: 'claude-sonnet-4-20250514',
        baseUrl: '',
      },
      openai_compatible: {
        apiKey: '',
        hasApiKey: false,
        model: 'llama-3.3-70b-versatile',
        visionModel: 'llama-3.2-90b-vision-preview',
        baseUrl: 'https://api.groq.com/openai/v1',
      },
    },
  };
}

const RETIRED_NVIDIA_MODELS = new Set([
  'meta/llama-3.3-70b-instruct',
  'nvidia/llama-3.1-nemotron-70b-instruct',
  'deepseek-ai/deepseek-r1',
  'nvidia/llama-3.2-90b-vision-instruct',
  'qwen/qwen2.5-72b-instruct',
]);

function normalizeNvidiaEntry(entry: StoredProviderEntry): StoredProviderEntry {
  const fallback = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
  return {
    ...entry,
    model: !entry.model?.trim() || RETIRED_NVIDIA_MODELS.has(entry.model.trim()) ? fallback : entry.model,
    visionModel:
      !entry.visionModel?.trim() || RETIRED_NVIDIA_MODELS.has(entry.visionModel.trim())
        ? fallback
        : entry.visionModel,
  };
}

function stripEntrySecrets(entry: StoredProviderEntry): StoredProviderEntry {
  return {
    apiKey: '',
    hasApiKey: Boolean(entry.hasApiKey || entry.apiKey?.trim()),
    maskedApiKey: entry.maskedApiKey ?? '',
    model: entry.model,
    visionModel: entry.visionModel,
    baseUrl: entry.baseUrl,
  };
}

export function createWebCustomProviderId(): string {
  return `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function stripCustomEntrySecrets(entry: StoredCustomProvider): StoredCustomProvider {
  return {
    id: entry.id,
    name: (entry.name || 'Custom API').trim().slice(0, 60) || 'Custom API',
    ...stripEntrySecrets(entry),
  };
}

export function loadStoredAiConfig(): StoredAiAgentConfig {
  const base = defaultStoredAiConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...base, customProviders: [], activeCustomProviderId: null };
    const parsed = JSON.parse(raw) as Partial<StoredAiAgentConfig>;
    const provider =
      parsed.provider && parsed.provider in base.entries ? parsed.provider : base.provider;
    const writeMode: AiWriteMode = parsed.writeMode === 'DIRECT' ? 'DIRECT' : 'DRAFT';
    const writePolicy: AiWritePolicy =
      parsed.writePolicy === 'CONFIRM'
        ? 'CONFIRM'
        : parsed.writePolicy === 'AUTO'
          ? 'AUTO'
          : writeMode === 'DRAFT'
            ? 'AUTO'
            : 'CONFIRM';
    const legacyCustom = stripEntrySecrets({
      ...base.entries.openai_compatible,
      ...(parsed.entries?.openai_compatible ?? {}),
    });
    const rawCustom = Array.isArray(parsed.customProviders)
      ? parsed.customProviders
          .filter((c): c is StoredCustomProvider => Boolean(c && typeof c === 'object' && c.id))
          .slice(0, 20)
          .map(stripCustomEntrySecrets)
      : [];
    const customProviders =
      rawCustom.length > 0
        ? rawCustom
        : legacyCustom.baseUrl?.trim() || legacyCustom.hasApiKey
          ? [{ id: 'custom_default', name: 'Custom API', ...legacyCustom }]
          : [];
    const activeCustomProviderId =
      parsed.activeCustomProviderId && customProviders.some((c) => c.id === parsed.activeCustomProviderId)
        ? parsed.activeCustomProviderId
        : (customProviders[0]?.id ?? null);
    return {
      provider,
      activeCustomProviderId,
      writePolicy,
      writeMode,
      entries: {
        gemini: stripEntrySecrets({ ...base.entries.gemini, ...(parsed.entries?.gemini ?? {}) }),
        openrouter: stripEntrySecrets({ ...base.entries.openrouter, ...(parsed.entries?.openrouter ?? {}) }),
        nvidia: normalizeNvidiaEntry(stripEntrySecrets({ ...base.entries.nvidia, ...(parsed.entries?.nvidia ?? {}) })),
        openai: stripEntrySecrets({ ...base.entries.openai, ...(parsed.entries?.openai ?? {}) }),
        anthropic: stripEntrySecrets({ ...base.entries.anthropic, ...(parsed.entries?.anthropic ?? {}) }),
        openai_compatible: legacyCustom,
      },
      customProviders,
    };
  } catch {
    return { ...base, customProviders: [], activeCustomProviderId: null };
  }
}

export function saveStoredAiConfig(config: StoredAiAgentConfig): void {
  try {
    const customProviders = (config.customProviders ?? []).slice(0, 20).map(stripCustomEntrySecrets);
    const activeCustomProviderId =
      config.activeCustomProviderId && customProviders.some((c) => c.id === config.activeCustomProviderId)
        ? config.activeCustomProviderId
        : (customProviders[0]?.id ?? null);
    const sanitized: StoredAiAgentConfig = {
      provider: config.provider,
      activeCustomProviderId,
      writePolicy: config.writePolicy,
      writeMode: config.writeMode,
      entries: {
        gemini: stripEntrySecrets(config.entries.gemini),
        openrouter: stripEntrySecrets(config.entries.openrouter),
        nvidia: stripEntrySecrets(config.entries.nvidia),
        openai: stripEntrySecrets(config.entries.openai),
        anthropic: stripEntrySecrets(config.entries.anthropic),
        openai_compatible: stripEntrySecrets(config.entries.openai_compatible),
      },
      customProviders,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

let aiSessionEpoch = 0;
let activeAiAbortController: AbortController | null = null;

export function clearStoredAiState(): void {
  aiSessionEpoch += 1;
  activeAiAbortController?.abort();
  activeAiAbortController = null;
  inMemoryAiThread = null;
  inMemoryAiMemories = [];
  aiChatState = {
    messages: INITIAL_AI_MESSAGES,
    inFlight: false,
    liveStatus: 'Understanding your request…',
    lastError: null,
    draft: '',
    pendingImages: [],
  };
  notifyAiChat();
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_MEMORIES_STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_THREAD_STORAGE_KEY);
  } catch {
    // ignore storage errors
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

export function useSyncedAiSettings() {
  return useQuery<SyncedAiSettings | null>({
    queryKey: ['ai', 'settings'],
    queryFn: async () => {
      const res = await api.get<{ data: SyncedAiSettings | null }>('/ai/settings');
      return res.data.data ?? null;
    },
    staleTime: 60_000,
  });
}

export function useSaveSyncedAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SyncedAiSettings) => {
      const preparedEntries = Object.fromEntries(
        Object.entries(input.entries).map(([k, entry]) => [
          k,
          {
            apiKey: entry.apiKey.trim() ? entry.apiKey.trim() : entry.hasApiKey ? '__KEEP__' : '',
            model: entry.model,
            visionModel: entry.visionModel,
            baseUrl: entry.baseUrl,
          },
        ]),
      );
      const preparedCustom = (input.customProviders ?? []).slice(0, 20).map((entry) => ({
        id: entry.id,
        name: entry.name.trim() || 'Custom API',
        apiKey: entry.apiKey.trim() ? entry.apiKey.trim() : entry.hasApiKey ? '__KEEP__' : '',
        model: entry.model,
        visionModel: entry.visionModel,
        baseUrl: entry.baseUrl,
      }));
      const res = await api.put<{ data: SyncedAiSettings }>('/ai/settings', {
        provider: input.provider,
        activeCustomProviderId: input.activeCustomProviderId ?? null,
        writePolicy: input.writePolicy,
        writeMode: input.writeMode,
        entries: preparedEntries,
        customProviders: preparedCustom,
        memories: input.memories,
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      qc.setQueryData(['ai', 'settings'], data);
    },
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

function invalidateAiLedgerCaches(qc: ReturnType<typeof useQueryClient>) {
  invalidateLedgerCaches(qc);
  void qc.invalidateQueries({ queryKey: qk.mcpAudit() });
}

export function useListAiModels() {
  return useMutation({
    mutationFn: async (input: {
      provider: WebLlmProviderId;
      customProviderId?: string;
      apiKey?: string;
      baseUrl?: string;
    }) => {
      const res = await api.post<{
        data: { models: WebProviderModelInfo[]; source: 'live' | 'preset'; error?: string };
      }>('/ai/models', input);
      return res.data.data;
    },
  });
}

export function useTestAiProvider() {
  return useMutation({
    mutationFn: async (input: {
      provider: WebLlmProviderId;
      customProviderId?: string;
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

export interface RunAiAgentInput {
  provider: WebLlmProviderId;
  customProviderId?: string;
  apiKey?: string;
  model?: string;
  visionModel?: string;
  baseUrl?: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    images?: Array<{ mimeType: string; base64: string }>;
  }>;
  memories?: string[];
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  onStatus?: (text: string) => void;
  signal?: AbortSignal;
}

async function executeAiAgentStream({ onStatus, signal, ...payload }: RunAiAgentInput): Promise<AiAgentTurnResponse> {
  const base = (api.defaults.baseURL || '/api').replace(/\/+$/, '');
  const token = getAccessToken();

  const response = await fetch(`${base}/ai/agent/stream`, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (response.status === 401 || !response.body) {
    // Fall back to axios so automatic refresh-token retry handles expired access tokens.
    // Disable the default 30s axios deadline since multi-turn agent calls can exceed it.
    const res = await api.post<{ data: AiAgentTurnResponse }>('/ai/agent', payload, { signal, timeout: 0 });
    return res.data.data;
  }

  if (!response.ok) {
    const errJson = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errJson?.error || `Request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: AiAgentTurnResponse | null = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const event = JSON.parse(line) as
        | { type: 'status'; text: string }
        | { type: 'result'; data: AiAgentTurnResponse }
        | { type: 'error'; error: string };
      if (event.type === 'status') {
        onStatus?.(event.text);
      } else if (event.type === 'error') {
        throw new Error(event.error);
      } else if (event.type === 'result') {
        finalResult = event.data;
      }
    }
  }

  if (buffer.trim()) {
    const event = JSON.parse(buffer.trim()) as
      | { type: 'result'; data: AiAgentTurnResponse }
      | { type: 'error'; error: string };
    if (event.type === 'error') throw new Error(event.error);
    if (event.type === 'result') finalResult = event.data;
  }

  if (!finalResult) {
    throw new Error('No response received from AI agent');
  }
  return finalResult;
}

/**
 * Runs an AI chat turn at module scope so minimizing/closing the drawer or switching
 * between Drawer and full AI tab never drops the assistant reply or live status.
 */
export async function runAiAgentTurnInBackground(params: {
  queryClient: ReturnType<typeof useQueryClient>;
  userItem: AiChatItem;
  initialStatus: string;
  clearComposer: boolean;
  payload: Omit<RunAiAgentInput, 'onStatus' | 'messages'>;
  onMemoriesSaved?: (nextMemories: string[]) => void;
}): Promise<{ ok: boolean; error?: string }> {
  if (aiChatState.inFlight) {
    return { ok: false, error: 'A response is already in progress.' };
  }

  const nextThread = [...aiChatState.messages, params.userItem];
  saveAiThread(nextThread);
  setAiChatState({
    messages: nextThread,
    inFlight: true,
    liveStatus: params.initialStatus,
    lastError: null,
    ...(params.clearComposer ? { draft: '', pendingImages: [] } : {}),
  });

  const apiMessages = nextThread
    .filter((item) => item.id !== 'welcome')
    .map((item, idx, list) => {
      const isLatestUser = idx === list.length - 1 && item.role === 'user';
      const attachedImages = item.images?.filter((img) => Boolean(img.base64)) ?? [];
      if (!isLatestUser && attachedImages.length > 0) {
        const marker = `[${attachedImages.length} prior receipt image${attachedImages.length === 1 ? '' : 's'} omitted from follow-up]`;
        return {
          role: item.role,
          content: item.content ? `${item.content}\n${marker}` : marker,
        };
      }
      return {
        role: item.role,
        content: item.content,
        ...(attachedImages.length > 0
          ? {
              images: attachedImages.map((img) => ({ mimeType: img.mimeType, base64: img.base64 })),
            }
          : {}),
      };
    });

  const turnEpoch = aiSessionEpoch;
  const controller = new AbortController();
  activeAiAbortController = controller;

  try {
    const result = await executeAiAgentStream({
      ...params.payload,
      messages: apiMessages,
      signal: controller.signal,
      onStatus: (statusText) => {
        if (turnEpoch === aiSessionEpoch) setAiChatState({ liveStatus: statusText });
      },
    });

    if (turnEpoch !== aiSessionEpoch) {
      return { ok: false, error: 'Session ended' };
    }

    if (result.executedTools.some((t) => t.access === 'write:transactions' && !t.isError)) {
      invalidateAiLedgerCaches(params.queryClient);
    }

    if (result.memoryOperations?.length) {
      const nextMemories = applyMemoryMutations(inMemoryAiMemories, result.memoryOperations);
      params.onMemoriesSaved?.(nextMemories);
    }

    const assistantMsg: AiChatItem = {
      id: `a_${Date.now()}`,
      role: 'assistant',
      content: result.reply,
      executedTools: result.executedTools,
      pendingActions: result.pendingActions,
      memoryOperations: result.memoryOperations,
      resolvedIds: [],
      skippedIds: [],
    };
    const finalMessages = [...aiChatState.messages, assistantMsg];
    saveAiThread(finalMessages);
    setAiChatState({ messages: finalMessages, inFlight: false, lastError: null });
    return { ok: true };
  } catch (error) {
    if (turnEpoch !== aiSessionEpoch) {
      return { ok: false, error: 'Session ended' };
    }
    const msg =
      (error as { response?: { data?: { error?: string } }; message?: string })?.response?.data?.error ??
      (error instanceof Error ? error.message : 'AI request failed');
    const errorMsg: AiChatItem = {
      id: `e_${Date.now()}`,
      role: 'assistant',
      content: `Error: ${msg}`,
    };
    const finalMessages = [...aiChatState.messages, errorMsg];
    saveAiThread(finalMessages);
    setAiChatState({ messages: finalMessages, inFlight: false, lastError: msg });
    return { ok: false, error: msg };
  } finally {
    if (activeAiAbortController === controller) {
      activeAiAbortController = null;
    }
  }
}

export function useRunAiAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: executeAiAgentStream,
    onSuccess: (data) => {
      if (data.executedTools.some((t) => t.access === 'write:transactions' && !t.isError)) {
        invalidateAiLedgerCaches(qc);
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
        invalidateAiLedgerCaches(qc);
      }
    },
  });
}
