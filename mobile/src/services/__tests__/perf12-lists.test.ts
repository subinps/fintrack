import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { stripPriorTurnImages } from '../aiAgent';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const shareIntentPlugin = require('../../../plugins/withAndroidShareIntent') as {
  buildShareIntentKotlinSource: (pkg: string) => string;
};

const MOBILE_ROOT = join(__dirname, '..', '..', '..');

describe('PERF-12 mobile virtualization, chat image stripping, and streaming share intent', () => {
  it('strips base64 images from prior chat turns while preserving the latest user image', () => {
    const fakeBase64 = 'A'.repeat(200_000);
    const history = [
      {
        role: 'user' as const,
        content: 'Scan this receipt',
        images: [{ uri: 'file:///receipt1.jpg', mimeType: 'image/jpeg', base64: fakeBase64 }],
      },
      { role: 'assistant' as const, content: 'Which bank account paid?' },
      { role: 'user' as const, content: 'Paid via HDFC Savings' },
    ];

    const beforeBytes = JSON.stringify(history).length;
    const stripped = stripPriorTurnImages(history);
    const afterBytes = JSON.stringify(stripped).length;

    console.info(`PERF-12 follow-up payload: ${beforeBytes} bytes -> ${afterBytes} bytes`);

    expect(afterBytes).toBeLessThan(1000);
    expect(stripped[0].images).toBeUndefined();
    expect(stripped[0].content).toContain('omitted from follow-up');

    // When the latest user turn itself carries an image, keep it intact.
    const activeTurn = stripPriorTurnImages([
      ...history.slice(0, 2),
      {
        role: 'user' as const,
        content: 'Here is the updated bill',
        images: [{ uri: 'file:///receipt2.jpg', mimeType: 'image/jpeg', base64: 'NEWIMG' }],
      },
    ]);
    expect(activeTurn[0].images).toBeUndefined();
    expect(activeTurn[2].images).toEqual([{ uri: 'file:///receipt2.jpg', mimeType: 'image/jpeg', base64: 'NEWIMG' }]);
  });

  // The FlatList assertions below are render-structure checks: mounting the
  // full chat/alert-apps screens needs the navigation + native-module
  // harness, and virtualization is a property of the rendered tree shape,
  // so they read the screen sources. The share-intent half asserts on the
  // plugin's generated Kotlin (its output), like SEC-24. The image-stripping
  // test above is fully behavioural.
  it('uses virtualized FlatList in chat & alert-apps and streaming file decoding in share intent', () => {
    const aiChatSrc = readFileSync(join(MOBILE_ROOT, 'app', 'ai-agent.tsx'), 'utf8');
    const alertAppsSrc = readFileSync(join(MOBILE_ROOT, 'app', 'automation', 'alert-apps.tsx'), 'utf8');
    const pluginSrc = readFileSync(join(MOBILE_ROOT, 'plugins', 'withAndroidShareIntent.js'), 'utf8');
    const generatedKtSrc = shareIntentPlugin.buildShareIntentKotlinSource('money.fynd.app');
    const ktPath = join(
      MOBILE_ROOT,
      'android',
      'app',
      'src',
      'main',
      'java',
      'money',
      'fynd',
      'app',
      'FyndShareIntentPackage.kt',
    );
    const sourcesToCheck = [generatedKtSrc, pluginSrc];
    if (existsSync(ktPath)) {
      sourcesToCheck.push(readFileSync(ktPath, 'utf8'));
    }

    expect(aiChatSrc).toContain('<FlatList');
    expect(aiChatSrc).toContain('windowSize={7}');
    expect(alertAppsSrc).toContain('<FlatList');
    expect(alertAppsSrc).toContain('scroll={false}');

    for (const src of sourcesToCheck) {
      expect(src).toContain('copyLimitedToFile');
      expect(src).toContain('tryResizeFileToJpeg');
      expect(src).toContain('BitmapFactory.decodeFile(');
      expect(src).not.toContain('ByteArrayOutputStream');
      // Security invariants from SEC-24 remain enforced
      expect(src).toContain('!"content".equals(uri.scheme, ignoreCase = true)');
      expect(src).toContain('ALLOWED_IMAGE_MIMES.contains(resolvedMime)');
    }
  });
});
