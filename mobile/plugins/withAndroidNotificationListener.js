const { withAndroidManifest } = require('@expo/config-plugins');

const LISTENER_SERVICE = 'com.lesimoes.androidnotificationlistener.RNAndroidNotificationListener';
const HEADLESS_SERVICE =
  'com.lesimoes.androidnotificationlistener.RNAndroidNotificationListenerHeadlessJsTaskService';
const BOOT_RECEIVER = 'com.lesimoes.androidnotificationlistener.BootUpReceiver';
const BROKEN_DUPLICATE_SERVICE = 'com.reactnativenotificationlistener.NotificationListenerService';

const removeByName = (items, name) =>
  Array.isArray(items) ? items.filter((item) => item?.$?.['android:name'] !== name) : [];

const upsertRemoveMarker = (items, name, extra = {}) => {
  const list = removeByName(items, name);
  list.push({
    $: {
      'android:name': name,
      'tools:node': 'remove',
      ...extra,
    },
  });
  return list;
};

const ensureQueriesIntent = (queries, actionName, scheme) => {
  const list = Array.isArray(queries.intent) ? queries.intent : [];
  const exists = list.some((entry) => {
    const hasAction = entry?.action?.some((a) => a?.$?.['android:name'] === actionName);
    const hasScheme = entry?.data?.some((d) => d?.$?.['android:scheme'] === scheme);
    return hasAction && hasScheme;
  });
  if (!exists) {
    list.push({
      action: [{ $: { 'android:name': actionName } }],
      data: [{ $: { 'android:scheme': scheme } }],
    });
  }
  queries.intent = list;
};

/**
 * Configures optional opt-in Android Notification Capture cleanly:
 * - Removes the legacy duplicate/invalid service name and BootUpReceiver (Android OS
 *   automatically binds enabled NotificationListenerServices without FOREGROUND_SERVICE).
 * - Adds Play-compliant <queries> intents for `upi` and `smsto` so users can list and
 *   select installed UPI/SMS apps on Android 11+ without QUERY_ALL_PACKAGES.
 * - When PLAY_STORE_SAFE=true or DISABLE_NOTIFICATION_LISTENER=true is set, strips all
 *   NotificationListenerService & BIND_NOTIFICATION_LISTENER_SERVICE entries for store builds.
 */
const withAndroidNotificationListener = (config) => {
  return withAndroidManifest(config, async (config) => {
    const manifestRoot = config.modResults.manifest;
    if (!manifestRoot.$['xmlns:tools']) {
      manifestRoot.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    if (!Array.isArray(manifestRoot.queries) || manifestRoot.queries.length === 0) {
      manifestRoot.queries = [{}];
    }
    ensureQueriesIntent(manifestRoot.queries[0], 'android.intent.action.VIEW', 'upi');
    ensureQueriesIntent(manifestRoot.queries[0], 'android.intent.action.SENDTO', 'smsto');

    const mainApplication = manifestRoot.application[0];
    mainApplication.service = removeByName(mainApplication.service, BROKEN_DUPLICATE_SERVICE);
    mainApplication.receiver = upsertRemoveMarker(mainApplication.receiver, BOOT_RECEIVER);

    const stripListener =
      process.env.PLAY_STORE_SAFE === 'true' ||
      process.env.DISABLE_NOTIFICATION_LISTENER === 'true';

    if (stripListener) {
      manifestRoot['uses-permission'] = upsertRemoveMarker(
        manifestRoot['uses-permission'],
        'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
      );
      mainApplication.service = upsertRemoveMarker(mainApplication.service, LISTENER_SERVICE);
      mainApplication.service = upsertRemoveMarker(mainApplication.service, HEADLESS_SERVICE);
    }

    return config;
  });
};

module.exports = withAndroidNotificationListener;
