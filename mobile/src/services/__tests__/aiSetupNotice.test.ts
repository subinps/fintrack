import { aiSetupNoticeForSend } from '../aiSetupNotice';

describe('aiSetupNoticeForSend', () => {
  test('explains at send time when no provider is connected', () => {
    const notice = aiSetupNoticeForSend(false);
    expect(notice).toContain('No AI provider is connected yet');
    expect(notice).toContain('this message was not sent');
    expect(notice).toContain('AI setup');
    expect(notice).toContain('Your draft is kept');
  });

  test('allows sending when a provider is ready', () => {
    expect(aiSetupNoticeForSend(true)).toBeNull();
  });

  test('does not block while engine state is still loading', () => {
    expect(aiSetupNoticeForSend(null)).toBeNull();
    expect(aiSetupNoticeForSend(undefined)).toBeNull();
  });
});
