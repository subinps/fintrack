import api from '../lib/api';
import * as SecureStore from '../lib/secureStore';

export type CloudProviderId =
  | 'gemini'
  | 'openrouter'
  | 'nvidia'
  | 'openai'
  | 'anthropic'
  | 'openai_compatible';
export type AiEngineId = CloudProviderId;
export type AiWritePolicy = 'CONFIRM' | 'AUTO';
export type AiWriteMode = 'DRAFT' | 'DIRECT';

export interface CloudProviderPreset {
  id: CloudProviderId;
  label: string;
  shortLabel: string;
  defaultModel: string;
  defaultVisionModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  supportsBaseUrl: boolean;
  defaultBaseUrl?: string;
  keyUrl: string;
  keyPortalLabel: string;
  howToGetKey: string[];
  hint: string;
}

export const CLOUD_PROVIDER_PRESETS: CloudProviderPreset[] = [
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
    keyPortalLabel: 'Get free Gemini key',
    howToGetKey: [
      'Open Google AI Studio and sign in with Google.',
      'Tap "Create API key" (free tier works great for personal finance).',
      'Copy the key starting with AIza… and paste it below.',
    ],
    hint: 'Recommended: fast, generous free tier via Google AI Studio.',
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
    howToGetKey: [
      'Open openrouter.ai and sign in (Google, GitHub, or email works - free account).',
      'Tap your profile menu → Keys (or open openrouter.ai/keys) → Create Key.',
      'Give it a name like "fynd.money" (optional: set a credit cap, or leave it at $0 to use free models only).',
      'Copy the key starting with sk-or-v1-… right away (shown once) and paste it below.',
      'Keep openrouter/free selected to automatically route both chat and receipts to available free models - no Base URL needed.',
    ],
    hint: 'Free Router (text & vision) + live model catalog with one key.',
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
    howToGetKey: [
      'Sign in at build.nvidia.com and open API Keys.',
      'Generate a key starting with nvapi-… and paste it below.',
      'Tap Fetch models to load all active NIM text & vision models.',
    ],
    hint: 'Fast hosted Nemotron, Qwen & Gemma models on build.nvidia.com.',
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
    keyPortalLabel: 'Open OpenAI API keys',
    howToGetKey: [
      'Sign in to platform.openai.com and open API Keys.',
      'Click "Create new secret key" (requires API billing balance).',
      'Copy the sk-… key and paste it below.',
    ],
    hint: 'Uses OpenAI Chat Completions.',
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
    keyPortalLabel: 'Open Anthropic Console',
    howToGetKey: [
      'Sign in to console.anthropic.com -> API Keys.',
      'Tap "Create Key", name it fynd.money, and copy it.',
      'Paste the sk-ant-… key below.',
    ],
    hint: 'Uses Anthropic Messages API.',
  },
  {
    id: 'openai_compatible',
    label: 'Custom / OpenAI-Compatible',
    shortLabel: 'Custom API',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultVisionModel: 'llama-3.2-90b-vision-preview',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'deepseek-chat',
      'deepseek-reasoner',
      'qwen2.5:7b',
    ],
    requiresApiKey: false,
    supportsBaseUrl: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    keyPortalLabel: 'Get Groq / Host key',
    howToGetKey: [
      'Choose any OpenAI-compatible host (Groq, DeepSeek, Together, Ollama).',
      'Copy the Base URL (ending in /v1) and API key from your host.',
      'Tap Fetch models to load all available text & vision models.',
    ],
    hint: 'Groq, DeepSeek, Together, Mistral, LM Studio, or Ollama.',
  },
];

export interface CustomAiProvider {
  id: string;
  name: string;
  apiKey: string;
  model: string;
  visionModel: string;
  baseUrl: string;
}

export const KEEP_KEY_SENTINEL = '__KEEP__';

export interface SyncedKeyMeta {
  hasApiKey: boolean;
  maskedApiKey: string;
}

interface StoredSyncedKeyMeta {
  entries: Partial<Record<CloudProviderId, SyncedKeyMeta>>;
  custom: Record<string, SyncedKeyMeta>;
}

export interface AiEngineConfig {
  provider: AiEngineId;
  providerLabel?: string;
  customProviderId?: string | null;
  apiKey: string;
  /** True when the encrypted key is stored on the server (never returned in plaintext). */
  hasServerKey?: boolean;
  /** Redacted preview from the server, e.g. "AIza••••9x2k". */
  maskedApiKey?: string;
  model: string;
  visionModel: string;
  baseUrl: string;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
}

export function isAiConfigReady(
  config: Pick<AiEngineConfig, 'provider' | 'apiKey' | 'baseUrl' | 'hasServerKey'>,
): boolean {
  const preset = getCloudProviderPreset(config.provider);
  if (!preset.requiresApiKey) return Boolean(config.baseUrl.trim());
  return Boolean(config.apiKey.trim() || config.hasServerKey);
}

export interface ProviderModelInfo {
  id: string;
  label: string;
  description?: string;
  supportsImage: boolean;
  supportsTools?: boolean;
  isFree?: boolean;
  isPreset?: boolean;
}

export interface AgentToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  access: 'read' | 'write:transactions';
}

export interface AgentToolCallItem {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Gemini 3.x thought signature returned alongside functionCall parts; must be echoed verbatim. */
  thoughtSignature?: string;
}

export interface AgentImageAttachment {
  uri: string;
  mimeType: string;
  base64: string;
  name?: string;
  size?: number;
}

export interface AgentChatTurnMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: AgentImageAttachment[];
  toolCallId?: string;
  toolName?: string;
  toolCalls?: AgentToolCallItem[];
}

const PROVIDER_STORAGE_KEY = 'ai_parser_mode';
const CLOUD_PROVIDER_STORAGE_KEY = 'ai_cloud_provider';
const WRITE_POLICY_KEY = 'ai_write_policy';
const WRITE_MODE_KEY = 'ai_write_mode';
const MEMORIES_KEY = 'ai_memories';
const LEGACY_GEMINI_KEY = 'gemini_api_key';
const CUSTOM_PROVIDERS_KEY = 'ai_custom_providers';
const ACTIVE_CUSTOM_PROVIDER_KEY = 'ai_active_custom_provider_id';
const SYNCED_KEY_META_KEY = 'ai_synced_key_meta_v1';

const keyForProvider = (provider: CloudProviderId) => `ai_key_${provider}`;
const modelForProvider = (provider: CloudProviderId) => `ai_model_${provider}`;
const visionModelForProvider = (provider: CloudProviderId) => `ai_vision_model_${provider}`;
const baseUrlForProvider = (provider: CloudProviderId) => `ai_base_url_${provider}`;

export const ALL_AI_SECURE_KEYS = [
  PROVIDER_STORAGE_KEY,
  CLOUD_PROVIDER_STORAGE_KEY,
  WRITE_POLICY_KEY,
  WRITE_MODE_KEY,
  MEMORIES_KEY,
  LEGACY_GEMINI_KEY,
  CUSTOM_PROVIDERS_KEY,
  ACTIVE_CUSTOM_PROVIDER_KEY,
  SYNCED_KEY_META_KEY,
  ...(['gemini', 'openrouter', 'nvidia', 'openai', 'anthropic', 'openai_compatible'] as CloudProviderId[]).flatMap((p) => [
    keyForProvider(p),
    modelForProvider(p),
    visionModelForProvider(p),
    baseUrlForProvider(p),
  ]),
];

