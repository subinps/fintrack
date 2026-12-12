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
    label: string;
    access: 'read' | 'write:transactions';
    arguments: Record<string, unknown>;
    result: unknown;
    isError: boolean;
}

export interface PendingWriteAction {
    id: string;
    tool: string;
    label: string;
    arguments: Record<string, unknown>;
    description?: string;
    needsAccountSelection?: boolean;
}

export interface MemoryMutation {
    action: 'save' | 'delete';
    text: string;
}

export interface AgentTurnResult {
    reply: string;
    provider: LlmProviderId;
    model: string;
    executedTools: ExecutedToolTrace[];
    pendingActions: PendingWriteAction[];
    memoryOperations: MemoryMutation[];
}

export interface NotificationInputItem {
    id: string;
    title?: string;
    text: string;
    timestamp: string;
    appName?: string;
}

export interface AgentProgressEvent {
    type: 'status';
    text: string;
    tool?: string;
}

const VIRTUAL_AGENT_TOOLS: AgentToolDefinition[] = [
    {
        name: 'ask_account_choice',
        description:
            'Ask the user to pick the paying account using an interactive dropdown inside chat when recording an expense or entry and no paying account was mentioned or saved in memories.',
        access: 'read',
        inputSchema: {
            type: 'object',
            properties: {
                amount: { type: 'number', description: 'Expense amount in rupees' },
                description: { type: 'string', description: 'Short merchant or item description' },
                category: { type: 'string', description: 'Expense category name if known' },
                date: { type: 'string', description: 'YYYY-MM-DD date (defaults to today)' },
                question: { type: 'string', description: 'Short friendly question asking which account to use' },
            },
            required: ['amount', 'description'],
        },
    },
    {
        name: 'save_memory',
        description:
            'Save a persistent user preference or rule to FinTrack AI memories (for example, default paying account or category preference when nothing is specified).',
        access: 'read',
        inputSchema: {
            type: 'object',
            properties: {
                memory: {
                    type: 'string',
                    description: 'Concise rule to remember, e.g. "Default paying account: HDFC Savings"',
                },
            },
            required: ['memory'],
        },
    },
    {
        name: 'delete_memory',
        description: 'Remove an existing saved memory/preference when the user asks to forget it.',
        access: 'read',
        inputSchema: {
            type: 'object',
            properties: {
                memory: { type: 'string', description: 'Exact text or keyword of the memory to forget' },
            },
            required: ['memory'],
        },
    },
];

const TOOL_ACTIVITY_MAP: Record<string, { active: string; done: string }> = {
    list_accounts: { active: 'Checking your accounts…', done: 'Checked accounts' },
    get_account: { active: 'Inspecting account details…', done: 'Checked account' },
    list_transactions: { active: 'Searching recent transactions…', done: 'Checked transactions' },
    quick_add_expense: { active: 'Preparing expense entry…', done: 'Expense entry' },
    post_transaction: { active: 'Preparing ledger entry…', done: 'Ledger entry' },
    update_transaction: { active: 'Updating transaction…', done: 'Updated transaction' },
    list_budgets: { active: 'Checking your budgets…', done: 'Checked budgets' },
    safe_to_spend: { active: 'Calculating safe-to-spend…', done: 'Checked safe-to-spend' },
    net_worth_breakdown: { active: 'Calculating net worth breakdown…', done: 'Net worth breakdown' },
    spending_by_category: { active: 'Analyzing spending by category…', done: 'Category spending' },
    profit_loss: { active: 'Checking income & expense summary…', done: 'Income & expense' },
    balance_sheet: { active: 'Reading balance sheet…', done: 'Balance sheet' },
    cash_flow: { active: 'Checking cash flow…', done: 'Cash flow' },
    list_shared_groups: { active: 'Checking shared split groups…', done: 'Checked split groups' },
    add_shared_expense: { active: 'Preparing shared split expense…', done: 'Shared expense' },
    list_goals: { active: 'Checking savings goals…', done: 'Checked goals' },
    list_debts: { active: 'Checking debts & loans…', done: 'Checked debts' },
    list_recurring: { active: 'Checking recurring rules…', done: 'Checked recurring rules' },
    financial_insights: { active: 'Gathering financial insights…', done: 'Financial insights' },
    ask_account_choice: { active: 'Asking you to choose an account…', done: 'Account selection' },
    save_memory: { active: 'Saving preference to memory…', done: 'Saved memory' },
    delete_memory: { active: 'Updating saved memories…', done: 'Forgot memory' },
};

