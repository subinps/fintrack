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
    let updated = buildGradle;

    if (!updated.includes('MYAPP_UPLOAD_STORE_FILE')) {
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
        if (!signingConfigsPattern.test(updated)) {
            return updated;
        }

        updated = updated.replace(
            signingConfigsPattern,
            `$1\n${releaseSigningConfig}`
        );
    }

    // Fail closed on release tasks unless upload signing properties exist (or explicit test override).
    if (!updated.includes('ALLOW_DEBUG_RELEASE_SIGNING')) {
        const failClosedGuard = `
if (!project.hasProperty('MYAPP_UPLOAD_STORE_FILE') && !project.hasProperty('ALLOW_DEBUG_RELEASE_SIGNING')) {
    gradle.taskGraph.whenReady { graph ->
        if (graph.allTasks.any { it.name.toLowerCase().contains('release') && !it.name.toLowerCase().contains('lint') }) {
            throw new GradleException('SEC-22: Release Android builds require MYAPP_UPLOAD_STORE_FILE signing properties (or explicit -PALLOW_DEBUG_RELEASE_SIGNING=true).')
        }
    }
}
`;
        updated = `${updated}\n${failClosedGuard}`;
    }

    // Never silently fall back to signingConfigs.debug unless ALLOW_DEBUG_RELEASE_SIGNING is passed.
    const releaseBuildTypePattern = /(buildTypes\s*\{[\s\S]*?release\s*\{[^}]*?)signingConfig\s+(?:signingConfigs\.debug|project\.hasProperty\('MYAPP_UPLOAD_STORE_FILE'\)\s*\?\s*signingConfigs\.release\s*:\s*signingConfigs\.debug)/;
    if (releaseBuildTypePattern.test(updated)) {
        updated = updated.replace(
            releaseBuildTypePattern,
            `$1signingConfig project.hasProperty('MYAPP_UPLOAD_STORE_FILE') ? signingConfigs.release : (project.hasProperty('ALLOW_DEBUG_RELEASE_SIGNING') ? signingConfigs.debug : signingConfigs.release)`
        );
    }

    return updated;
}
