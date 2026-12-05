import { getGeminiApiKey, processBatchNotifications } from './gemini';
import { getAiParserMode, getReadyLocalModel, processBatchWithLocalAi } from './localAi';
import { type AiParserMode, type NotificationInput, type ParsedTransactionDraft } from './localAiParser';

export interface ActiveAiParserInfo {
  mode: AiParserMode;
  ready: boolean;
  label: string;
  setupHint: string;
}

export async function getActiveAiParserInfo(): Promise<ActiveAiParserInfo> {
  const mode = await getAiParserMode();
  if (mode === 'local') {
    const model = await getReadyLocalModel();
    return model
      ? {
          mode,
          ready: true,
          label: `Local AI · ${model.name}`,
          setupHint: 'Runs offline on this device.',
        }
      : {
          mode,
          ready: false,
          label: 'Local AI · No model',
          setupHint: 'Download a Local AI model in Automation settings.',
        };
  }

  const key = await getGeminiApiKey();
  return key
    ? {
        mode,
        ready: true,
        label: 'Gemini Cloud',
        setupHint: 'Uses your Gemini API key.',
      }
    : {
        mode,
        ready: false,
        label: 'Gemini · No key',
        setupHint: 'Add a Gemini API key in Automation settings.',
      };
}

export async function processNotificationsWithActiveAi(
  notifications: NotificationInput[],
  accountNames: string[],
  onProgress?: (completed: number, total: number) => void,
): Promise<{ mode: AiParserMode; transactions: ParsedTransactionDraft[] }> {
  const mode = await getAiParserMode();
  if (mode === 'local') {
    const transactions = await processBatchWithLocalAi(notifications, accountNames, onProgress);
    return { mode, transactions };
  }

  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Add a Gemini API key in Automation settings');
  }
  const transactions = (await processBatchNotifications(notifications, apiKey, accountNames)) as ParsedTransactionDraft[];
  return { mode, transactions };
}
