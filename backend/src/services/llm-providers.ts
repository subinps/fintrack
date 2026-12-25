import { createHash } from 'node:crypto';

export type LlmProviderId =
    | 'gemini'
    | 'openrouter'
    | 'nvidia'
    | 'openai'
    | 'anthropic'
    | 'openai_compatible';

export interface LlmProviderConfig {
    provider: LlmProviderId;
    apiKey?: string;
    model?: string;
    visionModel?: string;
    baseUrl?: string;
}

export interface AgentToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    access: 'read' | 'write:transactions';
}

export interface AgentToolCall {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
    /** Gemini 3.x thought signature returned alongside functionCall parts; must be echoed verbatim. */
    thoughtSignature?: string;
}

export interface AgentImageAttachment {
    mimeType: string;
    base64: string;
}

export interface AgentChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    images?: AgentImageAttachment[];
    toolCallId?: string;
    toolName?: string;
    toolCalls?: AgentToolCall[];
}

export interface LlmTurnResult {
    text: string;
    toolCalls: AgentToolCall[];
    provider: LlmProviderId;
    model: string;
}

export interface ProviderModelInfo {
    id: string;
    label: string;
    description?: string;
    supportsImage: boolean;
    supportsTools: boolean;
    isFree?: boolean;
    isPreset?: boolean;
}

export type FetchLike = typeof fetch;

