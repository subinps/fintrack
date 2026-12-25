import * as FileSystem from 'expo-file-system';
import * as SecureStore from '../lib/secureStore';
import { runMobileAgentTurn } from './aiAgent';
import {
  getActiveAiConfig,
  getCloudProviderPreset,
  syncAiSettingsFromServer,
  type AgentImageAttachment,
} from './aiProviders';
import { DraftAccountProposalStore } from './draftProposals';
import { appendChatMessages, shareChatId } from './chatHistory';
import {
  updateShareLiveNotification,
} from './shareStatusNotifications';
import {
  buildSharedTransactionPrompt,
  claimShareProcessing,
  clearNativeShare,
  markShareInFlight,
  markShareOutcome,
  parseSharedIntentPayload,
  recordShareHistoryStart,
  saveDeferredSharePayload,
  updateShareHistoryEntry,
  type SharedIntentPayload,
} from './shareIntent';

const MAX_SHARE_IMAGES = 3;
const BACKGROUND_TURN_TIMEOUT_MS = 210_000;
const WRITE_TX_TOOLS = new Set([
  'quick_add_expense',
  'post_transaction',
  'create_transaction',
  'update_transaction',
]);

function extractDraftTransactionIds(
  executedTools: Array<{
    tool?: string;
    access: string;
    isError: boolean;
    result: unknown;
  }>,
): number[] {
  const ids: number[] = [];
  for (const tool of executedTools) {
    const isWriteTool = tool.access === 'write:transactions' || (tool.tool ? WRITE_TX_TOOLS.has(tool.tool) : false);
    if (!isWriteTool || tool.isError) continue;
    const res = tool.result as
      | {
          id?: unknown;
          transactionId?: unknown;
          status?: unknown;
          transaction?: { id?: unknown; status?: unknown };
          created?: { id?: unknown; status?: unknown };
        }
      | null
      | undefined;
    const status = String(res?.status ?? res?.created?.status ?? res?.transaction?.status ?? 'DRAFT').toUpperCase();
    if (status === 'VOIDED') continue;
    const rawId = res?.id ?? res?.transactionId ?? res?.transaction?.id ?? res?.created?.id;
    const numeric = Number(rawId);
    if (Number.isInteger(numeric) && numeric > 0 && !ids.includes(numeric)) {
      ids.push(numeric);
    }
  }
  return ids;
}

function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function notifyShareResult(params: {
  title: string;
  body: string;
  route: string;
  shareId: string;
  type: string;
  transactionId?: number;
}): Promise<void> {
  const phase =
    params.type === 'share_draft'
      ? 'done'
      : params.type === 'share_error'
        ? 'error'
        : 'needs_input';
  await updateShareLiveNotification({
    shareId: params.shareId,
    title: params.title,
    body: params.body,
    route: params.route,
    phase,
    type: params.type,
    transactionId: params.transactionId,
  });
}

function summarizeDraftFromTools(
  executedTools: Array<{
    tool: string;
    access: string;
    isError: boolean;
    arguments: Record<string, unknown>;
    result: unknown;
  }>,
): { title: string; body: string } {
  const writeTools = executedTools.filter(
    (t) => t.access === 'write:transactions' && !t.isError,
  );
  if (writeTools.length === 1) {
    const tool = writeTools[0];
    const args = tool.arguments ?? {};
    const amountRaw = Number(args.amount);
    const amountLabel =
      Number.isFinite(amountRaw) && amountRaw > 0
        ? `₹${amountRaw.toLocaleString('en-IN')}`
        : '';
    const desc =
      typeof args.description === 'string' && args.description.trim()
        ? args.description.trim()
        : 'Shared receipt';
    const accountName =
      typeof args.paid_from === 'string' && args.paid_from.trim()
        ? args.paid_from.trim()
        : '';
    return {
      title: amountLabel ? `Draft saved · ${amountLabel}` : 'Draft saved by fynd.money AI',
      body: accountName
        ? `${desc} (${accountName}) · Tap to review in Drafts`
        : `${desc} · Tap to review or post in Drafts`,
    };
  }
  return {
    title: `${writeTools.length} drafts saved by fynd.money AI`,
    body: 'Tap to review and post them in Activity Drafts.',
  };
}

