const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * SEC-21: Strip the Expo dev-client fallback URL scheme (`exp+<slug>`) from the
 * generated AndroidManifest on non-development builds so release APKs only
 * accept the verified custom scheme `fyndmoney`.
 */
module.exports = function withAndroidSchemeHardening(config) {
  return withAndroidManifest(config, (cfg) => {
    const profile = String(process.env.EAS_BUILD_PROFILE || '').toLowerCase();
    const keepDevScheme =
      profile === 'development' || process.env.ALLOW_EXPO_DEV_SCHEME === 'true';
    if (keepDevScheme) {
      return cfg;
    }

    const slug = typeof config.slug === 'string' && config.slug.trim() ? config.slug.trim() : 'fynd-money';
    const devScheme = `exp+${slug}`;
    const application = cfg.modResults?.manifest?.application?.[0];
    const activities = Array.isArray(application?.activity) ? application.activity : [];

    for (const activity of activities) {
      if (!Array.isArray(activity['intent-filter'])) continue;
      for (const filter of activity['intent-filter']) {
        if (!Array.isArray(filter.data)) continue;
        filter.data = filter.data.filter((entry) => {
          const scheme = entry?.$?.['android:scheme'];
          return scheme !== devScheme && scheme !== 'exp+fynd-money';
        });
      }
    }

    return cfg;
  });
};
