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

describe('3-question human-first onboarding', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    delete mockParams.fromSettings;
    delete mockParams.wizard;
    delete mockParams.step;
  });

  it('walks through goal, first account with balance, and monthly limit', async () => {
    const utils = renderSetup();

    // Step 1: Goal
    await waitFor(() => expect(utils.getByText('What brings you here?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Track daily spending' }));
    fireEvent.press(utils.getByRole('button', { name: 'Continue' }));

    // Step 2: First account + opening balance
    await waitFor(() => expect(utils.getByText('Where do you keep your money?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Cash' }));
    fireEvent.changeText(utils.getByPlaceholderText('0'), '15000');
    fireEvent.press(utils.getByRole('button', { name: 'Continue' }));

    // Step 3: Monthly spending limit
    await waitFor(() => expect(utils.getByText('How much do you plan to spend this month?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Increase limit by 5,000' }));
    fireEvent.press(utils.getByRole('button', { name: 'Start using fynd.money' }));

    await waitFor(() => {
      expect(utils.getTheme().modulesOnboarded).toBe(true);
      expect(utils.getTheme().enabledModules.budgets).toBe(false);
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });

  it('discloses default settings explicitly when skipping setup', async () => {
    const utils = renderSetup();
    await waitFor(() => expect(utils.getByText('What brings you here?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Skip setup' }));
    await waitFor(() => {
      expect(utils.getByText(/Using default settings/)).toBeTruthy();
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });
});
