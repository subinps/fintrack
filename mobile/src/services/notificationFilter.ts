import * as SecureStore from '../lib/secureStore';

export const NOTIFICATION_KEYWORDS_KEY = 'notification_keywords';
export const KEYWORD_FILTER_ENABLED_KEY = 'notification_keyword_filter_enabled';
export const NOTIFICATION_IGNORED_KEYWORDS_KEY = 'notification_ignored_keywords';

/**
 * Sensitive/security keywords that are ALWAYS ignored before queueing, logging,
 * or sending anything to AI - even if the include-keyword filter is turned off
 * or a message also contains payment words (e.g. a 3DS card OTP for a purchase).
 */
export const DEFAULT_SAFETY_IGNORED_KEYWORDS: readonly string[] = [
  'otp',
  'one-time password',
  'one time password',
  'one-time passcode',
  'one time passcode',
  'passcode',
  'verification code',
  'security code',
  'auth code',
  'authentication code',
  'login code',
  'sign-in code',
  '2fa',
  'two-factor',
  'mfa',
  'totp',
  'mpin',
  'tpin',
  'upi pin',
  'atm pin',
  'card pin',
  'login pin',
  'set pin',
  'pin is',
  'cvv',
  'cvc',
  'secret code',
  'do not share',
  "don't share",
  'never share',
  'password reset',
  'reset password',
];

/**
 * Default editable ignore list for noisy/promotional/reminder alerts.
 * Users can add their own words or remove any of these; safety keywords above
 * remain locked ON.
 */
export const DEFAULT_CUSTOM_IGNORED_KEYWORDS: readonly string[] = [
  'scratch card',
  'pre-approved',
  'cashback offer',
  'reward waiting',
  'spin the wheel',
  'exclusive offer',
  'statement ready',
  'bill due',
  'payment due',
  'minimum due',
  'activate card',
  'kyc',
];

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
  ignoredKeywords: string[];
}

export function normalizeFilterText(value: string): string {
  return value
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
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
  const [rawKeywords, rawEnabled, rawIgnored] = await Promise.all([
    SecureStore.getItemAsync(NOTIFICATION_KEYWORDS_KEY),
    SecureStore.getItemAsync(KEYWORD_FILTER_ENABLED_KEY),
    SecureStore.getItemAsync(NOTIFICATION_IGNORED_KEYWORDS_KEY),
  ]);

  const keywords =
    rawKeywords === null ? [...DEFAULT_NOTIFICATION_KEYWORDS] : parseKeywordList(rawKeywords);

  const keywordFilterEnabled =
    rawEnabled === null ? keywords.length > 0 : rawEnabled !== 'false';

  const ignoredKeywords =
    rawIgnored === null ? [...DEFAULT_CUSTOM_IGNORED_KEYWORDS] : parseKeywordList(rawIgnored);

  return { keywords, keywordFilterEnabled, ignoredKeywords };
}

