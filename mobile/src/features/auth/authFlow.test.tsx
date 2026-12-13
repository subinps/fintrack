import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SnackbarProvider, ThemeProvider } from '../../design-system';
import { AuthFlowScreen } from './AuthFlowScreen';
import { deriveThemeLiquidPalette } from './LiquidOrbStage';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'Light' },
}));

jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  const { View } = require('react-native');
  return {
    ...actual,
    GestureHandlerRootView: ({ children, ...props }: any) => <View {...props}>{children}</View>,
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: mockBack,
    canGoBack: () => false,
  }),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    signIn: jest.fn(),
    token: null,
    isLocalMode: false,
  }),
}));

jest.mock('../../context/AlertContext', () => ({
  useAlert: () => ({
    showAlert: jest.fn(),
  }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function renderAuth(initialMode: 'login' | 'register') {
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <ThemeProvider>
        <SnackbarProvider>
          <AuthFlowScreen initialMode={initialMode} />
        </SnackbarProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('AuthFlowScreen liquid transition & auth forms', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockPush.mockClear();
    mockReplace.mockClear();
    mockBack.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders Sign In hero and transitions via liquid wave into Create Account', async () => {
    const utils = renderAuth('login');

    expect(utils.getByText('Welcome back')).toBeTruthy();
    expect(utils.getByPlaceholderText('Your password')).toBeTruthy();

    fireEvent.press(utils.getByRole('button', { name: 'Create an account' }));
    act(() => {
      jest.advanceTimersByTime(400);
    });

    await waitFor(() => {
      expect(utils.getByText('Start your ledger')).toBeTruthy();
      expect(utils.getByPlaceholderText('Your name')).toBeTruthy();
    });

    act(() => {
      jest.advanceTimersByTime(400);
    });
  });

  it('renders Sign Up directly with password strength and transitions back to Sign In', async () => {
    const utils = renderAuth('register');

    expect(utils.getByText('Start your ledger')).toBeTruthy();
    const passInput = utils.getByPlaceholderText('At least 8 characters');
    fireEvent.changeText(passInput, 'StrongPass1!');
    expect(utils.getByText('Strong')).toBeTruthy();

    fireEvent.press(utils.getByRole('link', { name: 'Already have an account, sign in' }));
    act(() => {
      jest.advanceTimersByTime(750);
    });

    await waitFor(() => {
      expect(utils.getByText('Welcome back')).toBeTruthy();
    });
  });

  it('derives distinct 3D orb & gradient palettes matching any fynd.money theme accent', () => {
    const rose = deriveThemeLiquidPalette('#e11d48');
    const azure = deriveThemeLiquidPalette('hsl(208, 85%, 43%)');
    const emerald = deriveThemeLiquidPalette('hsl(158, 74%, 27%)');

    expect(rose.mid).toBe('#e11d48');
    expect(rose.mid).not.toBe(azure.mid);
    expect(emerald.mid).not.toBe(azure.mid);
    expect(rose.highlight).toMatch(/^#[0-9a-f]{6}$/);
    expect(rose.deep).toMatch(/^#[0-9a-f]{6}$/);
  });
});
