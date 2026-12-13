import { compileSafeRegex, testSafeRegex } from '../safeRegex';
import { createAccount } from '../../services/local/ledger';
import { createImportRule } from '../../services/local/imports';
import { useTestBackend } from '../../services/local/store';

describe('safeRegex & local import rules (SEC-14)', () => {
  it('blocks ReDoS patterns in safeRegex and createImportRule', async () => {
    expect(compileSafeRegex('^(a+)+$').ok).toBe(false);
    expect(compileSafeRegex('(a|a)+').ok).toBe(false);
    expect(testSafeRegex('^(a+)+$', `${'a'.repeat(28)}!`)).toBe(false);

    useTestBackend();
    const acc = await createAccount({ name: 'Food', type: 'EXPENSE' });

    await expect(
      createImportRule({
        name: 'Evil',
        matchType: 'REGEX',
        pattern: '^(a+)+$',
        accountId: acc.id,
      }),
    ).rejects.toThrow(/nested quantifiers|ReDoS/i);

    const created = await createImportRule({
      name: 'Coffee',
      matchType: 'REGEX',
      pattern: 'STARBUCKS|BLUE\\s+TOKAI',
      accountId: acc.id,
    });
    expect(created.pattern).toBe('STARBUCKS|BLUE\\s+TOKAI');
  });
});
