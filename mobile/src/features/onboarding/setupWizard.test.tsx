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

describe('Interactive 5-step initial setup wizard', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    delete mockParams.fromSettings;
    delete mockParams.wizard;
    delete mockParams.step;
  });

  it('walks through look, comfort/text size, modules, AI setup, and finish cards and persists choices', async () => {
    const utils = renderSetup();

    // Step 1: Look (Light/Dark/AMOLED cards)
    await waitFor(() => expect(utils.getByText('Choose your look')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(utils.getTheme().mode).toBe('light'));

    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 2: Comfort & text size (Compact/Comfortable + Small/Default/Large cards + Live preview)
    await waitFor(() => expect(utils.getByText('Comfort & text size')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Compact' }));
    fireEvent.press(utils.getByRole('button', { name: 'Large text' }));
    await waitFor(() => {
      expect(utils.getTheme().density).toBe('compact');
      expect(utils.getTheme().textSize).toBe('large');
      expect(utils.getByText(/SAMPLE CARD · COMPACT · LARGE/)).toBeTruthy();
    });

    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 3: Modules (presets + individual cards)
    await waitFor(() => expect(utils.getByText('Pick your features')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Essentials only' }));
    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 4: fynd.money AI BYOK setup (shows guide & key field when enabled, or allows skip)
    await waitFor(() => expect(utils.getByText('Enable fynd.money AI')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: /Enable AI assistant/i }));
    await waitFor(() => {
      expect(utils.getByText('How to get an OpenRouter key')).toBeTruthy();
      expect(utils.getByPlaceholderText('Paste your API key')).toBeTruthy();
    });
    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 5: Finish (start tab falls back when Budgets is disabled)
    await waitFor(() => expect(utils.getByText('Final touches')).toBeTruthy());
    expect(utils.queryByRole('button', { name: 'Plan' })).toBeNull();
    fireEvent.press(utils.getByRole('button', { name: 'Activity' }));
    fireEvent.press(utils.getByRole('button', { name: 'Finish & open fynd.money' }));

    await waitFor(() => {
      expect(utils.getTheme().modulesOnboarded).toBe(true);
      expect(utils.getTheme().enabledModules.budgets).toBe(false);
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)/transactions');
    });
  });
});