export async function processSharedPayloadInBackground(
  payload: SharedIntentPayload,
): Promise<'drafted' | 'needs_input' | 'needs_auth' | 'skipped' | 'error'> {
  const claimed = await claimShareProcessing(payload.id);
  if (!claimed) return 'skipped';

  clearNativeShare(payload.id);
  const chatId = shareChatId(payload.id);
  await recordShareHistoryStart(payload, 'background');
  await updateShareLiveNotification({
    shareId: payload.id,
    title: 'Processing shared receipt…',
    body: payload.files.length > 0 ? 'Reading receipt image' : 'Analyzing shared payment details',
    route: `/ai-agent?chatId=${encodeURIComponent(chatId)}`,
    phase: 'progress',
  });

  try {
    const [mode, accessToken, refreshToken] = await Promise.all([
      SecureStore.getItemAsync('app_mode'),
      SecureStore.getItemAsync('accessToken'),
      SecureStore.getItemAsync('refreshToken'),
    ]);
    if (mode !== 'local' && !accessToken && !refreshToken) {
      const authMsg = 'Sign in so fynd.money AI can draft your shared receipt.';
      await saveDeferredSharePayload(payload);
      await markShareOutcome(payload.id, {
        status: 'needs_auth',
        message: authMsg,
      });
      await appendChatMessages(
        chatId,
        [
          {
            id: `assistant_auth_${payload.id}`,
            role: 'assistant',
            content: authMsg,
            createdAt: Date.now(),
            isError: true,
            retryShareId: payload.id,
          },
        ],
        {
          source: 'share',
          shareId: payload.id,
          status: 'needs_auth',
          errorMessage: authMsg,
        },
      );
      await updateShareHistoryEntry(payload.id, {
        chatId,
        status: 'needs_auth',
        summary: 'Sign in required',
        message: authMsg,
        retryPayload: payload,
      });
      await notifyShareResult({
        title: 'Sign in to draft shared receipt',
        body: 'Tap to sign in to fynd.money and finish drafting.',
        route: '/auth/login',
        shareId: payload.id,
        type: 'share_auth',
      });
      return 'needs_auth';
    }

    let config = await getActiveAiConfig();
    let preset = getCloudProviderPreset(config.provider);
    let keyReady = preset.requiresApiKey
      ? Boolean(config.apiKey.trim() || config.hasServerKey)
      : Boolean(config.baseUrl.trim());

    if (!keyReady && mode !== 'local') {
      await syncAiSettingsFromServer().catch(() => ({ synced: false }));
      config = await getActiveAiConfig();
      preset = getCloudProviderPreset(config.provider);
      keyReady = preset.requiresApiKey
        ? Boolean(config.apiKey.trim() || config.hasServerKey)
        : Boolean(config.baseUrl.trim());
    }

    if (!keyReady) {
      await saveDeferredSharePayload(payload);
      const needsKeyMsg = `Add your ${preset.shortLabel} API key in AI Settings to auto-draft.`;
      await markShareOutcome(payload.id, {
        status: 'needs_input',
        message: needsKeyMsg,
      });
      await appendChatMessages(
        chatId,
        [
          {
            id: `err_key_${payload.id}_${Date.now()}`,
            role: 'assistant',
            content: needsKeyMsg,
            createdAt: Date.now(),
            isError: true,
            retryShareId: payload.id,
          },
        ],
        {
          source: 'share',
          shareId: payload.id,
          status: 'needs_input',
          errorMessage: needsKeyMsg,
        },
      );
      await updateShareHistoryEntry(payload.id, {
        chatId,
        status: 'needs_input',
        summary: 'AI setup needed',
        message: needsKeyMsg,
        retryPayload: payload,
      });
      await notifyShareResult({
        title: 'AI setup needed for shared receipt',
        body: `Connect your ${preset.shortLabel} key to draft automatically.`,
        route: '/automation/engine-cloud',
        shareId: payload.id,
        type: 'share_needs_ai',
      });
      return 'needs_input';
    }

    const images: AgentImageAttachment[] = [];
    for (const file of payload.files.slice(0, MAX_SHARE_IMAGES)) {
      try {
        const base64 = await FileSystem.readAsStringAsync(file.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (!base64) continue;
        images.push({
          uri: file.uri,
          mimeType: file.mimeType || 'image/jpeg',
          base64,
          name: file.name,
          size: file.size,
        });
      } catch {
        // Ignore unreadable image URI and continue with remaining files/text
      }
    }

    if (images.length === 0 && !payload.text) {
      const readErr = 'Could not read shared receipt.';
      await markShareOutcome(payload.id, {
        status: 'error',
        message: readErr,
      });
      await appendChatMessages(
        chatId,
        [
          {
            id: `err_read_${payload.id}_${Date.now()}`,
            role: 'assistant',
            content: readErr,
            createdAt: Date.now(),
            isError: true,
            retryShareId: payload.id,
          },
        ],
        {
          source: 'share',
          shareId: payload.id,
          status: 'error',
          errorMessage: readErr,
        },
      );
      await updateShareHistoryEntry(payload.id, {
        chatId,
        status: 'error',
        summary: 'Unreadable share',
        message: readErr,
        retryPayload: payload,
      });
      await notifyShareResult({
        title: 'Could not read shared receipt',
        body: readErr,
        route: `/ai-agent?chatId=${encodeURIComponent(chatId)}`,
        shareId: payload.id,
        type: 'share_error',
      });
      return 'error';
    }

    const prompt = buildSharedTransactionPrompt(payload);
    const result = await runWithTimeout(
      runMobileAgentTurn(
        [
          {
            role: 'user',
            content: prompt,
            ...(images.length > 0 ? { images } : {}),
          },
        ],
        (status) => {
          void updateShareLiveNotification({
            shareId: payload.id,
            title: 'Processing shared receipt…',
            body: status,
            route: `/ai-agent?chatId=${encodeURIComponent(chatId)}`,
            phase: 'progress',
          });
        },
        {
          writePolicy: 'AUTO',
          writeMode: 'DRAFT',
          autonomous: true,
        },
      ),
      BACKGROUND_TURN_TIMEOUT_MS,
      'AI request timed out while reading this receipt. Tap retry in chat to try again.',
    );

    const hasDrafted = result.executedTools.some(
      (t) =>
        (t.access === 'write:transactions' || WRITE_TX_TOOLS.has(t.tool)) &&
        !t.isError,
    );

    if (hasDrafted) {
      const summary = summarizeDraftFromTools(result.executedTools);
      const draftTransactionIds = extractDraftTransactionIds(result.executedTools);
      await appendChatMessages(
        chatId,
        [
          {
            id: `assistant_share_${payload.id}_${Date.now()}`,
            role: 'assistant',
            content: result.reply || `${summary.title}. ${summary.body}`,
            createdAt: Date.now(),
            executedTools: result.executedTools,
            pendingActions: result.pendingActions,
            resolvedActionIds: [],
            skippedActionIds: [],
          },
        ],
        {
          title: summary.title,
          source: 'share',
          shareId: payload.id,
          status: 'drafted',
          errorMessage: null,
          draftTransactionIds,
        },
      );
      await markShareOutcome(payload.id, {
        status: 'drafted',
        summary: summary.title,
        message: summary.body,
      });
      await updateShareHistoryEntry(payload.id, {
        chatId,
        status: 'drafted',
        summary: summary.title,
        message: summary.body,
        draftTransactionIds,
        retryPayload: null,
      });
      const draftRoute =
        draftTransactionIds.length === 1
          ? `/edit-transaction/${draftTransactionIds[0]}`
          : '/(tabs)/transactions?view=drafts';
      await notifyShareResult({
        title: summary.title,
        body: summary.body,
        route: draftRoute,
        shareId: payload.id,
        type: 'share_draft',
        ...(draftTransactionIds.length === 1 ? { transactionId: draftTransactionIds[0] } : {}),
      });
      return 'drafted';
    }

    if (result.pendingActions.length > 0) {
      await DraftAccountProposalStore.addFromPendingActions(
        result.pendingActions,
        [
          {
            appName: 'Shared Receipt',
            title: payload.subject,
            text: payload.text || payload.subject || 'Shared receipt image',
          },
        ],
      ).catch(() => []);
    }

    await saveDeferredSharePayload(payload);
    const detail = (result.reply || 'Tap to finish drafting in fynd.money AI.').slice(0, 140);
    await appendChatMessages(
      chatId,
      [
        {
          id: `assistant_share_${payload.id}_${Date.now()}`,
          role: 'assistant',
          content: result.reply || detail,
          createdAt: Date.now(),
          executedTools: result.executedTools,
          pendingActions: result.pendingActions,
          resolvedActionIds: [],
          skippedActionIds: [],
        },
      ],
      {
        source: 'share',
        shareId: payload.id,
        status: 'needs_input',
        errorMessage: null,
      },
    );
    await markShareOutcome(payload.id, {
      status: 'needs_input',
      message: detail,
    });
    await updateShareHistoryEntry(payload.id, {
      chatId,
      status: 'needs_input',
      summary: 'Quick detail needed',
      message: detail,
      retryPayload: payload,
    });
    await notifyShareResult({
      title: 'Receipt needs a quick detail',
      body: detail,
      route: `/ai-agent?chatId=${encodeURIComponent(chatId)}`,
      shareId: payload.id,
      type: 'share_needs_input',
    });
    return 'needs_input';
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : 'Could not process shared receipt.';
    const rawDetails = (err as { errorDetails?: unknown })?.errorDetails;
    const errorDetails = typeof rawDetails === 'string' && rawDetails.trim() ? rawDetails.trim() : undefined;
    await saveDeferredSharePayload(payload);
    await appendChatMessages(
      chatId,
      [
        {
          id: `err_share_${payload.id}_${Date.now()}`,
          role: 'assistant',
          content: message,
          createdAt: Date.now(),
          isError: true,
          ...(errorDetails ? { errorDetails } : {}),
          retryShareId: payload.id,
        },
      ],
      {
        source: 'share',
        shareId: payload.id,
        status: 'error',
        errorMessage: message,
      },
    );
    await markShareOutcome(payload.id, { status: 'error', message });
    await updateShareHistoryEntry(payload.id, {
      chatId,
      status: 'error',
      summary: 'Auto-draft failed',
      message,
      retryPayload: payload,
    });
    await notifyShareResult({
      title: 'Could not auto-draft receipt',
      body: message.slice(0, 140),
      route: `/ai-agent?chatId=${encodeURIComponent(chatId)}`,
      shareId: payload.id,
      type: 'share_error',
    });
    return 'error';
  } finally {
    markShareInFlight(payload.id, false);
  }
}

export const headlessShareHandler = async (data: { payload?: unknown } | null | undefined) => {
  const parsed = parseSharedIntentPayload(data?.payload ?? data);
  if (!parsed) return;
  await processSharedPayloadInBackground(parsed);
};
