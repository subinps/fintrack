import * as fs from 'node:fs';
import * as path from 'node:path';
import { getStoreRecoveryState, replaceBackend, storeBackend, wipeLocalStore } from '../store';

const mockMoveAsync = jest.fn(async () => undefined);
jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///documents/',
  moveAsync: mockMoveAsync,
  deleteAsync: jest.fn(async () => undefined),
  readDirectoryAsync: jest.fn(async () => []),
}));

const mockExecSql: string[] = [];
const mockGetFirstAsync = jest.fn();
const mockRunAsync = jest.fn(async () => undefined);
const mockExecAsync = jest.fn(async (sql: string) => {
  mockExecSql.push(sql);
});
const mockCloseAsync = jest.fn(async () => undefined);
const mockDeleteDatabaseAsync = jest.fn(async () => undefined);

const mockDb = {
  execSync: jest.fn((sql: string) => {
    mockExecSql.push(sql);
  }),
  execAsync: mockExecAsync,
  getFirstAsync: mockGetFirstAsync,
  getAllAsync: jest.fn(async () => []),
  runAsync: mockRunAsync,
  closeAsync: mockCloseAsync,
};

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: jest.fn(() => mockDb),
  openDatabaseAsync: jest.fn(async () => mockDb),
  deleteDatabaseAsync: mockDeleteDatabaseAsync,
}));

const mockSecureMap = new Map<string, string>();
jest.mock('../../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureMap.delete(key);
  }),
}));

describe('SEC-17 SQLCipher encrypted local SQLite store', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExecSql.length = 0;
    mockSecureMap.clear();
  });

  it('enables useSQLCipher on expo-sqlite plugin in app.json', () => {
    const appJsonPath = path.resolve(__dirname, '../../../../app.json');
    const appConfig = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const sqliteEntry = appConfig.expo.plugins.find(
      (entry: unknown) => entry === 'expo-sqlite' || (Array.isArray(entry) && entry[0] === 'expo-sqlite'),
    );
    expect(Array.isArray(sqliteEntry)).toBe(true);
    expect(sqliteEntry[1]).toEqual(expect.objectContaining({ useSQLCipher: true }));
  });

  it('keys fynd_money.db via PRAGMA key with a 256-bit SecureStore key on fresh open', async () => {
    mockGetFirstAsync
      .mockResolvedValueOnce({ cnt: 1 })
      .mockResolvedValueOnce({ value: JSON.stringify({ accounts: [] }) });

    replaceBackend(null);

    const backend = storeBackend();
    const raw = await backend.getItem('fynd.local.v1');
    expect(raw).toBe(JSON.stringify({ accounts: [] }));

    const key = mockSecureMap.get('fynd_sqlcipher_key_v1');
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(mockExecSql.some((stmt) => stmt.includes(`PRAGMA key = "x'${key}'"`))).toBe(true);
  });

  it('quarantines the unreadable SQLite DB instead of deleting it when the SecureStore key is missing (M49)', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockGetFirstAsync
      .mockRejectedValueOnce(new Error('file is not a database'))
      .mockResolvedValueOnce({ cnt: 0 })
      .mockResolvedValueOnce(null);

    replaceBackend(null);

    const backend = storeBackend();
    const raw = await backend.getItem('fynd.local.v1');

    // The unreadable file is renamed aside (recoverable if the key returns),
    // never deleted, and the recovery surface is told.
    expect(mockMoveAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'file:///documents/SQLite/fynd_money.db',
        to: expect.stringContaining('fynd_money.db.quarantine-'),
      }),
    );
    expect(mockDeleteDatabaseAsync).not.toHaveBeenCalled();
    expect(mockRunAsync).not.toHaveBeenCalled();
    expect(raw).toBeNull();
    expect(getStoreRecoveryState()?.kind).toBe('key-mismatch');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('quarantining local encrypted store'),
    );
    warnSpy.mockRestore();
  });

  it('keeps android:allowBackup=false configured in AndroidManifest and allowBackup plugin', () => {
    const allowBackupPlugin = fs.readFileSync(
      path.resolve(__dirname, '../../../../plugins/withAndroidAllowBackup.js'),
      'utf8',
    );
    expect(allowBackupPlugin).toContain("'android:allowBackup'] = 'false'");
    const manifestPath = path.resolve(
      __dirname,
      '../../../../android/app/src/main/AndroidManifest.xml',
    );
    if (fs.existsSync(manifestPath)) {
      expect(fs.readFileSync(manifestPath, 'utf8')).toContain('android:allowBackup="false"');
    }
  });

  it('cryptographically wipes SQLite DB and key on wipeLocalStore()', async () => {
    mockGetFirstAsync.mockResolvedValue({ cnt: 1 });
    replaceBackend(null);

    await storeBackend().setItem('fynd.local.v1', '{}');
    expect(mockSecureMap.has('fynd_sqlcipher_key_v1')).toBe(true);

    await wipeLocalStore();
    expect(mockDeleteDatabaseAsync).toHaveBeenCalledWith('fynd_money.db');
    expect(mockSecureMap.has('fynd_sqlcipher_key_v1')).toBe(false);
  });
});
