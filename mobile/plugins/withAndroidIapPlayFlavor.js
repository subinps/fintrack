const { withAppBuildGradle } = require('@expo/config-plugins');

/**
 * Selects the Google Play flavor for react-native-iap (which ships both
 * `play` and `amazon` product flavors under the `store` dimension).
 */
module.exports = function withAndroidIapPlayFlavor(config) {
    return withAppBuildGradle(config, (config) => {
        if (config.modResults.language !== 'groovy') {
            throw new Error('Cannot configure missingDimensionStrategy because build.gradle is not groovy');
        }
        const contents = config.modResults.contents;
        if (contents.includes("missingDimensionStrategy 'store'") || contents.includes('missingDimensionStrategy "store"')) {
            return config;
        }
        const defaultConfigPattern = /(defaultConfig\s*\{)/;
        if (defaultConfigPattern.test(contents)) {
            config.modResults.contents = contents.replace(
                defaultConfigPattern,
                `$1\n        missingDimensionStrategy 'store', 'play'`
            );
        }
        return config;
    });
};
