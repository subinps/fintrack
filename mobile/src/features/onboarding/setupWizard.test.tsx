import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SnackbarProvider, ThemeProvider, useTheme } from '../../design-system';
import SetupModulesScreen from '../../../app/setup-modules';

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockParams: { fromSettings?: string; wizard?: string; step?: string } = {};

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn().mockResolvedValue(null),
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../lib/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn().mockResolvedValue({ data: [] }),
    post: jest.fn().mockResolvedValue({ data: {} }),
  },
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
    back: mockBack,
    push: jest.fn(),
    replace: mockReplace,
    navigate: jest.fn(),
    canGoBack: () => false,
  }),
  usePathname: () => '/setup-modules',
  useLocalSearchParams: () => mockParams,
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function ThemeProbe() {
  const { mode, density, textSize, startTab } = useTheme();
  return null;
  void [mode, density, textSize, startTab];
}

function renderSetup() {
  let latestTheme: ReturnType<typeof useTheme> | null = null;
  function Capture() {
    latestTheme = useTheme();
    return <SetupModulesScreen />;
  }
  const result = render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <ThemeProvider>
        <SnackbarProvider>
          <ThemeProbe />
          <Capture />
        </SnackbarProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return { ...result, getTheme: () => latestTheme! };
}

describe('Bespoke 6-step interactive onboarding', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    delete mockParams.fromSettings;
    delete mockParams.wizard;
    delete mockParams.step;
  });

  it('walks through all 6 focused steps (theme, comfort, accounts, budget, tools, ready) and persists choices', async () => {
    const utils = renderSetup();

    // Step 1: Theme
    await waitFor(() => expect(utils.getByText(/Pick how fynd\.money should look/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(utils.getTheme().mode).toBe('light'));
    fireEvent.press(utils.getByRole('button', { name: 'Next' }));

    // Step 2: Comfort
    await waitFor(() => expect(utils.getByText(/Tune spacing and text size/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Compact' }));
    fireEvent.press(utils.getByRole('button', { name: 'Large' }));
    await waitFor(() => {
      expect(utils.getTheme().density).toBe('compact');
      expect(utils.getTheme().textSize).toBe('large');
    });
    fireEvent.press(utils.getByRole('button', { name: 'Next' }));

    // Step 3: Starter accounts
    await waitFor(() => expect(utils.getByText(/Pick the accounts and categories/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Credit card' }));
    fireEvent.press(utils.getByRole('button', { name: 'Next' }));

    // Step 4: Monthly budget
    await waitFor(() => expect(utils.getByText(/Want a simple monthly spending limit/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Increase budget by 5,000' }));
    fireEvent.press(utils.getByRole('button', { name: 'Next' }));

    // Step 5: Tools & AI
    await waitFor(() => expect(utils.getByText(/Pick how much you want to see/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Essentials only' }));
    fireEvent.press(utils.getByRole('button', { name: 'Next' }));

    // Step 6: Ready
    await waitFor(() => expect(utils.getByText(/You're all set/)).toBeTruthy());
    expect(utils.queryByRole('button', { name: 'Plan' })).toBeNull();
    fireEvent.press(utils.getByRole('button', { name: 'Activity' }));
    fireEvent.press(utils.getByRole('button', { name: 'Finish' }));

    await waitFor(() => {
      expect(utils.getTheme().modulesOnboarded).toBe(true);
      expect(utils.getTheme().enabledModules.budgets).toBe(false);
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/transactions');
    });
  });

  it('discloses default settings explicitly when skipping initial setup', async () => {
    const utils = renderSetup();
    await waitFor(() => expect(utils.getByText(/Pick how fynd\.money should look/)).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Skip optional setup' }));
    await waitFor(() => {
      expect(utils.getByText(/Using Match system theme and default tools/)).toBeTruthy();
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });
});