export function createCustomProviderId(): string {
  return `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeCustomProvider(raw: Partial<CustomAiProvider> & { id?: string }): CustomAiProvider {
  const preset = getCloudProviderPreset('openai_compatible');
  return {
    id: (raw.id || createCustomProviderId()).trim(),
    name: (raw.name || 'Custom API').trim().slice(0, 60) || 'Custom API',
    apiKey: (raw.apiKey ?? '').trim(),
    model: (raw.model ?? preset.defaultModel).trim() || preset.defaultModel,
    visionModel: (raw.visionModel ?? preset.defaultVisionModel).trim() || preset.defaultVisionModel,
    baseUrl: (raw.baseUrl ?? preset.defaultBaseUrl ?? '').trim(),
  };
}

function dedupeCustomProviders(items: CustomAiProvider[]): CustomAiProvider[] {
  const seen = new Set<string>();
  const out: CustomAiProvider[] = [];
  for (const item of items) {
    const key = `${item.name.trim().toLowerCase()}::${item.baseUrl.trim().replace(/\/+$/, '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function getCustomProviders(): Promise<CustomAiProvider[]> {
  try {
    const raw = await SecureStore.getItemAsync(CUSTOM_PROVIDERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return dedupeCustomProviders(
          parsed
            .filter((item): item is Partial<CustomAiProvider> => Boolean(item && typeof item === 'object'))
            .slice(0, 20)
            .map(normalizeCustomProvider),
        );
      }
    }
  } catch {
    // Fall back to migrating legacy single openai_compatible entry
  }
  const legacy = await getProviderCredentials('openai_compatible');
  if (legacy.baseUrl.trim() || legacy.apiKey.trim()) {
    return [
      normalizeCustomProvider({
        id: 'custom_default',
        name: 'Custom API',
        ...legacy,
      }),
    ];
  }
  return [];
}

export async function getActiveCustomProviderId(): Promise<string | null> {
  const saved = await SecureStore.getItemAsync(ACTIVE_CUSTOM_PROVIDER_KEY);
  return saved?.trim() || null;
}

export async function setActiveCustomProviderId(
  id: string | null,
  options?: { skipSync?: boolean },
): Promise<void> {
  if (id) {
    await SecureStore.setItemAsync(ACTIVE_CUSTOM_PROVIDER_KEY, id);
    const list = await getCustomProviders();
    const match = list.find((item) => item.id === id);
    if (match) {
      await writeProviderCredentialsLocal('openai_compatible', match);
    }
  } else {
    await SecureStore.deleteItemAsync(ACTIVE_CUSTOM_PROVIDER_KEY).catch(() => undefined);
  }
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
}

async function saveCustomProvidersLocal(
  list: CustomAiProvider[],
  activeId: string | null,
): Promise<{ list: CustomAiProvider[]; activeId: string | null }> {
  const normalized = list.slice(0, 20).map(normalizeCustomProvider);
  const resolvedActive =
    activeId && normalized.some((c) => c.id === activeId)
      ? activeId
      : (normalized[0]?.id ?? null);
  await SecureStore.setItemAsync(CUSTOM_PROVIDERS_KEY, JSON.stringify(normalized));
  if (resolvedActive) {
    await SecureStore.setItemAsync(ACTIVE_CUSTOM_PROVIDER_KEY, resolvedActive);
    const activeItem = normalized.find((c) => c.id === resolvedActive);
    if (activeItem) {
      await writeProviderCredentialsLocal('openai_compatible', activeItem);
    }
  } else {
    await SecureStore.deleteItemAsync(ACTIVE_CUSTOM_PROVIDER_KEY).catch(() => undefined);
  }
  return { list: normalized, activeId: resolvedActive };
}

async function readSyncedKeyMeta(): Promise<StoredSyncedKeyMeta> {
  try {
    const raw = await SecureStore.getItemAsync(SYNCED_KEY_META_KEY);
    if (!raw) return { entries: {}, custom: {} };
    const parsed = JSON.parse(raw) as Partial<StoredSyncedKeyMeta>;
    return {
      entries: parsed?.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
      custom: parsed?.custom && typeof parsed.custom === 'object' ? parsed.custom : {},
    };
  } catch {
    return { entries: {}, custom: {} };
  }
}

async function writeSyncedKeyMeta(meta: StoredSyncedKeyMeta): Promise<void> {
  await SecureStore.setItemAsync(SYNCED_KEY_META_KEY, JSON.stringify(meta));
}

export async function getSyncedKeyMeta(
  provider: CloudProviderId,
  customProviderId?: string | null,
): Promise<SyncedKeyMeta> {
  const meta = await readSyncedKeyMeta();
  if (provider === 'openai_compatible' && customProviderId) {
    return meta.custom[customProviderId] ?? { hasApiKey: false, maskedApiKey: '' };
  }
  return meta.entries[provider] ?? { hasApiKey: false, maskedApiKey: '' };
}

export async function upsertCustomProvider(
  item: CustomAiProvider,
  options?: { makeActive?: boolean; skipSync?: boolean },
): Promise<CustomAiProvider[]> {
  const current = await getCustomProviders();
  const prevMatch = current.find((c) => c.id === item.id);
  const rawKey = item.apiKey.trim();
  const isKeep = rawKey === KEEP_KEY_SENTINEL;
  const clean = normalizeCustomProvider({
    ...item,
    apiKey: isKeep ? (prevMatch?.apiKey ?? '') : rawKey,
  });
  if (!isKeep) {
    const meta = await readSyncedKeyMeta();
    if (clean.apiKey) {
      meta.custom[clean.id] = { hasApiKey: true, maskedApiKey: meta.custom[clean.id]?.maskedApiKey ?? '' };
    } else {
      delete meta.custom[clean.id];
    }
    await writeSyncedKeyMeta(meta);
  }
  const idx = current.findIndex((c) => c.id === clean.id);
  const next = idx >= 0 ? current.map((c, i) => (i === idx ? clean : c)) : [...current, clean];
  const prevActive = await getActiveCustomProviderId();
  const nextActive = options?.makeActive ? clean.id : (prevActive ?? clean.id);
  const saved = await saveCustomProvidersLocal(next, nextActive);
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
  return saved.list;
}

export async function deleteCustomProvider(
  id: string,
  options?: { skipSync?: boolean },
): Promise<{ list: CustomAiProvider[]; activeId: string | null }> {
  const current = await getCustomProviders();
  const next = current.filter((c) => c.id !== id);
  const prevActive = await getActiveCustomProviderId();
  const saved = await saveCustomProvidersLocal(next, prevActive === id ? null : prevActive);
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
  return saved;
}

export interface MobileMemoryMutation {
  action: 'save' | 'delete';
  text: string;
}

export async function getAiMemories(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 40);
  } catch {
    return [];
  }
}

export async function saveAiMemories(
  memories: string[],
  options?: { skipSync?: boolean },
): Promise<string[]> {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of memories) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(clean);
    if (unique.length >= 40) break;
  }
  await SecureStore.setItemAsync(MEMORIES_KEY, JSON.stringify(unique));
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
  return unique;
}

export async function applyMobileMemoryMutations(
  operations: MobileMemoryMutation[],
): Promise<string[]> {
  if (!operations.length) return getAiMemories();
  let next = [...(await getAiMemories())];
  for (const op of operations) {
    const clean = (op.text || '').trim();
    if (!clean) continue;
    const needle = clean.toLowerCase();
    if (op.action === 'delete') {
      next = next.filter(
        (m) => m.toLowerCase() !== needle && !m.toLowerCase().includes(needle),
      );
    } else {
      const idx = next.findIndex((m) => {
        const lower = m.toLowerCase();
        if (lower === needle) return true;
        if (
          needle.startsWith('default paying account:') &&
          lower.startsWith('default paying account:')
        ) {
          return true;
        }
        return false;
      });
      if (idx >= 0) {
        next[idx] = clean;
      } else {
        next.push(clean);
      }
    }
  }
  return saveAiMemories(next);
}

export function getCloudProviderPreset(provider: CloudProviderId): CloudProviderPreset {
  return CLOUD_PROVIDER_PRESETS.find((item) => item.id === provider) ?? CLOUD_PROVIDER_PRESETS[0];
}

export async function getActiveAiEngine(): Promise<AiEngineId> {
  const [saved, savedCloud] = await Promise.all([
    SecureStore.getItemAsync(PROVIDER_STORAGE_KEY),
    SecureStore.getItemAsync(CLOUD_PROVIDER_STORAGE_KEY),
  ]);
  const candidate = saved === 'local' ? savedCloud : saved;
  if (
    candidate === 'gemini' ||
    candidate === 'openrouter' ||
    candidate === 'nvidia' ||
    candidate === 'openai' ||
    candidate === 'anthropic' ||
    candidate === 'openai_compatible'
  ) {
    return candidate;
  }
  return 'gemini';
}

