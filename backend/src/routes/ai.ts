import { Router } from 'express';
import { createAsyncRouter } from '../lib/async-handler';
import { z } from 'zod';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { prisma } from '../lib/prisma';
import { decryptSecretsAny, encryptSecrets } from '../services/automation';
import { callProviderTurn, classifyChatModel, listAvailableProviderModels, normalizeGeminiModel, normalizeNvidiaModel, probeProviderHealth, PROVIDER_PRESETS, validateProviderBaseUrl } from '../services/llm-providers';
import {
    executeUserMcpTool,
    listUserMcpTools,
    parseNotificationsWithByok,
    runInHouseAgentTurn,
} from '../services/ai-agent';

const router = createAsyncRouter();
router.use(authenticateToken);

const providerEnum = z.enum([
    'gemini',
    'openrouter',
    'nvidia',
    'openai',
    'anthropic',
    'openai_compatible',
]);

const providerConfigSchema = z.object({
    provider: providerEnum,
    customProviderId: z.string().trim().max(80).optional(),
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().max(120).optional(),
    visionModel: z.string().trim().max(120).optional(),
    baseUrl: z.string().trim().max(400).optional(),
});

const agentImageSchema = z.object({
    mimeType: z.string().trim().min(1).max(60),
    base64: z.string().min(1).max(8_000_000),
});

const agentSchema = providerConfigSchema.extend({
    messages: z
        .array(
            z.object({
                role: z.enum(['user', 'assistant']),
                content: z.string().trim().max(12_000),
                images: z.array(agentImageSchema).max(3).optional(),
            }).refine(
                (msg) => msg.content.length > 0 || (msg.images?.length ?? 0) > 0,
                'Message must include text or an attached image.',
            ),
        )
        .min(1)
        .max(40),
    memories: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
    writePolicy: z.enum(['CONFIRM', 'AUTO']).optional(),
    writeMode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
    autonomous: z.boolean().optional(),
});

const executeToolSchema = z.object({
    tool: z.string().trim().min(1).max(80),
    arguments: z.record(z.string(), z.unknown()).default({}),
    writeMode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
});

const parseNotificationsSchema = providerConfigSchema.extend({
    notifications: z
        .array(
            z.object({
                id: z.string().min(1),
                title: z.string().optional(),
                text: z.string().min(1),
                timestamp: z.string().min(1),
                appName: z.string().optional(),
            }),
        )
        .max(100),
    accountNames: z.array(z.string()).max(100).default([]),
});

const KEEP_KEY_SENTINEL = '__KEEP__';

const providerEntrySchema = z.object({
    apiKey: z.string().max(500).default(''),
    model: z.string().max(120).default(''),
    visionModel: z.string().max(120).optional(),
    baseUrl: z.string().max(400).default(''),
});

const customProviderEntrySchema = z.object({
    id: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(60),
    apiKey: z.string().max(500).default(''),
    model: z.string().max(120).default(''),
    visionModel: z.string().max(120).optional(),
    baseUrl: z.string().max(400).default(''),
});

function maskApiKey(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.length <= 8) return '••••••••';
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function loadDecryptedAiSettings(userId: string): Promise<z.infer<typeof syncedAiSettingsSchema> & { updatedAt?: string } | null> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { aiConfigEncrypted: true, aiConfigIv: true },
    });
    if (!user?.aiConfigEncrypted || !user?.aiConfigIv) return null;
    const raw = decryptSecretsAny(user.aiConfigEncrypted, user.aiConfigIv, [`user:${userId}`, 'global']) as Record<string, unknown>;
    const parsed = syncedAiSettingsSchema.safeParse(raw);
    if (!parsed.success) return null;
    const data = parsed.data;
    data.entries.gemini = {
        ...data.entries.gemini,
        model: normalizeGeminiModel(data.entries.gemini.model),
        visionModel: normalizeGeminiModel(data.entries.gemini.visionModel),
    };
    data.entries.nvidia = {
        ...data.entries.nvidia,
        model: normalizeNvidiaModel(data.entries.nvidia.model),
        visionModel: normalizeNvidiaModel(data.entries.nvidia.visionModel),
    };
    return {
        ...data,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    };
}

