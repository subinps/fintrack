import fs from 'fs';
import path from 'path';

describe('SEC-24 mobile Android share intent MIME & scheme filtering', () => {
  it('restricts shared URIs to content:// scheme, validates image MIME types, and drops unknown binary fallback', () => {
    const pluginSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../plugins/withAndroidShareIntent.js'),
      'utf8',
    );
    expect(pluginSrc).toContain('ALLOWED_IMAGE_MIMES');
    expect(pluginSrc).toContain('"content".equals(uri.scheme, ignoreCase = true)');
    expect(pluginSrc).not.toContain('share-${ts}-${index}-${safeName}');
  });
});
