import * as FileSystem from 'expo-file-system';
import type { MobileExecutedTool, MobilePendingAction } from './aiAgent';

export type ChatThreadStatus =
  | 'queued'
  | 'processing'
  | 'drafted'
  | 'posted'
  | 'needs_input'
  | 'needs_auth'
  | 'error';

export interface PersistedChatImage {
  uri: string;
  mimeType: string;
  name?: string;
  size?: number;
  base64?: string;
}

export interface PersistedChatBubble {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: number;
  images?: PersistedChatImage[];
  executedTools?: MobileExecutedTool[];
  pendingActions?: MobilePendingAction[];
  resolvedActionIds?: string[];
  skippedActionIds?: string[];
  postedDraftIds?: number[];
  isError?: boolean;
  errorDetails?: string;
  retryShareId?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  source: 'chat' | 'share';
  shareId?: string;
  status?: ChatThreadStatus;
  errorMessage?: string;
  draftTransactionIds?: number[];
  messages: PersistedChatBubble[];
}

const MAX_CHAT_THREADS = 60;
const MAX_MESSAGES_PER_THREAD = 60;
const CHAT_HISTORY_FILE = (FileSystem.documentDirectory ?? '') + 'fynd_chat_threads.json';

let threadsCache: ChatThread[] | null = null;
let writeChain: Promise<void> = Promise.resolve();
const subscribers = new Set<(threads: ChatThread[]) => void>();

export function shareChatId(shareId: string): string {
  return `chat_${shareId}`;
}

export function createChatThreadId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function stripBase64FromImages(images?: PersistedChatImage[]): PersistedChatImage[] | undefined {
  if (!images?.length) return undefined;
  return images.map(({ base64: _dropped, ...rest }) => ({ ...rest }));
}

function sanitizeMessages(messages: PersistedChatBubble[]): PersistedChatBubble[] {
  return messages
    .filter((m) => m && m.id !== 'welcome' && (m.role === 'user' || m.role === 'assistant'))
    .slice(-MAX_MESSAGES_PER_THREAD)
    .map((m) => {
      const stripped = stripBase64FromImages(m.images);
      return {
        ...m,
        ...(stripped ? { images: stripped } : {}),
      };
    });
}

function deriveThreadTitle(
  explicitTitle: string | undefined,
  messages: PersistedChatBubble[],
  source: 'chat' | 'share',
): string {
  if (explicitTitle && explicitTitle.trim()) return explicitTitle.trim().slice(0, 80);
  const firstUser = messages.find((m) => m.role === 'user');
  if (firstUser) {
    const line = firstUser.content.split(/\r?\n/).find((l) => l.trim())?.trim();
    if (line) return line.slice(0, 80);
    if (firstUser.images?.length) return 'Receipt screenshot';
  }
  return source === 'share' ? 'Shared receipt' : 'fynd.money AI chat';
}