function normalizedUrlOrigin(raw?: string): string | null {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) return null;
    try {
        const parsed = new URL(clean);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.origin.toLowerCase();
    } catch {
        return null;
    }
}

const DEFAULT_PROVIDER_ORIGINS: Partial<Record<z.infer<typeof providerEnum>, string>> = {
    openai: 'https://api.openai.com',
    anthropic: 'https://api.anthropic.com',
    gemini: 'https://generativelanguage.googleapis.com',
    openrouter: 'https://openrouter.ai',
    nvidia: 'https://integrate.api.nvidia.com',
};

async function resolveProviderApiKey(
    userId: string,
    provider: z.infer<typeof providerEnum>,
    supplied?: string,
    suppliedBaseUrl?: string,
    customProviderId?: string,
): Promise<string | undefined> {
    const clean = typeof supplied === 'string' ? supplied.trim() : '';
    if (clean && clean !== KEEP_KEY_SENTINEL) return clean;
    const saved = await loadDecryptedAiSettings(userId).catch(() => null);
    const customMatch =
        provider === 'openai_compatible' && customProviderId
            ? saved?.customProviders?.find((c) => c.id === customProviderId)
            : undefined;
    const entry = customMatch ?? saved?.entries?.[provider];
    const storedKey = entry?.apiKey?.trim();
    if (!storedKey) return undefined;

    // Never forward a stored API key to an attacker-supplied baseUrl origin.
    const requestedOrigin = normalizedUrlOrigin(suppliedBaseUrl);
    if (requestedOrigin) {
        const savedOrigin = normalizedUrlOrigin(entry?.baseUrl);
        const presetOrigin =
            normalizedUrlOrigin(PROVIDER_PRESETS.find((p) => p.id === provider)?.defaultBaseUrl) ??
            DEFAULT_PROVIDER_ORIGINS[provider] ??
            null;
        if (requestedOrigin !== savedOrigin && requestedOrigin !== presetOrigin) {
            throw new Error('Supply a fresh API key when changing the provider base URL.');
        }
    }
    return storedKey;
}

function redactAiSettingsForClient(settings: z.infer<typeof syncedAiSettingsSchema>, updatedAt?: string) {
    const entries = Object.fromEntries(
        Object.entries(settings.entries).map(([k, entry]) => {
            const key = (entry.apiKey ?? '').trim();
            return [
                k,
                {
                    apiKey: '',
                    hasApiKey: Boolean(key),
                    maskedApiKey: key ? maskApiKey(key) : '',
                    model: entry.model,
                    visionModel: entry.visionModel,
                    baseUrl: entry.baseUrl,
                },
            ];
        }),
    );
    const customProviders = (settings.customProviders ?? []).map((entry) => {
        const key = (entry.apiKey ?? '').trim();
        return {
            id: entry.id,
            name: entry.name,
            apiKey: '',
            hasApiKey: Boolean(key),
            maskedApiKey: key ? maskApiKey(key) : '',
            model: entry.model,
            visionModel: entry.visionModel,
            baseUrl: entry.baseUrl,
        };
    });
    return {
        provider: settings.provider,
        activeCustomProviderId: settings.activeCustomProviderId ?? null,
        writePolicy: settings.writePolicy,
        writeMode: settings.writeMode,
        entries,
        customProviders,
        memories: settings.memories,
        ...(updatedAt ? { updatedAt } : {}),
    };
}

