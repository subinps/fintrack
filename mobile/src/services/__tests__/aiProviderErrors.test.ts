import {
  formatProviderError,
  isGenericProviderError,
  isImageUnsupportedError,
} from '../aiProviders';

describe('formatProviderError', () => {
  it('surfaces OpenRouter upstream detail from error.metadata instead of the generic wrapper', () => {
    const body = JSON.stringify({
      error: {
        message: 'Provider returned error',
        code: 502,
        metadata: {
          raw: 'No endpoints found that support image input',
          provider_name: 'SomeProvider',
        },
      },
    });
    const formatted = formatProviderError(502, body);
    expect(formatted).toContain('Provider returned error');
    expect(formatted).toContain('HTTP 502');
    expect(formatted).toContain('SomeProvider');
    expect(formatted).toContain('No endpoints found that support image input');
    // The surfaced detail must be visible to the fallback classifiers.
    expect(isImageUnsupportedError(formatted)).toBe(true);
    expect(isGenericProviderError(formatted)).toBe(true);
  });

  it('keeps plain error messages with the HTTP status appended', () => {
    const body = JSON.stringify({ error: { message: 'Invalid API key' } });
    expect(formatProviderError(401, body)).toBe('Invalid API key (HTTP 401)');
  });

  it('handles string errors and empty bodies', () => {
    expect(formatProviderError(400, JSON.stringify({ error: 'bad request' }))).toBe('bad request');
    expect(formatProviderError(503, '')).toBe('HTTP 503');
  });

  it('falls back to a bounded plain-text excerpt', () => {
    const formatted = formatProviderError(500, 'x'.repeat(500));
    expect(formatted).toHaveLength(240);
  });
});

describe('isGenericProviderError', () => {
  it('matches generic upstream failures that another endpoint may serve', () => {
    expect(isGenericProviderError('Provider returned error (HTTP 502)')).toBe(true);
    expect(isGenericProviderError('No endpoints found for this model')).toBe(true);
    expect(isGenericProviderError('Rate limit exceeded')).toBe(true);
    expect(isGenericProviderError('HTTP 503')).toBe(true);
  });

  it('does not match permanent request errors', () => {
    expect(isGenericProviderError('Invalid API key (HTTP 401)')).toBe(false);
    expect(isGenericProviderError('Model does not support image input')).toBe(false);
  });
});
