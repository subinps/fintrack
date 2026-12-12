import { Platform } from 'react-native';
import api from '../lib/api';
import * as SecureStore from '../lib/secureStore';
import {
  applyMobileMemoryMutations,
  callCloudProviderDirect,
  getActiveAiConfig,
  getAiMemories,
  getCloudProviderPreset,
  type AgentChatTurnMessage,
  type AgentToolDef,
  type AiEngineId,
  type AiWriteMode,
  type AiWritePolicy,
  type MobileMemoryMutation,
} from './aiProviders';
import { getReadyLocalModel, initSafeLlamaContext, runSafeLlamaCompletion } from './localAi';
import { AGENT_STEP_SCHEMA, parseLocalAgentStep } from './localAiParser';
import {
  describeMobileToolActivity,
  executeLocalTool,
  LOCAL_TOOL_DEFINITIONS,
} from './localAiTools';

export interface MobileExecutedTool {
  id: string;
  tool: string;
  label?: string;
  access: 'read' | 'write:transactions';
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
}

export interface MobileSuggestedAccountSpec {
  name: string;
  type: 'EXPENSE' | 'INCOME' | 'ASSET' | 'LIABILITY' | 'EQUITY';
  subType?: string;
  openingBalance?: number;
  reason?: string;
}

export interface MobilePendingAction {
  id: string;
  tool: string;
  label?: string;
  arguments: Record<string, unknown>;
  description?: string;
  needsAccountSelection?: boolean;
  suggestedAccounts?: MobileSuggestedAccountSpec[];
  followUpAction?: {
    tool: string;
    label: string;
    arguments: Record<string, unknown>;
  };
}

export interface MobileAgentTurnResult {
  reply: string;
  provider: AiEngineId;
  model: string;
  executedTools: MobileExecutedTool[];
  pendingActions: MobilePendingAction[];
  memoryOperations?: MobileMemoryMutation[];
}

const VIRTUAL_TOOLS: AgentToolDef[] = [
  {
    name: 'ask_account_choice',
    description:
      'Use ONLY for account(s) that could not be identified (paying account and/or category). Match related accounts from list_accounts first (e.g. Zomato -> Food/Dining/Dinner), pass every already-identified field (category, paid_from, amount, description, date), and omit only what is missing.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Expense amount in rupees' },
        description: { type: 'string', description: 'Short merchant or item description' },
        category: { type: 'string', description: 'Matched expense category name if identified' },
        paid_from: { type: 'string', description: 'Matched paying account name if identified' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD date' },
        question: {
          type: 'string',
          description: 'Short question asking only for the missing account(s)',
        },
      },
      required: ['amount', 'description'],
    },
  },
  {
    name: 'suggest_create_account',
    description:
      'Use when no existing EXPENSE, INCOME, ASSET, or LIABILITY account in list_accounts matches what the user needs. Pass prefilled account suggestion(s) and optional pendingExpense so the user can create the account with one tap in chat.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        accounts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              type: { type: 'string', enum: ['EXPENSE', 'INCOME', 'ASSET', 'LIABILITY'] },
              subType: { type: 'string' },
              openingBalance: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['name', 'type'],
          },
        },
        pendingExpense: {
          type: 'object',
          properties: {
            amount: { type: 'number' },
            description: { type: 'string' },
            category: { type: 'string' },
            paid_from: { type: 'string' },
            date: { type: 'string' },
          },
        },
        pendingTransaction: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['EXPENSE', 'INCOME', 'TRANSFER'] },
            amount: { type: 'number' },
            description: { type: 'string' },
            paid_from: { type: 'string' },
            category: { type: 'string' },
            to_account: { type: 'string' },
            date: { type: 'string' },
            sourceApp: { type: 'string' },
            notificationText: { type: 'string' },
          },
        },
        question: { type: 'string' },
      },
      required: ['accounts'],
    },
  },
  {
    name: 'save_memory',
    description:
      'Save a user preference or rule to persistent memory (e.g. "Default paying account: HDFC Savings"). Use when the user asks you to remember something for future chats.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        memory: { type: 'string', description: 'Concise preference rule to remember' },
      },
      required: ['memory'],
    },
  },
  {
    name: 'delete_memory',
    description: 'Delete a saved preference from persistent memory when the user asks to forget it.',
    access: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        memory: { type: 'string', description: 'Exact text or keyword of memory to remove' },
      },
      required: ['memory'],
    },
  },
];