const syncedAiSettingsSchema = z.object({
    provider: providerEnum.default('openrouter'),
    activeCustomProviderId: z.string().trim().max(80).nullable().optional(),
    writePolicy: z.enum(['CONFIRM', 'AUTO']).default('AUTO'),
    writeMode: z.enum(['DRAFT', 'DIRECT']).default('DRAFT'),
    entries: z.object({
        openrouter: providerEntrySchema.default({
            apiKey: '',
            model: 'openrouter/free',
            visionModel: 'openrouter/free',
            baseUrl: 'https://openrouter.ai/api/v1',
        }),
        gemini: providerEntrySchema.default({ apiKey: '', model: 'gemini-3.8-flash', visionModel: 'gemini-3.8-flash', baseUrl: '' }),
        nvidia: providerEntrySchema.default({
            apiKey: '',
            model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            visionModel: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            baseUrl: 'https://integrate.api.nvidia.com/v1',
        }),
        openai: providerEntrySchema.default({ apiKey: '', model: 'gpt-4.1-mini', visionModel: 'gpt-4.1-mini', baseUrl: '' }),
        anthropic: providerEntrySchema.default({ apiKey: '', model: 'claude-sonnet-4-20250514', visionModel: 'claude-sonnet-4-20250514', baseUrl: '' }),
        openai_compatible: providerEntrySchema.default({
            apiKey: '',
            model: 'llama-3.3-70b-versatile',
            visionModel: 'llama-3.2-90b-vision-preview',
            baseUrl: 'https://api.groq.com/openai/v1',
        }),
    }),
    customProviders: z.array(customProviderEntrySchema).max(20).optional().default([]),
    memories: z.array(z.string().trim().min(1).max(300)).max(40).default([]),
});

router.get('/settings', readLimiter, async (req: AuthRequest, res) => {
    try {
        const saved = await loadDecryptedAiSettings(req.user!.id);
        if (!saved) {
            return res.json({ data: null });
        }
        res.json({
            data: redactAiSettingsForClient(saved, saved.updatedAt),
        });
    } catch {
        res.status(500).json({ error: 'Could not load AI settings' });
    }
});

