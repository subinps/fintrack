import {
  getActiveAiConfig,
  getCloudProviderPreset,
  type AiEngineId,
} from './aiProviders';
import { processBatchNotifications } from './gemini';
import { getReadyLocalModel, processBatchWithLocalAi } from './localAi';
import { type NotificationInput, type ParsedTransactionDraft } from './localAiParser';

export interface ActiveAiParserInfo {
  mode: AiEngineId;
  ready: boolean;
  label: string;
  setupHint: string;
}

export async function getActiveAiParserInfo(): Promise<ActiveAiParserInfo> {
  const config = await getActiveAiConfig();
  if (config.provider === 'local') {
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
          setupHint: 'Download a Local AI model in Automation settings.',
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
        setupHint: `Configure ${preset.label} in AI & Automation settings.`,
      };
}

export async function processNotificationsWithActiveAi(
  notifications: NotificationInput[],
  accountNames: string[],
  onProgress?: (completed: number, total: number) => void,
): Promise<{ mode: AiEngineId; transactions: ParsedTransactionDraft[] }> {
  const config = await getActiveAiConfig();
  if (config.provider === 'local') {
    const transactions = await processBatchWithLocalAi(notifications, accountNames, onProgress);
    return { mode: 'local', transactions };
  }

  const preset = getCloudProviderPreset(config.provider);
  if (preset.requiresApiKey && !config.apiKey) {
    throw new Error(`Add your ${preset.label} API key in Automation settings`);
  }
  const transactions = (await processBatchNotifications(notifications, config.apiKey, accountNames, {
    provider: config.provider,
    model: config.model,
    baseUrl: config.baseUrl,
  })) as ParsedTransactionDraft[];
  return { mode: config.provider, transactions };
}
