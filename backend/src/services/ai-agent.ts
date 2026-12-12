import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { prisma } from '../lib/prisma';
import { buildMcpServer, type McpToolEntry } from '../mcp/server';
import type { AuthenticatedToken, WriteMode } from './tokens';
import {
    callProviderTurn,
    type AgentChatMessage,
    type AgentToolDefinition,
    type FetchLike,
    type LlmProviderConfig,
    type LlmProviderId,
} from './llm-providers';

export type WritePolicy = 'CONFIRM' | 'AUTO';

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

export interface AgentTurnResult {
    reply: string;
    provider: LlmProviderId;
    model: string;
    executedTools: ExecutedToolTrace[];
    pendingActions: PendingWriteAction[];
}

export interface NotificationInputItem {
    id: string;
    title?: string;
    text: string;
    timestamp: string;
    appName?: string;
}

async function withUserMcpClient<T>(
    params: { userId: string; writeMode?: WriteMode; ip?: string },
    fn: (ctx: { client: Client; tools: AgentToolDefinition[] }) => Promise<T>,
): Promise<T> {
    const user = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { mcpAuditEnabled: true },
    });

    const syntheticToken: AuthenticatedToken = {
        id: 'in-house-agent',
        userId: params.userId,
        name: 'FinTrack AI Agent',
        scopes: ['read', 'write:transactions'],
        writeMode: params.writeMode ?? 'DRAFT',
        accountAllowList: [],
        auditEnabled: user?.mcpAuditEnabled ?? true,
    };

    const catalog: McpToolEntry[] = [];
    const server = buildMcpServer(syntheticToken, params.ip, catalog);
    const client = new Client({ name: 'fintrack-inhouse-agent', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
        const accessMap = new Map(catalog.map((entry) => [entry.name, entry.access]));
        const listed = await client.listTools();
        const tools: AgentToolDefinition[] = listed.tools.map((tool) => ({
            name: tool.name,
            description: tool.description ?? '',
            inputSchema: (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>,
            access: accessMap.get(tool.name) ?? 'read',
        }));
        return await fn({ client, tools });
    } finally {
        await Promise.allSettled([client.close(), server.close()]);
    }
}

function parseToolResponseContent(rawResult: { content?: Array<{ type?: string; text?: string }>; isError?: boolean }): {
    parsed: unknown;
    text: string;
    isError: boolean;
} {
    const text = (rawResult.content ?? [])
        .map((item) => (typeof item?.text === 'string' ? item.text : JSON.stringify(item)))
        .join('\n')
        .trim();

    let parsed: unknown = text;
    if (text) {
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = text;
        }
    }
    return {
        parsed,
        text: text || '{}',
        isError: Boolean(rawResult.isError),
    };
}

export async function listUserMcpTools(userId: string): Promise<AgentToolDefinition[]> {
    return withUserMcpClient({ userId, writeMode: 'DRAFT' }, async ({ tools }) => tools);
}