export interface ProviderPreset {
    id: LlmProviderId;
    label: string;
    shortLabel?: string;
    defaultModel: string;
    defaultVisionModel: string;
    suggestedModels: string[];
    requiresApiKey: boolean;
    supportsBaseUrl: boolean;
    defaultBaseUrl?: string;
    keyUrl?: string;
    keyPortalLabel?: string;
    hint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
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
        hint: 'Free Router (text & vision) + live catalog of free & paid models with one key.',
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
        hint: 'Hosted Nemotron, Qwen & Gemma models via integrate.api.nvidia.com.',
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

export function getProviderPreset(provider: LlmProviderId): ProviderPreset {
    return PROVIDER_PRESETS.find((item) => item.id === provider) ?? PROVIDER_PRESETS[0];
}

import { safeExternalFetch, validateSafeExternalUrl } from '../lib/ssrf';

function isLocalLlmAllowed(): boolean {
    if (process.env.ALLOW_LOCAL_LLM === 'true') return true;
    if (process.env.ALLOW_LOCAL_LLM === 'false') return false;
    return process.env.NODE_ENV !== 'production';
}

export function validateProviderBaseUrl(rawUrl: string): string {
    return validateSafeExternalUrl(rawUrl, {
        allowLoopback: isLocalLlmAllowed(),
        allowHttp: false,
        errorMessage: 'Provide a valid https:// provider base URL (or localhost with ALLOW_LOCAL_LLM=true).',
    });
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

/**
 * Gemini's functionDeclaration parameter schema accepts only a strict OpenAPI 3.0 subset
 * (rejecting Draft-2020-12 keywords such as `exclusiveMinimum`, `exclusiveMaximum`,
 * `propertyNames`, `additionalProperties`, `const`, `$schema`, etc.).
 */
export function sanitizeGeminiSchema(node: unknown): Record<string, unknown> {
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
            const first = value.find((entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type !== 'null');
            if (first) {
                Object.assign(out, sanitizeGeminiSchema(first));
                if (value.some((entry) => entry && typeof entry === 'object' && (entry as Record<string, unknown>).type === 'null')) {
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

    // Gemini only supports enum on string types.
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
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
        } catch {
            return {};
        }
    }
    return {};
}

function normalizeImageMimeType(raw?: string): string {
    const clean = (raw || '').trim().toLowerCase();
    if (clean === 'image/png' || clean === 'image/webp' || clean === 'image/gif' || clean === 'image/jpeg') {
        return clean;
    }
    if (clean === 'image/jpg') return 'image/jpeg';
    return 'image/jpeg';
}

function isImageUnsupportedError(message: string): boolean {
    const lower = message.toLowerCase();
    return (
        lower.includes('support image') ||
        lower.includes('image input') ||
        lower.includes('multimodal') ||
        lower.includes('does not accept image') ||
        lower.includes('vision is not supported') ||
        lower.includes('image_url')
    );
}

function isGenericProviderError(message: string): boolean {
    return /provider returned error|no endpoints found|upstream|overloaded|rate.?limit|temporarily unavailable|service unavailable|bad gateway|gateway timeout|timed? ?out|HTTP (429|500|502|503|504)\b/i.test(
        message,
    );
}

async function readErrorBody(response: Response): Promise<string> {
    const raw = await response.text().catch(() => '');
    if (!raw) return `HTTP ${response.status}`;
    try {
        const json = JSON.parse(raw) as {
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
            const metaRaw =
                typeof metadata?.raw === 'string'
                    ? metadata.raw
                    : metadata?.raw != null
                      ? JSON.stringify(metadata.raw)
                      : '';
            const providerName =
                typeof metadata?.provider_name === 'string' ? metadata.provider_name : '';
            if (base) {
                const detail = [providerName ? `via ${providerName}` : '', metaRaw ? metaRaw.slice(0, 280) : '']
                    .filter(Boolean)
                    .join(': ');
                return detail ? `${base} (HTTP ${response.status}, ${detail})` : `${base} (HTTP ${response.status})`;
            }
        }
        if (json.message) return json.message;
    } catch {
        // Fall back to trimmed text
    }
    return raw.slice(0, 280);
}

interface OpenRouterCachedEntry {
    id: string;
    name: string;
    supportsImage: boolean;
    supportsTools: boolean;
    isFree: boolean;
}

let openRouterCache: { at: number; items: OpenRouterCachedEntry[] } | null = null;

async function fetchOpenRouterCatalog(fetchImpl: FetchLike = fetch): Promise<OpenRouterCachedEntry[]> {
    if (openRouterCache && Date.now() - openRouterCache.at < 10 * 60 * 1000) {
        return openRouterCache.items;
    }
    const res = await safeExternalFetch('https://openrouter.ai/api/v1/models', { fetchImpl, timeoutMs: 15_000 });
    if (!res.ok) throw new Error(await readErrorBody(res));
    const json = (await res.json()) as {
        data?: Array<{
            id?: string;
            name?: string;
            architecture?: { input_modalities?: unknown; modality?: string };
            supported_parameters?: unknown;
            pricing?: { prompt?: string | number };
        }>;
    };
    const items: OpenRouterCachedEntry[] = (json.data ?? [])
        .filter((m): m is NonNullable<typeof m> & { id: string } => Boolean(m?.id))
        .map((m) => {
            const modalities = Array.isArray(m.architecture?.input_modalities)
                ? m.architecture!.input_modalities.map(String)
                : [];
            const modalityStr = String(m.architecture?.modality ?? '').toLowerCase();
            const paramsList = Array.isArray(m.supported_parameters) ? m.supported_parameters.map(String) : [];
            const promptPrice = Number(m.pricing?.prompt ?? '1');
            const supportsImage =
                modalities.length > 0 || modalityStr
                    ? modalities.includes('image') || modalityStr.includes('image')
                    : inferModelSupportsImage('openrouter', m.id);
            const supportsTools = paramsList.length > 0 ? paramsList.includes('tools') : true;
            const isFree =
                m.id.endsWith(':free') ||
                m.id === 'openrouter/free' ||
                (Number.isFinite(promptPrice) && promptPrice === 0);
            return {
                id: m.id,
                name: m.name?.trim() || m.id,
                supportsImage,
                supportsTools,
                isFree,
            };
        });
    if (items.length > 0) {
        openRouterCache = { at: Date.now(), items };
    }
    return items;
}

async function fetchOpenRouterVisionFallbacks(
    preferFree: boolean,
    needsTools: boolean,
    excludeModel: string,
    fetchImpl: FetchLike,
): Promise<string[]> {
    const fallbacks = ['openrouter/free', 'nvidia/nemotron-3.5-super-vl:free', 'openai/gpt-4.1-mini'];
    try {
        const items = await fetchOpenRouterCatalog(fetchImpl);
        const candidates = items.filter(
            (m) =>
                m.supportsImage &&
                m.id !== excludeModel &&
                (!needsTools || m.supportsTools) &&
                (!preferFree || m.isFree),
        );
        const ids = candidates.slice(0, 8).map((m) => m.id);
        return ids.length > 0 ? ids : fallbacks.filter((id) => id !== excludeModel);
    } catch {
        return fallbacks.filter((id) => id !== excludeModel);
    }
}

const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';

/** Previous Gemini API model IDs that are deprecated/shut down or removed from AI Studio. */
export const RETIRED_GEMINI_MODELS = new Set([
    'gemini-2.0-flash',
    'gemini-2.0-flash-001',
    'gemini-2.0-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro',
    'gemini-1.5-flash',
    'gemini-1.5-pro',
]);

export function normalizeGeminiModel(model: string | undefined): string {
    const trimmed = (model ?? '').trim();
    if (!trimmed || RETIRED_GEMINI_MODELS.has(trimmed)) return GEMINI_DEFAULT_MODEL;
    return trimmed;
}

const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';

/** Previous NVIDIA NIM presets that now return 404/410 on integrate.api.nvidia.com. */
export const RETIRED_NVIDIA_MODELS = new Set([
    'meta/llama-3.3-70b-instruct',
    'nvidia/llama-3.1-nemotron-70b-instruct',
    'deepseek-ai/deepseek-r1',
    'nvidia/llama-3.2-90b-vision-instruct',
    'qwen/qwen2.5-72b-instruct',
]);

export function normalizeNvidiaModel(model: string | undefined): string {
    const trimmed = (model ?? '').trim();
    if (!trimmed || RETIRED_NVIDIA_MODELS.has(trimmed)) return NVIDIA_DEFAULT_MODEL;
    return trimmed;
}

// NVIDIA's public /models catalog lists functions that are not enabled for
// every account: chat calls then fail with 404 "Function ... Not found for
// account". That is account-scoped, so remember dead models per API key
// (hashed, never the raw key) for a while and walk the preset chain instead
// of failing the turn after a single retry.
const NVIDIA_DEAD_MODEL_TTL_MS = 30 * 60 * 1000;
const MAX_NVIDIA_DEAD_MODELS = 2000;
const nvidiaDeadModels = new Map<string, number>();

function nvidiaDeadKey(apiKey: string, model: string): string {
    const scope = createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
    return `${scope}:${model}`;
}

function nvidiaModelIsDead(apiKey: string, model: string): boolean {
    const key = nvidiaDeadKey(apiKey, model);
    const expiresAt = nvidiaDeadModels.get(key);
    if (expiresAt === undefined) return false;
    if (expiresAt <= Date.now()) {
        nvidiaDeadModels.delete(key);
        return false;
    }
    return true;
}

function markNvidiaModelDead(apiKey: string, model: string): void {
    const now = Date.now();
    const key = nvidiaDeadKey(apiKey, model);
    nvidiaDeadModels.delete(key);
    if (nvidiaDeadModels.size >= MAX_NVIDIA_DEAD_MODELS) {
        for (const [k, exp] of nvidiaDeadModels) {
            if (exp <= now) nvidiaDeadModels.delete(k);
        }
        while (nvidiaDeadModels.size >= MAX_NVIDIA_DEAD_MODELS) {
            const oldest = nvidiaDeadModels.keys().next().value;
            if (oldest === undefined) break;
            nvidiaDeadModels.delete(oldest);
        }
    }
    nvidiaDeadModels.set(key, now + NVIDIA_DEAD_MODEL_TTL_MS);
}

export function resetNvidiaDeadModelsForTests(): void {
    nvidiaDeadModels.clear();
}

function nvidiaFallbackChain(apiKey: string, exclude: string, hasImages: boolean): string[] {
    const preset = getProviderPreset('nvidia');
    const seen = new Set<string>();
    const chain: string[] = [];
    for (const id of [NVIDIA_DEFAULT_MODEL, ...preset.suggestedModels]) {
        if (id === exclude || seen.has(id) || nvidiaModelIsDead(apiKey, id)) continue;
        seen.add(id);
        chain.push(id);
    }
    if (hasImages) {
        chain.sort(
            (a, b) => Number(inferModelSupportsImage('nvidia', b)) - Number(inferModelSupportsImage('nvidia', a)),
        );
    }
    return chain;
}

function nvidiaAccountAccessError(status: number, triedModels: string[], upstreamError: string): Error {
    const tried =
        triedModels.length > 1
            ? `every model tried (${triedModels.join(', ')})`
            : `model "${triedModels[0] ?? NVIDIA_DEFAULT_MODEL}"`;
    return new Error(
        `NVIDIA NIM returned ${status} for ${tried} (${upstreamError}). ` +
            'NVIDIA lists models in its catalog that are not enabled for every account - ' +
            'enable "Public API Endpoints" for your API key at build.nvidia.com/settings/api-keys, ' +
            'or pick a model your account can call via "Fetch models".',
    );
}

const NON_CHAT_NVIDIA_MODEL_RE =
    /(embed|retriever|rerank|guard|safety-guard|video-detector|nvclip|translate|gliner|ising-calibration)/i;

function inferModelSupportsImage(provider: LlmProviderId, modelId: string): boolean {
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

async function callGeminiTurn(
    apiKey: string,
    model: string,
    messages: AgentChatMessage[],
    tools: AgentToolDefinition[],
    fetchImpl: FetchLike,
): Promise<LlmTurnResult> {
    const systemText = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n')
        .trim();

    const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
    for (const msg of messages) {
        if (msg.role === 'system') continue;
        if (msg.role === 'user') {
            const parts: Array<Record<string, unknown>> = [];
            for (const img of msg.images ?? []) {
                if (!img.base64) continue;
                parts.push({
                    inlineData: {
                        mimeType: normalizeImageMimeType(img.mimeType),
                        data: img.base64,
                    },
                });
            }
            parts.push({
                text:
                    msg.content.trim() ||
                    'Inspect this receipt/image and extract any transaction details or ask clarifying questions.',
            });
            contents.push({ role: 'user', parts });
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
            let parsedResp: unknown;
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
    if (systemText) {
        body.systemInstruction = { parts: [{ text: systemText }] };
    }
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

    const hasImages = messages.some((m) => (m.images?.length ?? 0) > 0);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await safeExternalFetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        fetchImpl,
        timeoutMs: hasImages ? 180_000 : 90_000,
    });

    if (!response.ok) {
        throw new Error(`Gemini error: ${await readErrorBody(response)}`);
    }

    const payload = (await response.json()) as {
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
    const toolCalls: AgentToolCall[] = [];

    parts.forEach((part, idx) => {
        if (typeof part.text === 'string' && part.text.trim()) {
            textParts.push(part.text);
        }
        if (part.functionCall?.name) {
            toolCalls.push({
                id: `gemini_call_${Date.now()}_${idx}`,
                name: part.functionCall.name,
                arguments: safeParseArgs(part.functionCall.args),
                ...(typeof part.thoughtSignature === 'string' && part.thoughtSignature
                    ? { thoughtSignature: part.thoughtSignature }
                    : {}),
            });
        }
    });

    return {
        text: textParts.join('\n').trim(),
        toolCalls,
        provider: 'gemini',
        model,
    };
}

async function callOpenAiCompatibleTurn(
    provider: 'openai' | 'openrouter' | 'nvidia' | 'openai_compatible',
    baseUrl: string,
    apiKey: string,
    model: string,
    messages: AgentChatMessage[],
    tools: AgentToolDefinition[],
    fetchImpl: FetchLike,
): Promise<LlmTurnResult> {
    const mappedMessages = messages.map((msg) => {
        if (msg.role === 'assistant' && msg.toolCalls?.length) {
            return {
                role: 'assistant',
                content: msg.content || null,
                tool_calls: msg.toolCalls.map((call) => ({
                    id: call.id,
                    type: 'function',
                    function: {
                        name: call.name,
                        arguments: JSON.stringify(call.arguments ?? {}),
                    },
                })),
            };
        }
        if (msg.role === 'tool') {
            return {
                role: 'tool',
                tool_call_id: msg.toolCallId || 'tool_call',
                content: msg.content,
            };
        }
        if (msg.role === 'user' && msg.images?.length) {
            const parts: Array<Record<string, unknown>> = [
                {
                    type: 'text',
                    text:
                        msg.content.trim() ||
                        'Inspect this receipt/image and extract any transaction details or ask clarifying questions.',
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
        return {
            role: msg.role,
            content: msg.content,
        };
    });

    const hasImages = messages.some((m) => (m.images?.length ?? 0) > 0);
    const isOpenRouter = provider === 'openrouter' || baseUrl.toLowerCase().includes('openrouter.ai');
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
    };
    if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
    }
    if (isOpenRouter) {
        headers['HTTP-Referer'] = 'https://fynd.money';
        headers['X-Title'] = 'fynd.money';
    }

    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;

    const invoke = async (targetModel: string, includeTools = true) => {
        const body: Record<string, unknown> = {
            model: targetModel,
            messages: mappedMessages,
            temperature: 0.2,
        };
        if (includeTools && tools.length > 0) {
            body.tools = tools.map((tool) => ({
                type: 'function',
                function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.inputSchema,
                },
            }));
            body.tool_choice = 'auto';
        }
        const response = await safeExternalFetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            fetchImpl,
            allowLoopback: provider === 'openai_compatible' && isLocalLlmAllowed(),
            timeoutMs: hasImages ? 180_000 : 90_000,
        });
        if (!response.ok) {
            return { ok: false as const, status: response.status, error: await readErrorBody(response) };
        }
        const payload = (await response.json()) as {
            choices?: Array<{
                message?: {
                    content?: string | null;
                    tool_calls?: Array<{
                        id?: string;
                        function?: { name?: string; arguments?: string };
                    }>;
                };
            }>;
        };
        return { ok: true as const, payload, model: targetModel };
    };

    const attemptOrder =
        provider === 'nvidia'
            ? [
                  ...(nvidiaModelIsDead(apiKey, model) ? [] : [model]),
                  ...nvidiaFallbackChain(apiKey, model, hasImages),
              ]
            : [model];
    if (attemptOrder.length === 0) {
        throw nvidiaAccountAccessError(404, [model], 'model previously returned 404 for this account');
    }

    let attempt: Awaited<ReturnType<typeof invoke>> | undefined;
    const triedModels: string[] = [];
    for (const candidate of attemptOrder) {
        const result = await invoke(candidate);
        triedModels.push(candidate);
        attempt = result;
        if (result.ok) break;
        if (provider === 'nvidia' && (result.status === 404 || result.status === 410)) {
            markNvidiaModelDead(apiKey, candidate);
            continue;
        }
        break;
    }
    if (!attempt) {
        throw nvidiaAccountAccessError(404, triedModels, 'no model could be attempted');
    }
    if (
        !attempt.ok &&
        hasImages &&
        attempt.status !== 413 &&
        (isImageUnsupportedError(attempt.error) || (isOpenRouter && isGenericProviderError(attempt.error)))
    ) {
        const firstError = attempt.error;
        let lastError = attempt.error;
        if (isOpenRouter) {
            const preferFree = model.includes(':free') || model === 'openrouter/free';
            const candidates = (
                await fetchOpenRouterVisionFallbacks(preferFree, tools.length > 0, model, fetchImpl)
            ).slice(0, 3);
            for (const candidate of candidates) {
                const retry = await invoke(candidate, true);
                if (retry.ok) {
                    attempt = retry;
                    break;
                }
                lastError = retry.error;
            }
            if (!attempt.ok && tools.length > 0) {
                // Free vision endpoints often reject large tool lists alongside images.
                for (const candidate of [model, ...candidates.slice(0, 2)]) {
                    const retry = await invoke(candidate, false);
                    if (retry.ok) {
                        attempt = retry;
                        break;
                    }
                    lastError = retry.error;
                }
            }
        }
        if (!attempt.ok) {
            if (isImageUnsupportedError(firstError)) {
                throw new Error(
                    `Model "${model}" does not support image input. Choose a vision-capable model (such as OpenRouter openrouter/free, Gemini 3.8 Flash, GPT-4.1 mini, or Claude) in AI Setup.`,
                );
            }
            throw new Error(`OpenRouter error: ${lastError}`);
        }
    } else if (!attempt.ok && isOpenRouter && !hasImages && model === 'openrouter/free' && isGenericProviderError(attempt.error)) {
        // openrouter/free routes to a random upstream; retry once on transient provider errors.
        const retry = await invoke(model, true);
        if (retry.ok) {
            attempt = retry;
        } else {
            throw new Error(`OpenRouter error: ${retry.error}`);
        }
    } else if (!attempt.ok) {
        if (provider === 'nvidia' && (attempt.status === 404 || attempt.status === 410)) {
            throw nvidiaAccountAccessError(attempt.status, triedModels, attempt.error);
        }
        const label =
            provider === 'openai'
                ? 'OpenAI'
                : provider === 'openrouter'
                  ? 'OpenRouter'
                  : provider === 'nvidia'
                    ? 'NVIDIA NIM'
                    : 'Custom provider';
        throw new Error(`${label} error: ${attempt.error}`);
    }

    const message = attempt.payload.choices?.[0]?.message;
    const toolCalls: AgentToolCall[] = (message?.tool_calls ?? [])
        .filter((call) => Boolean(call.function?.name))
        .map((call, idx) => ({
            id: call.id || `oa_call_${Date.now()}_${idx}`,
            name: call.function!.name!,
            arguments: safeParseArgs(call.function?.arguments),
        }));

    return {
        text: (message?.content ?? '').trim(),
        toolCalls,
        provider,
        model: attempt.model,
    };
}

async function callAnthropicTurn(
    apiKey: string,
    model: string,
    messages: AgentChatMessage[],
    tools: AgentToolDefinition[],
    fetchImpl: FetchLike,
): Promise<LlmTurnResult> {
    const systemText = messages
        .filter((m) => m.role === 'system')
        .map((m) => m.content)
        .join('\n\n')
        .trim();

    const mappedMessages: Array<{ role: 'user' | 'assistant'; content: Array<Record<string, unknown>> | string }> = [];
    for (const msg of messages) {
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
                    text:
                        msg.content.trim() ||
                        'Inspect this receipt/image and extract any transaction details or ask clarifying questions.',
                });
                mappedMessages.push({ role: 'user', content: blocks });
            } else {
                mappedMessages.push({ role: 'user', content: msg.content });
            }
        } else if (msg.role === 'assistant') {
            const blocks: Array<Record<string, unknown>> = [];
            if (msg.content) blocks.push({ type: 'text', text: msg.content });
            for (const call of msg.toolCalls ?? []) {
                blocks.push({
                    type: 'tool_use',
                    id: call.id,
                    name: call.name,
                    input: call.arguments ?? {},
                });
            }
            if (blocks.length > 0) mappedMessages.push({ role: 'assistant', content: blocks });
        } else if (msg.role === 'tool') {
            const block = {
                type: 'tool_result',
                tool_use_id: msg.toolCallId || 'tool_call',
                content: msg.content,
            };
            const prev = mappedMessages[mappedMessages.length - 1];
            if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
                prev.content.push(block);
            } else {
                mappedMessages.push({ role: 'user', content: [block] });
            }
        }
    }

    const body: Record<string, unknown> = {
        model,
        max_tokens: 1024,
        messages: mappedMessages,
    };
    if (systemText) body.system = systemText;
    if (tools.length > 0) {
        body.tools = tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.inputSchema,
        }));
    }

    const hasImages = messages.some((m) => (m.images?.length ?? 0) > 0);
    const response = await safeExternalFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
        fetchImpl,
        timeoutMs: hasImages ? 180_000 : 90_000,
    });

    if (!response.ok) {
        throw new Error(`Anthropic error: ${await readErrorBody(response)}`);
    }

    const payload = (await response.json()) as {
        content?: Array<{
            type?: string;
            text?: string;
            id?: string;
            name?: string;
            input?: Record<string, unknown>;
        }>;
    };

    const textParts: string[] = [];
    const toolCalls: AgentToolCall[] = [];
    for (const block of payload.content ?? []) {
        if (block.type === 'text' && block.text) textParts.push(block.text);
        if (block.type === 'tool_use' && block.name) {
            toolCalls.push({
                id: block.id || `claude_call_${Date.now()}_${toolCalls.length}`,
                name: block.name,
                arguments: safeParseArgs(block.input),
            });
        }
    }

    return {
        text: textParts.join('\n').trim(),
        toolCalls,
        provider: 'anthropic',
        model,
    };
}

