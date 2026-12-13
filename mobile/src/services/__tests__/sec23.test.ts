import fs from 'fs';
import path from 'path';

describe('SEC-23 / PERF-02 dependency hygiene, dead native code removal, and workflow validation', () => {
  it('removes unused llama.rn, react-native-get-sms-android, and react-native-gifted-charts from mobile', () => {
    const mobileRoot = path.resolve(__dirname, '../../..');
    const pkg = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'package.json'), 'utf8'));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    expect(deps['llama.rn']).toBeUndefined();
    expect(deps['react-native-get-sms-android']).toBeUndefined();
    expect(deps['react-native-gifted-charts']).toBeUndefined();

    const appJson = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8'));
    const pluginNames = (appJson.expo.plugins || []).map((p: unknown) =>
      Array.isArray(p) ? p[0] : p,
    );
    expect(pluginNames).not.toContain('llama.rn');
    expect(pluginNames).not.toContain('./plugins/withAndroidProguardLlama');

    expect(fs.existsSync(path.join(mobileRoot, 'patches/llama.rn+0.9.7.patch'))).toBe(false);
    expect(fs.existsSync(path.join(mobileRoot, 'plugins/withAndroidProguardLlama.js'))).toBe(false);
    expect(
      fs.existsSync(path.join(mobileRoot, 'android/app/src/main/assets/ggml-hexagon')),
    ).toBe(false);
  });

  it('validates apiUrl https:// scheme in release APK and OTA GitHub Actions workflows', () => {
    const repoRoot = path.resolve(__dirname, '../../../..');
    for (const wf of ['apk-build.yml', 'mobile-ota.yml']) {
      const src = fs.readFileSync(path.join(repoRoot, '.github/workflows', wf), 'utf8');
      expect(src).toContain('^https://');
    }

    for (const pkgName of ['backend', 'frontend', 'mobile']) {
      const lock = JSON.parse(
        fs.readFileSync(path.join(repoRoot, pkgName, 'package-lock.json'), 'utf8'),
      );
      const axiosVersion = String(lock.packages?.['node_modules/axios']?.version || '0.0.0');
      const [maj, min] = axiosVersion.split('.').map(Number);
      expect(maj > 1 || (maj === 1 && min >= 21)).toBe(true);
    }
  });
});
