module.exports = ({ config }) => {
  // EAS Build injects expo-channel-name from eas.json automatically.
  // Local/GitHub prebuild+Gradle builds need requestHeaders set explicitly so
  // installed APKs know which EAS Update channel to query.
  const channel =
    process.env.EXPO_UPDATE_CHANNEL ||
    (!process.env.EAS_BUILD ? 'production' : undefined);

  if (!channel) {
    return config;
  }

  return {
    ...config,
    updates: {
      ...config.updates,
      requestHeaders: {
        ...config.updates?.requestHeaders,
        'expo-channel-name': channel,
      },
    },
  };
};