export async function setActiveAiEngine(
  provider: AiEngineId,
  options?: { skipSync?: boolean },
): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(PROVIDER_STORAGE_KEY, provider),
    SecureStore.setItemAsync(CLOUD_PROVIDER_STORAGE_KEY, provider),
  ]);
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
}

const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';
const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
]);

function normalizeGeminiModel(model: string | undefined): string {
  const trimmed = (model ?? '').trim();
  if (!trimmed || RETIRED_GEMINI_MODELS.has(trimmed)) return GEMINI_DEFAULT_MODEL;
  return trimmed;
}

const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const RETIRED_NVIDIA_MODELS = new Set([
  'meta/llama-3.3-70b-instruct',
  'nvidia/llama-3.1-nemotron-70b-instruct',
  'deepseek-ai/deepseek-r1',
  'nvidia/llama-3.2-90b-vision-instruct',
  'qwen/qwen2.5-72b-instruct',
]);
const NON_CHAT_NVIDIA_MODEL_RE =
  /(embed|retriever|rerank|guard|safety-guard|video-detector|nvclip|translate|gliner|ising-calibration)/i;

function normalizeNvidiaModel(model: string | undefined): string {
  const trimmed = (model ?? '').trim();
  if (!trimmed || RETIRED_NVIDIA_MODELS.has(trimmed)) return NVIDIA_DEFAULT_MODEL;
  return trimmed;
}

export async function getProviderCredentials(provider: CloudProviderId): Promise<{
  apiKey: string;
  model: string;
  visionModel: string;
  baseUrl: string;
}> {
  const preset = getCloudProviderPreset(provider);
  const [storedKey, storedModel, storedVisionModel, storedUrl, legacyGemini] = await Promise.all([
    SecureStore.getItemAsync(keyForProvider(provider)),
    SecureStore.getItemAsync(modelForProvider(provider)),
    SecureStore.getItemAsync(visionModelForProvider(provider)),
    SecureStore.getItemAsync(baseUrlForProvider(provider)),
    provider === 'gemini' ? SecureStore.getItemAsync(LEGACY_GEMINI_KEY) : Promise.resolve(null),
  ]);

  const rawModel = (storedModel ?? preset.defaultModel).trim() || preset.defaultModel;
  const rawVision =
    (storedVisionModel ?? preset.defaultVisionModel).trim() || preset.defaultVisionModel;
  return {
    apiKey: (storedKey ?? legacyGemini ?? '').trim(),
    model:
      provider === 'nvidia'
        ? normalizeNvidiaModel(rawModel)
        : provider === 'gemini'
          ? normalizeGeminiModel(rawModel)
          : rawModel,
    visionModel:
      provider === 'nvidia'
        ? normalizeNvidiaModel(rawVision)
        : provider === 'gemini'
          ? normalizeGeminiModel(rawVision)
          : rawVision,
    baseUrl: (storedUrl ?? preset.defaultBaseUrl ?? '').trim(),
  };
}

async function writeProviderCredentialsLocal(
  provider: CloudProviderId,
  values: { apiKey?: string; model?: string; visionModel?: string; baseUrl?: string },
): Promise<void> {
  const preset = getCloudProviderPreset(provider);
  const ops: Promise<void>[] = [];

  if (values.apiKey !== undefined) {
    const cleanKey = values.apiKey.trim();
    ops.push(SecureStore.setItemAsync(keyForProvider(provider), cleanKey));
    if (provider === 'gemini') {
      ops.push(SecureStore.setItemAsync(LEGACY_GEMINI_KEY, cleanKey));
    }
  }
  if (values.model !== undefined) {
    ops.push(
      SecureStore.setItemAsync(modelForProvider(provider), values.model.trim() || preset.defaultModel),
    );
  }
  if (values.visionModel !== undefined) {
    ops.push(
      SecureStore.setItemAsync(
        visionModelForProvider(provider),
        values.visionModel.trim() || preset.defaultVisionModel,
      ),
    );
  }
  if (values.baseUrl !== undefined) {
    ops.push(
      SecureStore.setItemAsync(baseUrlForProvider(provider), values.baseUrl.trim()),
    );
  }
  await Promise.all(ops);
}

export async function saveProviderCredentials(
  provider: CloudProviderId,
  values: { apiKey?: string; model?: string; visionModel?: string; baseUrl?: string },
  options?: { skipSync?: boolean },
): Promise<void> {
  const incomingKey = values.apiKey !== undefined ? values.apiKey.trim() : undefined;
  const isKeep = incomingKey === KEEP_KEY_SENTINEL;
  await writeProviderCredentialsLocal(provider, {
    ...values,
    apiKey: isKeep ? undefined : values.apiKey,
  });
  if (incomingKey !== undefined && !isKeep) {
    const meta = await readSyncedKeyMeta();
    if (incomingKey) {
      meta.entries[provider] = { hasApiKey: true, maskedApiKey: meta.entries[provider]?.maskedApiKey ?? '' };
    } else {
      delete meta.entries[provider];
    }
    await writeSyncedKeyMeta(meta);
  }
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
}

export async function getAiAgentPreferences(): Promise<{
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
}> {
  const [policy, mode] = await Promise.all([
    SecureStore.getItemAsync(WRITE_POLICY_KEY),
    SecureStore.getItemAsync(WRITE_MODE_KEY),
  ]);
  const writeMode: AiWriteMode = mode === 'DIRECT' ? 'DIRECT' : 'DRAFT';
  const writePolicy: AiWritePolicy =
    policy === 'CONFIRM'
      ? 'CONFIRM'
      : policy === 'AUTO'
        ? 'AUTO'
        : writeMode === 'DRAFT'
          ? 'AUTO'
          : 'CONFIRM';
  return {
    writePolicy,
    writeMode,
  };
}

export async function setAiAgentPreferences(
  prefs: {
    writePolicy?: AiWritePolicy;
    writeMode?: AiWriteMode;
  },
  options?: { skipSync?: boolean },
): Promise<void> {
  const ops: Promise<void>[] = [];
  if (prefs.writePolicy) ops.push(SecureStore.setItemAsync(WRITE_POLICY_KEY, prefs.writePolicy));
  if (prefs.writeMode) ops.push(SecureStore.setItemAsync(WRITE_MODE_KEY, prefs.writeMode));
  await Promise.all(ops);
  if (!options?.skipSync) {
    void pushAiSettingsToServer();
  }
}

export interface SyncedAiSettingsPayload {
  provider: CloudProviderId;
  activeCustomProviderId?: string | null;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  entries: Record<
    CloudProviderId,
    {
      apiKey: string;
      hasApiKey?: boolean;
      maskedApiKey?: string;
      model: string;
      visionModel?: string;
      baseUrl: string;
    }
  >;
  customProviders?: Array<{
    id: string;
    name: string;
    apiKey: string;
    hasApiKey?: boolean;
    maskedApiKey?: string;
    model: string;
    visionModel?: string;
    baseUrl: string;
  }>;
  memories: string[];
  updatedAt?: string;
}

const CLOUD_PROVIDERS: readonly CloudProviderId[] = [
  'gemini',
  'openrouter',
  'nvidia',
  'openai',
  'anthropic',
  'openai_compatible',
];

async function isSyncSupported(): Promise<boolean> {
  const mode = await SecureStore.getItemAsync('app_mode');
  if (mode === 'local') return false;
  const token = await SecureStore.getItemAsync('accessToken');
  return Boolean(token);
}

