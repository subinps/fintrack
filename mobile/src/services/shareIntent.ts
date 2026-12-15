import * as FileSystem from 'expo-file-system';
import { NativeEventEmitter, NativeModules, Platform, type EmitterSubscription } from 'react-native';

export interface SharedIntentFile {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

export interface SharedIntentPayload {
  id: string;
  createdAt: number;
  text?: string;
  subject?: string;
  files: SharedIntentFile[];
}

export interface ShareProcessingOutcome {
  status: 'processing' | 'drafted' | 'needs_input' | 'needs_auth' | 'error';
  updatedAt: number;
  summary?: string;
  message?: string;
}

export type ShareHistoryStatus = ShareProcessingOutcome['status'] | 'queued';

export interface ShareHistoryEntry {
  id: string;
  createdAt: number;
  updatedAt: number;
  kind: 'image' | 'text' | 'mixed';
  previewText?: string;
  subject?: string;
  fileCount: number;
  fileNames: string[];
  status: ShareHistoryStatus;
  summary?: string;
  message?: string;
  source?: 'background' | 'foreground';
  draftTransactionIds?: number[];
  retryPayload?: SharedIntentPayload;
}

interface NativeShareIntentModule {
  getPendingShare: () => Promise<string | null>;
  clearPendingShare: (id: string | null) => Promise<boolean>;
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
}

const SHARE_EVENT = 'FyndShareReceived';
const MAX_HANDLED_IDS = 50;
const MAX_HISTORY_ITEMS = 100;
const CLAIMED_FILE = (FileSystem.documentDirectory ?? '') + 'fynd_claimed_shares.json';
const DEFERRED_FILE = (FileSystem.documentDirectory ?? '') + 'fynd_deferred_shares.json';
const HISTORY_FILE = (FileSystem.documentDirectory ?? '') + 'fynd_share_history.json';

let queuedShare: SharedIntentPayload | null = null;
const handledIds = new Set<string>();
const claimedInMemory = new Set<string>();
const outcomeCache = new Map<string, ShareProcessingOutcome>();
let historyCache: ShareHistoryEntry[] | null = null;
let writeChain: Promise<void> = Promise.resolve();
const subscribers = new Set<(payload: SharedIntentPayload) => void>();
const historySubscribers = new Set<(entries: ShareHistoryEntry[]) => void>();
let nativeSubscription: EmitterSubscription | null = null;

function getNativeModule(): NativeShareIntentModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.FyndShareIntent as NativeShareIntentModule | undefined;
  if (!mod || typeof mod.getPendingShare !== 'function') return null;
  return mod;
}

export function hasNativeShareIntentSupport(): boolean {
  return getNativeModule() !== null;
}

export function parseSharedIntentPayload(raw: unknown): SharedIntentPayload | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const record = obj as Record<string, unknown>;
  const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : '';
  if (!id) return null;

  const files: SharedIntentFile[] = Array.isArray(record.files)
    ? record.files
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx) => ({
          uri: typeof item.uri === 'string' ? item.uri.trim() : '',
          name:
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim()
              : `shared-receipt-${idx + 1}.jpg`,
          mimeType:
            typeof item.mimeType === 'string' && item.mimeType.trim()
              ? item.mimeType.trim()
              : 'image/jpeg',
          size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : undefined,
        }))
        .filter((f) => Boolean(f.uri))
    : [];

  const text = typeof record.text === 'string' && record.text.trim() ? record.text.trim() : undefined;
  const subject =
    typeof record.subject === 'string' && record.subject.trim() ? record.subject.trim() : undefined;

  if (files.length === 0 && !text) return null;

  return {
    id,
    createdAt:
      typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
        ? record.createdAt
        : Date.now(),
    ...(text ? { text } : {}),
    ...(subject ? { subject } : {}),
    files,
  };
}

/**
 * Build a concise prompt tailored to UPI screenshots / payment confirmations shared from other apps.
 */
