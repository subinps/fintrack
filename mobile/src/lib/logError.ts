/**
 * Logs a failure without its request config. An Axios rejection carries
 * `config.headers.Authorization`, and logcat on a debuggable build is readable
 * by anything with adb access, so only the status, route and message go out.
 */
export function logError(scope: string, error: unknown) {
  const err = error as {
    message?: string;
    config?: { method?: string; url?: string };
    response?: { status?: number; data?: { error?: string; message?: string } };
  };
  const parts = [
    err?.response?.status,
    err?.config?.method && err?.config?.url ? `${err.config.method.toUpperCase()} ${err.config.url}` : err?.config?.url,
    err?.response?.data?.error ?? err?.response?.data?.message ?? err?.message,
  ].filter((part) => part !== undefined && part !== null && part !== '');
  console.error(`[${scope}] ${parts.join(' ')}`);
}
