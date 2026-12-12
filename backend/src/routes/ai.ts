import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { parseBody, readLimiter, writeLimiter } from '../lib/validation';
import { callProviderTurn, PROVIDER_PRESETS } from '../services/llm-providers';
import {
    executeUserMcpTool,
    listUserMcpTools,
    parseNotificationsWithByok,
    runInHouseAgentTurn,
} from '../services/ai-agent';

const router = Router();
router.use(authenticateToken);

const providerEnum = z.enum(['gemini', 'openai', 'anthropic', 'openai_compatible']);

const providerConfigSchema = z.object({
    provider: providerEnum,
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().max(120).optional(),
    baseUrl: z.string().trim().max(400).optional(),
});

const agentSchema = providerConfigSchema.extend({
    messages: z
        .array(
            z.object({
                role: z.enum(['user', 'assistant']),
                content: z.string().trim().min(1).max(12_000),
            }),
        )
        .min(1)
        .max(40),
    memories: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
    writePolicy: z.enum(['CONFIRM', 'AUTO']).default('CONFIRM'),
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

router.get('/providers', readLimiter, (_req, res) => {
    res.json({ data: PROVIDER_PRESETS });
});

router.get('/tools', readLimiter, async (req: AuthRequest, res) => {
    try {
        const tools = await listUserMcpTools(req.user!.id);
        res.json({ data: tools });
    } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : 'Could not load AI tools' });
    }
});

router.post('/test', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(providerConfigSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const result = await callProviderTurn({
            config: parsed.data,
            messages: [{ role: 'user', content: 'Reply with OK only.' }],
        });
        res.json({
            data: {
                ok: true,
                provider: result.provider,
                model: result.model,
                reply: result.text || 'OK',
            },
        });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Provider connection failed' });
    }
});

router.post('/agent', writeLimiter, async (req: AuthRequest, res) => {
    const parsed = parseBody(agentSchema, req.body);
    if (!parsed.ok) return res.status(400).json(parsed.error);

    try {
        const result = await runInHouseAgentTurn({
            userId: req.user!.id,
            config: {
                provider: parsed.data.provider,
                apiKey: parsed.data.apiKey,
                model: parsed.data.model,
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

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeLine = (obj: unknown) => {
        if (!res.writableEnded) {
            res.write(`${JSON.stringify(obj)}\n`);
        }
    };

    try {
        const result = await runInHouseAgentTurn({
            userId: req.user!.id,
            config: {
                provider: parsed.data.provider,
                apiKey: parsed.data.apiKey,
                model: parsed.data.model,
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
        const transactions = await parseNotificationsWithByok({
            config: {
                provider: parsed.data.provider,
                apiKey: parsed.data.apiKey,
                model: parsed.data.model,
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