export function buildSharedTransactionPrompt(payload: SharedIntentPayload): string {
  const imageCount = payload.files.length;
  const sharedText = [payload.subject, payload.text].filter(Boolean).join(' - ');

  if (imageCount > 0 && sharedText) {
    return (
      `I shared ${imageCount === 1 ? 'a payment screenshot' : `${imageCount} payment screenshots`} from another app ` +
      `along with this note:\n"${sharedText}"\n\n` +
      'Extract the amount, merchant/recipient, bank/card/UPI account, UPI reference/note, date, and category, ' +
      'and draft the transaction. If anything essential is unclear or not in my saved accounts/memories, ask a quick question.'
    );
  }

  if (imageCount > 0) {
    return imageCount === 1
      ? 'I shared this UPI / payment screenshot directly to fynd.money. Extract the amount, merchant/payee, bank or UPI account, reference/note, date, and expense category, then draft the transaction. Ask a quick question only if something essential is missing.'
      : `I shared ${imageCount} payment screenshots directly to fynd.money. Extract the details and prepare draft transactions, asking a quick question if anything is unclear.`;
  }

  return (
    `I shared this text directly to fynd.money:\n"${sharedText}"\n\n` +
    'Process this text: extract any transaction(s) (expense, income, refund, or transfer - amount, merchant/description, paying/receiving account, date, and category) and draft them. Ask a short question only if anything essential is unclear.'
  );
}

function rememberHandled(id: string): void {
  handledIds.add(id);
  if (handledIds.size > MAX_HANDLED_IDS) {
    const oldest = handledIds.values().next().value;
    if (oldest) handledIds.delete(oldest);
  }
}

