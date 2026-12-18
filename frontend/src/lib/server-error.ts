/** Extracts a human message + machine code from an API error (M52). */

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

export function extractServerError(error: unknown, fallback = 'Something went wrong.'): ServerErrorInfo {
  const shape = (error ?? {}) as ErrorShape;
  const data = shape.response?.data ?? {};
  const details = (data.details ?? {}) as { field?: unknown; amountPaise?: unknown };
  const message =
    asString(data.error) ?? asString(data.message) ?? asString(shape.message) ?? fallback;
  return {
    message: message === 'Network Error' ? 'Could not reach the server. Check your connection and try again.' : message,
    code: asString(data.code) ?? asString(data.errorCode),
    status: typeof shape.response?.status === 'number' ? shape.response.status : null,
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

/** Maps a server error onto the dialog field it belongs to (M52). */
export function mapServerErrorToField(info: ServerErrorInfo): TxField | null {
  const haystack = `${info.field ?? ''} ${info.code ?? ''} ${info.message}`.toLowerCase();
  if (/account|archived|deleted/.test(haystack)) return 'accounts';
  if (/date/.test(haystack)) return 'date';
  if (/description|note/.test(haystack)) return 'description';
  if (/split|balanced|posting|debit|credit/.test(haystack)) return 'splits';
  if (/amount|paise|large|overdraft|funds|balance/.test(haystack)) return 'amount';
  return null;
}
