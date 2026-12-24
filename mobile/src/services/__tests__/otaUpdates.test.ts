const mockCheckForUpdate = jest.fn();
const mockFetchUpdate = jest.fn();
const mockReload = jest.fn();

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.1.0' } },
}));

const mockUpdatesState = {
  isEnabled: true,
  isEmbeddedLaunch: false,
  runtimeVersion: '1.1.0',
  channel: 'production',
  updateId: 'aeaf6a20-5759-4205-873f-2060eba1aaff',
  createdAt: new Date('2026-12-24T12:25:47.000Z'),
};

jest.mock('expo-updates', () => ({
  get isEnabled() {
    return mockUpdatesState.isEnabled;
  },
  get isEmbeddedLaunch() {
    return mockUpdatesState.isEmbeddedLaunch;
  },
  get runtimeVersion() {
    return mockUpdatesState.runtimeVersion;
  },
  get channel() {
    return mockUpdatesState.channel;
  },
  get updateId() {
    return mockUpdatesState.updateId;
  },
  get createdAt() {
    return mockUpdatesState.createdAt;
  },
  checkForUpdateAsync: (...args: unknown[]) => mockCheckForUpdate(...args),
  fetchUpdateAsync: (...args: unknown[]) => mockFetchUpdate(...args),
  reloadAsync: (...args: unknown[]) => mockReload(...args),
}));

import {
  applyOtaUpdate,
  checkAndFetchOtaUpdate,
  formatOtaStatusLabel,
  getOtaDiagnostics,
} from '../otaUpdates';

describe('otaUpdates service', () => {
  const originalDev = (global as { __DEV__?: boolean }).__DEV__;

  beforeEach(() => {
    jest.clearAllMocks();
    (global as { __DEV__?: boolean }).__DEV__ = false;
    mockUpdatesState.isEnabled = true;
    mockUpdatesState.isEmbeddedLaunch = false;
  });

  afterAll(() => {
    (global as { __DEV__?: boolean }).__DEV__ = originalDev;
  });

  it('returns accurate diagnostics and status label', () => {
    const diag = getOtaDiagnostics();
    expect(diag.isEnabled).toBe(true);
    expect(diag.appVersion).toBe('1.1.0');
    expect(diag.runtimeVersion).toBe('1.1.0');
    expect(diag.channel).toBe('production');
    expect(diag.shortUpdateId).toBe('aeaf6a20');
    expect(formatOtaStatusLabel(diag)).toBe('v1.1.0 · OTA aeaf6a20');
  });

  it('returns disabled cleanly in dev builds', async () => {
    (global as { __DEV__?: boolean }).__DEV__ = true;
    const res = await checkAndFetchOtaUpdate();
    expect(res.status).toBe('disabled');
    expect(mockCheckForUpdate).not.toHaveBeenCalled();
  });

  it('reports up_to_date when no update is available', async () => {
    mockCheckForUpdate.mockResolvedValueOnce({ isAvailable: false, isRollBackToEmbedded: false });
    const res = await checkAndFetchOtaUpdate();
    expect(res).toEqual({ status: 'up_to_date' });
    expect(mockFetchUpdate).not.toHaveBeenCalled();
  });

  it('downloads and reports downloaded when an update is available', async () => {
    mockCheckForUpdate.mockResolvedValueOnce({ isAvailable: true, isRollBackToEmbedded: false });
    mockFetchUpdate.mockResolvedValueOnce({ isNew: true, isRollBackToEmbedded: false });
    const res = await checkAndFetchOtaUpdate();
    expect(res).toEqual({ status: 'downloaded', isRollBackToEmbedded: false });
    await applyOtaUpdate();
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('surfaces errors without throwing', async () => {
    mockCheckForUpdate.mockRejectedValueOnce(new Error('Network offline'));
    const res = await checkAndFetchOtaUpdate();
    expect(res).toEqual({ status: 'error', message: 'Network offline' });
  });
});
