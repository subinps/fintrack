const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const KEEP_RULE = '-keep class com.rnllama.** { *; }';

/** Ensure ProGuard/R8 keeps llama.rn JNI bridge classes on Android release builds. */
module.exports = function withAndroidProguardLlama(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (!fs.existsSync(proguardPath)) return modConfig;
      const current = fs.readFileSync(proguardPath, 'utf8');
      if (!current.includes(KEEP_RULE)) {
        const prefix = current.endsWith('\n') || current === '' ? '' : '\n';
        fs.writeFileSync(proguardPath, `${current}${prefix}\n${KEEP_RULE}\n`);
      }
      return modConfig;
    },
  ]);
};