export async function callProviderTurn(params: {
    config: LlmProviderConfig;
    messages: AgentChatMessage[];
    tools?: AgentToolDefinition[];
    fetchImpl?: FetchLike;
}): Promise<LlmTurnResult> {
    const { config, messages, tools = [], fetchImpl = fetch } = params;
    const preset = getProviderPreset(config.provider);
    const hasImages = messages.some((m) => (m.images?.length ?? 0) > 0);
    const chosenModel = hasImages
        ? (config.visionModel || config.model || preset.defaultVisionModel || preset.defaultModel).trim()
        : (config.model || preset.defaultModel).trim();
    const apiKey = (config.apiKey ?? '').trim();

    if (preset.requiresApiKey && !apiKey) {
        throw new Error(`Enter your ${preset.label} API key first.`);
    }

    if (config.provider === 'gemini') {
        return callGeminiTurn(apiKey, normalizeGeminiModel(chosenModel), messages, tools, fetchImpl);
    }

    if (config.provider === 'anthropic') {
        return callAnthropicTurn(apiKey, chosenModel, messages, tools, fetchImpl);
    }

    if (config.provider === 'openai') {
        return callOpenAiCompatibleTurn('openai', 'https://api.openai.com/v1', apiKey, chosenModel, messages, tools, fetchImpl);
    }

    if (config.provider === 'openrouter') {
        return callOpenAiCompatibleTurn('openrouter', 'https://openrouter.ai/api/v1', apiKey, chosenModel, messages, tools, fetchImpl);
    }

    if (config.provider === 'nvidia') {
        return callOpenAiCompatibleTurn(
            'nvidia',
            'https://integrate.api.nvidia.com/v1',
            apiKey,
            normalizeNvidiaModel(chosenModel),
            messages,
            tools,
            fetchImpl,
        );
    }

    const baseUrl = validateProviderBaseUrl(config.baseUrl || preset.defaultBaseUrl || '');
    return callOpenAiCompatibleTurn('openai_compatible', baseUrl, apiKey, chosenModel, messages, tools, fetchImpl);
}

