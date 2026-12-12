export type AiParserMode = 'gemini' | 'local';

export interface LocalModelSpec {
  id: string;
  name: string;
  sizeBytes: number;
  filename: string;
  url: string;
  recommended?: boolean;
  summary: string;
}

export interface NotificationInput {
  id: string;
  title?: string;
  text: string;
  timestamp: string;
  appName?: string;
}

export interface ParsedTransactionDraft {
  notificationIds: string[];
  date: string;
  description: string;
  amount: number;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  sourceAccount: string | null;
  destinationAccount: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export const LOCAL_MODEL_CATALOG: LocalModelSpec[] = [
  {
    id: 'smollm2-360m',
    name: 'SmolLM2 360M (Lite)',
    sizeBytes: 270_590_560,
    filename: 'SmolLM2-360M-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/SmolLM2-360M-Instruct-GGUF/resolve/main/SmolLM2-360M-Instruct-Q4_K_M.gguf',
    summary: 'Smallest download (~258 MB) for 3–4 GB RAM devices.',
  },
  {
    id: 'qwen2.5-0.5b',
    name: 'Qwen 2.5 0.5B',
    sizeBytes: 491_400_032,
    filename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    recommended: true,
    summary: 'Recommended (~469 MB). Reliable amount and bank extraction.',
  },
  {
    id: 'qwen2.5-1.5b',
    name: 'Qwen 2.5 1.5B (Pro)',
    sizeBytes: 1_117_320_736,
    filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    summary: 'Strong accuracy (~1.04 GB) for extraction & local AI chat; needs 6+ GB RAM.',
  },
  {
    id: 'qwen2.5-3b',
    name: 'Qwen 2.5 3B (Agent)',
    sizeBytes: 1_929_900_000,
    filename: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    summary: 'Best for multi-step local AI agent tool calling (~1.80 GB); needs 8+ GB RAM.',
  },
];

export const DEFAULT_LOCAL_MODEL_ID = 'qwen2.5-0.5b';

export const NOTIFICATION_TX_SCHEMA = {
  type: 'object',
  properties: {
    isTransaction: { type: 'boolean' },
    description: { type: 'string' },
    amount: { type: 'number' },
    type: { type: 'string', enum: ['INCOME', 'EXPENSE', 'TRANSFER'] },
    sourceAccount: { type: ['string', 'null'] },
    destinationAccount: { type: ['string', 'null'] },
    confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
  },
  required: [
    'isTransaction',
    'description',
    'amount',
    'type',
    'sourceAccount',
    'destinationAccount',
    'confidence',
  ],
} as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export function buildNotificationExtractionMessages(
  notification: NotificationInput,
  accountNames: string[],
): { role: 'system' | 'user'; content: string }[] {
  const accountsList = accountNames.length > 0 ? accountNames.join(', ') : 'None';
  return [
    {
      role: 'system',
      content:
        'Extract a financial transaction from a single mobile notification as JSON. ' +
        'Set isTransaction=false for OTPs, balance checks, ads, or failed/declined alerts. ' +
        'For EXPENSE (debit/spent/paid), sourceAccount is the paid-from account and destinationAccount is category/merchant or null. ' +
        'For INCOME (credit/received/salary), sourceAccount is the payer/income source or null and destinationAccount is the credited account. ' +
        'Only pick names from Existing Accounts when clearly matched, otherwise use null.',
    },
    {
      role: 'user',
      content: [
        `Existing Accounts: ${accountsList}`,
        `App: ${notification.appName || 'Unknown'}`,
        `Title: ${notification.title || ''}`,
        `Time: ${notification.timestamp}`,
        `Text: "${notification.text}"`,
      ].join('\n'),
    },
  ];
}

function matchExistingAccount(candidate: unknown, accountNames: string[]): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  const exact = accountNames.find((name) => name.toLowerCase() === trimmed.toLowerCase());
  return exact ?? null;
}

export function parseLocalModelJson(
  rawText: string,
  notification: NotificationInput,
  accountNames: string[],
): ParsedTransactionDraft | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (parsed.isTransaction === false) return null;

  const amount = typeof parsed.amount === 'number' ? parsed.amount : Number(parsed.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const rawType = typeof parsed.type === 'string' ? parsed.type.toUpperCase() : 'EXPENSE';
  const type: ParsedTransactionDraft['type'] =
    rawType === 'INCOME' || rawType === 'EXPENSE' || rawType === 'TRANSFER' ? rawType : 'EXPENSE';

  const rawConfidence = typeof parsed.confidence === 'string' ? parsed.confidence.toUpperCase() : 'MEDIUM';
  const confidence: ParsedTransactionDraft['confidence'] =
    rawConfidence === 'HIGH' || rawConfidence === 'MEDIUM' || rawConfidence === 'LOW' ? rawConfidence : 'MEDIUM';

  const description =
    typeof parsed.description === 'string' && parsed.description.trim()
      ? parsed.description.trim().slice(0, 80)
      : notification.title || 'Auto-Draft';

  return {
    notificationIds: [notification.id],
    date: notification.timestamp || new Date().toISOString(),
    description,
    amount: Math.round(amount * 100) / 100,
    type,
    sourceAccount: matchExistingAccount(parsed.sourceAccount, accountNames),
    destinationAccount: matchExistingAccount(parsed.destinationAccount, accountNames),
    confidence,
  };
}

