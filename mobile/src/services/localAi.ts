import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import * as FileSystem from 'expo-file-system';
import type { CompletionParams, ContextParams, LlamaContext, NativeCompletionResult } from 'llama.rn';
import * as SecureStore from '../lib/secureStore';
import {
  type AiParserMode,
  type LocalModelSpec,
  type NotificationInput,
  type ParsedTransactionDraft,
  DEFAULT_LOCAL_MODEL_ID,
  LOCAL_MODEL_CATALOG,
  NOTIFICATION_TX_SCHEMA,
  buildNotificationExtractionMessages,
  mergeLocalBatchTransactions,
  parseLocalModelJson,
} from './localAiParser';

const PARSER_MODE_KEY = 'ai_parser_mode';
const ACTIVE_MODEL_KEY = 'local_ai_model_id';
const MIN_VALID_MODEL_BYTES = 1_000_000;

export interface InstalledModelInfo extends LocalModelSpec {
  installed: boolean;
  localUri: string;
  installedBytes: number;
}

export interface DownloadProgress {
  modelId: string;
  writtenBytes: number;
  totalBytes: number;
  progress: number;
}

let activeDownload: FileSystem.DownloadResumable | null = null;

function modelsDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) {
    throw new Error('Local model storage is only supported on iOS and Android devices.');
  }
  return `${base}local-ai-models/`;
}

export function getModelSpec(modelId: string): LocalModelSpec {
  return LOCAL_MODEL_CATALOG.find((m) => m.id === modelId) ?? LOCAL_MODEL_CATALOG[1];
}

export function modelFileUri(model: LocalModelSpec): string {
  return `${modelsDir()}${model.filename}`;
}

export async function getAiParserMode(): Promise<AiParserMode> {
  const saved = await SecureStore.getItemAsync(PARSER_MODE_KEY);
  return saved === 'local' ? 'local' : 'gemini';
}

export async function setAiParserMode(mode: AiParserMode): Promise<void> {
  await SecureStore.setItemAsync(PARSER_MODE_KEY, mode);
}

export async function getActiveLocalModelId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(ACTIVE_MODEL_KEY);
  if (saved && LOCAL_MODEL_CATALOG.some((m) => m.id === saved)) return saved;
  return DEFAULT_LOCAL_MODEL_ID;
}

export async function setActiveLocalModelId(modelId: string): Promise<void> {
  await SecureStore.setItemAsync(ACTIVE_MODEL_KEY, getModelSpec(modelId).id);
}

export async function listLocalModels(): Promise<InstalledModelInfo[]> {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
    return LOCAL_MODEL_CATALOG.map((spec) => ({
      ...spec,
      installed: false,
      localUri: '',
      installedBytes: 0,
    }));
  }

  return Promise.all(
    LOCAL_MODEL_CATALOG.map(async (spec) => {
      const uri = modelFileUri(spec);
      const info = await FileSystem.getInfoAsync(uri);
      const size = info.exists && 'size' in info && typeof info.size === 'number' ? info.size : 0;
      return {
        ...spec,
        installed: info.exists && size >= MIN_VALID_MODEL_BYTES,
        localUri: uri,
        installedBytes: size,
      };
    }),
  );
}

export async function getReadyLocalModel(): Promise<InstalledModelInfo | null> {
  const models = await listLocalModels();
  const activeId = await getActiveLocalModelId();
  const preferred = models.find((m) => m.id === activeId && m.installed);
  if (preferred) return preferred;
  return models.find((m) => m.installed) ?? null;
}

export async function cancelLocalModelDownload(): Promise<void> {
  const current = activeDownload;
  activeDownload = null;
  if (current) {
    await current.cancelAsync().catch(() => undefined);
  }
}

export async function downloadLocalModel(
  modelId: string,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<InstalledModelInfo> {
  if (Platform.OS === 'web') {
    throw new Error('On-device LLM downloads are only supported on Android and iOS.');
  }

  const spec = getModelSpec(modelId);
  const dir = modelsDir();
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });

  if (typeof FileSystem.getFreeDiskStorageAsync === 'function') {
    const free = await FileSystem.getFreeDiskStorageAsync().catch(() => Number.MAX_SAFE_INTEGER);
    if (free < spec.sizeBytes + 128 * 1024 * 1024) {
      throw new Error('Not enough free storage on this device for this model.');
    }
  }

  const finalUri = modelFileUri(spec);
  const partUri = `${finalUri}.part`;
  await FileSystem.deleteAsync(partUri, { idempotent: true });

  const resumable = FileSystem.createDownloadResumable(spec.url, partUri, {}, (data) => {
    const total = data.totalBytesExpectedToWrite > 0 ? data.totalBytesExpectedToWrite : spec.sizeBytes;
    const ratio = total > 0 ? Math.min(1, data.totalBytesWritten / total) : 0;
    onProgress?.({
      modelId: spec.id,
      writtenBytes: data.totalBytesWritten,
      totalBytes: total,
      progress: ratio,
    });
  });

  activeDownload = resumable;
  try {
    const result = await resumable.downloadAsync();
    if (!result || result.status < 200 || result.status >= 300) {
      await FileSystem.deleteAsync(partUri, { idempotent: true });
      throw new Error(`Download failed with status ${result?.status ?? 'unknown'}.`);
    }

    const partInfo = await FileSystem.getInfoAsync(partUri);
    const size = partInfo.exists && 'size' in partInfo && typeof partInfo.size === 'number' ? partInfo.size : 0;
    if (size < MIN_VALID_MODEL_BYTES) {
      await FileSystem.deleteAsync(partUri, { idempotent: true });
      throw new Error('Downloaded model file was incomplete or invalid.');
    }

    await FileSystem.deleteAsync(finalUri, { idempotent: true });
    await FileSystem.moveAsync({ from: partUri, to: finalUri });
    await setActiveLocalModelId(spec.id);

    return {
      ...spec,
      installed: true,
      localUri: finalUri,
      installedBytes: size,
    };
  } finally {
    if (activeDownload === resumable) {
      activeDownload = null;
    }
  }
}

