import { Platform } from 'react-native';
import api from '../lib/api';
import * as SecureStore from '../lib/secureStore';
import {
  callCloudProviderDirect,
  getActiveAiConfig,
  getCloudProviderPreset,
  type AgentChatTurnMessage,
  type AgentToolDef,
  type AiEngineId,
  type AiWriteMode,
  type AiWritePolicy,
} from './aiProviders';
import { getReadyLocalModel } from './localAi';
import { AGENT_STEP_SCHEMA, parseLocalAgentStep } from './localAiParser';
import { executeLocalTool, LOCAL_TOOL_DEFINITIONS } from './localAiTools';

export interface MobileExecutedTool {
  id: string;
  tool: string;
  access: 'read' | 'write:transactions';
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
}

export interface MobilePendingAction {
  id: string;
  tool: string;
  arguments: Record<string, unknown>;
  description?: string;
}

export interface MobileAgentTurnResult {
  reply: string;
  provider: AiEngineId;
  model: string;
  executedTools: MobileExecutedTool[];
  pendingActions: MobilePendingAction[];
}

const COMPACT_LOCAL_LLM_TOOL_NAMES = new Set([
  'list_accounts',
  'list_transactions',
  'quick_add_expense',
  'post_transaction',
  'list_budgets',
  'safe_to_spend',
  'net_worth_breakdown',
  'list_shared_groups',
]);

async function isOfflineLocalLedger(): Promise<boolean> {
  const mode = await SecureStore.getItemAsync('app_mode');
  return mode === 'local';
}

async function fetchServerTools(): Promise<AgentToolDef[]> {
  const res = await api.get<{ data: AgentToolDef[] }>('/ai/tools');
  return res.data?.data ?? [];
}

async function executeServerTool(
  tool: string,
  args: Record<string, unknown>,
  writeMode: AiWriteMode,
): Promise<MobileExecutedTool> {
  const res = await api.post<{ data: MobileExecutedTool }>('/ai/tools/execute', {
    tool,
    arguments: args,
    writeMode,
  });
  return res.data.data;
}