async function readJsonFile<T>(fileUri: string, fallback: T): Promise<T> {
  if (!FileSystem.documentDirectory) return fallback;
  try {
    const info = await FileSystem.getInfoAsync(fileUri);
    if (!info.exists) return fallback;
    const raw = await FileSystem.readAsStringAsync(fileUri);
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile(fileUri: string, value: unknown): Promise<void> {
  if (!FileSystem.documentDirectory) return;
  try {
    await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(value));
  } catch {
    // Best-effort persistence only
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

function inferShareKind(payload: SharedIntentPayload): ShareHistoryEntry['kind'] {
  if (payload.files.length > 0 && payload.text) return 'mixed';
  if (payload.files.length > 0) return 'image';
  return 'text';
}

function emitHistory(entries: ShareHistoryEntry[]): void {
  const copy = [...entries];
  for (const listener of historySubscribers) {
    try {
      listener(copy);
    } catch {
      // Never break sibling history listeners
    }
  }
}

async function readHistoryInternal(): Promise<ShareHistoryEntry[]> {
  if (historyCache) return [...historyCache];
  const stored = await readJsonFile<ShareHistoryEntry[]>(HISTORY_FILE, []);
  const valid = Array.isArray(stored)
    ? stored.filter((item): item is ShareHistoryEntry => Boolean(item && typeof item.id === 'string'))
    : [];
  historyCache = valid.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_HISTORY_ITEMS);
  return [...historyCache];
}

export async function getShareHistory(): Promise<ShareHistoryEntry[]> {
  return readHistoryInternal();
}

export function subscribeShareHistory(listener: (entries: ShareHistoryEntry[]) => void): () => void {
  historySubscribers.add(listener);
  return () => {
    historySubscribers.delete(listener);
  };
}

export async function recordShareHistoryStart(
  payload: SharedIntentPayload,
  source: 'background' | 'foreground',
): Promise<ShareHistoryEntry> {
  return withWriteLock(async () => {
    const list = await readHistoryInternal();
    const now = Date.now();
    const existing = list.find((item) => item.id === payload.id);
    const preview = [payload.subject, payload.text].filter(Boolean).join(' · ').slice(0, 220) || undefined;
    const entry: ShareHistoryEntry = {
      id: payload.id,
      createdAt: existing?.createdAt ?? payload.createdAt ?? now,
      updatedAt: now,
      kind: inferShareKind(payload),
      ...(preview ? { previewText: preview } : {}),
      ...(payload.subject ? { subject: payload.subject } : {}),
      fileCount: payload.files.length,
      fileNames: payload.files.map((f) => f.name).slice(0, 5),
      status: 'processing',
      source,
      message: source === 'background' ? 'Processing in background...' : 'Processing with fynd.money AI...',
      retryPayload: payload,
    };
    const next = [entry, ...list.filter((item) => item.id !== payload.id)].slice(0, MAX_HISTORY_ITEMS);
    historyCache = next;
    await writeJsonFile(HISTORY_FILE, next);
    emitHistory(next);
    return entry;
  });
}

export async function updateShareHistoryEntry(
  shareId: string,
  patch: {
    status: ShareHistoryStatus;
    summary?: string;
    message?: string;
    draftTransactionIds?: number[];
    source?: 'background' | 'foreground';
    retryPayload?: SharedIntentPayload | null;
  },
): Promise<ShareHistoryEntry | null> {
  if (!shareId) return null;
  return withWriteLock(async () => {
    const list = await readHistoryInternal();
    const idx = list.findIndex((item) => item.id === shareId);
    const now = Date.now();
    const base: ShareHistoryEntry =
      idx >= 0
        ? list[idx]
        : {
            id: shareId,
            createdAt: now,
            updatedAt: now,
            kind: patch.retryPayload ? inferShareKind(patch.retryPayload) : 'text',
            fileCount: patch.retryPayload?.files.length ?? 0,
            fileNames: patch.retryPayload?.files.map((f) => f.name).slice(0, 5) ?? [],
            status: patch.status,
          };

    const updated: ShareHistoryEntry = {
      ...base,
      updatedAt: now,
      status: patch.status,
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(patch.message !== undefined ? { message: patch.message } : {}),
      ...(patch.source !== undefined ? { source: patch.source } : {}),
      ...(patch.draftTransactionIds !== undefined ? { draftTransactionIds: patch.draftTransactionIds } : {}),
    };

    if (patch.status === 'drafted' || patch.retryPayload === null) {
      delete updated.retryPayload;
    } else if (patch.retryPayload) {
      updated.retryPayload = patch.retryPayload;
    }

    const next = [updated, ...list.filter((item) => item.id !== shareId)].slice(0, MAX_HISTORY_ITEMS);
    historyCache = next;
    await writeJsonFile(HISTORY_FILE, next);
    emitHistory(next);
    return updated;
  });
}

export async function clearShareHistory(): Promise<void> {
  return withWriteLock(async () => {
    historyCache = [];
    await writeJsonFile(HISTORY_FILE, []);
    emitHistory([]);
  });
}

/**
 * Ensures each shared payload ID is processed only once across foreground UI and headless service.
 */
export async function claimShareProcessing(shareId: string): Promise<boolean> {
  if (!shareId) return false;
  if (claimedInMemory.has(shareId)) return false;
  claimedInMemory.add(shareId);

  const stored = await readJsonFile<Record<string, ShareProcessingOutcome>>(CLAIMED_FILE, {});
  if (stored[shareId]) {
    outcomeCache.set(shareId, stored[shareId]);
    return false;
  }

  const outcome: ShareProcessingOutcome = {
    status: 'processing',
    updatedAt: Date.now(),
  };
  outcomeCache.set(shareId, outcome);
  stored[shareId] = outcome;

  const entries = Object.entries(stored)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, 30);
  await writeJsonFile(CLAIMED_FILE, Object.fromEntries(entries));
  return true;
}

export async function markShareOutcome(
  shareId: string,
  outcome: Omit<ShareProcessingOutcome, 'updatedAt'>,
): Promise<void> {
  if (!shareId) return;
  const full: ShareProcessingOutcome = { ...outcome, updatedAt: Date.now() };
  outcomeCache.set(shareId, full);
  const stored = await readJsonFile<Record<string, ShareProcessingOutcome>>(CLAIMED_FILE, {});
  stored[shareId] = full;
  const entries = Object.entries(stored)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, 30);
  await writeJsonFile(CLAIMED_FILE, Object.fromEntries(entries));
}

