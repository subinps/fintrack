const { withAndroidStyles } = require('@expo/config-plugins');

/**
 * Android 15 (API 35) enforces edge-to-edge for any app targeting SDK 35, which stops
 * `android:windowSoftInputMode="adjustResize"` from resizing the window: the keyboard then
 * covers focused inputs instead of pushing them up. Opting the theme out restores the
 * resize behaviour that `softwareKeyboardLayoutMode: "resize"` expects.
 */
module.exports = function withAndroidEdgeToEdgeOptOut(config) {
    return withAndroidStyles(config, (config) => {
        const styles = config.modResults.resources?.style ?? [];

        for (const style of styles) {
            if (!['AppTheme', 'Theme.App.SplashScreen'].includes(style.$?.name)) {
                continue;
            }

            style.item = style.item ?? [];
            const present = style.item.some(
                (item) => item.$?.name === 'android:windowOptOutEdgeToEdgeEnforcement',
            );

            if (!present) {
                style.item.push({
                    $: { name: 'android:windowOptOutEdgeToEdgeEnforcement' },
                    _: 'true',
                });
            }
        }

        return config;
    });
};