export function describeToolActivity(toolName: string, args: Record<string, unknown> = {}, done = false): string {
    if (!done && toolName === 'quick_add_expense' && args.amount) {
        const desc = typeof args.description === 'string' && args.description.trim() ? ` for ${args.description.trim()}` : '';
        return `Preparing ₹${args.amount} expense${desc}…`;
    }
    const mapped = TOOL_ACTIVITY_MAP[toolName];
    if (mapped) return done ? mapped.done : mapped.active;
    const readable = toolName.replace(/_/g, ' ');
    return done ? readable : `Running ${readable}…`;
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
        const mcpTools: AgentToolDefinition[] = listed.tools.map((tool) => ({
            name: tool.name,
            description: tool.description ?? '',
            inputSchema: (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>,
            access: accessMap.get(tool.name) ?? 'read',
        }));
        return await fn({ client, tools: [...mcpTools, ...VIRTUAL_AGENT_TOOLS] });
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
    return withUserMcpClient({ userId, writeMode: 'DRAFT' }, async ({ tools }) =>
        tools.filter((t) => !VIRTUAL_AGENT_TOOLS.some((v) => v.name === t.name)),
    );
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
                label: describeToolActivity(params.tool, params.arguments ?? {}, true),
                access: match.access,
                arguments: params.arguments ?? {},
                result: parsed,
                isError,
            };
        },
    );
}

function buildAgentSystemPrompt(writePolicy: WritePolicy, writeMode: WriteMode, memories: string[]): string {
    const today = new Date().toISOString().slice(0, 10);
    const writeBehavior =
        writePolicy === 'CONFIRM'
            ? 'Write tools require user confirmation in the UI: still emit the exact write tool call so the app renders an interactive review card.'
            : writeMode === 'DIRECT'
              ? 'Write tools post directly to the user ledger.'
              : 'Write tools create DRAFT transactions for review in FinTrack.';

    const memorySection =
        memories.length > 0
            ? [
                  'SAVED USER MEMORIES (always apply these preferences when relevant):',
                  ...memories.map((m, idx) => `${idx + 1}. ${m}`),
              ].join('\n')
            : 'SAVED USER MEMORIES: None saved yet.';

    return [
        'You are FinTrack AI, a helpful personal finance assistant connected to the user’s FinTrack ledger.',
        `Today is ${today}. Amounts in write tool inputs are rupees; JSON responses use paise strings unless noted.`,
        writeBehavior,
        memorySection,
        'Rules:',
        '1. Before answering questions or preparing transactions, call read tools (list_accounts, list_transactions, list_budgets, list_shared_groups, net_worth_breakdown) when exact account/category names or IDs are needed.',
        '2. Missing paying account rule: When the user asks to record an expense without naming the paying account AND no Saved Memory specifies a default paying account, DO NOT silently pick a default account. Call `ask_account_choice` with the parsed amount, description, category, and date so the chat UI displays an interactive account dropdown for the user!',
        '3. If a Saved Memory specifies a default paying account (e.g. "Default paying account: HDFC Savings") and the user omits the account, use that account directly in `quick_add_expense`.',
        '4. When the user asks to remember a preference (e.g. "Remember to use HDFC if nothing is specified", "Always categorize Swiggy as Food"), call `save_memory` with a concise memory statement. If they ask to forget one, call `delete_memory`.',
        '5. Never fabricate account IDs, balances, or claim a write succeeded unless the tool actually executed.',
        '6. Keep replies concise, warm, and clear.',
    ].join('\n');
}

