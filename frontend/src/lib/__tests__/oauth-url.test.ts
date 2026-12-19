import { describe, expect, it } from 'vitest';
import { isAllowedOAuthRedirect, secureMcpEndpoint } from '../oauth-url';

describe('isAllowedOAuthRedirect (L29)', () => {
  it('accepts an https Google OAuth URL', () => {
    expect(
      isAllowedOAuthRedirect('https://accounts.google.com/o/oauth2/v2/auth?client_id=x', ['accounts.google.com']),
    ).toBe(true);
  });

  it('rejects http, lookalike hosts and garbage', () => {
    expect(isAllowedOAuthRedirect('http://accounts.google.com/auth', ['accounts.google.com'])).toBe(false);
    expect(isAllowedOAuthRedirect('https://accounts.google.com.evil.example/auth', ['accounts.google.com'])).toBe(false);
    expect(isAllowedOAuthRedirect('https://evil.example/auth', ['accounts.google.com'])).toBe(false);
    expect(isAllowedOAuthRedirect('not a url', ['accounts.google.com'])).toBe(false);
    expect(isAllowedOAuthRedirect('', ['accounts.google.com'])).toBe(false);
    expect(isAllowedOAuthRedirect(null, ['accounts.google.com'])).toBe(false);
  });
});

describe('secureMcpEndpoint (P2-8)', () => {
  it('forces https on the production host', () => {
    expect(secureMcpEndpoint('http://fynd.money/mcp', 'https://fynd.money')).toBe('https://fynd.money/mcp');
    expect(secureMcpEndpoint(undefined, 'http://fynd.money')).toBe('https://fynd.money/mcp');
  });

  it('keeps http for local development', () => {
    expect(secureMcpEndpoint('http://localhost:5173/mcp', 'http://localhost:5173')).toBe('http://localhost:5173/mcp');
  });

  it('falls back to /mcp on the origin for unusable server values', () => {
    expect(secureMcpEndpoint('http://[invalid', 'https://fynd.money')).toBe('https://fynd.money/mcp');
  });
});
