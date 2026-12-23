const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withAndroidSplits(config) {
    return withAppBuildGradle(config, (config) => {
        if (config.modResults.language === 'groovy') {
            config.modResults.contents = addSplits(config.modResults.contents);
        } else {
            throw new Error('Cannot add splits to build.gradle because it is not groovy');
        }
        return config;
    });
};

function addSplits(buildGradle) {
    if (buildGradle.includes('splits {')) {
        return buildGradle;
    }

    // Insert splits block inside android { ... }
    // We look for 'androidResources {' as an anchor point inside android block
    const anchor = 'androidResources {';
    const splitsBlock = `
    def abiList = (findProperty('reactNativeArchitectures') ?: 'arm64-v8a,armeabi-v7a')
        .split(',')
        .collect { it.trim() }
        .findAll { it }

    def isBundleOnly = gradle.startParameter.taskNames.any { it.toLowerCase().contains('bundle') } &&
        !gradle.startParameter.taskNames.any { it.toLowerCase().contains('assemble') }

    splits {
        abi {
            reset()
            enable !isBundleOnly
            universalApk abiList.size() > 1
            include(*abiList)
        }
    }
`;
    return buildGradle.replace(anchor, `${splitsBlock}\n    ${anchor}`);
}