async function runOnDeviceLlamaLoop(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  tools: AgentToolDef[];
  executeTool: (tool: string, args: Record<string, unknown>) => Promise<MobileExecutedTool>;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
}): Promise<MobileAgentTurnResult> {
  if (Platform.OS === 'web') {
    throw new Error('Local AI only runs on native mobile builds.');
  }
  const model = await getReadyLocalModel();
  if (!model) {
    throw new Error('Download a Local AI model in Automation & AI settings first.');
  }

  let llamaMod: typeof import('llama.rn');
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    llamaMod = require('llama.rn') as typeof import('llama.rn');
    if (!llamaMod || typeof llamaMod.initLlama !== 'function') throw new Error('missing initLlama');
  } catch {
    throw new Error('Local AI runtime requires a compiled native mobile APK (64-bit arm64).');
  }

  // Keep prompt compact so 0.5B–3B local models stay inside n_ctx cleanly.
  const compactTools = params.tools.filter((t) => COMPACT_LOCAL_LLM_TOOL_NAMES.has(t.name));
  const activeTools = compactTools.length > 0 ? compactTools : params.tools.slice(0, 8);
  const accessMap = new Map(activeTools.map((t) => [t.name, t.access]));
  const descMap = new Map(activeTools.map((t) => [t.name, t.description]));

  const toolSummary = activeTools
    .map((t) => {
      const props = (t.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
      return `- ${t.name}(${Object.keys(props).join(', ')}) [${t.access === 'read' ? 'read' : 'write'}]: ${t.description}`;
    })
    .join('\n');

  const systemPrompt = [
    `You are FinTrack AI on-device. Today is ${new Date().toISOString().slice(0, 10)}.`,
    'Respond ONLY as JSON matching {"action":"tool_call"|"final","tool":string|null,"argumentsJson":string|null,"reply":string}.',
    'Before writing a transaction, check accounts with list_accounts if needed. Amounts are rupees.',
    'Available tools:',
    toolSummary,
  ].join('\n');

  const context = await llamaMod.initLlama({
    model: model.localUri,
    n_ctx: 2048,
    n_threads: 4,
    n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
    use_mmap: true,
  });

  const executedTools: MobileExecutedTool[] = [];
  const transcript: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...params.messages.slice(-8),
  ];

  try {
    for (let step = 0; step < 4; step += 1) {
      await context.clearCache(false).catch(() => undefined);
      const completion = await context.completion({
        messages: transcript,
        temperature: 0.15,
        n_predict: 260,
        enable_thinking: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            strict: true,
            schema: AGENT_STEP_SCHEMA,
          },
        },
      });

      const parsed = parseLocalAgentStep(completion.text);
      if (!parsed || parsed.action === 'final' || !parsed.tool) {
        return {
          reply: parsed?.reply || 'Done.',
          provider: 'local',
          model: model.name,
          executedTools,
          pendingActions: [],
        };
      }

      const access = accessMap.get(parsed.tool) ?? 'read';
      if (access === 'write:transactions' && params.writePolicy === 'CONFIRM') {
        const pending: MobilePendingAction = {
          id: `local_${Date.now()}`,
          tool: parsed.tool,
          arguments: parsed.arguments,
          description: descMap.get(parsed.tool),
        };
        return {
          reply:
            parsed.reply ||
            `Approve ${parsed.tool}(${JSON.stringify(parsed.arguments)}) to save this ${params.writeMode === 'DIRECT' ? 'entry' : 'draft'}?`,
          provider: 'local',
          model: model.name,
          executedTools,
          pendingActions: [pending],
        };
      }

      const execResult = await params.executeTool(parsed.tool, parsed.arguments);
      executedTools.push(execResult);
      transcript.push({
        role: 'assistant',
        content: JSON.stringify({
          action: 'tool_call',
          tool: parsed.tool,
          argumentsJson: JSON.stringify(parsed.arguments),
          reply: '',
        }),
      });
      transcript.push({
        role: 'user',
        content: `Tool ${parsed.tool} result: ${JSON.stringify(execResult.result).slice(0, 1200)}`,
      });
    }

    return {
      reply: 'Finished tool steps. Let me know if you want to refine anything.',
      provider: 'local',
      model: model.name,
      executedTools,
      pendingActions: [],
    };
  } finally {
    await context.release().catch(() => undefined);
  }
}

async function runOfflineCloudLoop(params: {
  provider: Exclude<AiEngineId, 'local'>;
  apiKey: string;
  model: string;
  baseUrl: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
}): Promise<MobileAgentTurnResult> {
  const accessMap = new Map(LOCAL_TOOL_DEFINITIONS.map((t) => [t.name, t.access]));
  const descMap = new Map(LOCAL_TOOL_DEFINITIONS.map((t) => [t.name, t.description]));
  const executedTools: MobileExecutedTool[] = [];

  const thread: AgentChatTurnMessage[] = [
    {
      role: 'system',
      content: [
        `You are FinTrack AI connected to the user's offline local SQLite ledger. Today is ${new Date().toISOString().slice(0, 10)}.`,
        'Amounts in tool inputs are rupees. Call list_accounts before creating a transaction if you need exact account names/IDs.',
      ].join('\n'),
    },
    ...params.messages,
  ];

  let resolvedModel = params.model;
  for (let step = 0; step < 5; step += 1) {
    const turn = await callCloudProviderDirect({
      provider: params.provider,
      apiKey: params.apiKey,
      model: params.model,
      baseUrl: params.baseUrl,
      messages: thread,
      tools: LOCAL_TOOL_DEFINITIONS,
    });
    resolvedModel = turn.model;

    if (turn.toolCalls.length === 0) {
      return {
        reply: turn.text || 'Done.',
        provider: params.provider,
        model: resolvedModel,
        executedTools,
        pendingActions: [],
      };
    }

    const pendingWrites =
      params.writePolicy === 'CONFIRM'
        ? turn.toolCalls.filter((call) => accessMap.get(call.name) === 'write:transactions')
        : [];

    if (pendingWrites.length > 0) {
      for (const call of turn.toolCalls) {
        if (accessMap.get(call.name) !== 'read') continue;
        const out = await executeLocalTool(call.name, call.arguments, params.writeMode);
        executedTools.push({
          id: call.id,
          tool: call.name,
          access: 'read',
          arguments: call.arguments,
          ...out,
        });
      }
      return {
        reply:
          turn.text ||
          `Approve ${pendingWrites.map((w) => w.name).join(', ')} to update your offline ledger.`,
        provider: params.provider,
        model: resolvedModel,
        executedTools,
        pendingActions: pendingWrites.map((call) => ({
          id: call.id,
          tool: call.name,
          arguments: call.arguments,
          description: descMap.get(call.name),
        })),
      };
    }

    thread.push({ role: 'assistant', content: turn.text, toolCalls: turn.toolCalls });
    for (const call of turn.toolCalls) {
      const access = accessMap.get(call.name) ?? 'read';
      const out = await executeLocalTool(call.name, call.arguments, params.writeMode);
      executedTools.push({
        id: call.id,
        tool: call.name,
        access,
        arguments: call.arguments,
        ...out,
      });
      thread.push({
        role: 'tool',
        toolCallId: call.id,
        toolName: call.name,
        content: JSON.stringify(out.result),
      });
    }
  }

  return {
    reply: 'Reached max AI tool steps.',
    provider: params.provider,
    model: resolvedModel,
    executedTools,
    pendingActions: [],
  };
}

