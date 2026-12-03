const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withAndroidSigning(config) {
    return withAppBuildGradle(config, (config) => {
        if (config.modResults.language === 'groovy') {
            config.modResults.contents = addSigning(config.modResults.contents);
        } else {
            throw new Error('Cannot add signing to build.gradle because it is not groovy');
        }
        return config;
    });
};

function addSigning(buildGradle) {
    if (buildGradle.includes('MYAPP_UPLOAD_STORE_FILE')) {
        return buildGradle;
    }

    const releaseSigningConfig = `        release {
            if (project.hasProperty('MYAPP_UPLOAD_STORE_FILE')) {
                storeFile file(MYAPP_UPLOAD_STORE_FILE)
                storePassword MYAPP_UPLOAD_STORE_PASSWORD
                keyAlias MYAPP_UPLOAD_KEY_ALIAS
                keyPassword MYAPP_UPLOAD_KEY_PASSWORD
            }
        }`;

    // Add signingConfigs.release inside signingConfigs { ... } (storeFile/storePassword
    // are SigningConfig properties, not BuildType properties).
    const signingConfigsPattern = /(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/s;
    if (!signingConfigsPattern.test(buildGradle)) {
        return buildGradle;
    }

    let updated = buildGradle.replace(
        signingConfigsPattern,
        `$1\n${releaseSigningConfig}`
    );

    // Point buildTypes.release at signingConfigs.release when upload properties exist.
    const releaseBuildTypePattern = /(buildTypes\s*\{[\s\S]*?release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/;
    if (releaseBuildTypePattern.test(updated)) {
        updated = updated.replace(
            releaseBuildTypePattern,
            `$1signingConfig project.hasProperty('MYAPP_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`
        );
    }

    return updated;
}
