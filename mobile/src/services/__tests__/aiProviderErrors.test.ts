import {
  MAX_AI_IMAGE_BASE64_BYTES,
  callCloudProviderDirect,
  formatProviderError,
  isGenericProviderError,
  isImageUnsupportedError,
  isUserCancelledError,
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

describe('callCloudProviderDirect transport hardening', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('never passes redirect: "error" to React Native fetch and attaches OpenRouter headers', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'OK' } }] }),
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    const result = await callCloudProviderDirect({
      provider: 'openrouter',
      apiKey: 'sk-or-test',
      model: 'openrouter/free',
      messages: [
        {
          role: 'user',
          content: 'Read receipt',
          images: [{ uri: 'file:///receipt.jpg', mimeType: 'image/jpeg', base64: 'aGVsbG8=' }],
        },
      ],
    });

    expect(result.text).toBe('OK');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(init.redirect).toBeUndefined();
    const headers = init.headers as Record<string, string>;
    expect(headers['HTTP-Referer']).toBe('https://fynd.money');
    expect(headers['X-Title']).toBe('fynd.money');
  });

  it('turns raw TypeError: Network request failed into a clear diagnostic message', async () => {
    const mockFetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    global.fetch = mockFetch as unknown as typeof fetch;

    await expect(
      callCloudProviderDirect({
        provider: 'openrouter',
        apiKey: 'sk-or-test',
        model: 'openrouter/free',
        messages: [
          {
            role: 'user',
            content: 'Read receipt',
            images: [
              {
                uri: 'file:///big.jpg',
                mimeType: 'image/jpeg',
                base64: 'A'.repeat(2_000_000),
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/Network request failed while reaching OpenRouter.*image payload is 1\.9 MB/i);
    // 1 transient retry on the same model, without looping across fallback models
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('turns AbortError into a helpful timeout message instead of raw "Aborted"', async () => {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    const mockFetch = jest.fn().mockRejectedValue(abortErr);
    global.fetch = mockFetch as unknown as typeof fetch;

    await expect(
      callCloudProviderDirect({
        provider: 'gemini',
        apiKey: 'AIza-test',
        model: 'gemini-2.5-flash',
        messages: [
          {
            role: 'user',
            content: 'Read receipt',
            images: [{ uri: 'file:///r.jpg', mimeType: 'image/jpeg', base64: 'aGVsbG8=' }],
          },
        ],
      }),
    ).rejects.toThrow(/timed out after 180s waiting for Gemini/i);
  });

  it('reports user cancellation cleanly when caller AbortSignal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const mockFetch = jest.fn();
    global.fetch = mockFetch as unknown as typeof fetch;

    let caught = '';
    try {
      await callCloudProviderDirect({
        provider: 'openai',
        apiKey: 'sk-test',
        model: 'gpt-4.1-mini',
        messages: [{ role: 'user', content: 'Hi' }],
        signal: controller.signal,
      });
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
    }
    expect(isUserCancelledError(caught)).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects oversized image payloads before calling fetch', async () => {
    const mockFetch = jest.fn();
    global.fetch = mockFetch as unknown as typeof fetch;

    await expect(
      callCloudProviderDirect({
        provider: 'gemini',
        apiKey: 'AIza-test',
        model: 'gemini-2.5-flash',
        messages: [
          {
            role: 'user',
            content: 'Read receipt',
            images: [
              {
                uri: 'file:///huge.png',
                mimeType: 'image/png',
                base64: 'A'.repeat(MAX_AI_IMAGE_BASE64_BYTES + 10),
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/too large/i);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