export async function executeUserMcpTool(params: {
    userId: string;
    tool: string;
    arguments: Record<string, unknown>;
    writeMode?: WriteMode;
    ip?: string;
}): Promise<ExecutedToolTrace> {
    return withUserMcpClient(
        { userId: params.userId, writeMode: params.writeMode ?? 'DRAFT', ip: params.ip },
        async ({ client, tools }) => {
            const match = tools.find((item) => item.name === params.tool);
            if (!match) {
                throw new Error(`Unknown FinTrack tool "${params.tool}".`);
            }
            const raw = (await client.callTool({
                name: params.tool,
                arguments: params.arguments ?? {},
            })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
            const { parsed, isError } = parseToolResponseContent(raw);
            return {
                id: `exec_${Date.now()}`,
                tool: params.tool,
                access: match.access,
                arguments: params.arguments ?? {},
                result: parsed,
                isError,
            };
        },
    );
}

function buildAgentSystemPrompt(writePolicy: WritePolicy, writeMode: WriteMode): string {
    const today = new Date().toISOString().slice(0, 10);
    const writeBehavior =
        writePolicy === 'CONFIRM'
            ? 'Write tools require user confirmation in the UI: still emit the exact write tool call with complete arguments so the app can present a confirmation card.'
            : writeMode === 'DIRECT'
              ? 'Write tools post directly to the user ledger.'
              : 'Write tools create DRAFT transactions for review in FinTrack.';

    return [
        'You are FinTrack AI, the user’s in-house financial assistant connected directly to FinTrack MCP tools.',
        `Today is ${today}. Amounts in write tool inputs are rupees (numbers); balances returned in JSON are paise strings unless noted.`,
        writeBehavior,
        'Rules:',
        '1. Before creating a transaction or answering questions about balances, budgets, splits, debts, or goals, call read tools (e.g. list_accounts, list_transactions, list_budgets, list_shared_groups, net_worth_breakdown) when you do not already have exact names/IDs in context.',
        '2. Prefer quick_add_expense for straightforward expenses when the user specifies an amount, item/description, and optionally a bank/cash account or category.',
        '3. Never fabricate account IDs, balances, or confirmation that a write succeeded when a tool has not run yet.',
        '4. Keep replies concise, clear, and transparent about what tools ran or what action is awaiting approval.',
    ].join('\n');
}

export async function runInHouseAgentTurn(params: {
    userId: string;
    config: LlmProviderConfig;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    writePolicy?: WritePolicy;
    writeMode?: WriteMode;
    ip?: string;
    fetchImpl?: FetchLike;
}): Promise<AgentTurnResult> {
    const writePolicy: WritePolicy = params.writePolicy ?? 'CONFIRM';
    const writeMode: WriteMode = params.writeMode ?? 'DRAFT';
    const executedTools: ExecutedToolTrace[] = [];

    return withUserMcpClient(
        { userId: params.userId, writeMode, ip: params.ip },
        async ({ client, tools }) => {
            const accessByName = new Map(tools.map((tool) => [tool.name, tool.access]));
            const descByName = new Map(tools.map((tool) => [tool.name, tool.description]));

            const thread: AgentChatMessage[] = [
                { role: 'system', content: buildAgentSystemPrompt(writePolicy, writeMode) },
                ...params.messages.map((msg) => ({ role: msg.role, content: msg.content })),
            ];

            let lastProvider = params.config.provider;
            let lastModel = params.config.model ?? '';

            for (let step = 0; step < 6; step += 1) {
                const turn = await callProviderTurn({
                    config: params.config,
                    messages: thread,
                    tools,
                    fetchImpl: params.fetchImpl,
                });
                lastProvider = turn.provider;
                lastModel = turn.model;

                if (turn.toolCalls.length === 0) {
                    return {
                        reply: turn.text || 'Done.',
                        provider: lastProvider,
                        model: lastModel,
                        executedTools,
                        pendingActions: [],
                    };
                }

                const pendingWrites =
                    writePolicy === 'CONFIRM'
                        ? turn.toolCalls.filter((call) => accessByName.get(call.name) === 'write:transactions')
                        : [];

                // If the model requested write tool(s) under CONFIRM mode, execute any read calls first,
                // then surface the write actions for explicit user approval before committing.
                if (pendingWrites.length > 0) {
                    for (const call of turn.toolCalls) {
                        if (accessByName.get(call.name) !== 'read') continue;
                        const raw = (await client.callTool({
                            name: call.name,
                            arguments: call.arguments ?? {},
                        })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
                        const { parsed, isError } = parseToolResponseContent(raw);
                        executedTools.push({
                            id: call.id,
                            tool: call.name,
                            access: 'read',
                            arguments: call.arguments ?? {},
                            result: parsed,
                            isError,
                        });
                    }

                    const pendingActions: PendingWriteAction[] = pendingWrites.map((call) => ({
                        id: call.id,
                        tool: call.name,
                        arguments: call.arguments ?? {},
                        description: descByName.get(call.name),
                    }));

                    const summaryLines = pendingActions.map(
                        (action) => `• ${action.tool}(${JSON.stringify(action.arguments)})`,
                    );
                    const reply =
                        turn.text ||
                        `Review and approve ${pendingActions.length === 1 ? 'this action' : 'these actions'} to update your ledger:\n${summaryLines.join('\n')}`;

                    return {
                        reply,
                        provider: lastProvider,
                        model: lastModel,
                        executedTools,
                        pendingActions,
                    };
                }

                thread.push({
                    role: 'assistant',
                    content: turn.text,
                    toolCalls: turn.toolCalls,
                });

                for (const call of turn.toolCalls) {
                    const access = accessByName.get(call.name) ?? 'read';
                    if (!accessByName.has(call.name)) {
                        const errPayload = JSON.stringify({ error: `Unknown tool "${call.name}"` });
                        thread.push({
                            role: 'tool',
                            toolCallId: call.id,
                            toolName: call.name,
                            content: errPayload,
                        });
                        executedTools.push({
                            id: call.id,
                            tool: call.name,
                            access,
                            arguments: call.arguments ?? {},
                            result: { error: `Unknown tool "${call.name}"` },
                            isError: true,
                        });
                        continue;
                    }

                    const raw = (await client.callTool({
                        name: call.name,
                        arguments: call.arguments ?? {},
                    })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
                    const { parsed, text, isError } = parseToolResponseContent(raw);
                    executedTools.push({
                        id: call.id,
                        tool: call.name,
                        access,
                        arguments: call.arguments ?? {},
                        result: parsed,
                        isError,
                    });
                    thread.push({
                        role: 'tool',
                        toolCallId: call.id,
                        toolName: call.name,
                        content: text,
                    });
                }
            }

            return {
                reply: 'Reached the maximum number of tool steps. Please narrow down your request or confirm the next step.',
                provider: lastProvider,
                model: lastModel,
                executedTools,
                pendingActions: [],
            };
        },
    );
}

export async function parseNotificationsWithByok(params: {
    config: LlmProviderConfig;
    notifications: NotificationInputItem[];
    accountNames: string[];
    fetchImpl?: FetchLike;
}): Promise<unknown[]> {
    if (params.notifications.length === 0) return [];
    const notificationsText = params.notifications
        .map(
            (n) =>
                `ID: ${n.id}\nApp: ${n.appName || 'Unknown'}${n.title ? `\nTitle: ${n.title}` : ''}\nTime: ${n.timestamp}\nText: "${n.text}"`,
        )
        .join('\n---\n');

    const prompt = [
        'You are a financial transaction analyzer.',
        'Analyze the following mobile notifications and extract distinct financial transactions.',
        `Existing Accounts: ${params.accountNames.join(', ') || 'None'}`,
        `Current Date: ${new Date().toISOString().split('T')[0]}`,
        'Rules:',
        '1. Skip OTPs, balance alerts, marketing promos, or declined/failed messages.',
        '2. Merge duplicate alerts for the same transaction into one object with multiple notificationIds.',
        '3. Pair matching debit+credit alerts between accounts as TRANSFER.',
        '4. Output ONLY a JSON array matching:',
        '[{"notificationIds":["id1"],"date":"ISO String","description":"Short description","amount":123.45,"type":"INCOME|EXPENSE|TRANSFER","sourceAccount":"Account or null","destinationAccount":"Account or null","confidence":"HIGH|MEDIUM|LOW"}]',
        '',
        'Notifications:',
        notificationsText,
    ].join('\n');

    const turn = await callProviderTurn({
        config: params.config,
        messages: [{ role: 'user', content: prompt }],
        tools: [],
        fetchImpl: params.fetchImpl,
    });

    const cleaned = turn.text
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();

    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start === -1 || end === -1 || end < start) {
        return [];
    }
    try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}
