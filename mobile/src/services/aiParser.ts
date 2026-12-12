import * as SecureStore from '../lib/secureStore';
import {
  getActiveAiConfig,
  getCloudProviderPreset,
  type AiEngineId,
} from './aiProviders';
import { runMobileAgentTurn, type MobileExecutedTool } from './aiAgent';
import { getLocalAiRuntimeStatus, getReadyLocalModel } from './localAi';
import { type NotificationInput } from './localAiParser';
import { NotificationStore } from './notificationStore';
import { AutomationHistoryService } from './automationHistory';
import {
  DraftAccountProposalStore,
  type DraftAccountProposal,
} from './draftProposals';

export const AUTO_PROCESS_KEY = 'auto_process_notifications';

export interface ActiveAiParserInfo {
  mode: AiEngineId;
  ready: boolean;
  label: string;
  setupHint: string;
}

export interface AgenticNotificationResult {
  mode: AiEngineId;
  model: string;
  reply: string;
  draftedCount: number;
  accountProposalCount: number;
  accountProposals: DraftAccountProposal[];
  createdTransactionIds: number[];
  executedTools: MobileExecutedTool[];
}

export interface QueueAutoRunResult {
  processedCount: number;
  draftedCount: number;
  accountProposalCount: number;
  createdTransactionIds: number[];
  reply: string;
}

export async function getAutoProcessNotificationsEnabled(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync(AUTO_PROCESS_KEY);
  return raw !== 'false';
}

export async function setAutoProcessNotificationsEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(AUTO_PROCESS_KEY, enabled ? 'true' : 'false');
}

export async function getActiveAiParserInfo(): Promise<ActiveAiParserInfo> {
  const config = await getActiveAiConfig();
  if (config.provider === 'local') {
    const runtime = getLocalAiRuntimeStatus();
    if (!runtime.available) {
      return {
        mode: 'local',
        ready: false,
        label: 'Local AI · Native build needed',
        setupHint: runtime.reason || 'Install a compiled 64-bit build or switch to Cloud API.',
      };
    }
    const model = await getReadyLocalModel();
    return model
      ? {
          mode: 'local',
          ready: true,
          label: `Local AI · ${model.name}`,
          setupHint: 'Runs offline on this device.',
        }
      : {
          mode: 'local',
          ready: false,
          label: 'Local AI · No model',
          setupHint: 'Download a Local AI model in AI Settings.',
        };
  }

  const preset = getCloudProviderPreset(config.provider);
  const ready = preset.requiresApiKey ? Boolean(config.apiKey) : Boolean(config.baseUrl);
  return ready
    ? {
        mode: config.provider,
        ready: true,
        label: `${preset.shortLabel} · ${config.model}`,
        setupHint: preset.hint,
      }
    : {
        mode: config.provider,
        ready: false,
        label: `${preset.shortLabel} · Setup needed`,
        setupHint: `Configure ${preset.label} in AI Settings.`,
      };
}

function extractCreatedTransactionIds(executedTools: MobileExecutedTool[]): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();

  for (const tool of executedTools) {
    if (tool.isError || tool.access !== 'write:transactions') continue;
    const res = tool.result as Record<string, unknown> | null | undefined;
    if (!res || typeof res !== 'object') continue;
    const createdObj =
      res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
    const rawId = Number(res.id ?? createdObj?.id);
    if (Number.isFinite(rawId) && rawId > 0 && !seen.has(rawId)) {
      seen.add(rawId);
      ids.push(rawId);
    }
  }
  return ids;
}

/**
 * Processes captured bank/payment notifications autonomously through the FinTrack AI agent
 * and MCP/local ledger tools, creating DRAFT transactions ready for user review & approval.
 */
