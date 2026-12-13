import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compileSafeRegex, testSafeRegex } from '../src/lib/safe-regex';

describe('safe-regex (SEC-14)', () => {
    it('rejects catastrophic ReDoS patterns in O(pattern) time', () => {
        const evilPatterns = [
            '^(a+)+$',
            '(a*)*',
            '([a-z]+)+',
            '(a|a)+',
            '(?:ab|a)*',
            '((a+)+b)+',
            '.*.*.*.*foo',
            '(?=a+)+a',
            '(a+)\\1+',
            'a{1,500}',
        ];
        for (const pattern of evilPatterns) {
            const started = Date.now();
            const compiled = compileSafeRegex(pattern);
            assert.equal(compiled.ok, false, `Expected pattern "${pattern}" to be rejected`);
            assert.equal(testSafeRegex(pattern, `${'a'.repeat(30)}!`), false);
            assert.ok(Date.now() - started < 50, `Pattern "${pattern}" took too long to reject`);
        }
    });

    it('permits normal import rule patterns', () => {
        const valid = [
            ['HDFC.*UPI', 'HDFC-UPI-SWIGGY', true],
            ['SWIGGY|ZOMATO', 'Paid to Swiggy Instamart', true],
            ['^AMAZON(\\s+PAY)?$', 'AMAZON PAY', true],
            ['[A-Z]{2,4}-\\d{4}', 'INV-2026 receipt', true],
            ['[+]+', '+++', true],
        ] as const;

        for (const [pattern, input, expected] of valid) {
            const compiled = compileSafeRegex(pattern);
            assert.equal(compiled.ok, true, `Expected pattern "${pattern}" to be allowed`);
            assert.equal(testSafeRegex(pattern, input), expected);
        }
    });
});
