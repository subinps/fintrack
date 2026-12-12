const { withAppBuildGradle } = require('@expo/config-plugins');

const withAndroidRemoveBundleCompression = (config) => {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language === 'groovy') {
      let contents = config.modResults.contents.replace(
        /^\s*enableBundleCompression\s*=\s*.*$/gm,
        "// enableBundleCompression removed by config plugin"
      );
      // RN <= 0.78: keep the JS bundle uncompressed in APK/AAB so Hermes can mmap it on cold start.
      if (contents.includes('androidResources {') && !contents.includes('noCompress += ["bundle"]')) {
        contents = contents.replace(
          'androidResources {',
          'androidResources {\n        noCompress += ["bundle"]',
        );
      }
      config.modResults.contents = contents;
    }
    return config;
  });
};

module.exports = withAndroidRemoveBundleCompression;
