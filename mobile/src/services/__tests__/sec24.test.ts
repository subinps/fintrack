// eslint-disable-next-line @typescript-eslint/no-require-imports
const shareIntentPlugin = require('../../../plugins/withAndroidShareIntent') as {
  buildShareIntentKotlinSource: (pkg: string) => string;
};

/**
 * SEC-24: the share-intent plugin's security invariants are asserted on the
 * Kotlin it generates (its actual output), not on the plugin's own source
 * text, so refactors of the generator cannot silently weaken them and
 * harmless reformatting cannot fail the test.
 */
describe('SEC-24 mobile Android share intent MIME & scheme filtering', () => {
  const generated = shareIntentPlugin.buildShareIntentKotlinSource('money.fynd.app');

  it('only accepts content:// URIs with an allowlisted image MIME type', () => {
    expect(generated).toContain('ALLOWED_IMAGE_MIMES');
    expect(generated).toContain('ALLOWED_IMAGE_MIMES.contains(resolvedMime)');
    expect(generated).toContain('!"content".equals(uri.scheme, ignoreCase = true)');
  });

  it('drops unknown binaries instead of writing them under a fallback name', () => {
    expect(generated).not.toContain('share-${ts}-${index}-${safeName}');
    expect(generated).not.toContain('ByteArrayOutputStream');
    expect(generated).toContain('copyLimitedToFile');
  });
});