export async function processNotificationsWithAgenticAi(
  notifications: NotificationInput[],
  onStatus?: (status: string) => void,
): Promise<AgenticNotificationResult> {
  if (notifications.length === 0) {
    const info = await getActiveAiParserInfo();
    return {
      mode: info.mode,
      model: '',
      reply: 'No notifications to process.',
      draftedCount: 0,
      accountProposalCount: 0,
      accountProposals: [],
      createdTransactionIds: [],
      executedTools: [],
    };
  }

  const info = await getActiveAiParserInfo();
  if (!info.ready) {
    throw new Error(info.setupHint);
  }

  const formattedList = notifications
    .map((n, idx) =>
      [
        `#${idx + 1} (ID: ${n.id})`,
        `App: ${n.appName || 'Unknown'}`,
        n.title ? `Title: ${n.title}` : null,
        `Time: ${n.timestamp}`,
        `Message: "${n.text}"`,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n---\n\n');

  const prompt = [
    `Process these ${notifications.length} captured device notification(s) using your MCP/ledger tools and save every valid transaction as a DRAFT (or stage missing accounts) for my review.`,
    'Steps:',
    '1. Call list_accounts, plus list_drafts / search_transactions (or list_transactions) to inspect existing accounts and avoid duplicating alerts already recorded or drafted.',
    '2. Skip OTPs, promos, balance checks, or failed/declined alerts. Merge duplicate alerts for the same payment, and pair debit+credit transfers cleanly.',
    '3. Match bank/card/wallet names and merchants semantically to existing accounts and saved user memories (for example HDFC -> HDFC Savings, Zomato -> Food & Dining).',
    '4. When matching accounts exist, call quick_add_expense (for expenses) or create_transaction / post_transaction (for income or transfers) so the transaction is saved as a DRAFT immediately.',
    '5. When an alert clearly names a bank account, card, wallet, income source, or distinct expense category that does NOT exist in list_accounts yet, DO NOT guess a wrong account: call suggest_create_account with prefilled accounts (name, type, subType, reason) AND pendingTransaction (kind: EXPENSE|INCOME|TRANSFER, amount, description, paid_from, category, to_account, date, sourceApp, notificationText) so I can approve creating the account + drafting the transaction together.',
    '',
    'Captured notifications:',
    formattedList,
  ].join('\n');

  const turn = await runMobileAgentTurn(
    [{ role: 'user', content: prompt }],
    onStatus,
    {
      writePolicy: 'AUTO',
      writeMode: 'DRAFT',
      autonomous: true,
    },
  );

  const createdTransactionIds = extractCreatedTransactionIds(turn.executedTools);
  const accountProposals = await DraftAccountProposalStore.addFromPendingActions(
    turn.pendingActions ?? [],
    notifications,
  );

  return {
    mode: turn.provider,
    model: turn.model,
    reply: turn.reply,
    draftedCount: createdTransactionIds.length,
    accountProposalCount: accountProposals.length,
    accountProposals,
    createdTransactionIds,
    executedTools: turn.executedTools,
  };
}

let queuePromise: Promise<QueueAutoRunResult> | null = null;

/**
 * Single-flight runner that inspects pending notifications (or a selected subset),
 * drafts transactions via the AI agent MCP tools, clears processed items, and logs runs.
 */
export async function runAgenticQueueProcessing(options?: {
  notificationIds?: string[];
  onStatus?: (status: string) => void;
}): Promise<QueueAutoRunResult> {
  if (queuePromise) return queuePromise;

  const task = (async (): Promise<QueueAutoRunResult> => {
    const allPending = await NotificationStore.getPending();
    const idFilter = options?.notificationIds ? new Set(options.notificationIds) : null;
    const toProcess = idFilter
      ? allPending.filter((entry) => idFilter.has(entry.id))
      : allPending;

    if (toProcess.length === 0) {
      return {
        processedCount: 0,
        draftedCount: 0,
        accountProposalCount: 0,
        createdTransactionIds: [],
        reply: 'No pending notifications.',
      };
    }

    const result = await processNotificationsWithAgenticAi(
      toProcess.map((entry) => ({
        id: entry.id,
        title: entry.title,
        text: entry.text,
        timestamp: entry.timestamp,
        appName: entry.appName,
      })),
      options?.onStatus,
    );

    const hasWriteFailure =
      result.draftedCount === 0 &&
      result.accountProposalCount === 0 &&
      result.executedTools.some((t) => t.access === 'write:transactions' && t.isError);

    const summaryParts: string[] = [];
    if (result.draftedCount > 0) {
      summaryParts.push(`${result.draftedCount} transaction draft(s)`);
    }
    if (result.accountProposalCount > 0) {
      summaryParts.push(`${result.accountProposalCount} account proposal(s)`);
    }

    await AutomationHistoryService.addLog({
      notificationText:
        toProcess.length === 1
          ? `${toProcess[0].title || toProcess[0].appName}: ${toProcess[0].text}`
          : `${toProcess.length} notifications (${toProcess.map((n) => n.appName).slice(0, 3).join(', ')})`,
      status: hasWriteFailure
        ? 'FAILED'
        : summaryParts.length > 0
          ? 'SUCCESS'
          : 'IGNORED',
      result:
        summaryParts.length > 0
          ? `Agent staged ${summaryParts.join(' & ')} for review.`
          : result.reply || 'No financial transactions found in alerts.',
      transactionIds: result.createdTransactionIds,
      details: {
        engine: result.mode,
        model: result.model,
        batchSize: toProcess.length,
        accountProposalCount: result.accountProposalCount,
      },
    });

    if (!hasWriteFailure) {
      await NotificationStore.removePending(toProcess.map((n) => n.id));
    }

    return {
      processedCount: toProcess.length,
      draftedCount: result.draftedCount,
      accountProposalCount: result.accountProposalCount,
      createdTransactionIds: result.createdTransactionIds,
      reply: result.reply,
    };
  })();

  queuePromise = task.finally(() => {
    queuePromise = null;
  });
  return queuePromise;
}
