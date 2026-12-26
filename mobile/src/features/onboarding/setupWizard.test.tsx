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

describe('Interactive 3-step optional initial setup wizard', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    delete mockParams.fromSettings;
    delete mockParams.wizard;
    delete mockParams.step;
  });

  it('walks through 3 optional steps (look/size, features/AI, finish), persists choices, and shows explicit Skip disclosure', async () => {
    const utils = renderSetup();

    // Step 1: Optional Look & Size
    await waitFor(() => expect(utils.getByText('Choose your look')).toBeTruthy());
    expect(utils.getByText(/Optional · Step 1 of 3/)).toBeTruthy();
    expect(utils.getByText(/Hindi and more languages are coming soon/)).toBeTruthy();
    fireEvent.press(utils.getByRole('button', { name: 'Light' }));
    fireEvent.press(utils.getByRole('tab', { name: 'Compact' }));
    fireEvent.press(utils.getByRole('tab', { name: 'Large text' }));
    await waitFor(() => {
      expect(utils.getTheme().mode).toBe('light');
      expect(utils.getTheme().density).toBe('compact');
      expect(utils.getTheme().textSize).toBe('large');
      expect(utils.getByText(/SAMPLE CARD · COMPACT · LARGE/)).toBeTruthy();
    });

    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 2: Optional Features & AI
    await waitFor(() => expect(utils.getByText('Pick your features')).toBeTruthy());
    expect(utils.getByText(/Optional · Step 2 of 3/)).toBeTruthy();
    fireEvent.press(utils.getByRole('button', { name: 'Essentials only' }));
    await waitFor(() => expect(utils.getByText('Enable fynd.money AI (optional)')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: /Enable AI assistant/i }));
    await waitFor(() => {
      expect(utils.getByText('How to get a Gemini key')).toBeTruthy();
      expect(utils.getByPlaceholderText('Paste your API key')).toBeTruthy();
    });
    fireEvent.press(utils.getByRole('button', { name: 'Next step' }));

    // Step 3: Optional Done (start tab falls back when Budgets is disabled)
    await waitFor(() => expect(utils.getByText('Final touches')).toBeTruthy());
    expect(utils.getByText(/Optional · Step 3 of 3/)).toBeTruthy();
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
    await waitFor(() => expect(utils.getByText('Choose your look')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Skip optional setup' }));
    await waitFor(() => {
      expect(utils.getByText(/Using Match system theme and default tools/)).toBeTruthy();
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });
});