const VIRTUAL_TOOL_NAMES = new Set(VIRTUAL_TOOLS.map((t) => t.name));

const COMPACT_LOCAL_LLM_TOOL_NAMES = new Set([
  'list_accounts',
  'list_transactions',
  'list_drafts',
  'quick_add_expense',
  'post_transaction',
  'list_budgets',
  'safe_to_spend',
  'net_worth_breakdown',
  'list_shared_groups',
  'ask_account_choice',
  'suggest_create_account',
  'save_memory',
  'delete_memory',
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
  return {
    ...res.data.data,
    label: res.data.data.label ?? describeMobileToolActivity(tool, args, true),
  };
}

function buildMemoryBlock(memories: string[]): string {
  if (!memories.length) return 'Saved user memories: none yet.';
  return `Saved user memories (always honor these preferences unless overridden):\n${memories
    .map((m, idx) => `${idx + 1}. ${m}`)
    .join('\n')}`;
}

function handleVirtualToolCall(params: {
  id: string;
  name: string;
  args: Record<string, unknown>;
  executedTools: MobileExecutedTool[];
  memoryOperations: MobileMemoryMutation[];
  memories: string[];
}): {
  askAccountPending?: MobilePendingAction;
  toolResultPayload: Record<string, unknown>;
} {
  const { id, name, args, executedTools, memoryOperations, memories } = params;

  if (name === 'save_memory') {
    const text = typeof args.memory === 'string' ? args.memory.trim() : '';
    if (!text) {
      const err = { error: 'memory text cannot be empty.' };
      executedTools.push({
        id,
        tool: name,
        label: 'Could not save empty memory',
        access: 'read',
        arguments: args,
        result: err,
        isError: true,
      });
      return { toolResultPayload: err };
    }
    memoryOperations.push({ action: 'save', text });
    if (!memories.some((m) => m.toLowerCase() === text.toLowerCase())) {
      memories.push(text);
    }
    const ok = { saved: true, memory: text };
    executedTools.push({
      id,
      tool: name,
      label: describeMobileToolActivity(name, args, true),
      access: 'read',
      arguments: args,
      result: ok,
      isError: false,
    });
    return { toolResultPayload: ok };
  }

  if (name === 'delete_memory') {
    const text = typeof args.memory === 'string' ? args.memory.trim() : '';
    if (!text) {
      const err = { error: 'Specify which memory to delete.' };
      executedTools.push({
        id,
        tool: name,
        label: 'Could not remove memory',
        access: 'read',
        arguments: args,
        result: err,
        isError: true,
      });
      return { toolResultPayload: err };
    }
    memoryOperations.push({ action: 'delete', text });
    const ok = { deleted: true, matching: text };
    executedTools.push({
      id,
      tool: name,
      label: describeMobileToolActivity(name, args, true),
      access: 'read',
      arguments: args,
      result: ok,
      isError: false,
    });
    return { toolResultPayload: ok };
  }

  if (name === 'suggest_create_account') {
    const rawList = Array.isArray(args.accounts) ? args.accounts : [];
    const suggestedAccounts: MobileSuggestedAccountSpec[] = rawList
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map((entry) => {
        const rawType = String(entry.type ?? 'EXPENSE').toUpperCase();
        const type: MobileSuggestedAccountSpec['type'] =
          rawType === 'INCOME' || rawType === 'ASSET' || rawType === 'LIABILITY'
            ? rawType
            : 'EXPENSE';
        return {
          name: String(entry.name ?? '').trim() || 'New Account',
          type,
          ...(typeof entry.subType === 'string' && entry.subType.trim()
            ? { subType: entry.subType.trim() }
            : {}),
          ...(typeof entry.openingBalance === 'number' && Number.isFinite(entry.openingBalance)
            ? { openingBalance: entry.openingBalance }
            : {}),
          ...(typeof entry.reason === 'string' && entry.reason.trim()
            ? { reason: entry.reason.trim() }
            : {}),
        };
      });

    const pendingTx =
      (args.pendingTransaction && typeof args.pendingTransaction === 'object'
        ? (args.pendingTransaction as Record<string, unknown>)
        : null) ??
      (args.pendingExpense && typeof args.pendingExpense === 'object'
        ? (args.pendingExpense as Record<string, unknown>)
        : null);

    executedTools.push({
      id,
      tool: name,
      label: describeMobileToolActivity(name, args, true),
      access: 'read',
      arguments: args,
      result: { prompted: true },
      isError: false,
    });

    const summary = suggestedAccounts.map((a) => `${a.name} (${a.type})`).join(', ');
    const followTool =
      pendingTx && (pendingTx.kind === 'INCOME' || pendingTx.kind === 'TRANSFER')
        ? 'post_transaction'
        : 'quick_add_expense';
    return {
      askAccountPending: {
        id: `${id}_create`,
        tool: 'suggest_create_account',
        label: describeMobileToolActivity(name, args, true),
        arguments: args,
        suggestedAccounts,
        description:
          typeof args.question === 'string' && args.question.trim()
            ? args.question.trim()
            : `I could not find ${summary}. Create it below with one tap:`,
        ...(pendingTx && pendingTx.amount && pendingTx.description
          ? {
              followUpAction: {
                tool: followTool,
                label: describeMobileToolActivity(followTool, pendingTx, true),
                arguments: pendingTx,
              },
            }
          : {}),
      },
      toolResultPayload: { stagedForApproval: true, prompted: true },
    };
  }

  // ask_account_choice
  const paidFrom =
    typeof args.paid_from === 'string' && args.paid_from.trim()
      ? args.paid_from.trim()
      : typeof args.paidFrom === 'string' && args.paidFrom.trim()
        ? args.paidFrom.trim()
        : '';
  const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : '';
  const defaultQuestion =
    !paidFrom && category
      ? `Matched category to ${category}. Which account did you pay from?`
      : paidFrom && !category
        ? `Using ${paidFrom}. Which expense category should this go under?`
        : 'Select which account you paid from below:';

  const expenseArgs: Record<string, unknown> = {
    amount: args.amount,
    description: args.description,
    ...(category ? { category } : {}),
    ...(paidFrom ? { paid_from: paidFrom } : {}),
    ...(typeof args.date === 'string' && args.date.trim() ? { date: args.date } : {}),
  };
  executedTools.push({
    id,
    tool: name,
    label: describeMobileToolActivity(name, args, true),
    access: 'read',
    arguments: args,
    result: { prompted: true },
    isError: false,
  });

  return {
    askAccountPending: {
      id: `${id}_pick`,
      tool: 'quick_add_expense',
      label: describeMobileToolActivity('quick_add_expense', expenseArgs, true),
      arguments: expenseArgs,
      description:
        typeof args.question === 'string' && args.question.trim()
          ? args.question.trim()
          : defaultQuestion,
      needsAccountSelection: !paidFrom,
    },
    toolResultPayload: { prompted: true },
  };
}

async function runOnDeviceLlamaLoop(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  tools: AgentToolDef[];
  memories: string[];
  executeTool: (tool: string, args: Record<string, unknown>) => Promise<MobileExecutedTool>;
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  autonomous?: boolean;
  onStatus?: (text: string) => void;
}): Promise<MobileAgentTurnResult> {
  if (Platform.OS === 'web') {
    throw new Error('Local AI only runs on native mobile builds.');
  }
  const model = await getReadyLocalModel();
  if (!model) {
    throw new Error('Download a Local AI model in AI & Automation settings first.');
  }

  params.onStatus?.(`Loading ${model.name} on device…`);

  const mergedTools = [
    ...params.tools,
    ...(params.autonomous
      ? VIRTUAL_TOOLS.filter((vt) => vt.name !== 'ask_account_choice' && !params.tools.some((t) => t.name === vt.name))
      : VIRTUAL_TOOLS.filter((vt) => !params.tools.some((t) => t.name === vt.name))),
  ];
  const compactTools = mergedTools.filter((t) => COMPACT_LOCAL_LLM_TOOL_NAMES.has(t.name));
  const activeTools = compactTools.length > 0 ? compactTools : mergedTools.slice(0, 10);
  const accessMap = new Map(activeTools.map((t) => [t.name, t.access]));
  const descMap = new Map(activeTools.map((t) => [t.name, t.description]));

  const toolSummary = activeTools
    .map((t) => {
      const props = (t.inputSchema as { properties?: Record<string, unknown> })?.properties ?? {};
      return `- ${t.name}(${Object.keys(props).join(', ')}) [${t.access === 'read' ? 'read' : 'write'}]: ${t.description}`;
    })
    .join('\n');

  const workingMemories = [...params.memories];
  const systemPrompt = [
    `You are FinTrack AI on-device. Today is ${new Date().toISOString().slice(0, 10)}.`,
    'Respond ONLY as JSON matching {"action":"tool_call"|"final","tool":string|null,"argumentsJson":string|null,"reply":string}.',
    buildMemoryBlock(workingMemories),
    'Rule 1: Call list_accounts first to inspect real account names and match related categories semantically (e.g. "zomato order 400" -> Food, Zomato, Dinner, or Dining category).',
    params.autonomous
      ? 'Rule 2: AUTONOMOUS NOTIFICATION DRAFTING MODE: Never ask open-ended clarifying questions. Inspect list_accounts + list_drafts/list_transactions first, match existing accounts semantically, and call quick_add_expense or post_transaction immediately to save real transactions as DRAFTs.'
      : 'Rule 2: If category is matched but paid_from is missing (and no memory sets a default account), call ask_account_choice WITH category filled in and omit paid_from so chat asks ONLY for paid_from.',
    params.autonomous
      ? 'Rule 3: Skip OTPs, promos, balance checks, and failed/declined alerts. When an alert involves a missing bank, card, income source, or expense category NOT in list_accounts yet, call suggest_create_account with prefilled accounts + pendingTransaction (kind, amount, description, paid_from, category, to_account, date) so both are staged for approval.'
      : 'Rule 3: If list_accounts has NO matching EXPENSE, INCOME, ASSET, or LIABILITY account, call suggest_create_account with prefilled name, type, subType (and optional pendingExpense) so user can create it in 1 tap.',
    'Rule 4: If BOTH category and paid_from are known (or remembered), call quick_add_expense immediately so the chat drafts it with a Post button.',
    'Rule 5: If the user asks you to remember a preference, call save_memory.',
    'Available tools:',
    toolSummary,
  ].join('\n');

  const context = await initSafeLlamaContext({
    model: model.localUri,
    n_ctx: 2048,
    n_threads: 4,
    n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
    use_mmap: true,
  });

  const executedTools: MobileExecutedTool[] = [];
  const autonomousPendingActions: MobilePendingAction[] = [];
  const memoryOperations: MobileMemoryMutation[] = [];
  const transcript: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...params.messages.slice(-8),
  ];

  try {
    for (let step = 0; step < 5; step += 1) {
      params.onStatus?.(step === 0 ? 'Thinking on device…' : 'Reviewing findings on device…');
      await context.clearCache(false).catch(() => undefined);
      const completion = await runSafeLlamaCompletion(context, {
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
          pendingActions: params.autonomous ? autonomousPendingActions : [],
          memoryOperations,
        };
      }

      if (VIRTUAL_TOOL_NAMES.has(parsed.tool)) {
        if (params.autonomous && parsed.tool === 'ask_account_choice') {
          transcript.push({
            role: 'user',
            content: 'In autonomous notification mode, do not ask in chat. Either match existing accounts or call suggest_create_account.',
          });
          continue;
        }
        params.onStatus?.(describeMobileToolActivity(parsed.tool, parsed.arguments, false));
        const handled = handleVirtualToolCall({
          id: `vtool_${Date.now()}_${step}`,
          name: parsed.tool,
          args: parsed.arguments,
          executedTools,
          memoryOperations,
          memories: workingMemories,
        });
        if (handled.askAccountPending) {
          if (params.autonomous && parsed.tool === 'suggest_create_account') {
            autonomousPendingActions.push(handled.askAccountPending);
          } else if (!params.autonomous) {
            return {
              reply:
                handled.askAccountPending.description ||
                'Which account did you pay from? Choose it below.',
              provider: 'local',
              model: model.name,
              executedTools,
              pendingActions: [handled.askAccountPending],
              memoryOperations,
            };
          }
        }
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
          content: `Tool ${parsed.tool} result: ${JSON.stringify(handled.toolResultPayload)}`,
        });
        continue;
      }

      const access = accessMap.get(parsed.tool) ?? 'read';
      const incompleteExpense =
        !params.autonomous &&
        parsed.tool === 'quick_add_expense' &&
        (!String(parsed.arguments.paid_from ?? parsed.arguments.paidFrom ?? '').trim() ||
          !String(parsed.arguments.category ?? '').trim());
      if (access === 'write:transactions' && (params.writePolicy === 'CONFIRM' || incompleteExpense)) {
        const missingAccount =
          parsed.tool === 'quick_add_expense' &&
          !String(parsed.arguments.paid_from ?? parsed.arguments.paidFrom ?? '').trim();
        const pending: MobilePendingAction = {
          id: `local_${Date.now()}`,
          tool: parsed.tool,
          label: describeMobileToolActivity(parsed.tool, parsed.arguments, true),
          arguments: parsed.arguments,
          description: descMap.get(parsed.tool),
          ...(missingAccount ? { needsAccountSelection: true } : {}),
        };
        return {
          reply:
            parsed.reply ||
            (missingAccount
              ? 'Which account did you pay from? Select one below to continue.'
              : `Drafted below — review or tap ${params.writeMode === 'DIRECT' ? 'Post' : 'Save Draft'}.`),
          provider: 'local',
          model: model.name,
          executedTools,
          pendingActions: [pending],
          memoryOperations,
        };
      }

      params.onStatus?.(describeMobileToolActivity(parsed.tool, parsed.arguments, false));
      const execResult = await params.executeTool(parsed.tool, parsed.arguments);
      executedTools.push({
        ...execResult,
        label: execResult.label ?? describeMobileToolActivity(parsed.tool, parsed.arguments, true),
      });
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
      pendingActions: params.autonomous ? autonomousPendingActions : [],
      memoryOperations,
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
  memories: string[];
  writePolicy: AiWritePolicy;
  writeMode: AiWriteMode;
  autonomous?: boolean;
  onStatus?: (text: string) => void;
}): Promise<MobileAgentTurnResult> {
  const allTools = params.autonomous
    ? [
        ...LOCAL_TOOL_DEFINITIONS,
        ...VIRTUAL_TOOLS.filter((t) => t.name !== 'ask_account_choice'),
      ]
    : [...LOCAL_TOOL_DEFINITIONS, ...VIRTUAL_TOOLS];
  const accessMap = new Map(allTools.map((t) => [t.name, t.access]));
  const descMap = new Map(allTools.map((t) => [t.name, t.description]));
  const executedTools: MobileExecutedTool[] = [];
  const autonomousPendingActions: MobilePendingAction[] = [];
  const memoryOperations: MobileMemoryMutation[] = [];
  const workingMemories = [...params.memories];
  const preset = getCloudProviderPreset(params.provider);

  const thread: AgentChatTurnMessage[] = [
    {
      role: 'system',
      content: [
        `You are FinTrack AI connected to the user's offline local SQLite ledger. Today is ${new Date().toISOString().slice(0, 10)}.`,
        'Amounts in tool inputs are rupees. Always call list_accounts before preparing a transaction.',
        buildMemoryBlock(workingMemories),
        'SMART MATCHING RULE: Match merchants and keywords semantically to real accounts from list_accounts (e.g. "zomato order 400" matches Food, Zomato, Dining, Dinner, or Restaurants category).',
        params.autonomous
          ? 'AUTONOMOUS NOTIFICATION DRAFTING MODE: You are processing captured bank/payment notifications. NEVER ask clarifying questions or pause. Call list_accounts, list_drafts, and list_transactions first to inspect accounts and avoid duplicating existing drafts or transactions, match accounts semantically, skip OTPs/promos/failed messages, and immediately call quick_add_expense or post_transaction to save valid transactions as DRAFTs.'
          : 'ASK ONLY IF IDENTIFICATION FAILS: When recording an expense without a specified paid_from account and no saved memory defines a default account, call ask_account_choice WITH the matched category filled in and omit paid_from so chat prompts ONLY for paid_from. If all details (amount, description, category, paid_from) are known, call quick_add_expense right away.',
        params.autonomous
          ? 'MISSING ACCOUNTS & TRANSFERS: Use post_transaction for income or transfers. If an alert clearly names a missing bank account, card, income source, or expense category NOT in list_accounts (instead of guessing an unrelated account), call suggest_create_account with prefilled accounts + pendingTransaction (kind, amount, description, paid_from, category, to_account, date) so both the new account and waiting transaction are staged together in Drafts.'
          : 'MISSING ACCOUNT CREATION: When no existing EXPENSE, INCOME, ASSET, or LIABILITY account in list_accounts fits the user request, call suggest_create_account with prefilled name, type, subType (and optional pendingExpense) so the user can create it with one tap inside chat.',
        'MEMORY RULE: When the user asks you to remember a preference (like always using HDFC Savings as default), call save_memory immediately and confirm cleanly.',
      ].join('\n\n'),
    },
    ...params.messages,
  ];

  let resolvedModel = params.model;
  for (let step = 0; step < 5; step += 1) {
    params.onStatus?.(
      step === 0
        ? `Asking ${preset.shortLabel}…`
        : `Reviewing results with ${preset.shortLabel}…`,
    );
    const turn = await callCloudProviderDirect({
      provider: params.provider,
      apiKey: params.apiKey,
      model: params.model,
      baseUrl: params.baseUrl,
      messages: thread,
      tools: allTools,
    });
    resolvedModel = turn.model;

    if (turn.toolCalls.length === 0) {
      return {
        reply: turn.text || 'Done.',
        provider: params.provider,
        model: resolvedModel,
        executedTools,
        pendingActions: params.autonomous ? autonomousPendingActions : [],
        memoryOperations,
      };
    }

    const askCall = !params.autonomous
      ? turn.toolCalls.find(
          (call) => call.name === 'ask_account_choice' || call.name === 'suggest_create_account',
        )
      : undefined;
    const isIncompleteExpenseCall = (call: { name: string; arguments?: Record<string, unknown> }) =>
      !params.autonomous &&
      call.name === 'quick_add_expense' &&
      (!String(call.arguments?.paid_from ?? call.arguments?.paidFrom ?? '').trim() ||
        !String(call.arguments?.category ?? '').trim());
    const pendingWrites = turn.toolCalls.filter(
      (call) =>
        accessMap.get(call.name) === 'write:transactions' &&
        (params.writePolicy === 'CONFIRM' || isIncompleteExpenseCall(call)),
    );

    if (askCall) {
      for (const call of turn.toolCalls) {
        if (call.id === askCall.id) continue;
        if (VIRTUAL_TOOL_NAMES.has(call.name)) {
          handleVirtualToolCall({
            id: call.id,
            name: call.name,
            args: call.arguments,
            executedTools,
            memoryOperations,
            memories: workingMemories,
          });
        } else if (accessMap.get(call.name) === 'read') {
          params.onStatus?.(describeMobileToolActivity(call.name, call.arguments, false));
          const out = await executeLocalTool(call.name, call.arguments, params.writeMode);
          executedTools.push({
            id: call.id,
            tool: call.name,
            label: describeMobileToolActivity(call.name, call.arguments, true),
            access: 'read',
            arguments: call.arguments,
            ...out,
          });
        }
      }
      const handled = handleVirtualToolCall({
        id: askCall.id,
        name: askCall.name,
        args: askCall.arguments,
        executedTools,
        memoryOperations,
        memories: workingMemories,
      });
      return {
        reply:
          handled.askAccountPending?.description ||
          turn.text ||
          'Which account did you pay from? Select one below to continue.',
        provider: params.provider,
        model: resolvedModel,
        executedTools,
        pendingActions: handled.askAccountPending ? [handled.askAccountPending] : [],
        memoryOperations,
      };
    }

    if (pendingWrites.length > 0) {
      for (const call of turn.toolCalls) {
        if (VIRTUAL_TOOL_NAMES.has(call.name)) {
          handleVirtualToolCall({
            id: call.id,
            name: call.name,
            args: call.arguments,
            executedTools,
            memoryOperations,
            memories: workingMemories,
          });
          continue;
        }
        if (accessMap.get(call.name) !== 'read') continue;
        params.onStatus?.(describeMobileToolActivity(call.name, call.arguments, false));
        const out = await executeLocalTool(call.name, call.arguments, params.writeMode);
        executedTools.push({
          id: call.id,
          tool: call.name,
          label: describeMobileToolActivity(call.name, call.arguments, true),
          access: 'read',
          arguments: call.arguments,
          ...out,
        });
      }
      const pendingActions: MobilePendingAction[] = pendingWrites.map((call) => {
        const missingAccount =
          call.name === 'quick_add_expense' &&
          !String(call.arguments.paid_from ?? call.arguments.paidFrom ?? '').trim();
        return {
          id: call.id,
          tool: call.name,
          label: describeMobileToolActivity(call.name, call.arguments, true),
          arguments: call.arguments,
          description: descMap.get(call.name),
          ...(missingAccount ? { needsAccountSelection: true } : {}),
        };
      });
      return {
        reply:
          turn.text ||
          (pendingActions.some((p) => p.needsAccountSelection)
            ? 'Which account did you pay from? Select it below before saving.'
            : 'Review and approve the action below to update your offline ledger.'),
        provider: params.provider,
        model: resolvedModel,
        executedTools,
        pendingActions,
        memoryOperations,
      };
    }

    thread.push({ role: 'assistant', content: turn.text, toolCalls: turn.toolCalls });
    for (const call of turn.toolCalls) {
      if (VIRTUAL_TOOL_NAMES.has(call.name)) {
        params.onStatus?.(describeMobileToolActivity(call.name, call.arguments, false));
        const handled = handleVirtualToolCall({
          id: call.id,
          name: call.name,
          args: call.arguments,
          executedTools,
          memoryOperations,
          memories: workingMemories,
        });
        if (params.autonomous && call.name === 'suggest_create_account' && handled.askAccountPending) {
          autonomousPendingActions.push(handled.askAccountPending);
        }
        thread.push({
          role: 'tool',
          toolCallId: call.id,
          toolName: call.name,
          content: JSON.stringify(handled.toolResultPayload),
        });
        continue;
      }

      const access = accessMap.get(call.name) ?? 'read';
      params.onStatus?.(describeMobileToolActivity(call.name, call.arguments, false));
      const out = await executeLocalTool(call.name, call.arguments, params.writeMode, {
        allowFallbackAccounts: params.autonomous,
      });
      executedTools.push({
        id: call.id,
        tool: call.name,
        label: describeMobileToolActivity(call.name, call.arguments, true),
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
    pendingActions: params.autonomous ? autonomousPendingActions : [],
    memoryOperations,
  };
}

export async function runMobileAgentTurn(
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  onStatus?: (text: string) => void,
  options?: {
    writePolicy?: AiWritePolicy;
    writeMode?: AiWriteMode;
    autonomous?: boolean;
  },
): Promise<MobileAgentTurnResult> {
  onStatus?.('Understanding your request…');
  const [config, offline, memories] = await Promise.all([
    getActiveAiConfig(),
    isOfflineLocalLedger(),
    getAiMemories(),
  ]);

  const effectiveWritePolicy = options?.writePolicy ?? config.writePolicy;
  const effectiveWriteMode = options?.writeMode ?? config.writeMode;
  const autonomous = Boolean(options?.autonomous);

  let result: MobileAgentTurnResult;

  if (!offline && config.provider !== 'local') {
    const preset = getCloudProviderPreset(config.provider);
    if (preset.requiresApiKey && !config.apiKey) {
      throw new Error(`Add your ${preset.label} API key in AI Settings.`);
    }
    onStatus?.(`Asking ${preset.shortLabel} & checking FinTrack tools…`);
    const res = await api.post<{ data: MobileAgentTurnResult }>('/ai/agent', {
      provider: config.provider,
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      messages,
      memories,
      writePolicy: effectiveWritePolicy,
      writeMode: effectiveWriteMode,
      ...(autonomous ? { autonomous: true } : {}),
    });
    result = res.data.data;
  } else if (config.provider === 'local') {
    if (offline) {
      result = await runOnDeviceLlamaLoop({
        messages,
        tools: LOCAL_TOOL_DEFINITIONS,
        memories,
        writePolicy: effectiveWritePolicy,
        writeMode: effectiveWriteMode,
        autonomous,
        onStatus,
        executeTool: async (tool, args) => {
          const out = await executeLocalTool(tool, args, effectiveWriteMode, {
            allowFallbackAccounts: autonomous,
          });
          return {
            id: `ltool_${Date.now()}`,
            tool,
            label: describeMobileToolActivity(tool, args, true),
            access: LOCAL_TOOL_DEFINITIONS.find((t) => t.name === tool)?.access ?? 'read',
            arguments: args,
            ...out,
          };
        },
      });
    } else {
      onStatus?.('Fetching FinTrack tools…');
      const serverTools = await fetchServerTools();
      result = await runOnDeviceLlamaLoop({
        messages,
        tools: serverTools,
        memories,
        writePolicy: effectiveWritePolicy,
        writeMode: effectiveWriteMode,
        autonomous,
        onStatus,
        executeTool: (tool, args) => executeServerTool(tool, args, effectiveWriteMode),
      });
    }
  } else {
    // Offline SQLite + Cloud BYOK
    result = await runOfflineCloudLoop({
      provider: config.provider,
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      messages,
      memories,
      writePolicy: effectiveWritePolicy,
      writeMode: effectiveWriteMode,
      autonomous,
      onStatus,
    });
  }

  if (result.memoryOperations?.length) {
    await applyMobileMemoryMutations(result.memoryOperations);
  }
  return result;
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
      label: describeMobileToolActivity(action.tool, action.arguments, true),
      access: 'write:transactions',
      arguments: action.arguments,
      ...out,
    };
  }
  return executeServerTool(action.tool, action.arguments, config.writeMode);
}
