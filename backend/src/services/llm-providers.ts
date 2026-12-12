export type LlmProviderId = 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';

export interface LlmProviderConfig {
    provider: LlmProviderId;
    apiKey?: string;
    model?: string;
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
}

export interface AgentChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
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

export type FetchLike = typeof fetch;

export interface ProviderPreset {
    id: LlmProviderId;
    label: string;
    defaultModel: string;
    suggestedModels: string[];
    requiresApiKey: boolean;
    supportsBaseUrl: boolean;
    defaultBaseUrl?: string;
    hint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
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
        hint: 'Works with OpenRouter, Groq, DeepSeek, Together, Mistral, LM Studio, or Ollama.',
    },
];

export function getProviderPreset(provider: LlmProviderId): ProviderPreset {
    return PROVIDER_PRESETS.find((item) => item.id === provider) ?? PROVIDER_PRESETS[0];
}

const BLOCKED_METADATA_HOSTS = new Set([
    '169.254.169.254',
    'metadata.google.internal',
    'metadata',
    '100.100.100.200',
]);

export function validateProviderBaseUrl(rawUrl: string): string {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new Error('Provide a valid http:// or https:// provider base URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Provider base URL must start with http:// or https://.');
    }
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_METADATA_HOSTS.has(host)) {
        throw new Error('Provider base URL points to a restricted metadata host.');
    }
    return parsed.toString().replace(/\/+$/, '');
}

/**
 * Gemini's functionDeclaration parameter schema accepts a subset of OpenAPI 3.0.
 * Strip JSON-Schema keywords like $schema / additionalProperties and normalize nullable arrays.
 */
export function sanitizeGeminiSchema(node: unknown): Record<string, unknown> {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
        return { type: 'object', properties: {} };
    }
    const input = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(input)) {
        if (key === '$schema' || key === 'additionalProperties' || key === 'default' || key === 'exclusiveMinimum' || key === 'exclusiveMaximum') {
            continue;
        }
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
        out[key] = value;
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

async function readErrorBody(response: Response): Promise<string> {
    const raw = await response.text().catch(() => '');
    if (!raw) return `HTTP ${response.status}`;
    try {
        const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
        if (typeof json.error === 'string') return json.error;
        if (json.error && typeof json.error === 'object' && json.error.message) return json.error.message;
        if (json.message) return json.message;
    } catch {
        // Fall back to trimmed text
    }
    return raw.slice(0, 260);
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
            contents.push({ role: 'user', parts: [{ text: msg.content }] });
        } else if (msg.role === 'assistant') {
            const parts: Array<Record<string, unknown>> = [];
            if (msg.content) parts.push({ text: msg.content });
            for (const call of msg.toolCalls ?? []) {
                parts.push({ functionCall: { name: call.name, args: call.arguments } });
            }
            if (parts.length > 0) contents.push({ role: 'model', parts });
        } else if (msg.role === 'tool') {
            let parsedResp: unknown;
            try {
                parsedResp = JSON.parse(msg.content);
            } catch {
                parsedResp = { result: msg.content };
            }
            contents.push({
                role: 'user',
                parts: [
                    {
                        functionResponse: {
                            name: msg.toolName || 'tool',
                            response: typeof parsedResp === 'object' && parsedResp !== null && !Array.isArray(parsedResp)
                                ? parsedResp
                                : { result: parsedResp },
                        },
                    },
                ],
            });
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

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(`Gemini error: ${await readErrorBody(response)}`);
    }

    const payload = (await response.json()) as {
        candidates?: Array<{
            content?: {
                parts?: Array<{
                    text?: string;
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
    provider: 'openai' | 'openai_compatible',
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
        return {
            role: msg.role,
            content: msg.content,
        };
    });

    const body: Record<string, unknown> = {
        model,
        messages: mappedMessages,
        temperature: 0.2,
    };
    if (tools.length > 0) {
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

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
    };
    if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
    }

    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
    const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        const label = provider === 'openai' ? 'OpenAI' : 'Custom provider';
        throw new Error(`${label} error: ${await readErrorBody(response)}`);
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

    const message = payload.choices?.[0]?.message;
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
        model,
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
            mappedMessages.push({ role: 'user', content: msg.content });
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

    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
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
    const model = (config.model || preset.defaultModel).trim();
    const apiKey = (config.apiKey ?? '').trim();

    if (preset.requiresApiKey && !apiKey) {
        throw new Error(`Enter your ${preset.label} API key first.`);
    }

    if (config.provider === 'gemini') {
        return callGeminiTurn(apiKey, model, messages, tools, fetchImpl);
    }

    if (config.provider === 'anthropic') {
        return callAnthropicTurn(apiKey, model, messages, tools, fetchImpl);
    }

    if (config.provider === 'openai') {
        return callOpenAiCompatibleTurn('openai', 'https://api.openai.com/v1', apiKey, model, messages, tools, fetchImpl);
    }

    const baseUrl = validateProviderBaseUrl(config.baseUrl || preset.defaultBaseUrl || '');
    return callOpenAiCompatibleTurn('openai_compatible', baseUrl, apiKey, model, messages, tools, fetchImpl);
}
