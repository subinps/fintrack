import * as SecureStore from '../lib/secureStore';

export const NOTIFICATION_KEYWORDS_KEY = 'notification_keywords';
export const KEYWORD_FILTER_ENABLED_KEY = 'notification_keyword_filter_enabled';

export const DEFAULT_NOTIFICATION_KEYWORDS: readonly string[] = [
  'spent',
  'debited',
  'debit',
  'credited',
  'credit',
  'bank',
  'acct',
  'a/c',
  'txn',
  'payment',
  'sent',
  'received',
  'transferred',
  'withdrawn',
  'purchase',
  'paid',
  'upi',
  'inr',
  'rs.',
  '₹',
  'refund',
  'autopay',
];

const IGNORED_SELF_PACKAGES = new Set(['money.fynd.app', 'com.fintrack.mobile']);

export interface NotificationFilterSettings {
  keywords: string[];
  keywordFilterEnabled: boolean;
}

export function normalizeFilterText(value: string): string {
  return value
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ExtractedNotificationContent {
  packageName: string;
  appName: string;
  title: string;
  text: string;
  subText: string;
}

/**
 * Extracts full human-readable content from an Android notification payload,
 * including `bigText`, `titleBig`, `summaryText`, and `groupedMessages` lines so
 * truncated summary lines never hide transaction amounts or filter keywords.
 */
export function extractNotificationContent(notification: unknown): ExtractedNotificationContent {
  const n = (notification && typeof notification === 'object' ? notification : {}) as Record<string, unknown>;
  const str = (key: string) => (typeof n[key] === 'string' ? normalizeFilterText(String(n[key])) : '');

  const packageName = str('app') || str('packageName') || 'unknown';
  const appName = str('appName') || packageName;

  const titlePrimary = str('title');
  const titleBig = str('titleBig');
  const title =
    titleBig && titleBig.toLowerCase() !== titlePrimary.toLowerCase()
      ? titlePrimary && !titleBig.toLowerCase().includes(titlePrimary.toLowerCase())
        ? `${titlePrimary} · ${titleBig}`
        : titleBig
      : titlePrimary || titleBig;

  const textChunks: string[] = [];
  const seenLower = new Set<string>();
  const pushChunk = (raw: string) => {
    const clean = normalizeFilterText(raw);
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (seenLower.has(lower)) return;
    for (const existing of seenLower) {
      if (existing.includes(lower)) return;
    }
    seenLower.add(lower);
    textChunks.push(clean);
  };

  // Prefer expanded bigText first so truncated `notification.text` summaries don't drop detail.
  pushChunk(str('bigText'));
  pushChunk(str('text'));

  if (Array.isArray(n.groupedMessages)) {
    for (const entry of n.groupedMessages) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const gTitle = typeof item.title === 'string' ? normalizeFilterText(item.title) : '';
      const gText =
        typeof item.text === 'string'
          ? normalizeFilterText(item.text)
          : typeof item.message === 'string'
            ? normalizeFilterText(item.message)
            : '';
      if (!gText && !gTitle) continue;
      const line = gTitle && gText && !gText.toLowerCase().includes(gTitle.toLowerCase())
        ? `${gTitle}: ${gText}`
        : gText || gTitle;
      pushChunk(line);
    }
  }

  const subParts = [str('subText'), str('summaryText'), str('extraInfoText')].filter(Boolean);
  const subText = Array.from(new Set(subParts)).join(' · ');

  return {
    packageName,
    appName,
    title,
    text: textChunks.join('\n'),
    subText,
  };
}

export function parseKeywordList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const clean = normalizeFilterText(part).toLowerCase();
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
  matchedKeyword?: string;
}

export function findMatchingKeyword(
  haystackRaw: string,
  keywords: string[],
): string | null {
  const haystack = normalizeFilterText(haystackRaw).toLowerCase();
  if (!haystack) return null;
  for (const kw of keywords) {
    const clean = normalizeFilterText(kw).toLowerCase();
    if (clean.length > 0 && haystack.includes(clean)) {
      return clean;
    }
  }
  return null;
}

/**
 * Pure filter rule:
 * 1. Never capture fynd.money's own notifications or explicitly ignored apps.
 * 2. Only selected (whitelisted) apps are ever captured.
 * 3. When keyword filtering is enabled and keywords are set, at least one keyword must match.
 */
export function shouldCaptureNotification(input: CaptureCheckInput): CaptureCheckResult {
  const title = normalizeFilterText(input.title ?? '');
  const text = normalizeFilterText(input.text ?? '');
  const subText = normalizeFilterText(input.subText ?? '');
  if (!title && !text) {
    return { capture: false, reason: 'empty' };
  }

  const pkg = input.packageName.trim();
  const normalizedPkg = pkg.toLowerCase();
  if (!pkg || IGNORED_SELF_PACKAGES.has(normalizedPkg)) {
    return { capture: false, reason: 'ignored' };
  }
  if ((input.ignoredPackages ?? []).some((p) => p.trim().toLowerCase() === normalizedPkg)) {
    return { capture: false, reason: 'ignored' };
  }

  if (!input.whitelistedPackages.some((p) => p.trim().toLowerCase() === normalizedPkg)) {
    return { capture: false, reason: 'app_not_selected' };
  }

  if (input.keywordFilterEnabled && input.keywords.length > 0) {
    const matched = findMatchingKeyword(`${title} ${text} ${subText}`, input.keywords);
    if (!matched) {
      return { capture: false, reason: 'keyword_mismatch' };
    }
    return { capture: true, matchedKeyword: matched };
  }

  return { capture: true };
}
