import * as SecureStore from '../lib/secureStore';

export const NOTIFICATION_KEYWORDS_KEY = 'notification_keywords';
export const KEYWORD_FILTER_ENABLED_KEY = 'notification_keyword_filter_enabled';

export const DEFAULT_NOTIFICATION_KEYWORDS: readonly string[] = [
  'spent',
  'debited',
  'credited',
  'bank',
  'acct',
  'txn',
  'payment',
  'sent',
  'received',
  'purchase',
  'paid',
  'upi',
];

export interface NotificationFilterSettings {
  keywords: string[];
  keywordFilterEnabled: boolean;
}

export function parseKeywordList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const clean = part.trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export async function loadNotificationFilterSettings(): Promise<NotificationFilterSettings> {
  const [rawKeywords, rawEnabled] = await Promise.all([
    SecureStore.getItemAsync(NOTIFICATION_KEYWORDS_KEY),
    SecureStore.getItemAsync(KEYWORD_FILTER_ENABLED_KEY),
  ]);

  const keywords =
    rawKeywords === null ? [...DEFAULT_NOTIFICATION_KEYWORDS] : parseKeywordList(rawKeywords);

  const keywordFilterEnabled =
    rawEnabled === null ? keywords.length > 0 : rawEnabled !== 'false';

  return { keywords, keywordFilterEnabled };
}

export async function saveNotificationFilterSettings(
  settings: NotificationFilterSettings,
): Promise<NotificationFilterSettings> {
  const unique = parseKeywordList(settings.keywords.join(','));
  await Promise.all([
    SecureStore.setItemAsync(NOTIFICATION_KEYWORDS_KEY, unique.join(', ')),
    SecureStore.setItemAsync(
      KEYWORD_FILTER_ENABLED_KEY,
      settings.keywordFilterEnabled ? 'true' : 'false',
    ),
  ]);
  return {
    keywords: unique,
    keywordFilterEnabled: settings.keywordFilterEnabled,
  };
}

export interface CaptureCheckInput {
  packageName: string;
  title?: string;
  text?: string;
  subText?: string;
  whitelistedPackages: string[];
  ignoredPackages?: string[];
  keywords: string[];
  keywordFilterEnabled: boolean;
}

export interface CaptureCheckResult {
  capture: boolean;
  reason?: 'empty' | 'ignored' | 'app_not_selected' | 'keyword_mismatch';
}

/**
 * Pure filter rule:
 * 1. Only selected (whitelisted) apps are ever captured.
 * 2. When keyword filtering is enabled and keywords are set, at least one keyword must match.
 */
export function shouldCaptureNotification(input: CaptureCheckInput): CaptureCheckResult {
  const title = (input.title ?? '').trim();
  const text = (input.text ?? '').trim();
  const subText = (input.subText ?? '').trim();
  if (!title && !text) {
    return { capture: false, reason: 'empty' };
  }

  const pkg = input.packageName.trim();
  if (!pkg || (input.ignoredPackages ?? []).includes(pkg)) {
    return { capture: false, reason: 'ignored' };
  }

  if (!input.whitelistedPackages.includes(pkg)) {
    return { capture: false, reason: 'app_not_selected' };
  }

  if (input.keywordFilterEnabled && input.keywords.length > 0) {
    const haystack = `${title} ${text} ${subText}`.toLowerCase();
    const matched = input.keywords.some((kw) => {
      const clean = kw.trim().toLowerCase();
      return clean.length > 0 && haystack.includes(clean);
    });
    if (!matched) {
      return { capture: false, reason: 'keyword_mismatch' };
    }
  }

  return { capture: true };
}
