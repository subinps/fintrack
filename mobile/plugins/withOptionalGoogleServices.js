const fs = require('fs');
const path = require('path');
const { AndroidConfig } = require('@expo/config-plugins');

/**
 * Enable Firebase / FCM on Android automatically whenever google-services.json
 * is present (or GOOGLE_SERVICES_JSON points to a file), without failing prebuild
 * when local/CI environments have not provisioned Firebase yet.
 */
module.exports = function withOptionalGoogleServices(config) {
  const rootDir = path.resolve(__dirname, '..');
  const configured = config.android?.googleServicesFile;
  const envPath = process.env.GOOGLE_SERVICES_JSON?.trim();
  const candidates = [configured, envPath, './google-services.json'].filter(Boolean);

  const resolved = candidates.find((candidate) => {
    const fullPath = path.isAbsolute(candidate) ? candidate : path.resolve(rootDir, candidate);
    return fs.existsSync(fullPath);
  });

  if (!resolved) {
    return config;
  }

  config.android = {
    ...(config.android ?? {}),
    googleServicesFile: resolved,
  };

  config = AndroidConfig.GoogleServices.withClassPath(config);
  config = AndroidConfig.GoogleServices.withApplyPlugin(config);
  config = AndroidConfig.GoogleServices.withGoogleServicesFile(config);
  return config;
};