export async function runMobileAgentTurn(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
): Promise<MobileAgentTurnResult> {
  const [config, offline] = await Promise.all([getActiveAiConfig(), isOfflineLocalLedger()]);

  if (!offline && config.provider !== 'local') {
    const preset = getCloudProviderPreset(config.provider);
    if (preset.requiresApiKey && !config.apiKey) {
      throw new Error(`Add your ${preset.label} API key in Automation & AI settings.`);
    }
    const res = await api.post<{ data: MobileAgentTurnResult }>('/ai/agent', {
      provider: config.provider,
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      messages,
      writePolicy: config.writePolicy,
      writeMode: config.writeMode,
    });
    return res.data.data;
  }

  if (config.provider === 'local') {
    if (offline) {
      return runOnDeviceLlamaLoop({
        messages,
        tools: LOCAL_TOOL_DEFINITIONS,
        writePolicy: config.writePolicy,
        writeMode: config.writeMode,
        executeTool: async (tool, args) => {
          const out = await executeLocalTool(tool, args, config.writeMode);
          return {
            id: `ltool_${Date.now()}`,
            tool,
            access: LOCAL_TOOL_DEFINITIONS.find((t) => t.name === tool)?.access ?? 'read',
            arguments: args,
            ...out,
          };
        },
      });
    }

    const serverTools = await fetchServerTools();
    return runOnDeviceLlamaLoop({
      messages,
      tools: serverTools,
      writePolicy: config.writePolicy,
      writeMode: config.writeMode,
      executeTool: (tool, args) => executeServerTool(tool, args, config.writeMode),
    });
  }

  // Offline SQLite + Cloud BYOK
  return runOfflineCloudLoop({
    provider: config.provider,
    apiKey: config.apiKey,
    model: config.model,
    baseUrl: config.baseUrl,
    messages,
    writePolicy: config.writePolicy,
    writeMode: config.writeMode,
  });
}

export async function executeMobilePendingAction(
  action: MobilePendingAction,
): Promise<MobileExecutedTool> {
  const [config, offline] = await Promise.all([getActiveAiConfig(), isOfflineLocalLedger()]);
  if (offline) {
    const out = await executeLocalTool(action.tool, action.arguments, config.writeMode);
    return {
      id: action.id,
      tool: action.tool,
      access: 'write:transactions',
      arguments: action.arguments,
      ...out,
    };
  }
  return executeServerTool(action.tool, action.arguments, config.writeMode);
}
