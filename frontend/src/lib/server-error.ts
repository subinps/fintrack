/** Extracts a human message + machine code from an API error. */

export interface ServerErrorInfo {
  message: string;
  code: string | null;
  status: number | null;
  field: string | null;
  amountPaise: string | null;
}

type ErrorShape = {
  response?: {
    status?: number;
    data?: {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      errorCode?: unknown;
      field?: unknown;
      amountPaise?: unknown;
      amount?: unknown;
      details?: { field?: unknown; amountPaise?: unknown } | unknown;
    };
  };
  message?: unknown;
};

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

// Generic 401 bodies from the auth middleware and refresh route. These mean
// the session is gone, so say that plainly instead of showing "Invalid
// token" in a toast. Specific 401 messages (wrong password, Google token
// problems) are not in this set and pass through unchanged.
const GENERIC_SESSION_401_MESSAGES = new Set([
  'access denied. no token provided.',
  'invalid token',
  'invalid token type',
  'invalid or expired refresh token',
  'session expired or revoked',
  'session revoked. please sign in again.',
  'unauthorized',
  'request failed with status code 401',
]);

export function extractServerError(error: unknown, fallback = 'Something went wrong.'): ServerErrorInfo {
  const shape = (error ?? {}) as ErrorShape;
  const data = shape.response?.data ?? {};
  const details = (data.details ?? {}) as { field?: unknown; amountPaise?: unknown };
  const status = typeof shape.response?.status === 'number' ? shape.response.status : null;
  const rawMessage =
    asString(data.error) ?? asString(data.message) ?? asString(shape.message) ?? fallback;
  const code = asString(data.code) ?? asString(data.errorCode);
  const message =
    status === 402 || code === 'SUBSCRIPTION_REQUIRED'
      ? asString(data.error) ??
        'Your 1-month Cloud Mode trial has ended. Subscribe in Settings -> Account for ₹89/month to continue syncing, or export your data anytime.'
      : status === 401 && (rawMessage === fallback || GENERIC_SESSION_401_MESSAGES.has(rawMessage.toLowerCase()))
        ? 'Your session expired. Please sign in again.'
        : rawMessage;
  return {
    message: message === 'Network Error' ? 'Could not reach the server. Check your connection and try again.' : message,
    code,
    status,
    field: asString(data.field) ?? asString(details.field),
    amountPaise: asString(data.amountPaise) ?? asString(details.amountPaise) ?? asString(data.amount),
  };
}

export const isLargeAmountConfirmation = (info: ServerErrorInfo): boolean =>
  info.code === 'LARGE_AMOUNT_CONFIRMATION_REQUIRED';

export const isOverdraftConfirmation = (info: ServerErrorInfo): boolean =>
  info.code === 'OVERDRAFT_CONFIRMATION_REQUIRED' ||
  info.code === 'INSUFFICIENT_FUNDS' ||
  info.code === 'OVERDRAFT_WARNING';

export type TxField = 'amount' | 'accounts' | 'date' | 'description' | 'splits';

/** Maps a server error onto the dialog field it belongs to. */
export function mapServerErrorToField(info: ServerErrorInfo): TxField | null {
  const haystack = `${info.field ?? ''} ${info.code ?? ''} ${info.message}`.toLowerCase();
  if (/account|archived|deleted/.test(haystack)) return 'accounts';
  if (/date/.test(haystack)) return 'date';
  if (/description|note/.test(haystack)) return 'description';
  if (/split|balanced|posting|debit|credit/.test(haystack)) return 'splits';
  if (/amount|paise|large|overdraft|funds|balance/.test(haystack)) return 'amount';
  return null;
}
