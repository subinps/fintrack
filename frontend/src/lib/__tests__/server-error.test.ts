import { describe, expect, it } from 'vitest';
import { extractServerError, isLargeAmountConfirmation, isOverdraftConfirmation, mapServerErrorToField } from '../server-error';

describe('extractServerError (M52)', () => {
  it('surfaces the server message verbatim', () => {
    const info = extractServerError({ response: { status: 422, data: { error: 'Account 12 is archived' } } });
    expect(info.message).toBe('Account 12 is archived');
    expect(info.status).toBe(422);
    expect(mapServerErrorToField(info)).toBe('accounts');
  });

  it('reads confirmation codes and amounts (H1/P2-6)', () => {
    const large = extractServerError({
      response: { status: 409, data: { error: 'Confirm large amount', code: 'LARGE_AMOUNT_CONFIRMATION_REQUIRED', amountPaise: '100000100' } },
    });
    expect(isLargeAmountConfirmation(large)).toBe(true);
    expect(large.amountPaise).toBe('100000100');
    const overdraft = extractServerError({ response: { status: 409, data: { code: 'INSUFFICIENT_FUNDS', error: 'Wallet would go negative' } } });
    expect(isOverdraftConfirmation(overdraft)).toBe(true);
    expect(mapServerErrorToField(overdraft)).toBe('amount');
  });

  it('turns generic session 401s into a sign-in-again message (M1/M2)', () => {
    const expired = 'Your session expired. Please sign in again.';
    expect(extractServerError({ response: { status: 401, data: { error: 'Invalid token' } } }, 'Could not create the plan').message).toBe(expired);
    expect(extractServerError({ response: { status: 401, data: { error: 'Access denied. No token provided.' } } }).message).toBe(expired);
    expect(extractServerError({ response: { status: 401, data: {} }, message: 'Request failed with status code 401' }).message).toBe(expired);
    expect(extractServerError({ response: { status: 401 } }, 'Could not create the plan').message).toBe(expired);
    // Specific 401 messages pass through unchanged.
    expect(extractServerError({ response: { status: 401, data: { error: 'Invalid email or password' } } }).message).toBe('Invalid email or password');
    expect(extractServerError({ response: { status: 401, data: { error: 'Google sign-in token expired. Please try again.' } } }).message).toBe('Google sign-in token expired. Please try again.');
    // A generic-looking message on a non-401 status is left alone.
    expect(extractServerError({ response: { status: 422, data: { error: 'Invalid token' } } }).message).toBe('Invalid token');
  });

  it('falls back cleanly and maps fields', () => {
    expect(extractServerError(new Error('boom')).message).toBe('boom');
    expect(extractServerError(null, 'fallback').message).toBe('fallback');
    expect(mapServerErrorToField(extractServerError({ response: { data: { error: 'Splits are not balanced' } } }))).toBe('splits');
    expect(mapServerErrorToField(extractServerError({ response: { data: { error: 'Invalid date' } } }))).toBe('date');
  });
});
