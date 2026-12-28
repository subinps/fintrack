/**
 * One-way error bus: hooks report failures without importing UI, and the Snackbar provider
 * subscribes so a failed mutation always surfaces with the server's own message.
 */
export type NotifyTone = 'error' | 'info' | 'success';

type Listener = (message: string, tone: NotifyTone) => void;

let listener: Listener | null = null;

export function setNotifyListener(next: Listener | null) {
  listener = next;
}

export function notify(message: string, tone: NotifyTone = 'error') {
  listener?.(message, tone);
}

export function notifyError(message: string) {
  notify(message, 'error');
}

export function notifySuccess(message: string) {
  notify(message, 'success');
}

/** Machine-readable error code from an API failure, when the server/local engine sent one. */
export function errorCode(error: unknown): string | undefined {
  return (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
}

/** Seconds to wait from a 429's Retry-After header (delta-seconds or HTTP-date), when present. */
export function retryAfterSeconds(error: unknown): number | null {
  const headers = (error as { response?: { headers?: Record<string, unknown> } })?.response?.headers;
  if (!headers) return null;
  const raw = headers['retry-after'] ?? headers['Retry-After'];
  if (raw === undefined || raw === null) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const date = Date.parse(String(raw));
  if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return null;
}

/** Pulls the server's `error` field out of an axios failure, with a readable fallback (and raw message in dev). */
export function errorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  const candidate = error as {
    response?: { status?: number; data?: { error?: string; message?: string; code?: string } };
    message?: string;
  };
  // Login lockout: the server answers 429 + Retry-After; tell the user
  // exactly how long to wait instead of a bare "too many attempts".
  if (candidate?.response?.status === 429) {
    const wait = retryAfterSeconds(error);
    if (wait !== null && wait > 0) return `Too many attempts. Try again in ${wait}s.`;
    return candidate.response.data?.error ?? 'Too many attempts. Try again shortly.';
  }
  // Budget-plan optimistic concurrency (H13 evidence): a bare 409 toast left
  // users retrying against a stale version. Name what happened and that the
  // plan has been refreshed (the mutation hooks invalidate on this code).
  if (candidate?.response?.data?.code === 'VERSION_CONFLICT') {
    return 'This plan changed somewhere else, so your edit was not saved. The latest version has been loaded - review it and save again.';
  }
  if (candidate?.response?.status === 402 || candidate?.response?.data?.code === 'SUBSCRIPTION_REQUIRED') {
    return (
      candidate.response.data?.error ??
      'Your 1-month Cloud Mode trial has ended. Your data remains readable and exportable, and Local Mode on your phone is always free.'
    );
  }
  const server = candidate?.response?.data?.error ?? candidate?.response?.data?.message;
  if (server) return server;
  if (typeof __DEV__ !== 'undefined' && __DEV__ && candidate?.message) return candidate.message;
  return candidate?.message || fallback;
}
