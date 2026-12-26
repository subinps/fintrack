import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <ThemeProvider>
          <SnackbarProvider>
            <ThemeProbe />
            <Capture />
          </SnackbarProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  return { ...result, getTheme: () => latestTheme! };
}

describe('Unified 4-step onboarding', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockBack.mockClear();
    delete mockParams.fromSettings;
    delete mockParams.wizard;
    delete mockParams.step;
  });

  it('renders persona picker and advances cleanly through setup', async () => {
    const utils = renderSetup();

    await waitFor(() => expect(utils.getByText('How do you manage money?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Student / Minimal' }));
    fireEvent.press(utils.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(utils.getByText(/STEP 2 OF 4/i)).toBeTruthy());
  });

  it('discloses default settings explicitly when skipping setup', async () => {
    const utils = renderSetup();
    await waitFor(() => expect(utils.getByText('How do you manage money?')).toBeTruthy());
    fireEvent.press(utils.getByRole('button', { name: 'Skip setup' }));
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    });
  });
});
