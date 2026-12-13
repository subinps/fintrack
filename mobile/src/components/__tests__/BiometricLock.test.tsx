import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { Text as RNText } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../design-system';
import BiometricLock from '../BiometricLock';

const mockStore: Record<string, string> = {};
const mockReplace = jest.fn();
const mockSignOut = jest.fn(async () => undefined);
let mockAuthState = {
  user: { id: 'u1', name: 'Alex', email: 'alex@example.com' } as any,
  isLoading: false,
  isLocalMode: false,
  signOut: mockSignOut,
};

jest.mock('../../lib/secureStore', () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore[k] ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockStore[k] = v;
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    delete mockStore[k];
  }),
}));

const mockHasHardwareAsync = jest.fn(async () => true);
const mockIsEnrolledAsync = jest.fn(async () => true);
const mockAuthenticateAsync = jest.fn(async () => ({ success: false }));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: () => mockHasHardwareAsync(),
  isEnrolledAsync: () => mockIsEnrolledAsync(),
  authenticateAsync: () => mockAuthenticateAsync(),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'Light' },
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

function renderWithLock() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider>
        <BiometricLock>
          <RNText>Sensitive Ledger Content</RNText>
        </BiometricLock>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('SEC-16 BiometricLock fail-closed cold start & local mode', () => {
  beforeEach(() => {
    Object.keys(mockStore).forEach((k) => delete mockStore[k]);
    mockReplace.mockClear();
    mockSignOut.mockClear();
    mockHasHardwareAsync.mockResolvedValue(true);
    mockIsEnrolledAsync.mockResolvedValue(true);
    mockAuthenticateAsync.mockReset().mockResolvedValue({ success: false });
    mockAuthState = {
      user: { id: 'u1', name: 'Alex', email: 'alex@example.com' },
      isLoading: false,
      isLocalMode: false,
      signOut: mockSignOut,
    };
  });

  it('locks immediately on cold launch when biometric_enabled is true and hides sensitive children until unlocked', async () => {
    mockStore.biometric_enabled = 'true';
    const tree = renderWithLock();

    // Must fail closed on initial render before async SecureStore resolves
    expect(tree.queryByText('Sensitive Ledger Content')).toBeNull();

    await waitFor(() => {
      expect(tree.getByText('fynd.money is locked')).toBeTruthy();
    });
    expect(tree.queryByText('Sensitive Ledger Content')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    // Succeeding on retry unlocks children
    mockAuthenticateAsync.mockResolvedValueOnce({ success: true });
    await act(async () => {
      fireEvent.press(tree.getByText('Unlock'));
    });

    await waitFor(() => {
      expect(tree.getByText('Sensitive Ledger Content')).toBeTruthy();
    });
  });

  it('also locks fail-closed on cold launch in local offline mode', async () => {
    mockStore.biometric_enabled = 'true';
    mockStore.app_mode = 'local';
    mockAuthState.isLocalMode = true;
    mockAuthState.user = { id: 'local', name: 'Local User', email: 'local@device' };

    const tree = renderWithLock();
    await waitFor(() => {
      expect(tree.getByText('fynd.money is locked')).toBeTruthy();
    });
    expect(tree.queryByText('Sensitive Ledger Content')).toBeNull();
  });

  it('renders auth children when signed out so login screens remain accessible', async () => {
    mockStore.biometric_enabled = 'true';
    mockAuthState.user = null;

    const tree = renderWithLock();
    await waitFor(() => {
      expect(tree.getByText('Sensitive Ledger Content')).toBeTruthy();
    });
  });

  it('app/index.tsx does not bounce cancelled biometric unlock through /auth/login', () => {
    const indexSrc = fs.readFileSync(path.resolve(__dirname, '../../../app/index.tsx'), 'utf8');
    expect(indexSrc).not.toMatch(/result\.success\s*\?\s*homeRoute\s*:\s*['"]\/auth\/login['"]/);
  });
});