export async function deleteLocalModel(modelId: string): Promise<void> {
  if (Platform.OS === 'web' || !FileSystem.documentDirectory) return;
  const spec = getModelSpec(modelId);
  const uri = modelFileUri(spec);
  await FileSystem.deleteAsync(uri, { idempotent: true });
  await FileSystem.deleteAsync(`${uri}.part`, { idempotent: true });
}

export interface LocalAiRuntimeStatus {
  available: boolean;
  reason?: string;
}

export function getLocalAiRuntimeStatus(): LocalAiRuntimeStatus {
  if (Platform.OS === 'web') {
    return {
      available: false,
      reason: 'On-device GGUF models only run in compiled Android/iOS builds (not web). Use Cloud API here.',
    };
  }
  const hasNative =
    Boolean(TurboModuleRegistry?.get?.('RNLlama')) ||
    Boolean((NativeModules as Record<string, unknown> | undefined)?.RNLlama);
  if (!hasNative) {
    return {
      available: false,
      reason:
        'Native Local AI runtime (llama.rn) is not bundled in this build (e.g. Expo Go). Install a compiled 64-bit APK/IPA or switch to Cloud API.',
    };
  }
  if (!FileSystem.documentDirectory) {
    return {
      available: false,
      reason: 'Device file storage is unavailable for offline GGUF models.',
    };
  }
  return { available: true };
}

async function loadLlamaModule(): Promise<typeof import('llama.rn')> {
  const status = getLocalAiRuntimeStatus();
  if (!status.available) {
    throw new Error(
      status.reason || 'Local AI native runtime is unavailable in this app build.',
    );
  }
  try {
    // Lazy require avoids initializing native EventEmitters at bundle startup in Jest/Expo Go.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('llama.rn') as typeof import('llama.rn');
    if (!mod || typeof mod.initLlama !== 'function') {
      throw new Error('missing initLlama');
    }
    return mod;
  } catch {
    throw new Error(
      'Local AI native runtime is unavailable in this app build. Install a compiled APK on a 64-bit (arm64) device.',
    );
  }
}

function isFrozenMutationError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /cannot add new property|cannot set propert|read-only|not extensible/i.test(msg);
}

/**
 * Initialize a llama.rn context and guard against frozen native objects returned over the bridge.
 */
export async function initSafeLlamaContext(params: ContextParams): Promise<LlamaContext> {
  const { initLlama } = await loadLlamaModule();
  const context = await initLlama(params);

  if (context && typeof context.getFormattedChat === 'function' && Object.isExtensible(context)) {
    const rawGetFormattedChat = context.getFormattedChat.bind(context);
    context.getFormattedChat = async (...args) => {
      const formatted = await rawGetFormattedChat(...args);
      if (formatted && typeof formatted === 'object') {
        return { ...formatted };
      }
      return formatted;
    };
  }

  return context;
}

/**
 * Run llama.rn completion with clean mutable inputs and fallback to plain chat formatting
 * if a runtime build rejects property additions on Jinja-formatted native bridge maps.
 */
export async function runSafeLlamaCompletion(
  context: Pick<LlamaContext, 'completion'>,
  params: CompletionParams,
): Promise<NativeCompletionResult> {
  const safeParams: CompletionParams = {
    ...params,
    ...(params.messages ? { messages: params.messages.map((m) => ({ ...m })) } : {}),
    ...(Array.isArray(params.stop) ? { stop: [...params.stop] } : {}),
  };

  try {
    return await context.completion(safeParams);
  } catch (error) {
    if (safeParams.jinja !== false && isFrozenMutationError(error)) {
      return await context.completion({ ...safeParams, jinja: false });
    }
    throw error;
  }
}

export async function processBatchWithLocalAi(
  notifications: NotificationInput[],
  accountNames: string[] = [],
  onProgress?: (completed: number, total: number) => void,
): Promise<ParsedTransactionDraft[]> {
  if (notifications.length === 0) return [];

  const model = await getReadyLocalModel();
  if (!model) {
    throw new Error('No Local AI model is downloaded. Download one in AI & Automation settings first.');
  }

  const context = await initSafeLlamaContext({
    model: model.localUri,
    n_ctx: 1536,
    n_threads: 4,
    n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
    use_mmap: true,
  });

  try {
    const rawDrafts: ParsedTransactionDraft[] = [];

    for (let index = 0; index < notifications.length; index += 1) {
      const notification = notifications[index];
      onProgress?.(index, notifications.length);

      await context.clearCache(false).catch(() => undefined);
      const completion = await runSafeLlamaCompletion(context, {
        messages: buildNotificationExtractionMessages(notification, accountNames),
        temperature: 0.1,
        n_predict: 180,
        enable_thinking: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            strict: true,
            schema: NOTIFICATION_TX_SCHEMA,
          },
        },
      });

      const draft = parseLocalModelJson(completion.text, notification, accountNames);
      if (draft) rawDrafts.push(draft);
    }

    onProgress?.(notifications.length, notifications.length);
    return mergeLocalBatchTransactions(rawDrafts);
  } finally {
    await context.release().catch(() => undefined);
  }
}
