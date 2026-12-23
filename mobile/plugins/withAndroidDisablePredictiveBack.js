const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * React Native 0.76 / Expo SDK 52 rely on the legacy onBackPressed dispatch path
 * for BackHandler and React Navigation. On Android 16 (API 36), predictive back
 * (`enableOnBackInvokedCallback="true"`) is enabled by default and bypasses
 * React Navigation, closing the entire app on system back gestures.
 *
 * Explicitly setting `android:enableOnBackInvokedCallback="false"` on
 * `<application>` restores proper screen/tab/sheet back navigation until the
 * app upgrades to React Native 0.81+.
 */
const withAndroidDisablePredictiveBack = (config) => {
  return withAndroidManifest(config, async (config) => {
    const manifestRoot = config.modResults.manifest;
    if (!manifestRoot) return config;

    if (!manifestRoot.$['xmlns:tools']) {
      manifestRoot.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const mainApplication = manifestRoot.application?.[0];
    if (!mainApplication) return config;

    mainApplication.$ = mainApplication.$ || {};
    mainApplication.$['android:enableOnBackInvokedCallback'] = 'false';

    const attr = 'android:enableOnBackInvokedCallback';
    if (mainApplication.$['tools:replace']) {
      const current = mainApplication.$['tools:replace'];
      if (!current.split(',').map((s) => s.trim()).includes(attr)) {
        mainApplication.$['tools:replace'] = `${current},${attr}`;
      }
    } else {
      mainApplication.$['tools:replace'] = attr;
    }

    return config;
  });
};

module.exports = withAndroidDisablePredictiveBack;