const TRANSFER_WINDOW_MS = 10 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;

/**
 * Small SLMs work best extracting one notification at a time; this deterministic pass restores
 * batch duplicate collapse and debit+credit -> TRANSFER pairing without burning extra model context.
 */
export function mergeLocalBatchTransactions(drafts: ParsedTransactionDraft[]): ParsedTransactionDraft[] {
  const merged: ParsedTransactionDraft[] = [];
  const consumed = new Set<number>();

  for (let i = 0; i < drafts.length; i += 1) {
    if (consumed.has(i)) continue;
    const current = { ...drafts[i], notificationIds: [...drafts[i].notificationIds] };
    const currentTime = Date.parse(current.date) || 0;

    for (let j = i + 1; j < drafts.length; j += 1) {
      if (consumed.has(j)) continue;
      const other = drafts[j];
      if (Math.abs(current.amount - other.amount) > 0.005) continue;
      const diff = Math.abs(currentTime - (Date.parse(other.date) || 0));

      const isOppositeLeg =
        (current.type === 'EXPENSE' && other.type === 'INCOME') ||
        (current.type === 'INCOME' && other.type === 'EXPENSE');

      if (isOppositeLeg && diff <= TRANSFER_WINDOW_MS) {
        const debit = current.type === 'EXPENSE' ? current : other;
        const credit = current.type === 'INCOME' ? current : other;
        if (debit.sourceAccount && credit.destinationAccount && debit.sourceAccount !== credit.destinationAccount) {
          current.type = 'TRANSFER';
          current.sourceAccount = debit.sourceAccount;
          current.destinationAccount = credit.destinationAccount;
          current.notificationIds.push(...other.notificationIds);
          consumed.add(j);
          continue;
        }
      }

      if (current.type === other.type && diff <= DUPLICATE_WINDOW_MS) {
        current.notificationIds.push(...other.notificationIds);
        if (!current.sourceAccount && other.sourceAccount) current.sourceAccount = other.sourceAccount;
        if (!current.destinationAccount && other.destinationAccount) current.destinationAccount = other.destinationAccount;
        consumed.add(j);
      }
    }

    merged.push(current);
  }

  return merged;
}

export const AGENT_STEP_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['tool_call', 'final'] },
    tool: { type: ['string', 'null'] },
    argumentsJson: { type: ['string', 'null'] },
    reply: { type: 'string' },
  },
  required: ['action', 'tool', 'argumentsJson', 'reply'],
} as const;

export interface ParsedLocalAgentStep {
  action: 'tool_call' | 'final';
  tool: string | null;
  arguments: Record<string, unknown>;
  reply: string;
}

export function parseLocalAgentStep(rawText: string): ParsedLocalAgentStep | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first === -1 || last === -1 || last < first) {
    return cleaned ? { action: 'final', tool: null, arguments: {}, reply: cleaned } : null;
  }

  try {
    const parsed = JSON.parse(cleaned.slice(first, last + 1)) as {
      action?: string;
      tool?: unknown;
      argumentsJson?: unknown;
      arguments?: unknown;
      reply?: unknown;
    };
    const action = parsed.action === 'tool_call' && typeof parsed.tool === 'string' && parsed.tool.trim()
      ? 'tool_call'
      : 'final';
    let args: Record<string, unknown> = {};
    if (parsed.arguments && typeof parsed.arguments === 'object' && !Array.isArray(parsed.arguments)) {
      args = parsed.arguments as Record<string, unknown>;
    } else if (typeof parsed.argumentsJson === 'string' && parsed.argumentsJson.trim()) {
      try {
        const argParsed = JSON.parse(parsed.argumentsJson);
        if (argParsed && typeof argParsed === 'object' && !Array.isArray(argParsed)) {
          args = argParsed as Record<string, unknown>;
        }
      } catch {
        args = {};
      }
    }
    return {
      action,
      tool: typeof parsed.tool === 'string' ? parsed.tool.trim() : null,
      arguments: args,
      reply: typeof parsed.reply === 'string' ? parsed.reply : '',
    };
  } catch {
    return cleaned ? { action: 'final', tool: null, arguments: {}, reply: cleaned } : null;
  }
}
