import { describe, expect, test } from 'vitest';
import { aiSetupNoticeForSend } from '../ai-setup-notice';

describe('aiSetupNoticeForSend', () => {
  test('explains at send time when no provider is connected', () => {
    const notice = aiSetupNoticeForSend(false);
    expect(notice).toContain('No AI provider is connected yet');
    expect(notice).toContain('this message was not sent');
    expect(notice).toContain('AI setup');
    expect(notice).toContain('Your draft is kept');
  });

  test('allows sending when a provider is configured', () => {
    expect(aiSetupNoticeForSend(true)).toBeNull();
  });
});