router.put('/settings', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(syncedAiSettingsSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const existing = await loadDecryptedAiSettings(req.user!.id).catch(() => null);
        const mergedEntries = { ...parsed.data.entries };
        for (const [key, entry] of Object.entries(mergedEntries) as [keyof typeof mergedEntries, z.infer<typeof providerEntrySchema>][]) {
            if (key === 'openai_compatible' && entry.baseUrl.trim()) {
                validateProviderBaseUrl(entry.baseUrl);
            }
            if (entry.apiKey.trim() === KEEP_KEY_SENTINEL) {
                mergedEntries[key] = {
                    ...entry,
                    apiKey: existing?.entries?.[key]?.apiKey ?? '',
                };
            }
        }
        const existingCustomMap = new Map((existing?.customProviders ?? []).map((c) => [c.id, c]));
        const seenCustomIds = new Set<string>();
        const mergedCustomProviders = (parsed.data.customProviders ?? [])
            .filter((entry) => {
                if (seenCustomIds.has(entry.id)) return false;
                seenCustomIds.add(entry.id);
                return true;
            })
            .map((entry) => {
                if (entry.baseUrl.trim()) {
                    validateProviderBaseUrl(entry.baseUrl);
                }
                const prev = existingCustomMap.get(entry.id);
                const resolvedKey =
                    entry.apiKey.trim() === KEEP_KEY_SENTINEL
                        ? (prev?.apiKey ?? '')
                        : entry.apiKey;
                return {
                    ...entry,
                    name: entry.name.trim() || 'Custom API',
                    apiKey: resolvedKey,
                };
            });
        const requestedActiveCustomId = parsed.data.activeCustomProviderId ?? null;
        const activeCustomEntry =
            requestedActiveCustomId
                ? mergedCustomProviders.find((c) => c.id === requestedActiveCustomId) ?? mergedCustomProviders[0]
                : mergedCustomProviders[0];
        if (parsed.data.provider === 'openai_compatible' && activeCustomEntry) {
            mergedEntries.openai_compatible = {
                apiKey: activeCustomEntry.apiKey,
                model: activeCustomEntry.model,
                visionModel: activeCustomEntry.visionModel,
                baseUrl: activeCustomEntry.baseUrl,
            };
        }
        // Chat-model capability validation (P1-2): the active provider's
        // chat and vision models must be chat-capable (embedding/TTS/etc.
        // models are rejected instead of failing every later agent turn).
        const activeProvider = parsed.data.provider;
        const activeEntry =
            activeProvider === 'openai_compatible' && activeCustomEntry
                ? activeCustomEntry
                : mergedEntries[activeProvider];
        for (const [field, modelId] of [['model', activeEntry?.model], ['visionModel', activeEntry?.visionModel]] as const) {
            if (!modelId) continue;
            const verdict = classifyChatModel(activeProvider, modelId);
            if (!verdict.chatCapable && verdict.confidence === 'known') {
                return res.status(400).json({
                    error: `The selected ${field === 'model' ? 'chat' : 'vision'} model is not chat-capable: ${verdict.reason}.`,
                    code: 'MODEL_NOT_CHAT_CAPABLE',
                });
            }
        }
        const payload = {
            ...parsed.data,
            activeCustomProviderId: activeCustomEntry?.id ?? null,
            entries: mergedEntries,
            customProviders: mergedCustomProviders,
            updatedAt: new Date().toISOString(),
        };
        const { encryptedSecrets, secretsIv } = encryptSecrets(
            payload as unknown as Record<string, string>,
            `user:${req.user!.id}`,
        );
        await prisma.user.update({
            where: { id: req.user!.id },
            data: {
                aiConfigEncrypted: encryptedSecrets,
                aiConfigIv: secretsIv,
            },
        });
        // Health probe before READY (P1-2): a save is only READY when the
        // provider actually answered; otherwise it is SAVED_UNVERIFIED.
        const providerHealth = await probeProviderHealth({
            provider: activeProvider,
            apiKey: activeEntry?.apiKey,
            model: activeEntry?.model,
            visionModel: activeEntry?.visionModel,
            baseUrl: activeEntry?.baseUrl,
        }).catch(() => null);
        res.json({
            data: redactAiSettingsForClient(payload, payload.updatedAt),
            status: providerHealth?.status === 'READY' ? 'READY' : 'SAVED_UNVERIFIED',
            providerHealth,
        });
    } catch {
        res.status(500).json({ error: 'Could not save AI settings' });
    }
});

router.get('/providers', readLimiter, (_req, res) => {
    res.json({ data: PROVIDER_PRESETS });
});

router.post('/models', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(providerConfigSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const apiKey = await resolveProviderApiKey(req.user!.id, parsed.data.provider, parsed.data.apiKey, parsed.data.baseUrl, parsed.data.customProviderId);
        const result = await listAvailableProviderModels({
            provider: parsed.data.provider,
            apiKey,
            baseUrl: parsed.data.baseUrl,
        });
        res.json({ data: result });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Could not fetch models' });
    }
});

router.get('/tools', readLimiter, async (req: AuthRequest, res) => {
    try {
        const tools = await listUserMcpTools(req.user!.id);
        res.json({ data: tools });
    } catch {
        res.status(500).json({ error: 'Could not load AI tools' });
    }
});

router.post('/test', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(providerConfigSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const apiKey = await resolveProviderApiKey(req.user!.id, parsed.data.provider, parsed.data.apiKey, parsed.data.baseUrl, parsed.data.customProviderId);
        const verdict = classifyChatModel(parsed.data.provider, parsed.data.model);
        if (!verdict.chatCapable && verdict.confidence === 'known') {
            return res.status(400).json({
                error: `The selected model is not chat-capable: ${verdict.reason}.`,
                code: 'MODEL_NOT_CHAT_CAPABLE',
            });
        }
        const providerHealth = await probeProviderHealth({ ...parsed.data, apiKey });
        if (providerHealth.status !== 'READY') {
            return res.status(400).json({ error: providerHealth.detail, code: 'PROVIDER_UNREACHABLE', providerHealth });
        }
        res.json({
            data: {
                ok: true,
                provider: providerHealth.provider,
                model: providerHealth.model,
                reply: 'OK',
                providerHealth,
            },
        });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Provider connection failed' });
    }
});

