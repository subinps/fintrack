import { isUserCancelledError, type AgentImageAttachment } from './aiProviders';
import type {
  MobileExecutedTool,
  MobilePendingAction,
} from './aiAgent';
import { runMobileAgentTurn } from './aiAgent';
import {
  upsertChatThread,
  type PersistedChatBubble,
} from './chatHistory';
import { markShareOutcome, updateShareHistoryEntry } from './shareIntent';
import { dismissShareLiveNotification, updateShareLiveNotification } from './shareStatusNotifications';

export interface ActiveChatSnapshot {
  lastActiveChatId: string | null;
  inFlightChatId: string | null;
  liveStatus: string;
  draft: string;
  pendingImages: AgentImageAttachment[];
}

export interface MobileTurnResult {
  ok: boolean;
  reply?: string;
  executedTools: MobileExecutedTool[];
  pendingActions: MobilePendingAction[];
  hadWrites?: boolean;
  hadMemoryOps?: boolean;
  errorMessage?: string;
  errorDetails?: string;
}

const listeners = new Set<() => void>();
const settledListeners = new Set<(info: { chatId: string; hadWrites: boolean; hadMemoryOps: boolean }) => void>();
const liveMessagesByChat = new Map<string, PersistedChatBubble[]>();
const activePromises = new Map<string, Promise<MobileTurnResult>>();
let inFlightController: AbortController | null = null;
let chatSessionEpoch = 0;

export function cancelActiveChatTurn(): void {
  if (inFlightController) {
    try {
      inFlightController.abort();
    } catch {
      // ignore
    }
    inFlightController = null;
  }
}

let state: ActiveChatSnapshot = {
  lastActiveChatId: null,
  inFlightChatId: null,
  liveStatus: 'Thinking…',
  draft: '',
  pendingImages: [],
};

export function resetActiveAiChatState(): void {
  chatSessionEpoch += 1;
  cancelActiveChatTurn();
  liveMessagesByChat.clear();
  activePromises.clear();
  state = {
    lastActiveChatId: null,
    inFlightChatId: null,
    liveStatus: 'Thinking…',
    draft: '',
    pendingImages: [],
  };
  notify();
}

function notify(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Never break sibling subscribers
    }
  });
}

function patchState(patch: Partial<ActiveChatSnapshot>): void {
  state = { ...state, ...patch };
  notify();
}

export function subscribeActiveChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeActiveChatSettled(
  listener: (info: { chatId: string; hadWrites: boolean; hadMemoryOps: boolean }) => void,
): () => void {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
}

export function getActiveChatSnapshot(): ActiveChatSnapshot {
  return state;
}

export function setLastActiveChatId(chatId: string | null): void {
  if (state.lastActiveChatId === chatId) return;
  patchState({ lastActiveChatId: chatId });
}

export function setActiveChatDraft(draft: string): void {
  if (state.draft === draft) return;
  patchState({ draft });
}

export function setActiveChatPendingImages(
  next: AgentImageAttachment[] | ((prev: AgentImageAttachment[]) => AgentImageAttachment[]),
): void {
  const value = typeof next === 'function' ? next(state.pendingImages) : next;
  patchState({ pendingImages: value });
}

export function isChatTurnInFlight(chatId?: string | null): boolean {
  if (!state.inFlightChatId) return false;
  if (!chatId) return true;
  return state.inFlightChatId === chatId;
}

export function getLiveMessagesForChat(chatId: string): PersistedChatBubble[] | null {
  return liveMessagesByChat.get(chatId) ?? null;
}

export function setLiveMessagesForChat(chatId: string, messages: PersistedChatBubble[]): void {
  liveMessagesByChat.set(chatId, messages);
}

export function clearActiveChatComposer(): void {
  patchState({ draft: '', pendingImages: [] });
}

export function extractDraftTxs(executedTools?: MobileExecutedTool[]): Array<{ id: number; description: string }> {
  return extractRecordedTxs(executedTools).filter((tx) => tx.status === 'DRAFT');
}