function emit(threads: ChatThread[]): void {
  const snapshot = threads.map((t) => ({ ...t, messages: [...t.messages] }));
  for (const listener of subscribers) {
    try {
      listener(snapshot);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readThreadsInternal(): Promise<ChatThread[]> {
  if (threadsCache) {
    return threadsCache.map((t) => ({ ...t, messages: [...t.messages] }));
  }
  if (!FileSystem.documentDirectory) {
    threadsCache = [];
    return [];
  }
  try {
    const info = await FileSystem.getInfoAsync(CHAT_HISTORY_FILE);
    if (!info.exists) {
      threadsCache = [];
      return [];
    }
    const raw = await FileSystem.readAsStringAsync(CHAT_HISTORY_FILE);
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed.filter((t): t is ChatThread => Boolean(t && typeof t.id === 'string' && Array.isArray(t.messages)))
      : [];
    threadsCache = list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHAT_THREADS);
    return threadsCache.map((t) => ({ ...t, messages: [...t.messages] }));
  } catch {
    threadsCache = [];
    return [];
  }
}

async function persistThreads(threads: ChatThread[]): Promise<void> {
  const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHAT_THREADS);
  threadsCache = sorted;
  if (FileSystem.documentDirectory) {
    try {
      await FileSystem.writeAsStringAsync(CHAT_HISTORY_FILE, JSON.stringify(sorted));
    } catch {
      // Best-effort persistence
    }
  }
  emit(sorted);
}

export async function getChatThreads(): Promise<ChatThread[]> {
  return readThreadsInternal();
}

export async function getChatThread(chatId: string): Promise<ChatThread | null> {
  if (!chatId) return null;
  const list = await readThreadsInternal();
  return list.find((t) => t.id === chatId) ?? null;
}

export async function findChatThreadByShareId(shareId: string): Promise<ChatThread | null> {
  if (!shareId) return null;
  const list = await readThreadsInternal();
  return list.find((t) => t.shareId === shareId || t.id === shareChatId(shareId)) ?? null;
}

export function subscribeChatThreads(listener: (threads: ChatThread[]) => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export async function upsertChatThread(input: {
  id: string;
  title?: string;
  source?: 'chat' | 'share';
  shareId?: string;
  status?: ChatThreadStatus;
  errorMessage?: string | null;
  draftTransactionIds?: number[];
  messages: PersistedChatBubble[];
}): Promise<ChatThread> {
  return withWriteLock(async () => {
    const list = await readThreadsInternal();
    const existing = list.find((t) => t.id === input.id);
    const now = Date.now();
    const source = input.source ?? existing?.source ?? (input.shareId ? 'share' : 'chat');
    const sanitized = sanitizeMessages(input.messages);

    const baseStatus =
      input.status !== undefined ? input.status : existing?.status;
    const derivedStatus =
      input.status === 'processing' || input.status === 'queued' || input.status === 'needs_auth'
        ? input.status
        : deriveLatestThreadStatus({ status: baseStatus, messages: sanitized });

    const nextThread: ChatThread = {
      id: input.id,
      title: deriveThreadTitle(input.title ?? existing?.title, sanitized, source),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      source,
      ...(input.shareId ?? existing?.shareId ? { shareId: input.shareId ?? existing?.shareId } : {}),
      ...(derivedStatus !== undefined ? { status: derivedStatus } : {}),
      ...(input.errorMessage === null
        ? {}
        : input.errorMessage !== undefined
          ? { errorMessage: input.errorMessage }
          : existing?.errorMessage !== undefined
            ? { errorMessage: existing.errorMessage }
            : {}),
      ...(input.draftTransactionIds !== undefined
        ? { draftTransactionIds: input.draftTransactionIds }
        : existing?.draftTransactionIds !== undefined
          ? { draftTransactionIds: existing.draftTransactionIds }
          : {}),
      messages: sanitized,
    };

    const next = [nextThread, ...list.filter((t) => t.id !== input.id)].slice(0, MAX_CHAT_THREADS);
    await persistThreads(next);
    return nextThread;
  });
}

export async function appendChatMessages(
  chatId: string,
  newMessages: PersistedChatBubble[],
  patch?: {
    title?: string;
    source?: 'chat' | 'share';
    shareId?: string;
    status?: ChatThreadStatus;
    errorMessage?: string | null;
    draftTransactionIds?: number[];
  },
): Promise<ChatThread> {
  return withWriteLock(async () => {
    const list = await readThreadsInternal();
    const existing = list.find((t) => t.id === chatId);
    const now = Date.now();
    const source = patch?.source ?? existing?.source ?? (patch?.shareId ? 'share' : 'chat');

    const baseMessages = existing ? [...existing.messages] : [];
    for (const msg of sanitizeMessages(newMessages)) {
      const idx = baseMessages.findIndex((m) => m.id === msg.id);
      if (idx >= 0) {
        baseMessages[idx] = msg;
      } else {
        baseMessages.push(msg);
      }
    }
    const mergedMessages = baseMessages.slice(-MAX_MESSAGES_PER_THREAD);

    const nextThread: ChatThread = {
      id: chatId,
      title: deriveThreadTitle(patch?.title ?? existing?.title, mergedMessages, source),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      source,
      ...(patch?.shareId ?? existing?.shareId ? { shareId: patch?.shareId ?? existing?.shareId } : {}),
      ...(patch?.status !== undefined
        ? { status: patch.status }
        : existing?.status !== undefined
          ? { status: existing.status }
          : {}),
      ...(patch?.errorMessage === null
        ? {}
        : patch?.errorMessage !== undefined
          ? { errorMessage: patch.errorMessage }
          : existing?.errorMessage !== undefined
            ? { errorMessage: existing.errorMessage }
            : {}),
      ...(patch?.draftTransactionIds !== undefined
        ? { draftTransactionIds: patch.draftTransactionIds }
        : existing?.draftTransactionIds !== undefined
          ? { draftTransactionIds: existing.draftTransactionIds }
          : {}),
      messages: mergedMessages,
    };

    const next = [nextThread, ...list.filter((t) => t.id !== chatId)].slice(0, MAX_CHAT_THREADS);
    await persistThreads(next);
    return nextThread;
  });
}

export async function updateChatThreadMeta(
  chatId: string,
  patch: {
    title?: string;
    status?: ChatThreadStatus;
    errorMessage?: string | null;
    draftTransactionIds?: number[];
  },
): Promise<ChatThread | null> {
  return withWriteLock(async () => {
    const list = await readThreadsInternal();
    const existing = list.find((t) => t.id === chatId);
    if (!existing) return null;

    const updated: ChatThread = {
      ...existing,
      updatedAt: Date.now(),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.errorMessage === null
        ? {}
        : patch.errorMessage !== undefined
          ? { errorMessage: patch.errorMessage }
          : existing.errorMessage !== undefined
            ? { errorMessage: existing.errorMessage }
            : {}),
      ...(patch.draftTransactionIds !== undefined ? { draftTransactionIds: patch.draftTransactionIds } : {}),
    };
    if (patch.errorMessage === null) {
      delete updated.errorMessage;
    }

    const next = [updated, ...list.filter((t) => t.id !== chatId)].slice(0, MAX_CHAT_THREADS);
    await persistThreads(next);
    return updated;
  });
}

export async function deleteChatThread(chatId: string): Promise<void> {
  return withWriteLock(async () => {
    const list = await readThreadsInternal();
    const next = list.filter((t) => t.id !== chatId);
    await persistThreads(next);
  });
}

/**
 * Derives the latest true status of a thread from its messages so threads that
 * started as `needs_input` or `error` never stay stuck after the user replies
 * and saves/posts a transaction.
 */
export function deriveLatestThreadStatus(thread: Pick<ChatThread, 'status' | 'messages'>): ChatThreadStatus | undefined {
  if (thread.status === 'processing' || thread.status === 'queued') return thread.status;
  let hasPosted = false;
  let hasDraft = false;
  const postedIds = new Set<number>();
  const draftIds = new Set<number>();

  for (const msg of thread.messages ?? []) {
    for (const id of msg.postedDraftIds ?? []) {
      if (Number.isFinite(id) && id > 0) postedIds.add(id);
    }
    for (const tool of msg.executedTools ?? []) {
      if (tool.isError || tool.access !== 'write:transactions') continue;
      const res = tool.result as Record<string, unknown> | null | undefined;
      if (!res || typeof res !== 'object') continue;
      const createdObj =
        res.created && typeof res.created === 'object' ? (res.created as Record<string, unknown>) : null;
      const id = Number(res.id ?? createdObj?.id);
      const txStatus = String(res.status ?? createdObj?.status ?? '').toUpperCase();
      if (!Number.isFinite(id) || id <= 0) continue;
      if (txStatus === 'COMPLETED') {
        hasPosted = true;
        postedIds.add(id);
      } else if (!txStatus || txStatus === 'DRAFT') {
        hasDraft = true;
        draftIds.add(id);
      }
    }
  }

  if (hasPosted || (postedIds.size > 0 && [...draftIds].every((id) => postedIds.has(id)))) {
    return 'posted';
  }
  if (hasDraft) {
    return 'drafted';
  }

  // Look at the latest assistant bubble for unresolved errors or pending inputs.
  for (let i = (thread.messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    const msg = thread.messages[i];
    if (msg.role !== 'assistant') continue;
    if (msg.isError) return 'error';
    const resolved = new Set(msg.resolvedActionIds ?? []);
    const skipped = new Set(msg.skippedActionIds ?? []);
    const hasOpenAction = (msg.pendingActions ?? []).some((a) => !resolved.has(a.id) && !skipped.has(a.id));
    if (hasOpenAction) return 'needs_input';
    if (thread.status === 'needs_input' || thread.status === 'error') return undefined;
    return thread.status;
  }

  return thread.status;
}

export function isThreadFinished(status?: ChatThreadStatus): boolean {
  return status === 'drafted' || status === 'posted';
}

export async function clearChatThreads(): Promise<void> {
  return withWriteLock(async () => {
    threadsCache = [];
    if (FileSystem.documentDirectory) {
      await FileSystem.deleteAsync(CHAT_HISTORY_FILE, { idempotent: true }).catch(() => undefined);
    }
    emit([]);
  });
}

export function resetChatHistoryForTests(): void {
  threadsCache = null;
  writeChain = Promise.resolve();
  subscribers.clear();
}