export async function listAvailableProviderModels(params: {
    provider: LlmProviderId;
    apiKey?: string;
    baseUrl?: string;
    fetchImpl?: FetchLike;
}): Promise<{ models: ProviderModelInfo[]; source: 'live' | 'preset'; error?: string }> {
    const { provider, fetchImpl = fetch } = params;
    const preset = getProviderPreset(provider);
    const apiKey = (params.apiKey ?? '').trim();

    const presetItems: ProviderModelInfo[] = preset.suggestedModels.map((id, idx) => ({
        id,
        label: id,
        description: idx === 0 ? 'Recommended' : 'Preset model',
        supportsImage: inferModelSupportsImage(provider, id),
        supportsTools: true,
        isFree: id.endsWith(':free') || id === 'openrouter/free',
        isPreset: true,
    }));
    const presetSet = new Set(preset.suggestedModels);

    const merge = (live: ProviderModelInfo[], keepOpenRouterAuto = false): ProviderModelInfo[] => {
        if (live.length === 0) return presetItems;
        const map = new Map<string, ProviderModelInfo>();
        for (const item of live) {
            map.set(item.id, { ...item, isPreset: presetSet.has(item.id) });
        }
        if (keepOpenRouterAuto && !map.has('openrouter/free')) {
            map.set('openrouter/free', {
                id: 'openrouter/free',
                label: 'OpenRouter Free Router (Auto)',
                description: 'openrouter/free',
                supportsImage: true,
                supportsTools: true,
                isFree: true,
                isPreset: true,
            });
        }
        return Array.from(map.values()).sort((a, b) => {
            if (keepOpenRouterAuto && Boolean(a.isFree) !== Boolean(b.isFree)) return a.isFree ? -1 : 1;
            if (Boolean(a.isPreset) !== Boolean(b.isPreset)) return a.isPreset ? -1 : 1;
            if (a.supportsImage !== b.supportsImage) return a.supportsImage ? -1 : 1;
            return a.id.localeCompare(b.id);
        });
    };

    try {
        if (provider === 'gemini') {
            if (!apiKey) return { models: presetItems, source: 'preset' };
            const res = await safeExternalFetch('https://generativelanguage.googleapis.com/v1beta/models', {
                headers: { 'x-goog-api-key': apiKey },
                fetchImpl,
                timeoutMs: 15_000,
            });
            if (!res.ok) throw new Error(await readErrorBody(res));
            const json = (await res.json()) as {
                models?: Array<{
                    name?: string;
                    displayName?: string;
                    supportedGenerationMethods?: string[];
                }>;
            };
            const live: ProviderModelInfo[] = (json.models ?? [])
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
            return { models: merge(live), source: 'live' };
        }

        if (provider === 'anthropic') {
            if (!apiKey) return { models: presetItems, source: 'preset' };
            const res = await safeExternalFetch('https://api.anthropic.com/v1/models', {
                headers: {
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                fetchImpl,
                timeoutMs: 15_000,
            });
            if (!res.ok) throw new Error(await readErrorBody(res));
            const json = (await res.json()) as {
                data?: Array<{ id?: string; display_name?: string }>;
            };
            const live: ProviderModelInfo[] = (json.data ?? [])
                .filter((m): m is { id: string; display_name?: string } => Boolean(m.id))
                .map((m) => ({
                    id: m.id,
                    label: m.display_name?.trim() || m.id,
                    description: m.display_name?.trim() && m.display_name !== m.id ? m.id : undefined,
                    supportsImage: inferModelSupportsImage('anthropic', m.id),
                    supportsTools: true,
                    isPreset: presetSet.has(m.id),
                }));
            return { models: merge(live), source: 'live' };
        }

        if (provider === 'openrouter') {
            const entries = await fetchOpenRouterCatalog(fetchImpl);
            const live: ProviderModelInfo[] = entries.map((m) => ({
                id: m.id,
                label: m.name,
                description: m.name !== m.id ? m.id : undefined,
                supportsImage: m.supportsImage,
                supportsTools: m.supportsTools,
                isFree: m.isFree,
                isPreset: presetSet.has(m.id),
            }));
            return { models: merge(live, true), source: 'live' };
        }

        const base =
            provider === 'openai'
                ? 'https://api.openai.com/v1'
                : provider === 'nvidia'
                  ? 'https://integrate.api.nvidia.com/v1'
                  : validateProviderBaseUrl(params.baseUrl || preset.defaultBaseUrl || '');
        if (provider === 'openai' && !apiKey) {
            return { models: presetItems, source: 'preset' };
        }

        const root = base.replace(/\/chat\/completions$/, '');
        const headers: Record<string, string> = {};
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const res = await safeExternalFetch(`${root}/models`, {
            headers,
            fetchImpl,
            allowLoopback: provider === 'openai_compatible' && isLocalLlmAllowed(),
            timeoutMs: 15_000,
        });
        if (!res.ok) throw new Error(await readErrorBody(res));
        const json = (await res.json()) as {
            data?: Array<{ id?: string; name?: string }>;
        };
        const live: ProviderModelInfo[] = (json.data ?? [])
            .filter((m): m is { id: string; name?: string } => Boolean(m?.id))
            .filter((m) =>
                provider === 'openai'
                    ? /^(gpt-|o1|o3|o4|chatgpt-)/i.test(m.id) &&
                      !/(realtime|audio|tts|whisper|embedding|dall-e|moderation|transcribe)/i.test(m.id)
                    : provider === 'nvidia'
                      ? !NON_CHAT_NVIDIA_MODEL_RE.test(m.id)
                      : true,
            )
            .map((m) => ({
                id: m.id,
                label: m.name?.trim() || m.id,
                description: m.name?.trim() && m.name !== m.id ? m.id : undefined,
                supportsImage: inferModelSupportsImage(provider, m.id),
                supportsTools: true,
                isFree: m.id.endsWith(':free'),
                isPreset: presetSet.has(m.id),
            }));
        // NVIDIA's catalog lists functions some accounts cannot call (404
        // "Not found for account"); don't offer models already known dead
        // for this key.
        const visibleLive =
            provider === 'nvidia' ? live.filter((m) => !nvidiaModelIsDead(apiKey, m.id)) : live;
        return { models: merge(visibleLive), source: 'live' };
    } catch (error) {
        return {
            models: presetItems,
            source: 'preset',
            error: error instanceof Error ? error.message : 'Could not fetch live models',
        };
    }
}

// ---------------------------------------------------------------------------
// Chat-model capability validation + provider health probe (Browser P1-2)
// ---------------------------------------------------------------------------

export interface ChatModelVerdict {
    chatCapable: boolean;
    /** 'known' = matched a definite non-chat family; 'unknown' = could not confirm. */
    confidence: 'known' | 'unknown';
    reason?: string;
}

const NON_CHAT_PATTERNS: { pattern: RegExp; reason: string }[] = [
    { pattern: /embedding|embed-/i, reason: 'embedding models cannot chat' },
    { pattern: /text-to-speech|tts|speech/i, reason: 'speech models cannot chat' },
    { pattern: /whisper|transcribe|asr/i, reason: 'transcription models cannot chat' },
    { pattern: /realtime/i, reason: 'realtime audio models are not text chat models' },
    { pattern: /dall-e|imagen|stable-diffusion|flux|midjourney/i, reason: 'image-generation models cannot chat' },
    { pattern: /veo|sora|video/i, reason: 'video models cannot chat' },
    { pattern: /moderation/i, reason: 'moderation models cannot chat' },
    { pattern: /rerank/i, reason: 'reranking models cannot chat' },
    { pattern: /aqa/i, reason: 'AQA models cannot chat' },
    { pattern: /audio/i, reason: 'audio models are not text chat models' },
];

/**
 * Classifies whether a model id can serve as a chat model. Definite non-chat
 * families (embedding, TTS, transcription, image/video, moderation…) are
 * rejected; anything else is 'unknown' and left to the live health probe.
 */
export function classifyChatModel(provider: LlmProviderId, modelId: string | undefined | null): ChatModelVerdict {
    const id = (modelId ?? '').trim();
    if (!id) return { chatCapable: false, confidence: 'known', reason: 'no model selected' };
    for (const { pattern, reason } of NON_CHAT_PATTERNS) {
        if (pattern.test(id)) return { chatCapable: false, confidence: 'known', reason };
    }
    if (provider === 'openai' && !/^(gpt-|o1|o3|o4|chatgpt-)/i.test(id)) {
        return { chatCapable: false, confidence: 'unknown', reason: 'not a recognised OpenAI chat model family' };
    }
    return { chatCapable: true, confidence: 'unknown' };
}

export interface ProviderHealth {
    status: 'READY' | 'UNVERIFIED' | 'UNREACHABLE';
    provider: LlmProviderId;
    model: string;
    detail: string;
    checkedAt: string;
}

/**
 * Live health probe: one minimal chat turn against the provider. READY only
 * when the provider actually answered; transport/auth failures report
 * UNREACHABLE, and a missing key reports UNVERIFIED (nothing to probe with).
 */
export async function probeProviderHealth(
    config: LlmProviderConfig,
    fetchImpl?: FetchLike,
): Promise<ProviderHealth> {
    const checkedAt = new Date().toISOString();
    const preset = PROVIDER_PRESETS.find((p) => p.id === config.provider);
    const model = (config.model ?? '').trim() || preset?.defaultModel || '';
    if (preset?.requiresApiKey && !config.apiKey) {
        return { status: 'UNVERIFIED', provider: config.provider, model, detail: 'No API key configured', checkedAt };
    }
    const verdict = classifyChatModel(config.provider, model);
    if (!verdict.chatCapable && verdict.confidence === 'known') {
        return {
            status: 'UNREACHABLE',
            provider: config.provider,
            model,
            detail: `Model is not chat-capable: ${verdict.reason}`,
            checkedAt,
        };
    }
    try {
        await callProviderTurn({
            config,
            messages: [{ role: 'user', content: 'Reply with OK only.' }],
            tools: [],
            fetchImpl,
        });
        return { status: 'READY', provider: config.provider, model, detail: 'Provider answered the probe', checkedAt };
    } catch (error) {
        return {
            status: 'UNREACHABLE',
            provider: config.provider,
            model,
            detail: error instanceof Error ? error.message : 'Provider probe failed',
            checkedAt,
        };
    }
}
