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

/** Pulls the server's `error` field out of an axios failure, with a readable fallback (and raw message in dev). */
export function errorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  const candidate = error as { response?: { data?: { error?: string; message?: string } }; message?: string };
  const server = candidate?.response?.data?.error ?? candidate?.response?.data?.message;
  if (server) return server;
  if (typeof __DEV__ !== 'undefined' && __DEV__ && candidate?.message) return candidate.message;
  return candidate?.message || fallback;
}
