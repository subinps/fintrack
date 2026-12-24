import fs from 'node:fs';
import path from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { clearClientSessionAndCache } from '../clearCache';

const deletedPaths: string[] = [];
const mockStore = new Map<string, string>();
const mockClearSnapshot = jest.fn(async () => true);

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    FyndWidgetBridge: {
      updateSnapshot: jest.fn(async () => true),
      clearSnapshot: () => mockClearSnapshot(),
      getWidgetStatus: jest.fn(async () => ({ balanceCount: 0, quickActionsCount: 0, pulseCount: 0, pinSupported: false })),
      requestPinWidget: jest.fn(async () => false),
    },
  },
}));

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///docs/',
  cacheDirectory: 'file:///cache/',
  readDirectoryAsync: jest.fn(async (dir: string) => {
    if (dir === 'file:///cache/') return ['fynd-tmp.json', 'fynd-share'];
    return [];
  }),
  deleteAsync: jest.fn(async (target: string) => {
    deletedPaths.push(target);
  }),
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  readAsStringAsync: jest.fn(async () => '[]'),
  writeAsStringAsync: jest.fn(async () => undefined),
}));

jest.mock('../secureStore', () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockStore.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    mockStore.delete(k);
  }),
}));

jest.mock('../api', () => ({
  __esModule: true,
  default: { defaults: { headers: { common: {} } }, post: jest.fn(), interceptors: { response: { use: jest.fn(() => 1), eject: jest.fn() } } },
  clearTokens: jest.fn(async () => undefined),
  getAccessToken: jest.fn(async () => null),
  getRefreshToken: jest.fn(async () => null),
  setApiBaseUrl: jest.fn(async () => undefined),
  setTokens: jest.fn(async () => undefined),
  setSessionExpiredHandler: jest.fn(),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'test-project' } } } },
}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: { LOW: 2, DEFAULT: 3, HIGH: 4 },
  AndroidNotificationPriority: { LOW: 'low', DEFAULT: 'default' },
  setNotificationChannelAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'notif-1'),
  dismissNotificationAsync: jest.fn(async () => undefined),
}));

jest.mock('../../services/local/store', () => ({
  wipeLocalStore: jest.fn(async () => undefined),
}));

describe('SEC-17 mobile logout cleanup, document queues & widget snapshot clear', () => {
  beforeEach(() => {
    deletedPaths.length = 0;
    mockStore.clear();
    mockClearSnapshot.mockClear();
  });

  it('deletes sensitive documentDirectory JSON stores, fynd-share cache, and clears home widgets on signout', async () => {
    const qc = new QueryClient();
    await clearClientSessionAndCache(qc, { wipePreferences: false, clearAiSecrets: true });

    expect(deletedPaths).toContain('file:///docs/pending_notifications.json');
    expect(deletedPaths).toContain('file:///docs/automation_logs.json');
    expect(deletedPaths).toContain('file:///docs/account_proposals.json');
    expect(deletedPaths).toContain('file:///cache/fynd-share');
    expect(deletedPaths).not.toContain('file:///docs/whitelisted_apps.json');
    expect(mockClearSnapshot).toHaveBeenCalledTimes(1);

    deletedPaths.length = 0;
    await clearClientSessionAndCache(qc, { wipePreferences: true, clearAiSecrets: true });
    expect(deletedPaths).toContain('file:///docs/whitelisted_apps.json');
    expect(mockClearSnapshot).toHaveBeenCalledTimes(2);
  });

  it('AuthContext 401 refresh failure invokes signOutRef.current() instead of stale closure signOut()', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../context/AuthContext.tsx'), 'utf8');
    expect(src).toMatch(/error\.config\?\.url\?\.includes\(['"]\/auth\/refresh['"][\s\S]{0,80}signOutRef\.current\(\)/);
    expect(src).not.toMatch(/error\.config\?\.url\?\.includes\(['"]\/auth\/refresh['"][\s\S]{0,80}\bawait signOut\(\)/);
  });
});