export function extractRecordedTxs(
  executedTools?: MobileExecutedTool[],
): Array<{ id: number; description: string; status: 'DRAFT' | 'COMPLETED' }> {
  if (!executedTools?.length) return [];
  const recorded: Array<{ id: number; description: string; status: 'DRAFT' | 'COMPLETED' }> = [];
  const seen = new Set<number>();
  for (const tool of executedTools) {
    if (tool.isError || tool.access !== 'write:transactions') continue;
    const res = tool.result as Record<string, unknown> | null | undefined;
    if (!res || typeof res !== 'object') continue;
    const createdObj =
      res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
    const id = Number(res.id ?? createdObj?.id);
    const status = String(res.status ?? createdObj?.status ?? '').toUpperCase();
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    if (status && status !== 'DRAFT' && status !== 'COMPLETED') continue;
    seen.add(id);
    recorded.push({
      id,
      status: status === 'COMPLETED' ? 'COMPLETED' : 'DRAFT',
      description: String(
        res.description ?? createdObj?.description ?? tool.arguments?.description ?? 'Transaction',
      ),
    });
  }
  return recorded;
}

/**
 * Runs a mobile AI chat turn at module scope so navigating back, minimizing, or
 * reopening `/ai-agent` never drops an in-flight response or loses live status.
 */
