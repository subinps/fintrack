import fs from 'fs';
import path from 'path';

describe('SEC-22 container & Android release build hardening', () => {
  it('runs production Dockerfile as non-root node user with HEALTHCHECK and conditional boot migrations', () => {
    const dockerfilePath = path.resolve(__dirname, '../../../../Dockerfile');
    const dockerfile = fs.readFileSync(dockerfilePath, 'utf8');
    expect(dockerfile).toMatch(/^\s*USER\s+node\s*$/m);
    expect(dockerfile).toMatch(/^\s*HEALTHCHECK\s+/m);
    expect(dockerfile).toMatch(/RUN_MIGRATIONS_ON_BOOT/);
  });

  it('enables R8 Proguard + resource shrinking in expo-build-properties', () => {
    const appJsonPath = path.resolve(__dirname, '../../../app.json');
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const buildPropsEntry = appJson.expo.plugins.find(
      (entry: unknown) => Array.isArray(entry) && entry[0] === 'expo-build-properties',
    );
    expect(buildPropsEntry).toBeDefined();
    expect(buildPropsEntry[1].android.enableProguardInReleaseBuilds).toBe(true);
    expect(buildPropsEntry[1].android.enableShrinkResourcesInReleaseBuilds).toBe(true);
  });

  it('fails closed on release builds when MYAPP_UPLOAD_STORE_FILE is missing (unless explicit debug-release override)', () => {
    const withAndroidSigning = require('../../../plugins/withAndroidSigning');
    expect(withAndroidSigning).toBeInstanceOf(Function);

    const pluginSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../plugins/withAndroidSigning.js'),
      'utf8',
    );
    expect(pluginSrc).not.toContain(
      "project.hasProperty('MYAPP_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
    );
    expect(pluginSrc).toContain('ALLOW_DEBUG_RELEASE_SIGNING');
    expect(pluginSrc).toContain('GradleException');
  });

  it('configures R8 ProGuard keep rules for NotificationListenerService, widgets, native modules, and SQLCipher', () => {
    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../app.json'), 'utf8'),
    );
    expect(appJson.expo.plugins).toContain('./plugins/withAndroidProguardRules');

    const proguardPluginSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../plugins/withAndroidProguardRules.js'),
      'utf8',
    );
    expect(proguardPluginSrc).toContain('NotificationListenerService');
    expect(proguardPluginSrc).toContain('AppWidgetProvider');
    expect(proguardPluginSrc).toContain('ReactContextBaseJavaModule');
    expect(proguardPluginSrc).toContain('net.sqlcipher.**');
    expect(proguardPluginSrc).toContain('money.fynd.app.Fynd**');
  });
});
