import { errorMessage, retryAfterSeconds } from '../notify';

describe('M3: login lockout messaging', () => {
    it('surfaces the Retry-After wait on a 429', () => {
        const error = {
            response: {
                status: 429,
                data: { error: 'Too many attempts' },
                headers: { 'retry-after': '42' },
            },
        };
        expect(retryAfterSeconds(error)).toBe(42);
        expect(errorMessage(error)).toBe('Too many attempts. Try again in 42s.');
    });

    it('parses an HTTP-date Retry-After', () => {
        const error = {
            response: {
                status: 429,
                data: {},
                headers: { 'retry-after': new Date(Date.now() + 30_000).toUTCString() },
            },
        };
        const wait = retryAfterSeconds(error);
        expect(wait).not.toBeNull();
        expect(wait!).toBeGreaterThan(25);
        expect(wait!).toBeLessThanOrEqual(30);
    });

    it('falls back gracefully without a header', () => {
        const error = { response: { status: 429, data: {}, headers: {} } };
        expect(retryAfterSeconds(error)).toBeNull();
        expect(errorMessage(error)).toBe('Too many attempts. Try again shortly.');
    });

    it('keeps the VERSION_CONFLICT wording ahead of generic handling', () => {
        const error = {
            response: { status: 409, data: { error: 'conflict', code: 'VERSION_CONFLICT' } },
        };
        expect(errorMessage(error)).toMatch(/changed somewhere else/);
    });
});