export function runMobileChatTurnInBackground(params: {
  targetChatId: string;
  history: PersistedChatBubble[];
  hydratedImages: AgentImageAttachment[];
  clearComposer?: boolean;
  threadSource?: 'chat' | 'share';
  shareId?: string;
  retryShareId?: string;
  writeModeOverride?: 'DRAFT' | 'DIRECT';
  writePolicyOverride?: 'AUTO' | 'CONFIRM';
  /** Internal safety-wrapped prompt sent only to the model; UI & history keep clean display text. */
  modelPromptOverride?: string;
  initialStatus: string;
  onErrorToast?: (msg: string) => void;
}): Promise<MobileTurnResult> {
  const { targetChatId, history, hydratedImages } = params;
  if (state.inFlightChatId) {
    return (
      activePromises.get(state.inFlightChatId) ??
      Promise.resolve({ ok: false, executedTools: [], pendingActions: [], errorMessage: 'Request already in progress.' })
    );
  }

  const turnEpoch = chatSessionEpoch;
  const controller = new AbortController();
  inFlightController = controller;
  liveMessagesByChat.set(targetChatId, history);
  patchState({
    lastActiveChatId: targetChatId,
    inFlightChatId: targetChatId,
    liveStatus: params.initialStatus,
    ...(params.clearComposer ? { draft: '', pendingImages: [] } : {}),
  });

  const promise = (async (): Promise<MobileTurnResult> => {
    await upsertChatThread({
      id: targetChatId,
      source: params.threadSource ?? (params.shareId ? 'share' : 'chat'),
      ...(params.shareId ? { shareId: params.shareId, status: 'processing' as const, errorMessage: null } : {}),
      messages: history.filter((b) => b.id !== 'welcome'),
    });
    if (params.shareId) {
      void updateShareLiveNotification({
        shareId: params.shareId,
        title: 'Processing shared receipt…',
        body: params.initialStatus,
        route: `/ai-agent?chatId=${encodeURIComponent(targetChatId)}`,
        phase: 'progress',
      });
    }

    try {
      const nonWelcome = history.filter((m) => m.id !== 'welcome');
      const apiMessages: Array<{ role: 'user' | 'assistant'; content: string; images?: AgentImageAttachment[] }> = [];
      for (let i = 0; i < nonWelcome.length; i += 1) {
        const m = nonWelcome[i];
        const isLast = i === nonWelcome.length - 1;
        const effectiveContent =
          isLast && m.role === 'user' && params.modelPromptOverride
            ? params.modelPromptOverride
            : m.content;
        if (isLast && m.role === 'user' && hydratedImages.length > 0) {
          apiMessages.push({ role: m.role, content: effectiveContent, images: hydratedImages });
        } else {
          apiMessages.push({ role: m.role, content: effectiveContent });
        }
      }

      const result = await runMobileAgentTurn(
        apiMessages,
        (status) => {
          if (turnEpoch === chatSessionEpoch) {
            patchState({ liveStatus: status });
            if (params.shareId) {
              void updateShareLiveNotification({
                shareId: params.shareId,
                title: 'Processing shared receipt…',
                body: status,
                route: `/ai-agent?chatId=${encodeURIComponent(targetChatId)}`,
                phase: 'progress',
              });
            }
          }
        },
        {
          ...(params.writeModeOverride ? { writeMode: params.writeModeOverride } : {}),
          ...(params.writePolicyOverride ? { writePolicy: params.writePolicyOverride } : {}),
          signal: controller.signal,
        },
      );

      if (turnEpoch !== chatSessionEpoch) {
        return { ok: false, executedTools: [], pendingActions: [], errorMessage: 'Session ended.' };
      }

      const recorded = extractRecordedTxs(result.executedTools);
      const drafted = recorded.filter((tx) => tx.status === 'DRAFT');
      const posted = recorded.filter((tx) => tx.status === 'COMPLETED');
      const hadWrites =
        result.executedTools.some((t) => t.access === 'write:transactions' && !t.isError) || recorded.length > 0;
      const hadMemoryOps = Boolean(result.memoryOperations?.length);

      const assistantMsg: PersistedChatBubble = {
        id: `assistant_${Date.now()}`,
        role: 'assistant',
        content: result.reply,
        createdAt: Date.now(),
        executedTools: result.executedTools,
        pendingActions: result.pendingActions,
        resolvedActionIds: [],
        skippedActionIds: [],
      };

      const currentLive = liveMessagesByChat.get(targetChatId) ?? history;
      const updatedHistory = [...currentLive, assistantMsg];
      liveMessagesByChat.set(targetChatId, updatedHistory);

      const persistedMeta: Omit<Parameters<typeof upsertChatThread>[0], 'id' | 'messages'> = {
        source: params.threadSource ?? (params.shareId ? 'share' : 'chat'),
        ...(params.shareId ? { shareId: params.shareId } : {}),
        ...(posted.length > 0
          ? { status: 'posted' as const, draftTransactionIds: posted.map((d) => d.id), errorMessage: null }
          : drafted.length > 0
            ? { status: 'drafted' as const, draftTransactionIds: drafted.map((d) => d.id), errorMessage: null }
            : result.pendingActions.length > 0
              ? { status: 'needs_input' as const, errorMessage: null }
              : { status: undefined, errorMessage: null }),
      };

      const persistedThread = await upsertChatThread({
        id: targetChatId,
        ...persistedMeta,
        messages: updatedHistory.filter((b) => b.id !== 'welcome'),
      });

      const completedTx = posted.length > 0 ? posted : drafted;
      if (!params.shareId && persistedThread.shareId && completedTx.length > 0) {
        const isPosted = posted.length > 0;
        const summaryTitle =
          completedTx.length === 1
            ? `${isPosted ? 'Posted' : 'Draft saved'} · ${completedTx[0].description}`
            : `${completedTx.length} ${isPosted ? 'posted' : 'drafts saved'}`;
        await markShareOutcome(persistedThread.shareId, {
          status: 'drafted',
          summary: summaryTitle,
          message: result.reply,
        });
        await updateShareHistoryEntry(persistedThread.shareId, {
          chatId: targetChatId,
          status: 'drafted',
          summary: summaryTitle,
          message: result.reply,
          draftTransactionIds: completedTx.map((d) => d.id),
          retryPayload: null,
        });
        void dismissShareLiveNotification(persistedThread.shareId);
      }
      if (params.shareId) {
        if (posted.length > 0 || drafted.length > 0) {
          const isPosted = posted.length > 0;
          const items = isPosted ? posted : drafted;
          void updateShareLiveNotification({
            shareId: params.shareId,
            title: items.length === 1
              ? `${isPosted ? 'Posted' : 'Draft saved'} · ${items[0].description}`
              : `${items.length} ${isPosted ? 'entries posted' : 'drafts saved'}`,
            body: isPosted ? 'Tap to view in fynd.money.' : 'Tap to review and approve in Drafts.',
            route: items.length === 1 ? `/edit-transaction/${items[0].id}` : '/(tabs)/transactions?view=drafts',
            phase: 'done',
            type: 'share_draft',
            ...(items.length === 1 ? { transactionId: items[0].id } : {}),
          });
        } else if (result.pendingActions.length > 0) {
          void updateShareLiveNotification({
            shareId: params.shareId,
            title: 'Receipt needs a quick detail',
            body: (result.reply || 'Tap to finish drafting in fynd.money AI.').slice(0, 140),
            route: `/ai-agent?chatId=${encodeURIComponent(targetChatId)}`,
            phase: 'needs_input',
            type: 'share_needs_input',
          });
        } else {
          void dismissShareLiveNotification(params.shareId);
        }
      }

      settledListeners.forEach((fn) => {
        try {
          fn({ chatId: targetChatId, hadWrites, hadMemoryOps });
        } catch {
          // ignore
        }
      });

      return {
        ok: true,
        reply: result.reply,
        executedTools: result.executedTools,
        pendingActions: result.pendingActions,
        hadWrites,
        hadMemoryOps,
      };
    } catch (error) {
      if (turnEpoch !== chatSessionEpoch) {
        return { ok: false, executedTools: [], pendingActions: [], errorMessage: 'Session ended.' };
      }
      const axiosServerErr = (error as { response?: { data?: { error?: unknown; message?: unknown } } })?.response?.data;
      const serverErrText =
        typeof axiosServerErr?.error === 'string' && axiosServerErr.error.trim()
          ? axiosServerErr.error.trim()
          : typeof axiosServerErr?.message === 'string' && axiosServerErr.message.trim()
            ? axiosServerErr.message.trim()
            : '';
      const rawDetails = (error as { errorDetails?: unknown })?.errorDetails;
      const errorDetails = typeof rawDetails === 'string' && rawDetails.trim() ? rawDetails.trim() : undefined;
      const msg =
        serverErrText ||
        (error instanceof Error && error.message.trim() ? error.message.trim() : 'Could not reach AI engine');
      const cancelled = controller.signal.aborted || isUserCancelledError(msg);
      if (cancelled) {
        if (params.shareId) {
          void dismissShareLiveNotification(params.shareId);
        }
        const cancelBubble: PersistedChatBubble = {
          id: `err_cancel_${Date.now()}`,
          role: 'assistant',
          content: 'Cancelled. Tap Retry to send again.',
          createdAt: Date.now(),
          isError: true,
          ...(params.retryShareId ? { retryShareId: params.retryShareId } : {}),
        };
        const currentLive = liveMessagesByChat.get(targetChatId) ?? history;
        const updatedHistory = [...currentLive, cancelBubble];
        liveMessagesByChat.set(targetChatId, updatedHistory);
        await upsertChatThread({
          id: targetChatId,
          source: params.threadSource ?? (params.shareId ? 'share' : 'chat'),
          ...(params.shareId ? { shareId: params.shareId } : {}),
          status: 'error',
          errorMessage: 'Cancelled',
          messages: updatedHistory.filter((b) => b.id !== 'welcome'),
        });
        settledListeners.forEach((fn) => {
          try {
            fn({ chatId: targetChatId, hadWrites: false, hadMemoryOps: false });
          } catch {
            // ignore
          }
        });
        return {
          ok: false,
          executedTools: [],
          pendingActions: [],
          errorMessage: 'Request cancelled.',
        };
      }
      const errBubble: PersistedChatBubble = {
        id: `err_${Date.now()}`,
        role: 'assistant',
        content: msg,
        createdAt: Date.now(),
        isError: true,
        ...(errorDetails ? { errorDetails } : {}),
        ...(params.retryShareId ? { retryShareId: params.retryShareId } : {}),
      };
      const currentLive = liveMessagesByChat.get(targetChatId) ?? history;
      const updatedHistory = [...currentLive, errBubble];
      liveMessagesByChat.set(targetChatId, updatedHistory);
      await upsertChatThread({
        id: targetChatId,
        source: params.threadSource ?? (params.shareId ? 'share' : 'chat'),
        ...(params.shareId ? { shareId: params.shareId } : {}),
        status: 'error',
        errorMessage: msg,
        messages: updatedHistory.filter((b) => b.id !== 'welcome'),
      });
      if (params.shareId) {
        void updateShareLiveNotification({
          shareId: params.shareId,
          title: 'Could not auto-draft receipt',
          body: msg.slice(0, 140),
          route: `/ai-agent?chatId=${encodeURIComponent(targetChatId)}`,
          phase: 'error',
          type: 'share_error',
        });
      }
      settledListeners.forEach((fn) => {
        try {
          fn({ chatId: targetChatId, hadWrites: false, hadMemoryOps: false });
        } catch {
          // ignore
        }
      });
      params.onErrorToast?.(msg);
      return {
        ok: false,
        executedTools: [],
        pendingActions: [],
        errorMessage: msg,
        ...(errorDetails ? { errorDetails } : {}),
      };
    } finally {
      if (inFlightController === controller) {
        inFlightController = null;
      }
      if (turnEpoch === chatSessionEpoch) {
        activePromises.delete(targetChatId);
        if (state.inFlightChatId === targetChatId) {
          patchState({ inFlightChatId: null });
        }
      }
    }
  })();

  activePromises.set(targetChatId, promise);
  return promise;
}
