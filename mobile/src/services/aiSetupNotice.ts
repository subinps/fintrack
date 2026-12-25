/**
 * Send-time guard for AI chat with no provider connected.
 * Returns the explanation to show inline, or null when sending may proceed.
 * A null or undefined ready flag means the engine state is still loading,
 * so sending is not blocked on a guess.
 */
export function aiSetupNoticeForSend(ready: boolean | null | undefined): string | null {
  if (ready !== false) return null;
  return (
    'No AI provider is connected yet, so this message was not sent. ' +
    'Connect an API key, or a local model URL, in AI setup, then send it again. ' +
    'Your draft is kept below.'
  );
}