async function collectLocalCloudSettings(): Promise<SyncedAiSettingsPayload> {
  const [
    provider,
    activeCustomProviderId,
    prefs,
    memories,
    customProviders,
    meta,
    gemini,
    openrouter,
    nvidia,
    openai,
    anthropic,
    openaiCompatible,
  ] = await Promise.all([
    getActiveAiEngine(),
    getActiveCustomProviderId(),
    getAiAgentPreferences(),
    getAiMemories(),
    getCustomProviders(),
    readSyncedKeyMeta(),
    getProviderCredentials('gemini'),
    getProviderCredentials('openrouter'),
    getProviderCredentials('nvidia'),
    getProviderCredentials('openai'),
    getProviderCredentials('anthropic'),
    getProviderCredentials('openai_compatible'),
  ]);

  const packEntry = (
    p: CloudProviderId,
    entry: { apiKey: string; model: string; visionModel?: string; baseUrl: string },
  ) => ({
    ...entry,
    apiKey: entry.apiKey.trim()
      ? entry.apiKey.trim()
      : meta.entries[p]?.hasApiKey
        ? KEEP_KEY_SENTINEL
        : '',
  });

  const packedCustom = customProviders.map((c) => ({
    ...c,
    apiKey: c.apiKey.trim()
      ? c.apiKey.trim()
      : meta.custom[c.id]?.hasApiKey
        ? KEEP_KEY_SENTINEL
        : '',
  }));

  const activeCustom =
    packedCustom.find((c) => c.id === activeCustomProviderId) ?? packedCustom[0] ?? null;

  return {
    provider,
    activeCustomProviderId: activeCustom?.id ?? null,
    writePolicy: prefs.writePolicy,
    writeMode: prefs.writeMode,
    entries: {
      gemini: packEntry('gemini', gemini),
      openrouter: packEntry('openrouter', openrouter),
      nvidia: packEntry('nvidia', nvidia),
      openai: packEntry('openai', openai),
      anthropic: packEntry('anthropic', anthropic),
      openai_compatible: activeCustom
        ? {
            apiKey: activeCustom.apiKey,
            model: activeCustom.model,
            visionModel: activeCustom.visionModel,
            baseUrl: activeCustom.baseUrl,
          }
        : packEntry('openai_compatible', openaiCompatible),
    },
    customProviders: packedCustom,
    memories,
  };
}

/** Upload local BYOK keys, models, safety rules & memories to encrypted server storage (when signed in). */
export async function pushAiSettingsToServer(): Promise<void> {
  try {
    if (!(await isSyncSupported())) return;
    const payload = await collectLocalCloudSettings();
    await api.put('/ai/settings', payload);
  } catch {
    // Best-effort sync; local SecureStore remains valid if offline
  }
}

/** Pull encrypted AI settings from the fynd.money server into local SecureStore (or seed server on first sync). */
export async function syncAiSettingsFromServer(): Promise<{ synced: boolean }> {
  try {
    if (!(await isSyncSupported())) return { synced: false };
    const res = await api.get<{ data: SyncedAiSettingsPayload | null }>('/ai/settings');
    const remote = res.data?.data ?? null;

    if (!remote) {
      const local = await collectLocalCloudSettings();
      const hasLocal =
        local.memories.length > 0 ||
        Object.values(local.entries).some((entry) => Boolean(entry.apiKey.trim()));
      if (hasLocal) {
        await api.put('/ai/settings', local);
      }
      return { synced: false };
    }

    const nextMeta = await readSyncedKeyMeta();
    for (const p of CLOUD_PROVIDERS) {
      const entry = remote.entries?.[p];
      if (entry) {
        const nextEntry = { ...entry };
        const existing = await getProviderCredentials(p);
        if (!nextEntry.apiKey?.trim() && existing.apiKey.trim()) {
          nextEntry.apiKey = existing.apiKey;
        }
        await writeProviderCredentialsLocal(p, nextEntry);
        if (entry.hasApiKey || Boolean(nextEntry.apiKey?.trim())) {
          nextMeta.entries[p] = {
            hasApiKey: true,
            maskedApiKey: entry.maskedApiKey || nextMeta.entries[p]?.maskedApiKey || '',
          };
        } else if (entry.hasApiKey === false) {
          delete nextMeta.entries[p];
        }
      }
    }
    if (Array.isArray(remote.customProviders) && remote.customProviders.length > 0) {
      const localCustom = await getCustomProviders();
      const localById = new Map(localCustom.map((item) => [item.id, item]));
      const mergedCustom = remote.customProviders.map((entry) => {
        const localMatch = localById.get(entry.id);
        const resolvedKey = entry.apiKey?.trim() ? entry.apiKey : (localMatch?.apiKey ?? '');
        if (entry.hasApiKey || Boolean(resolvedKey.trim())) {
          nextMeta.custom[entry.id] = {
            hasApiKey: true,
            maskedApiKey: entry.maskedApiKey || nextMeta.custom[entry.id]?.maskedApiKey || '',
          };
        } else if (entry.hasApiKey === false) {
          delete nextMeta.custom[entry.id];
        }
        return normalizeCustomProvider({
          id: entry.id,
          name: entry.name,
          apiKey: resolvedKey,
          model: entry.model,
          visionModel: entry.visionModel,
          baseUrl: entry.baseUrl,
        });
      });
      await saveCustomProvidersLocal(mergedCustom, remote.activeCustomProviderId ?? null);
    }
    await writeSyncedKeyMeta(nextMeta);
    await SecureStore.setItemAsync(CLOUD_PROVIDER_STORAGE_KEY, remote.provider);
    await SecureStore.setItemAsync(PROVIDER_STORAGE_KEY, remote.provider);
    await setAiAgentPreferences(
      {
        writePolicy: remote.writePolicy,
        writeMode: remote.writeMode,
      },
      { skipSync: true },
    );
    await saveAiMemories(remote.memories ?? [], { skipSync: true });
    return { synced: true };
  } catch {
    return { synced: false };
  }
}

export async function getActiveAiConfig(): Promise<AiEngineConfig> {
  const [provider, prefs, meta] = await Promise.all([
    getActiveAiEngine(),
    getAiAgentPreferences(),
    readSyncedKeyMeta(),
  ]);
  if (provider === 'openai_compatible') {
    const [list, activeId] = await Promise.all([getCustomProviders(), getActiveCustomProviderId()]);
    const match = list.find((c) => c.id === activeId) ?? list[0];
    if (match) {
      const customMeta = meta.custom[match.id];
      return {
        provider,
        providerLabel: match.name,
        customProviderId: match.id,
        apiKey: match.apiKey,
        hasServerKey: Boolean(customMeta?.hasApiKey),
        maskedApiKey: customMeta?.maskedApiKey ?? '',
        model: match.model,
        visionModel: match.visionModel,
        baseUrl: match.baseUrl,
        ...prefs,
      };
    }
  }
  const creds = await getProviderCredentials(provider);
  const entryMeta = meta.entries[provider];
  return {
    provider,
    ...creds,
    hasServerKey: Boolean(entryMeta?.hasApiKey),
    maskedApiKey: entryMeta?.maskedApiKey ?? '',
    ...prefs,
  };
}

const GEMINI_ALLOWED_SCHEMA_KEYS = new Set([
  'type',
  'format',
  'title',
  'description',
  'nullable',
  'enum',
  'maxItems',
  'minItems',
  'properties',
  'required',
  'minProperties',
  'maxProperties',
  'minLength',
  'maxLength',
  'pattern',
  'example',
  'items',
  'minimum',
  'maximum',
  'propertyOrdering',
]);