export async function getShareOutcome(shareId: string): Promise<ShareProcessingOutcome | null> {
  if (!shareId) return null;
  const mem = outcomeCache.get(shareId);
  if (mem) return mem;
  const stored = await readJsonFile<Record<string, ShareProcessingOutcome>>(CLAIMED_FILE, {});
  const hit = stored[shareId] ?? null;
  if (hit) outcomeCache.set(shareId, hit);
  return hit;
}

export async function saveDeferredSharePayload(payload: SharedIntentPayload): Promise<void> {
  const list = await readJsonFile<SharedIntentPayload[]>(DEFERRED_FILE, []);
  const filtered = list.filter((item) => item.id !== payload.id);
  filtered.unshift(payload);
  await writeJsonFile(DEFERRED_FILE, filtered.slice(0, 10));
}

export async function consumeDeferredSharePayload(): Promise<SharedIntentPayload | null> {
  const list = await readJsonFile<SharedIntentPayload[]>(DEFERRED_FILE, []);
  if (list.length === 0) return null;
  const [next, ...rest] = list;
  await writeJsonFile(DEFERRED_FILE, rest);
  return parseSharedIntentPayload(next);
}

export function clearNativeShare(id: string | null): void {
  const nativeMod = getNativeModule();
  if (nativeMod) {
    void nativeMod.clearPendingShare(id).catch(() => undefined);
  }
}

export function enqueueSharedPayload(raw: unknown): SharedIntentPayload | null {
  const parsed = parseSharedIntentPayload(raw);
  if (!parsed) return null;
  if (handledIds.has(parsed.id) || queuedShare?.id === parsed.id) {
    return null;
  }
  queuedShare = parsed;
  clearNativeShare(parsed.id);
  for (const listener of subscribers) {
    try {
      listener(parsed);
    } catch {
      // Never break sibling share subscribers
    }
  }
  return parsed;
}

export function peekPendingShare(): SharedIntentPayload | null {
  return queuedShare;
}

export function consumePendingShare(): SharedIntentPayload | null {
  const current = queuedShare;
  if (!current) return null;
  queuedShare = null;
  rememberHandled(current.id);
  return current;
}

export async function syncPendingShareFromNative(): Promise<SharedIntentPayload | null> {
  const nativeMod = getNativeModule();
  if (!nativeMod) return queuedShare;
  try {
    const raw = await nativeMod.getPendingShare();
    const enqueued = enqueueSharedPayload(raw);
    return enqueued ?? queuedShare;
  } catch {
    return queuedShare;
  }
}

export function startShareIntentListener(): () => void {
  const nativeMod = getNativeModule();
  if (!nativeMod) return () => undefined;

  if (!nativeSubscription) {
    const emitter = new NativeEventEmitter(nativeMod as never);
    nativeSubscription = emitter.addListener(SHARE_EVENT, (raw: unknown) => {
      enqueueSharedPayload(raw);
    });
  }

  void syncPendingShareFromNative();

  return () => {
    // Keep singleton listener active for app lifetime, or unsubscribe cleanly when needed
  };
}

export function subscribePendingShare(listener: (payload: SharedIntentPayload) => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function resetShareIntentStateForTests(): void {
  queuedShare = null;
  handledIds.clear();
  claimedInMemory.clear();
  outcomeCache.clear();
  historyCache = null;
  writeChain = Promise.resolve();
  subscribers.clear();
  historySubscribers.clear();
  nativeSubscription?.remove();
  nativeSubscription = null;
}
