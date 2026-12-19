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

  it('falls back cleanly and maps fields', () => {
    expect(extractServerError(new Error('boom')).message).toBe('boom');
    expect(extractServerError(null, 'fallback').message).toBe('fallback');
    expect(mapServerErrorToField(extractServerError({ response: { data: { error: 'Splits are not balanced' } } }))).toBe('splits');
    expect(mapServerErrorToField(extractServerError({ response: { data: { error: 'Invalid date' } } }))).toBe('date');
  });
});
