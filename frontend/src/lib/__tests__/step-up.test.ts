import { describe, expect, it } from 'vitest';
import { isStepUpRequiredError, stepUpBindingFromError, stepUpHeaders } from '../step-up';

const err = (status: number, data: unknown) => ({ response: { status, data } });

describe('isStepUpRequiredError (M6)', () => {
  it('matches 403 STEP_UP_REQUIRED only', () => {
    expect(isStepUpRequiredError(err(403, { code: 'STEP_UP_REQUIRED' }))).toBe(true);
    expect(isStepUpRequiredError(err(403, { code: 'FORBIDDEN' }))).toBe(false);
    expect(isStepUpRequiredError(err(401, { code: 'STEP_UP_REQUIRED' }))).toBe(false);
    expect(isStepUpRequiredError(new Error('nope'))).toBe(false);
  });
});

describe('stepUpBindingFromError', () => {
  const fallback = { action: 'mcp.token.create' };

  it('prefers the server binding hint', () => {
    expect(stepUpBindingFromError(err(403, { binding: { action: 'mcp.token.update', targetId: 't1' } }), fallback)).toEqual({
      action: 'mcp.token.update',
      targetId: 't1',
    });
    expect(stepUpBindingFromError(err(403, { action: 'mcp.token.delete', targetId: 't2' }), fallback)).toEqual({
      action: 'mcp.token.delete',
      targetId: 't2',
    });
  });

  it('falls back when the server sends no hint', () => {
    expect(stepUpBindingFromError(err(403, { code: 'STEP_UP_REQUIRED' }), fallback)).toEqual(fallback);
  });
});

describe('stepUpHeaders', () => {
  it('builds the grant header and tolerates a missing grant', () => {
    expect(stepUpHeaders({ token: 'abc', header: 'X-Step-Up', expiresAt: null })).toEqual({ 'X-Step-Up': 'abc' });
    expect(stepUpHeaders(null)).toEqual({});
    expect(stepUpHeaders({ token: '', header: 'X-Step-Up', expiresAt: null })).toEqual({});
  });
});