function sanitizeGeminiSchema(node: unknown): Record<string, unknown> {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    return { type: 'object', properties: {} };
  }
  const source = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'type' && Array.isArray(value)) {
      const nonNull = value.filter((item) => item !== 'null');
      out.type = typeof nonNull[0] === 'string' ? nonNull[0] : 'string';
      if (value.includes('null')) out.nullable = true;
      continue;
    }
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        props[propName] = sanitizeGeminiSchema(propSchema);
      }
      out.properties = props;
      continue;
    }
    if (key === 'items' && value && typeof value === 'object') {
      out.items = sanitizeGeminiSchema(value);
      continue;
    }
    if ((key === 'anyOf' || key === 'oneOf') && Array.isArray(value)) {
      const first = value.find(
        (entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type !== 'null',
      );
      if (first) {
        Object.assign(out, sanitizeGeminiSchema(first));
        if (
          value.some(
            (entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type === 'null',
          )
        ) {
          out.nullable = true;
        }
      }
      continue;
    }
    if (key === 'exclusiveMinimum' && typeof value === 'number') {
      if (out.minimum === undefined && source.minimum === undefined) out.minimum = value;
      continue;
    }
    if (key === 'exclusiveMaximum' && typeof value === 'number') {
      if (out.maximum === undefined && source.maximum === undefined) out.maximum = value;
      continue;
    }
    if (key === 'const' && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')) {
      out.enum = [String(value)];
      if (!out.type) out.type = 'string';
      continue;
    }
    if (!GEMINI_ALLOWED_SCHEMA_KEYS.has(key)) continue;
    out[key] = value;
  }

  if (Array.isArray(out.enum)) {
    out.enum = out.enum.map((v) => String(v));
    if (out.type !== 'string') out.type = 'string';
  }
  if (Array.isArray(out.required) && out.properties && typeof out.properties === 'object') {
    const propKeys = new Set(Object.keys(out.properties as Record<string, unknown>));
    const filtered = out.required.filter((k): k is string => typeof k === 'string' && propKeys.has(k));
    if (filtered.length > 0) out.required = filtered;
    else delete out.required;
  }
  return out;
}

function safeParseArgs(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

export function normalizeImageMimeType(mime?: string): string {
  const lower = (mime || '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (
    lower === 'image/jpeg' ||
    lower === 'image/png' ||
    lower === 'image/webp' ||
    lower === 'image/gif'
  ) {
    return lower;
  }
  return 'image/jpeg';
}

export function isImageUnsupportedError(message: string): boolean {
  return /no endpoints found that support image input|does not support image|image input is not supported|vision is not supported|unknown variant.*image_url|expected a string.*content|multimodal/i.test(
    message,
  );
}

/**
 * Generic upstream/provider failures (e.g. OpenRouter's "Provider returned
 * error" 502 wrapper, rate limits, overloads). These say nothing about the
 * request itself, so another model/endpoint may well succeed.
 */
export function isGenericProviderError(message: string): boolean {
  return /provider returned error|no endpoints found|upstream|overloaded|rate.?limit|temporarily unavailable|service unavailable|bad gateway|gateway timeout|timed? ?out|HTTP (429|500|502|503|504)\b/i.test(
    message,
  );
}

interface OpenRouterModelEntry {
  id: string;
  supportsImage: boolean;
  supportsTools: boolean;
  isFree: boolean;
}

let openRouterModelsCache: { at: number; items: OpenRouterModelEntry[] } | null = null;

const TEXT_TIMEOUT_MS = 90_000;
const IMAGE_TIMEOUT_MS = 180_000;
const AUTONOMOUS_TIMEOUT_MS = 180_000;
export const MAX_AI_IMAGE_BASE64_BYTES = 7_000_000;

export function isUserCancelledError(message: string): boolean {
  return /request cancelled/i.test(message);
}

function isNetworkOrTimeoutError(message: string): boolean {
  return /timed? ?out|request cancelled|network request failed|failed to fetch|network error|too large|payload/i.test(
    message,
  );
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeHostFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'AI provider';
  }
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return;
  }
  if (signal.aborted) {
    const cancelErr = new Error('Request cancelled.');
    cancelErr.name = 'AbortError';
    throw cancelErr;
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const cancelErr = new Error('Request cancelled.');
      cancelErr.name = 'AbortError';
      reject(cancelErr);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = TEXT_TIMEOUT_MS,
  context?: { label?: string; payloadBytes?: number },
): Promise<Response> {
  const externalSignal = init.signal ?? undefined;
  const { signal: _ignored, ...restInit } = init;
  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      controller.abort();
    };

    if (externalSignal) {
      if (externalSignal.aborted) {
        const err = new Error('Request cancelled.');
        err.name = 'AbortError';
        throw err;
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      // Do NOT set `redirect: 'error'` on React Native Android (OkHttp/Hermes
      // throws opaque `TypeError: Network request failed` across providers).
      return await fetch(url, {
        ...restInit,
        signal: controller.signal,
      });
    } catch (err) {
      if (externalSignal?.aborted) {
        const cancelErr = new Error('Request cancelled.');
        cancelErr.name = 'AbortError';
        throw cancelErr;
      }
      const errName = err instanceof Error && err.name ? err.name : 'Error';
      const rawMsg = err instanceof Error ? err.message : String(err ?? '');
      const rawCause = rawMsg ? `${errName}: ${rawMsg}` : errName;
      const isAbort =
        timedOut ||
        (err instanceof Error && err.name === 'AbortError') ||
        /\babort(ed)?\b/i.test(rawMsg);
      const label = context?.label || safeHostFromUrl(url);
      const secs = Math.round(timeoutMs / 1000);
      if (isAbort) {
        const sizeHint =
          context?.payloadBytes && context.payloadBytes >= 1_500_000
            ? ` (payload ${formatMb(context.payloadBytes)})`
            : '';
        const wrapped = new Error(
          `Request timed out after ${secs}s waiting for ${label}${sizeHint}. Vision models can be slow on large receipts - retry, crop the photo, or switch to a faster model like Gemini 3.8 Flash.`,
        ) as Error & { rawCause?: string };
        wrapped.rawCause = rawCause;
        throw wrapped;
      }
      const isTransientNetwork =
        err instanceof TypeError ||
        /network request failed|failed to fetch|network error|connection reset|econnreset|etimedout/i.test(rawMsg);
      if (isTransientNetwork) {
        if (attempt + 1 < maxAttempts) {
          clearTimeout(timer);
          if (externalSignal) {
            externalSignal.removeEventListener('abort', onExternalAbort);
          }
          await sleepWithAbort(800, externalSignal);
          continue;
        }
        const sizeHint =
          context?.payloadBytes && context.payloadBytes >= 1_500_000
            ? ` (image payload is ${formatMb(context.payloadBytes)} - try a smaller or cropped photo)`
            : '';
        const wrapped = new Error(
          `Network request failed while reaching ${label}${sizeHint}. Check your internet connection and try again.`,
        ) as Error & { rawCause?: string };
        wrapped.rawCause = rawCause;
        throw wrapped;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw new Error('Network request failed.');
}

export function validateMobileProviderBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid Base URL for your OpenAI-compatible provider.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Provider Base URL must not contain embedded credentials.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Provider Base URL must start with http:// or https://.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const isLocalHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '10.0.2.2' ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);
  if (parsed.protocol === 'http:' && !isLocalHost) {
    throw new Error('Provider Base URL must use https:// for remote hosts.');
  }
  if (
    host === 'metadata' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal') ||
    host.startsWith('169.254.') ||
    host.startsWith('100.64.') ||
    host.startsWith('fe80:') ||
    host.includes('ffff:a9fe:')
  ) {
    throw new Error('Provider Base URL points to a restricted metadata address.');
  }
  return parsed.toString().replace(/\/+$/, '');
}

async function fetchOpenRouterVisionModels(
  preferFree: boolean,
  needsTools: boolean,
  excludeModel: string,
): Promise<string[]> {
  const staticFallbacks = ['openrouter/free', 'nvidia/nemotron-3.5-super-vl:free', 'openai/gpt-4.1-mini'];
  let entries: OpenRouterModelEntry[] = [];

  if (openRouterModelsCache && Date.now() - openRouterModelsCache.at < 10 * 60 * 1000) {
    entries = openRouterModelsCache.items;
  } else {
    try {
      const res = await fetchWithTimeout('https://openrouter.ai/api/v1/models', {}, 15_000);
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{
            id?: string;
            architecture?: { input_modalities?: unknown; modality?: string };
            supported_parameters?: unknown;
            pricing?: { prompt?: string | number };
          }>;
        };
        entries = (json.data ?? [])
          .filter((item): item is NonNullable<typeof item> & { id: string } => Boolean(item?.id))
          .map((item) => {
            const modalities = Array.isArray(item.architecture?.input_modalities)
              ? item.architecture!.input_modalities.map(String)
              : [];
            const modalityStr = String(item.architecture?.modality ?? '').toLowerCase();
            const paramsList = Array.isArray(item.supported_parameters)
              ? item.supported_parameters.map(String)
              : [];
            const promptPrice = Number(item.pricing?.prompt ?? '1');
            return {
              id: item.id,
              supportsImage: modalities.includes('image') || modalityStr.includes('image'),
              supportsTools: paramsList.includes('tools'),
              isFree: item.id.endsWith(':free') || (Number.isFinite(promptPrice) && promptPrice === 0),
            };
          });
        openRouterModelsCache = { at: Date.now(), items: entries };
      }
    } catch {
      // Fall back to known vision models below
    }
  }

  const visionMatches = entries
    .filter((entry) => entry.id !== excludeModel && entry.supportsImage && (!needsTools || entry.supportsTools))
    .sort((a, b) => {
      if (preferFree && a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      const aPreferred = staticFallbacks.indexOf(a.id);
      const bPreferred = staticFallbacks.indexOf(b.id);
      if (aPreferred !== -1 || bPreferred !== -1) {
        if (aPreferred === -1) return 1;
        if (bPreferred === -1) return -1;
        return aPreferred - bPreferred;
      }
      return 0;
    })
    .map((entry) => entry.id);

  const combined = preferFree
    ? [...visionMatches, ...staticFallbacks]
    : [...staticFallbacks, ...visionMatches];

  return Array.from(new Set(combined)).filter((id) => id !== excludeModel).slice(0, 4);
}

