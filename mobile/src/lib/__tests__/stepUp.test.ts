import {
  isStepUpRequiredError,
  stepUpBindingFromError,
  stepUpHeaders,
  type StepUpGrant,
} from '../stepUp';

const stepUpError = {
  response: {
    status: 403,
    data: {
      error: 'Confirm your identity again to continue.',
      code: 'STEP_UP_REQUIRED',
      stepUp: { action: 'mcp.token_create', targetId: '' },
    },
  },
};

describe('isStepUpRequiredError', () => {
  it('matches the server 403 STEP_UP_REQUIRED body', () => {
    expect(isStepUpRequiredError(stepUpError)).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isStepUpRequiredError({ response: { status: 403, data: { code: 'FORBIDDEN' } } })).toBe(false);
    expect(isStepUpRequiredError({ response: { status: 401, data: { code: 'STEP_UP_REQUIRED' } } })).toBe(false);
    expect(isStepUpRequiredError(new Error('network'))).toBe(false);
    expect(isStepUpRequiredError(undefined)).toBe(false);
  });
});

describe('stepUpBindingFromError', () => {
  it('prefers the server binding hint', () => {
    expect(stepUpBindingFromError(stepUpError, { action: 'fallback' })).toEqual({
      action: 'mcp.token_create',
      targetId: '',
    });
  });

  it('keeps the fallback target when the hint omits it', () => {
    const err = { response: { status: 403, data: { code: 'STEP_UP_REQUIRED', stepUp: { action: 'mcp.token_delete' } } } };
    expect(stepUpBindingFromError(err, { action: 'mcp.token_delete', targetId: 'tok_1' })).toEqual({
      action: 'mcp.token_delete',
      targetId: 'tok_1',
    });
  });

  it('falls back when there is no hint', () => {
    expect(stepUpBindingFromError(new Error('x'), { action: 'mcp.token_create' })).toEqual({
      action: 'mcp.token_create',
    });
  });
});

describe('stepUpHeaders', () => {
  it('emits the grant header only when a token is present', () => {
    const grant: StepUpGrant = { token: 'tok', header: 'x-step-up', expiresAt: null };
    expect(stepUpHeaders(grant)).toEqual({ 'x-step-up': 'tok' });
    expect(stepUpHeaders(null)).toEqual({});
    expect(stepUpHeaders(undefined)).toEqual({});
    expect(stepUpHeaders({ token: '', header: 'x-step-up', expiresAt: null })).toEqual({});
  });
});
