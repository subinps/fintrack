const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const KEEP_RULES = [
  '# fynd.money native bridge, manifest component & SQLCipher R8 keep rules',
  '-keep class money.fynd.app.Fynd** { *; }',
  '-keep class money.fynd.app.TouchHaptics** { *; }',
  '-keep class com.lesimoes.androidnotificationlistener.** { *; }',
  '-keep class * extends android.service.notification.NotificationListenerService { *; }',
  '-keep class * extends android.appwidget.AppWidgetProvider { *; }',
  '-keep class * extends com.facebook.react.bridge.ReactContextBaseJavaModule { *; }',
  '-keep class * implements com.facebook.react.ReactPackage { *; }',
  '-keep class expo.modules.** { *; }',
  '-keepclassmembers class * { @expo.modules.kotlin.modules.ModuleDefinition* <methods>; }',
  '-keep class net.sqlcipher.** { *; }',
  '-keep class io.requery.android.database.** { *; }',
];

/**
 * Ensures R8 keeps reflection-instantiated React Native / Expo modules, Android
 * manifest services/widgets, NotificationListenerService, and SQLCipher bindings.
 */
module.exports = function withAndroidProguardRules(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      const current = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
      const linesToAdd = KEEP_RULES.filter((rule) => !current.includes(rule));
      if (linesToAdd.length > 0) {
        const prefix = current === '' || current.endsWith('\n') ? '' : '\n';
        fs.mkdirSync(path.dirname(proguardPath), { recursive: true });
        fs.writeFileSync(proguardPath, `${current}${prefix}\n${linesToAdd.join('\n')}\n`, 'utf8');
      }
      return modConfig;
    },
  ]);
};
