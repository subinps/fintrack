import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Platform } from 'react-native';
import { ThemeProvider } from '../../../design-system/ThemeProvider';
import { SnackbarProvider } from '../../../design-system/Snackbar';
import { PortalHost } from '../../../design-system/Portal';
import { AlertProvider } from '../../../context/AlertContext';
import { EntryScreen } from '../EntryScreen';
import { toLocalIsoDate } from '../../../design-system/CalendarSheet';
import api from '../../../lib/api';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => {
    if (key === 'display_locale') return 'en-IN';
    return null;
  }),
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
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    canGoBack: () => true,
  }),
  usePathname: () => '/add-transaction',
  useSegments: () => ['add-transaction'],
  useNavigation: () => ({
    addListener: () => () => {},
    dispatch: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => {},
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <SnackbarProvider>
            <AlertProvider>
              {ui}
              <PortalHost />
            </AlertProvider>
          </SnackbarProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

describe('EntryScreen datepicker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('opens CalendarSheet and picks a different date on Android without throwing', async () => {
    const prevOs = Platform.OS;
    Platform.OS = 'android';
    jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            { id: 2, name: 'Food Expense', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/tags') return { data: { data: [] } } as any;
      return { data: [] } as any;
    });

    try {
      const now = new Date();
      const todayIso = toLocalIsoDate(now);
      const otherDay = new Date(now.getFullYear(), now.getMonth(), 10);
      const otherIso = toLocalIsoDate(otherDay);
      const todayLabel = now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

      const { getByText, getByLabelText } = wrap(<EntryScreen mode="create" />);
      await waitFor(() => expect(getByText(todayLabel)).toBeTruthy());

      fireEvent.press(getByText(todayLabel));
      await waitFor(() => expect(getByText('Entry date')).toBeTruthy());
      expect(getByLabelText(todayIso)).toBeTruthy();

      fireEvent.press(getByLabelText(otherIso));
      const otherLabel = otherDay.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
      await waitFor(() => expect(getByText(otherLabel)).toBeTruthy());
    } finally {
      Platform.OS = prevOs;
    }
  });
});
