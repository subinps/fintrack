import fs from 'fs';
import path from 'path';

/**
 * SEC-22 asserts on build artifacts (Dockerfile, app.json, config plugins)
 * whose "behaviour" only exists at image/APK build time — there is no
 * runtime to exercise from jest. The assertions therefore read the artifact
 * inputs directly (parsed JSON where the format allows, targeted matches
 * for the Dockerfile and plugin templates). They are kept as build-contract
 * tests; the runtime security behaviour they protect is covered elsewhere
 * (e.g. SEC-24 asserts on generated Kotlin).
 */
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
    expect(proguardPluginSrc).toContain('com.lesimoes.androidnotificationlistener.**');
    expect(proguardPluginSrc).toContain('AppWidgetProvider');
    expect(proguardPluginSrc).toContain('ReactContextBaseJavaModule');
    expect(proguardPluginSrc).toContain('net.sqlcipher.**');
    expect(proguardPluginSrc).toContain('money.fynd.app.Fynd**');
  });

  it('keeps opt-in NotificationListener + package listing while blocking READ_PHONE_STATE/FOREGROUND_SERVICE and supporting PLAY_STORE_SAFE', () => {
    const pkgJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8'),
    );
    expect(pkgJson.dependencies['react-native-installed-application']).toBeDefined();
    expect(pkgJson.dependencies['react-native-notification-listener']).toBeDefined();

    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../app.json'), 'utf8'),
    );
    const blocked: string[] = appJson.expo.android.blockedPermissions;
    expect(blocked).toContain('android.permission.READ_PHONE_STATE');
    expect(blocked).toContain('android.permission.FOREGROUND_SERVICE');
    expect(blocked).toContain('android.permission.SYSTEM_ALERT_WINDOW');

    const installedHookSrc = fs.readFileSync(
      path.resolve(__dirname, '../../hooks/useInstalledApps.ts'),
      'utf8',
    );
    expect(installedHookSrc).toContain('react-native-installed-application');

    const alertAppsSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../app/automation/alert-apps.tsx'),
      'utf8',
    );
    expect(alertAppsSrc).toContain('Agree & Open Settings');
    expect(alertAppsSrc).toContain('Optional notification access');

    const listenerPluginSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../plugins/withAndroidNotificationListener.js'),
      'utf8',
    );
    expect(listenerPluginSrc).toContain('BootUpReceiver');
    expect(listenerPluginSrc).toContain('PLAY_STORE_SAFE');
    expect(listenerPluginSrc).toContain('BIND_NOTIFICATION_LISTENER_SERVICE');
    expect(listenerPluginSrc).toContain("'upi'");
    expect(listenerPluginSrc).toContain("'smsto'");
  });
});