export async function runInHouseAgentTurn(params: {
    userId: string;
    config: LlmProviderConfig;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    memories?: string[];
    writePolicy?: WritePolicy;
    writeMode?: WriteMode;
    ip?: string;
    fetchImpl?: FetchLike;
    onProgress?: (event: AgentProgressEvent) => void;
}): Promise<AgentTurnResult> {
    const writePolicy: WritePolicy = params.writePolicy ?? 'CONFIRM';
    const writeMode: WriteMode = params.writeMode ?? 'DRAFT';
    const memories = (params.memories ?? []).map((m) => m.trim()).filter(Boolean).slice(0, 30);
    const executedTools: ExecutedToolTrace[] = [];
    const memoryOperations: MemoryMutation[] = [];

    params.onProgress?.({ type: 'status', text: 'Understanding your request…' });

    return withUserMcpClient(
        { userId: params.userId, writeMode, ip: params.ip },
        async ({ client, tools }) => {
            const accessByName = new Map(tools.map((tool) => [tool.name, tool.access]));
            const descByName = new Map(tools.map((tool) => [tool.name, tool.description]));

            const thread: AgentChatMessage[] = [
                { role: 'system', content: buildAgentSystemPrompt(writePolicy, writeMode, memories) },
                ...params.messages.map((msg) => ({ role: msg.role, content: msg.content })),
            ];

            let lastProvider = params.config.provider;
            let lastModel = params.config.model ?? '';

            for (let step = 0; step < 6; step += 1) {
                if (step > 0) {
                    params.onProgress?.({ type: 'status', text: 'Putting the answer together…' });
                }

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
                        memoryOperations,
                    };
                }

                // Handle virtual ask_account_choice call immediately as an interactive account-picker action
                const askChoiceCall = turn.toolCalls.find((call) => call.name === 'ask_account_choice');
                if (askChoiceCall) {
                    const args = askChoiceCall.arguments ?? {};
                    const question =
                        (typeof args.question === 'string' && args.question.trim()) ||
                        turn.text ||
                        'Which account did you pay from? Choose one below to save this entry.';
                    const pendingAction: PendingWriteAction = {
                        id: askChoiceCall.id,
                        tool: 'quick_add_expense',
                        label: describeToolActivity('quick_add_expense', args, true),
                        arguments: {
                            amount: args.amount,
                            description: args.description,
                            ...(args.category ? { category: args.category } : {}),
                            ...(args.date ? { date: args.date } : {}),
                        },
                        needsAccountSelection: true,
                    };
                    return {
                        reply: question,
                        provider: lastProvider,
                        model: lastModel,
                        executedTools,
                        pendingActions: [pendingAction],
                        memoryOperations,
                    };
                }

                const pendingWrites =
                    writePolicy === 'CONFIRM'
                        ? turn.toolCalls.filter((call) => accessByName.get(call.name) === 'write:transactions')
                        : [];

                if (pendingWrites.length > 0) {
                    for (const call of turn.toolCalls) {
                        if (accessByName.get(call.name) !== 'read') continue;
                        if (call.name === 'save_memory' || call.name === 'delete_memory') {
                            const memText = String(call.arguments?.memory ?? '').trim();
                            if (memText) {
                                memoryOperations.push({
                                    action: call.name === 'save_memory' ? 'save' : 'delete',
                                    text: memText,
                                });
                            }
                            executedTools.push({
                                id: call.id,
                                tool: call.name,
                                label: describeToolActivity(call.name, call.arguments, true),
                                access: 'read',
                                arguments: call.arguments,
                                result: { ok: true, memory: memText },
                                isError: false,
                            });
                            continue;
                        }
                        params.onProgress?.({
                            type: 'status',
                            text: describeToolActivity(call.name, call.arguments ?? {}),
                            tool: call.name,
                        });
                        const raw = (await client.callTool({
                            name: call.name,
                            arguments: call.arguments ?? {},
                        })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
                        const { parsed, isError } = parseToolResponseContent(raw);
                        executedTools.push({
                            id: call.id,
                            tool: call.name,
                            label: describeToolActivity(call.name, call.arguments ?? {}, true),
                            access: 'read',
                            arguments: call.arguments ?? {},
                            result: parsed,
                            isError,
                        });
                    }

                    const pendingActions: PendingWriteAction[] = pendingWrites.map((call) => {
                        const needsAccount =
                            call.name === 'quick_add_expense' &&
                            !call.arguments?.paid_from &&
                            !call.arguments?.paidFrom;
                        return {
                            id: call.id,
                            tool: call.name,
                            label: describeToolActivity(call.name, call.arguments ?? {}, true),
                            arguments: call.arguments ?? {},
                            description: descByName.get(call.name),
                            needsAccountSelection: needsAccount,
                        };
                    });

                    const needsAcctPrompt = pendingActions.some((a) => a.needsAccountSelection);
                    const reply =
                        turn.text ||
                        (needsAcctPrompt
                            ? 'Choose which account you paid from below and confirm to save this entry.'
                            : `Review the details below and confirm to ${writeMode === 'DIRECT' ? 'post directly' : 'save as a draft'}.`);

                    return {
                        reply,
                        provider: lastProvider,
                        model: lastModel,
                        executedTools,
                        pendingActions,
                        memoryOperations,
                    };
                }

                thread.push({
                    role: 'assistant',
                    content: turn.text,
                    toolCalls: turn.toolCalls,
                });

                for (const call of turn.toolCalls) {
                    const access = accessByName.get(call.name) ?? 'read';
                    if (call.name === 'save_memory' || call.name === 'delete_memory') {
                        const memText = String(call.arguments?.memory ?? '').trim();
                        params.onProgress?.({
                            type: 'status',
                            text: describeToolActivity(call.name, call.arguments ?? {}),
                            tool: call.name,
                        });
                        if (memText) {
                            memoryOperations.push({
                                action: call.name === 'save_memory' ? 'save' : 'delete',
                                text: memText,
                            });
                        }
                        const out = { ok: Boolean(memText), action: call.name, memory: memText };
                        executedTools.push({
                            id: call.id,
                            tool: call.name,
                            label: describeToolActivity(call.name, call.arguments ?? {}, true),
                            access: 'read',
                            arguments: call.arguments ?? {},
                            result: out,
                            isError: !memText,
                        });
                        thread.push({
                            role: 'tool',
                            toolCallId: call.id,
                            toolName: call.name,
                            content: JSON.stringify(out),
                        });
                        continue;
                    }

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
                            label: describeToolActivity(call.name, call.arguments ?? {}, true),
                            access,
                            arguments: call.arguments ?? {},
                            result: { error: `Unknown tool "${call.name}"` },
                            isError: true,
                        });
                        continue;
                    }

                    params.onProgress?.({
                        type: 'status',
                        text: describeToolActivity(call.name, call.arguments ?? {}),
                        tool: call.name,
                    });
                    const raw = (await client.callTool({
                        name: call.name,
                        arguments: call.arguments ?? {},
                    })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
                    const { parsed, text, isError } = parseToolResponseContent(raw);
                    executedTools.push({
                        id: call.id,
                        tool: call.name,
                        label: describeToolActivity(call.name, call.arguments ?? {}, true),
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
                memoryOperations,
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
