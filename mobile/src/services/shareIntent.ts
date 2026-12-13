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

interface NativeShareIntentModule {
  getPendingShare: () => Promise<string | null>;
  clearPendingShare: (id: string | null) => Promise<boolean>;
  addListener?: (eventName: string) => void;
  removeListeners?: (count: number) => void;
}

const SHARE_EVENT = 'FinTrackShareReceived';
const MAX_HANDLED_IDS = 50;

let queuedShare: SharedIntentPayload | null = null;
const handledIds = new Set<string>();
const subscribers = new Set<(payload: SharedIntentPayload) => void>();
let nativeSubscription: EmitterSubscription | null = null;

function getNativeModule(): NativeShareIntentModule | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.FinTrackShareIntent as NativeShareIntentModule | undefined;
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
  const sharedText = [payload.subject, payload.text].filter(Boolean).join(' — ');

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
      ? 'I shared this UPI / payment screenshot directly to FinTrack. Extract the amount, merchant/payee, bank or UPI account, reference/note, date, and expense category, then draft the transaction. Ask a quick question only if something essential is missing.'
      : `I shared ${imageCount} payment screenshots directly to FinTrack. Extract the details and prepare draft transactions, asking a quick question if anything is unclear.`;
  }

  return (
    `I shared this text directly to FinTrack:\n"${sharedText}"\n\n` +
    'Process this text: extract any transaction(s) (expense, income, refund, or transfer — amount, merchant/description, paying/receiving account, date, and category) and draft them. Ask a short question only if anything essential is unclear.'
  );
}

function rememberHandled(id: string): void {
  handledIds.add(id);
  if (handledIds.size > MAX_HANDLED_IDS) {
    const oldest = handledIds.values().next().value;
    if (oldest) handledIds.delete(oldest);
  }
}

export function enqueueSharedPayload(raw: unknown): SharedIntentPayload | null {
  const parsed = parseSharedIntentPayload(raw);
  if (!parsed) return null;
  if (handledIds.has(parsed.id) || queuedShare?.id === parsed.id) {
    return null;
  }
  queuedShare = parsed;
  const nativeMod = getNativeModule();
  if (nativeMod) {
    void nativeMod.clearPendingShare(parsed.id).catch(() => undefined);
  }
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
  subscribers.clear();
  nativeSubscription?.remove();
  nativeSubscription = null;
}
