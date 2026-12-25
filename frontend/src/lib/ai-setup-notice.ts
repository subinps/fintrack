/**
 * Send-time guard for AI chat with no provider connected.
 * Returns the explanation to show inline in the chat, or null when
 * sending may proceed.
 */
export function aiSetupNoticeForSend(isConfigured: boolean): string | null {
  if (isConfigured) return null;
  return (
    'No AI provider is connected yet, so this message was not sent. ' +
    'Connect an API key, or a local model URL, in AI setup, then send it again. ' +
    'Your draft is kept below.'
  );
}