/**
 * Turn a provider error body into a diagnosable message. OpenRouter wraps
 * upstream failures as { error: { message: "Provider returned error",
 * metadata: { raw, provider_name } } } - the actionable detail lives in
 * metadata.raw, so surface it (bounded) instead of the generic wrapper.
 */
export function formatProviderError(status: number, text: string): string {
  if (!text) return `HTTP ${status}`;
  try {
    const json = JSON.parse(text) as {
      error?:
        | string
        | {
            message?: string;
            metadata?: { raw?: unknown; provider_name?: unknown };
          };
      message?: string;
    };
    if (typeof json.error === 'string') return json.error;
    if (json.error && typeof json.error === 'object') {
      const base = json.error.message ?? json.message;
      const metadata = json.error.metadata;
      const raw =
        typeof metadata?.raw === 'string'
          ? metadata.raw
          : metadata?.raw != null
            ? JSON.stringify(metadata.raw)
            : '';
      const providerName =
        typeof metadata?.provider_name === 'string' ? metadata.provider_name : '';
      if (base) {
        const detail = [providerName ? `via ${providerName}` : '', raw ? raw.slice(0, 240) : '']
          .filter(Boolean)
          .join(': ');
        return detail ? `${base} (HTTP ${status}, ${detail})` : `${base} (HTTP ${status})`;
      }
    }
    if (json.message) return json.message;
  } catch {
    // plain text
  }
  return text.slice(0, 240);
}

async function readProviderError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  return formatProviderError(res.status, text);
}

/**
 * Direct client-side LLM turn (used in offline Local Mode and local-device notification parsing).
 */