export async function saveNotificationFilterSettings(settings: {
  keywords: string[];
  keywordFilterEnabled: boolean;
  ignoredKeywords?: string[];
}): Promise<NotificationFilterSettings> {
  const unique = parseKeywordList(settings.keywords.join(','));
  const writes: Array<Promise<unknown>> = [
    SecureStore.setItemAsync(NOTIFICATION_KEYWORDS_KEY, unique.join(', ')),
    SecureStore.setItemAsync(
      KEYWORD_FILTER_ENABLED_KEY,
      settings.keywordFilterEnabled ? 'true' : 'false',
    ),
  ];

  let ignoredUnique: string[];
  if (settings.ignoredKeywords !== undefined) {
    ignoredUnique = parseKeywordList(settings.ignoredKeywords.join(','));
    writes.push(
      SecureStore.setItemAsync(NOTIFICATION_IGNORED_KEYWORDS_KEY, ignoredUnique.join(', ')),
    );
  } else {
    const rawIgnored = await SecureStore.getItemAsync(NOTIFICATION_IGNORED_KEYWORDS_KEY);
    ignoredUnique =
      rawIgnored === null ? [...DEFAULT_CUSTOM_IGNORED_KEYWORDS] : parseKeywordList(rawIgnored);
  }

  await Promise.all(writes);
  return {
    keywords: unique,
    keywordFilterEnabled: settings.keywordFilterEnabled,
    ignoredKeywords: ignoredUnique,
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
  ignoredKeywords?: string[];
}

export interface CaptureCheckResult {
  capture: boolean;
  reason?:
    | 'empty'
    | 'ignored'
    | 'app_not_selected'
    | 'safety_ignored'
    | 'ignored_keyword'
    | 'keyword_mismatch'
    | 'non_transaction';
  matchedKeyword?: string;
  matchedIgnoredKeyword?: string;
}

const COMPLETED_TX_VERB_RE =
  /\b(debited|credited|spent|paid|sent\s+(?:rs\.?|inr|₹)|received\s+(?:rs\.?|inr|₹)|transferred|withdrawn|refunded|refund\s+of|refund\s+(?:rs\.?|inr|₹)|purchase\s+of|charged\s+(?:rs\.?|inr|₹)|payment\s+of\s+(?:rs\.?|inr|₹)|payment\s+successful|tx(?:n)?\s+(?:of|for)\s+(?:rs\.?|inr|₹))\b/i;

const NON_TRANSACTION_PATTERNS: readonly RegExp[] = [
  // OTPs & verification codes
  /\b(otp|one[- ]time password|verification code|security code|do not share)\b/i,
  // Promotions & scratch cards
  /\b(scratch card|scratch cards|reward[s]? (?:unlocked|waiting)|win up to|spin the wheel|cashback offer|offer expires|exclusive offer|pre[- ]?approved)\b/i,
  // Bill due / eStatement reminders (not actual payments)
  /\b(e[- ]?statement|statement (?:is )?(?:ready|generated|available)|bill\b.{0,30}\bdue|due (?:on|in \d+ day|tomorrow|today)|minimum (?:amount )?due|total (?:amount )?due|payment due|reminder)\b/i,
  // Card/UPI setup & activation
  /\b(activate (?:your )?card|card activation|upi handle (?:is )?ready|set (?:your )?upi pin|upi pin|complete (?:your )?kyc|verify your)\b/i,
  // AutoPay / mandate lifecycle updates (not debits)
  /\b(autopay|mandate)\b.{0,40}\b(paused|created|set up|setup|cancelled|canceled|revoked|modified|updated|scheduled|resumed|expired)\b/i,
  // Balance / holdings / portfolio summaries
  /\b(fund(?:s)?\s*(?:&|and)\s*securities\s*balance(?:s)?|available balance is|current balance is|ledger balance|portfolio value|account summary|balance alert)\b/i,
  // Failed / declined transactions
  /\b(payment failed|transaction failed|txn failed|declined|unsuccessful|could not be processed|info received)\b/i,
];

/**
 * Returns true when an alert is clearly a reminder, promo, OTP, setup notice,
 * balance check, mandate lifecycle update, or failed alert rather than an actual
 * completed debit/credit/refund/transfer.
 */
export function isNonTransactionNotification(textRaw: string): boolean {
  const text = normalizeFilterText(textRaw);
  if (!text) return true;
  if (NON_TRANSACTION_PATTERNS.some((re) => re.test(text))) {
    // Allow genuine refund/debit/credit alerts that happen to contain words like "reminder" or "info"
    const hasCompletedDebitOrCredit =
      /\b(debited|credited|spent|withdrawn|refunded|refund\s+(?:rs\.?|inr|₹)|paid\s+(?:rs\.?|inr|₹)|transferred\s+(?:rs\.?|inr|₹))\b/i.test(
        text,
      ) && !/\b(failed|declined|unsuccessful|due\s+(?:on|in)|activate|paused|revoked|cancelled|canceled|e[- ]?statement)\b/i.test(text);
    // Keep "AutoPay created/paused" and "bill due" excluded even if money amount appears
    const isMandateOrDue =
      /\b(e[- ]?statement|bill\b.{0,30}\bdue|due (?:on|in \d+ day)|autopay.{0,30}(?:paused|created|cancelled|revoked)|mandate.{0,30}(?:paused|created|cancelled|revoked)|activate (?:your )?card|scratch card|fund(?:s)?\s*(?:&|and)\s*securities)\b/i.test(
        text,
      );
    if (isMandateOrDue || !hasCompletedDebitOrCredit) {
      return true;
    }
  }
  // Bare "received" with no amount and no completed payment verb is usually non-financial
  if (/\binfo received\b/i.test(text) && !COMPLETED_TX_VERB_RE.test(text)) {
    return true;
  }
  return false;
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches ignore keywords/phrases on alphanumeric word boundaries so short tokens
 * like "otp" or "cvv" catch "OTP: 123456" / "OTP-99" without matching "hotspot".
 */
export function findMatchingIgnoredKeyword(
  haystackRaw: string,
  keywords: readonly string[],
): string | null {
  const haystack = normalizeFilterText(haystackRaw).toLowerCase();
  if (!haystack) return null;
  for (const kw of keywords) {
    const clean = normalizeFilterText(kw).toLowerCase();
    if (!clean) continue;
    const escaped = escapeRegExp(clean).replace(/\s+/g, '\\s+');
    const prefix = /^[a-z0-9]/.test(clean) ? '(?<![a-z0-9])' : '';
    const suffix = /[a-z0-9]$/.test(clean) ? '(?![a-z0-9])' : '';
    const re = new RegExp(`${prefix}${escaped}${suffix}`, 'i');
    if (re.test(haystack)) {
      return clean;
    }
  }
  return null;
}

/**
 * Pure filter rule:
 * 1. Never capture fynd.money's own notifications or explicitly ignored apps.
 * 2. Only selected (whitelisted) apps are ever captured.
 * 3. ALWAYS drop built-in safety keywords (OTP, CVV, PINs, passcodes, 2FA, etc.)
 *    before queuing, logging, or calling AI - never bypassed by include rules.
 * 4. Drop any user-configured ignored keywords before queuing/logging/AI.
 * 5. Drop non-transaction junk (reminders, promos, failed alerts, mandate updates).
 * 6. When include keyword filtering is enabled and keywords are set, at least one must match.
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

  const combinedText = `${title} ${text} ${subText}`;

  const matchedSafety = findMatchingIgnoredKeyword(combinedText, DEFAULT_SAFETY_IGNORED_KEYWORDS);
  if (matchedSafety) {
    return { capture: false, reason: 'safety_ignored', matchedIgnoredKeyword: matchedSafety };
  }

  const customIgnored = input.ignoredKeywords ?? [];
  if (customIgnored.length > 0) {
    const matchedCustom = findMatchingIgnoredKeyword(combinedText, customIgnored);
    if (matchedCustom) {
      return { capture: false, reason: 'ignored_keyword', matchedIgnoredKeyword: matchedCustom };
    }
  }

  if (isNonTransactionNotification(combinedText)) {
    return { capture: false, reason: 'non_transaction' };
  }

  if (input.keywordFilterEnabled && input.keywords.length > 0) {
    const matched = findMatchingKeyword(combinedText, input.keywords);
    if (!matched) {
      return { capture: false, reason: 'keyword_mismatch' };
    }
    return { capture: true, matchedKeyword: matched };
  }

  return { capture: true };
}