router.post('/agent', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(agentSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    // Exempt slow vision/agent turns from the global 30s server.requestTimeout kill.
    req.setTimeout(0);
    res.setTimeout?.(0);

    try {
        const apiKey = await resolveProviderApiKey(req.user!.id, parsed.data.provider, parsed.data.apiKey, parsed.data.baseUrl, parsed.data.customProviderId);
        const result = await runInHouseAgentTurn({
            userId: req.user!.id,
            config: {
                provider: parsed.data.provider,
                apiKey,
                model: parsed.data.model,
                visionModel: parsed.data.visionModel,
                baseUrl: parsed.data.baseUrl,
            },
            messages: parsed.data.messages,
            memories: parsed.data.memories,
            writePolicy: parsed.data.writePolicy,
            writeMode: parsed.data.writeMode,
            autonomous: parsed.data.autonomous,
            ip: req.ip,
        });
        res.json({ data: result });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'AI agent turn failed' });
    }
});

router.post('/agent/stream', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(agentSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    // Exempt SSE/NDJSON AI streams from the global 30s server.requestTimeout kill.
    req.setTimeout(0);
    res.setTimeout?.(0);

    let clientClosed = false;
    res.on('close', () => {
        clientClosed = true;
    });

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeLine = (obj: unknown) => {
        if (!clientClosed && !res.writableEnded) {
            res.write(`${JSON.stringify(obj)}\n`);
        }
    };

    try {
        const apiKey = await resolveProviderApiKey(req.user!.id, parsed.data.provider, parsed.data.apiKey, parsed.data.baseUrl, parsed.data.customProviderId);
        const result = await runInHouseAgentTurn({
            userId: req.user!.id,
            config: {
                provider: parsed.data.provider,
                apiKey,
                model: parsed.data.model,
                visionModel: parsed.data.visionModel,
                baseUrl: parsed.data.baseUrl,
            },
            messages: parsed.data.messages,
            memories: parsed.data.memories,
            writePolicy: parsed.data.writePolicy,
            writeMode: parsed.data.writeMode,
            autonomous: parsed.data.autonomous,
            ip: req.ip,
            onProgress: (event) => writeLine(event),
        });
        writeLine({ type: 'result', data: result });
    } catch (error) {
        writeLine({
            type: 'error',
            error: error instanceof Error ? error.message : 'AI agent turn failed',
        });
    } finally {
        if (!res.writableEnded) res.end();
    }
});

router.post('/tools/execute', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(executeToolSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const result = await executeUserMcpTool({
            userId: req.user!.id,
            tool: parsed.data.tool,
            arguments: parsed.data.arguments,
            writeMode: parsed.data.writeMode,
            ip: req.ip,
        });
        res.json({ data: result });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Tool execution failed' });
    }
});

router.post('/parse-notifications', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(parseNotificationsSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const apiKey = await resolveProviderApiKey(req.user!.id, parsed.data.provider, parsed.data.apiKey, parsed.data.baseUrl, parsed.data.customProviderId);
        const transactions = await parseNotificationsWithByok({
            config: {
                provider: parsed.data.provider,
                apiKey,
                model: parsed.data.model,
                visionModel: parsed.data.visionModel,
                baseUrl: parsed.data.baseUrl,
            },
            notifications: parsed.data.notifications,
            accountNames: parsed.data.accountNames,
        });
        res.json({ data: transactions });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Could not parse notifications' });
    }
});

export default router;