export async function callCloudProviderDirect(params: {
  provider: CloudProviderId;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  messages: AgentChatTurnMessage[];
  tools?: AgentToolDef[];
  autonomous?: boolean;
  signal?: AbortSignal;
}): Promise<{ text: string; toolCalls: AgentToolCallItem[]; model: string }> {
  const preset = getCloudProviderPreset(params.provider);
  const model = (params.model || preset.defaultModel).trim();
  const apiKey = params.apiKey.trim();
  const tools = params.tools ?? [];

  if (preset.requiresApiKey && !apiKey) {
    throw new Error(`Add your ${preset.label} API key in AI settings.`);
  }

  let totalImageBase64Bytes = 0;
  let hasImages = false;
  for (const msg of params.messages) {
    for (const img of msg.images ?? []) {
      if (!img.base64) continue;
      hasImages = true;
      totalImageBase64Bytes += img.base64.length;
    }
  }
  if (totalImageBase64Bytes > MAX_AI_IMAGE_BASE64_BYTES) {
    throw new Error(
      `Receipt images are too large (${formatMb(totalImageBase64Bytes)} encoded). Remove an image or attach a smaller/cropped photo and try again.`,
    );
  }
  const requestTimeoutMs = hasImages
    ? IMAGE_TIMEOUT_MS
    : params.autonomous
      ? AUTONOMOUS_TIMEOUT_MS
      : TEXT_TIMEOUT_MS;
  const fetchCtx = {
    label: `${preset.shortLabel} (${model})`,
    payloadBytes: totalImageBase64Bytes || undefined,
  };

  if (params.provider === 'gemini') {
    const systemText = params.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n')
      .trim();

    const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
    for (const msg of params.messages) {
      if (msg.role === 'system') continue;
      if (msg.role === 'user') {
        const userParts: Array<Record<string, unknown>> = [];
        if (msg.content.trim()) userParts.push({ text: msg.content });
        for (const img of msg.images ?? []) {
          if (!img.base64) continue;
          userParts.push({
            inlineData: {
              mimeType: normalizeImageMimeType(img.mimeType),
              data: img.base64,
            },
          });
        }
        if (userParts.length === 0) userParts.push({ text: 'Inspect the attached image.' });
        contents.push({ role: 'user', parts: userParts });
      } else if (msg.role === 'assistant') {
        const parts: Array<Record<string, unknown>> = [];
        if (msg.content) parts.push({ text: msg.content });
        for (const call of msg.toolCalls ?? []) {
          parts.push({
            functionCall: { name: call.name, args: call.arguments },
            ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
          });
        }
        if (parts.length > 0) contents.push({ role: 'model', parts });
      } else if (msg.role === 'tool') {
        let parsedResp: unknown = msg.content;
        try {
          parsedResp = JSON.parse(msg.content);
        } catch {
          parsedResp = { result: msg.content };
        }
        const responsePart: Record<string, unknown> = {
          functionResponse: {
            name: msg.toolName || 'tool',
            response:
              typeof parsedResp === 'object' && parsedResp !== null && !Array.isArray(parsedResp)
                ? parsedResp
                : { result: parsedResp },
          },
        };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && prev.parts.every((p) => 'functionResponse' in p)) {
          prev.parts.push(responsePart);
        } else {
          contents.push({ role: 'user', parts: [responsePart] });
        }
      }
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig: { temperature: 0.2 },
    };
    if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
    if (tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: sanitizeGeminiSchema(tool.inputSchema),
          })),
        },
      ];
    }

    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: params.signal,
      },
      requestTimeoutMs,
      fetchCtx,
    );
    if (!res.ok) throw new Error(`Gemini error: ${await readProviderError(res)}`);
    const payload = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            thoughtSignature?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const textParts: string[] = [];
    const toolCalls: AgentToolCallItem[] = [];
    parts.forEach((part, idx) => {
      if (part.text?.trim()) textParts.push(part.text);
      if (part.functionCall?.name) {
        toolCalls.push({
          id: `gem_${Date.now()}_${idx}`,
          name: part.functionCall.name,
          arguments: safeParseArgs(part.functionCall.args),
          ...(typeof part.thoughtSignature === 'string' && part.thoughtSignature
            ? { thoughtSignature: part.thoughtSignature }
            : {}),
        });
      }
    });
    return { text: textParts.join('\n').trim(), toolCalls, model };
  }

  if (params.provider === 'anthropic') {
    const systemText = params.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n')
      .trim();
    const mapped: Array<{ role: 'user' | 'assistant'; content: Array<Record<string, unknown>> | string }> = [];
    for (const msg of params.messages) {
      if (msg.role === 'system') continue;
      if (msg.role === 'user') {
        if (msg.images?.length) {
          const blocks: Array<Record<string, unknown>> = [];
          for (const img of msg.images) {
            if (!img.base64) continue;
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: normalizeImageMimeType(img.mimeType),
                data: img.base64,
              },
            });
          }
          blocks.push({
            type: 'text',
            text: msg.content.trim() || 'Inspect this image and extract any transaction details or ask clarifying questions.',
          });
          mapped.push({ role: 'user', content: blocks });
        } else {
          mapped.push({ role: 'user', content: msg.content });
        }
      } else if (msg.role === 'assistant') {
        const blocks: Array<Record<string, unknown>> = [];
        if (msg.content) blocks.push({ type: 'text', text: msg.content });
        for (const call of msg.toolCalls ?? []) {
          blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments ?? {} });
        }
        if (blocks.length > 0) mapped.push({ role: 'assistant', content: blocks });
      } else if (msg.role === 'tool') {
        const block = { type: 'tool_result', tool_use_id: msg.toolCallId || 'tool', content: msg.content };
        const prev = mapped[mapped.length - 1];
        if (prev && prev.role === 'user' && Array.isArray(prev.content)) prev.content.push(block);
        else mapped.push({ role: 'user', content: [block] });
      }
    }
    const body: Record<string, unknown> = { model, max_tokens: 1024, messages: mapped };
    if (systemText) body.system = systemText;
    if (tools.length > 0) {
      body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
    }
    const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: params.signal,
    }, requestTimeoutMs, fetchCtx);
    if (!res.ok) throw new Error(`Anthropic error: ${await readProviderError(res)}`);
    const payload = (await res.json()) as {
      content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
    };
    const texts: string[] = [];
    const toolCalls: AgentToolCallItem[] = [];
    for (const block of payload.content ?? []) {
      if (block.type === 'text' && block.text) texts.push(block.text);
      if (block.type === 'tool_use' && block.name) {
        toolCalls.push({
          id: block.id || `ant_${Date.now()}_${toolCalls.length}`,
          name: block.name,
          arguments: safeParseArgs(block.input),
        });
      }
    }
    return { text: texts.join('\n').trim(), toolCalls, model };
  }

  const base =
    params.provider === 'openai'
      ? 'https://api.openai.com/v1'
      : params.provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1'
        : params.provider === 'nvidia'
          ? 'https://integrate.api.nvidia.com/v1'
          : validateMobileProviderBaseUrl(params.baseUrl || preset.defaultBaseUrl || '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const mappedMessages = params.messages.map((msg) => {
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      return {
        role: 'assistant',
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) },
        })),
      };
    }
    if (msg.role === 'tool') {
      return { role: 'tool', tool_call_id: msg.toolCallId || 'tool', content: msg.content };
    }
    if (msg.role === 'user' && msg.images?.length) {
      const parts: Array<Record<string, unknown>> = [
        {
          type: 'text',
          text: msg.content.trim() || 'Inspect this image and extract any transaction details or ask clarifying questions.',
        },
      ];
      for (const img of msg.images) {
        if (!img.base64) continue;
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${normalizeImageMimeType(img.mimeType)};base64,${img.base64}` },
        });
      }
      return { role: 'user', content: parts };
    }
    return { role: msg.role, content: msg.content };
  });

  const isOpenRouterHost = base.toLowerCase().includes('openrouter.ai');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (isOpenRouterHost) {
    headers['HTTP-Referer'] = 'https://fynd.money';
    headers['X-Title'] = 'fynd.money';
  }

  const invokeOpenAiCompatible = async (targetModel: string, includeTools = true) => {
    const body: Record<string, unknown> = {
      model: targetModel,
      messages: mappedMessages,
      temperature: 0.2,
    };
    if (includeTools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      }));
      body.tool_choice = 'auto';
    }
    const res = await fetchWithTimeout(
      endpoint,
      { method: 'POST', headers, body: JSON.stringify(body), signal: params.signal },
      requestTimeoutMs,
      { label: `${preset.shortLabel} (${targetModel})`, payloadBytes: totalImageBase64Bytes || undefined },
    );
    if (!res.ok) {
      return { ok: false as const, status: res.status, error: await readProviderError(res) };
    }
    const payload = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };
    return { ok: true as const, payload, model: targetModel };
  };

  const effectiveModel = params.provider === 'nvidia' ? normalizeNvidiaModel(model) : model;
  let attempt = await invokeOpenAiCompatible(effectiveModel);
  if (
    !attempt.ok &&
    params.provider === 'nvidia' &&
    (attempt.status === 404 || attempt.status === 410) &&
    effectiveModel !== NVIDIA_DEFAULT_MODEL
  ) {
    const retry = await invokeOpenAiCompatible(NVIDIA_DEFAULT_MODEL);
    if (retry.ok) {
      attempt = retry;
    }
  }
  if (
    !attempt.ok &&
    hasImages &&
    attempt.status !== 413 &&
    !isNetworkOrTimeoutError(attempt.error) &&
    (isImageUnsupportedError(attempt.error) || isGenericProviderError(attempt.error))
  ) {
    // The chosen model/endpoint cannot serve this image request (or its
    // upstream failed generically, e.g. OpenRouter's "Provider returned
    // error"). Try up to 2 known vision models before giving up: first with
    // tools, then without (free vision endpoints often reject tools+image).
    const firstError = attempt.error;
    let lastError = attempt.error;
    if (isOpenRouterHost) {
      const preferFree = effectiveModel.includes(':free') || effectiveModel === 'openrouter/free';
      const candidates = (
        await fetchOpenRouterVisionModels(preferFree, tools.length > 0, effectiveModel)
      ).slice(0, 2);
      for (const fallbackModel of candidates) {
        try {
          const retry = await invokeOpenAiCompatible(fallbackModel);
          if (retry.ok) {
            attempt = retry;
            break;
          }
          lastError = retry.error;
        } catch (retryErr) {
          const rMsg = retryErr instanceof Error ? retryErr.message : String(retryErr ?? '');
          if (isUserCancelledError(rMsg)) throw retryErr;
          lastError = rMsg;
          break;
        }
      }
      if (!attempt.ok && tools.length > 0) {
        for (const fallbackModel of candidates) {
          try {
            const retry = await invokeOpenAiCompatible(fallbackModel, false);
            if (retry.ok) {
              attempt = retry;
              break;
            }
            lastError = retry.error;
          } catch (retryErr) {
            const rMsg = retryErr instanceof Error ? retryErr.message : String(retryErr ?? '');
            if (isUserCancelledError(rMsg)) throw retryErr;
            lastError = rMsg;
            break;
          }
        }
      }
    }
    if (!attempt.ok) {
      if (isImageUnsupportedError(firstError)) {
        throw new Error(
          `Model "${effectiveModel}" does not support image input. Open AI Settings and pick a vision model (such as Google Gemini, GPT-4.1 mini, Claude, NVIDIA Vision, or OpenRouter openrouter/free).`,
        );
      }
      throw new Error(`Provider error: ${lastError}`);
    }
  } else if (!attempt.ok && !hasImages && isGenericProviderError(attempt.error)) {
    // Transient upstream failure on a text request: one retry of the same
    // model before surfacing the error.
    const retry = await invokeOpenAiCompatible(effectiveModel);
    if (retry.ok) {
      attempt = retry;
    } else {
      throw new Error(`Provider error: ${retry.error}`);
    }
  } else if (!attempt.ok) {
    if (attempt.status === 413) {
      throw new Error(
        `Image payload was rejected as too large by ${preset.shortLabel} (HTTP 413). Try cropping or attaching a smaller receipt photo.`,
      );
    }
    if (params.provider === 'nvidia' && (attempt.status === 404 || attempt.status === 410)) {
      throw new Error(
        `NVIDIA NIM returned ${attempt.status} for model "${effectiveModel}" (${attempt.error}). Tap Fetch models to pick an active model, or check Public API Endpoints access at build.nvidia.com/settings/api-keys.`,
      );
    }
    throw new Error(`Provider error: ${attempt.error}`);
  }

  const msg = attempt.payload.choices?.[0]?.message;
  const toolCalls: AgentToolCallItem[] = (msg?.tool_calls ?? [])
    .filter((c) => Boolean(c.function?.name))
    .map((c, idx) => ({
      id: c.id || `oai_${Date.now()}_${idx}`,
      name: c.function!.name!,
      arguments: safeParseArgs(c.function?.arguments),
    }));

  return { text: (msg?.content ?? '').trim(), toolCalls, model: attempt.model };
}

/**
 * Verify a user-supplied Cloud AI key / endpoint with a minimal read-only ping.
 */
export async function testCloudProviderConnection(params: {
  provider: CloudProviderId;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}): Promise<{ ok: true; model: string }> {
  const result = await callCloudProviderDirect({
    provider: params.provider,
    apiKey: params.apiKey,
    model: params.model,
    baseUrl: params.baseUrl,
    messages: [{ role: 'user', content: 'Reply with OK.' }],
  });
  return { ok: true, model: result.model };
}

function inferModelSupportsImage(provider: CloudProviderId, modelId: string): boolean {
  const lower = modelId.toLowerCase();
  if (provider === 'gemini') {
    return /gemini|gemma-3/.test(lower) && !/embedding|aqa/.test(lower);
  }
  if (provider === 'anthropic') {
    return /claude-3|claude-sonnet-4|claude-opus-4|claude-haiku-4|claude-3-5|claude-3-7/.test(lower);
  }
  return /(gpt-4o|gpt-4\.1|gpt-5|chatgpt-4o|o1|o3|o4|gemini|claude-3|claude-sonnet-4|claude-opus-4|llama-3\.2-11b|llama-3\.2-90b|llama-4|pixtral|qwen.*vl|gemma-3|llava|vision|-vl)/.test(
    lower,
  );
}

/**
 * Fetch available models dynamically from the configured provider API,
 * falling back cleanly to curated preset models when offline or missing keys.
 */
export async function listProviderModels(params: {
  provider: CloudProviderId;
  apiKey?: string;
  baseUrl?: string;
}): Promise<{ models: ProviderModelInfo[]; source: 'live' | 'preset'; error?: string }> {
  const preset = getCloudProviderPreset(params.provider);
  const apiKey = (params.apiKey ?? '').trim();

  const presetItems: ProviderModelInfo[] = preset.suggestedModels.map((id, idx) => ({
    id,
    label: id,
    description: idx === 0 ? 'Recommended' : 'Preset model',
    supportsImage: inferModelSupportsImage(params.provider, id),
    supportsTools: true,
    isFree: id.endsWith(':free') || id === 'openrouter/free',
    isPreset: true,
  }));
  const presetSet = new Set(preset.suggestedModels);

  const mergeWithPresets = (live: ProviderModelInfo[], keepRouterAuto = false): ProviderModelInfo[] => {
    if (live.length === 0) return presetItems;
    const byId = new Map<string, ProviderModelInfo>();
    for (const item of live) {
      byId.set(item.id, { ...item, isPreset: presetSet.has(item.id) });
    }
    if (keepRouterAuto && !byId.has('openrouter/free')) {
      byId.set('openrouter/free', {
        id: 'openrouter/free',
        label: 'OpenRouter Free Router (Auto)',
        description: 'openrouter/free',
        supportsImage: true,
        supportsTools: true,
        isFree: true,
        isPreset: true,
      });
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (keepRouterAuto && Boolean(a.isFree) !== Boolean(b.isFree)) return a.isFree ? -1 : 1;
      if (Boolean(a.isPreset) !== Boolean(b.isPreset)) return a.isPreset ? -1 : 1;
      if (a.supportsImage !== b.supportsImage) return a.supportsImage ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
  };

  try {
    if (params.provider === 'gemini') {
      if (!apiKey) return { models: presetItems, source: 'preset' };
      const res = await fetchWithTimeout('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': apiKey },
      }, 15_000);
      if (!res.ok) throw new Error(await readProviderError(res));
      const payload = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const live: ProviderModelInfo[] = (payload.models ?? [])
        .filter((m) => Boolean(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => {
          const id = String(m.name).replace(/^models\//, '');
          return {
            id,
            label: m.displayName?.trim() || id,
            description: m.displayName?.trim() && m.displayName !== id ? id : undefined,
            supportsImage: inferModelSupportsImage('gemini', id),
            supportsTools: true,
            isPreset: presetSet.has(id),
          };
        })
        .filter((m) => !/embedding|imagen|veo|aqa/i.test(m.id));
      return { models: mergeWithPresets(live, false), source: 'live' };
    }

    if (params.provider === 'anthropic') {
      if (!apiKey) return { models: presetItems, source: 'preset' };
      const res = await fetchWithTimeout('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      }, 15_000);
      if (!res.ok) throw new Error(await readProviderError(res));
      const payload = (await res.json()) as {
        data?: Array<{ id?: string; display_name?: string }>;
      };
      const live: ProviderModelInfo[] = (payload.data ?? [])
        .filter((m): m is { id: string; display_name?: string } => Boolean(m.id))
        .map((m) => ({
          id: m.id,
          label: m.display_name?.trim() || m.id,
          description: m.display_name?.trim() && m.display_name !== m.id ? m.id : undefined,
          supportsImage: inferModelSupportsImage('anthropic', m.id),
          supportsTools: true,
          isPreset: presetSet.has(m.id),
        }));
      return { models: mergeWithPresets(live, false), source: 'live' };
    }

    const base =
      params.provider === 'openai'
        ? 'https://api.openai.com/v1'
        : params.provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1'
          : params.provider === 'nvidia'
            ? 'https://integrate.api.nvidia.com/v1'
            : validateMobileProviderBaseUrl(params.baseUrl || preset.defaultBaseUrl || '');
    if (!base) return { models: presetItems, source: 'preset' };
    const isOpenRouter = base.toLowerCase().includes('openrouter.ai');
    if (params.provider === 'openai' && !apiKey) {
      return { models: presetItems, source: 'preset' };
    }

    const root = base.replace(/\/chat\/completions$/, '');
    const modelsEndpoint = `${root}/models`;
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetchWithTimeout(modelsEndpoint, { headers }, 15_000);
    if (!res.ok) throw new Error(await readProviderError(res));
    const payload = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        architecture?: { input_modalities?: unknown; modality?: string };
        supported_parameters?: unknown;
        pricing?: { prompt?: string | number };
      }>;
    };

    const live: ProviderModelInfo[] = (payload.data ?? [])
      .filter((m): m is NonNullable<typeof m> & { id: string } => Boolean(m?.id))
      .filter((m) =>
        params.provider === 'openai'
          ? /^(gpt-|o1|o3|o4|chatgpt-)/i.test(m.id) &&
            !/(realtime|audio|tts|whisper|embedding|dall-e|moderation|transcribe)/i.test(m.id)
          : params.provider === 'nvidia'
            ? !NON_CHAT_NVIDIA_MODEL_RE.test(m.id)
            : true,
      )
      .map((m) => {
        const modalities = Array.isArray(m.architecture?.input_modalities)
          ? m.architecture!.input_modalities.map(String)
          : [];
        const modalityStr = String(m.architecture?.modality ?? '').toLowerCase();
        const paramsList = Array.isArray(m.supported_parameters)
          ? m.supported_parameters.map(String)
          : [];
        const promptPrice = Number(m.pricing?.prompt ?? '1');
        const supportsImage = isOpenRouter && (modalities.length > 0 || modalityStr)
          ? modalities.includes('image') || modalityStr.includes('image')
          : inferModelSupportsImage(params.provider, m.id);
        const supportsTools = isOpenRouter && paramsList.length > 0
          ? paramsList.includes('tools')
          : true;
        const isFree =
          m.id.endsWith(':free') ||
          m.id === 'openrouter/free' ||
          (isOpenRouter && Number.isFinite(promptPrice) && promptPrice === 0);
        return {
          id: m.id,
          label: m.name?.trim() || m.id,
          description: m.name?.trim() && m.name !== m.id ? m.id : undefined,
          supportsImage,
          supportsTools,
          isFree,
          isPreset: presetSet.has(m.id),
        };
      });

    return { models: mergeWithPresets(live, isOpenRouter), source: 'live' };
  } catch (error) {
    return {
      models: presetItems,
      source: 'preset',
      error: error instanceof Error ? error.message : 'Could not fetch live models',
    };
  }
}
