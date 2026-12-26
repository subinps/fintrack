import fs from 'fs';
import path from 'path';
import React, { useRef } from 'react';
import { BackHandler, Keyboard, PixelRatio, Platform, StyleSheet, Vibration, View } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as babel from '@babel/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, LocalPrivacyScope, detectDefaultCurrencyForLocale } from './ThemeProvider';
import { getPrefItemAsync, setPrefItemAsync } from '../lib/secureStore';
import { SnackbarProvider, useSnackbar } from './Snackbar';
import { AppBar } from './AppBar';
import { Button, IconButton } from './Button';
import { Chip, ChipRow, shouldWrapChips } from './Chip';
import { Dialog } from './Dialog';
import { Fab, FabMenu } from './Fab';
import { ListItem } from './ListItem';
import { Money } from './Money';
import { ProgressBar } from './Progress';
import { CalendarSheet, toLocalIsoDate } from './CalendarSheet';
import { MultiSelectField, SelectField } from './SelectField';
import { callCloudProviderDirect } from '../services/aiProviders';
import { TextField } from './TextField';
import { KeyboardScrollProvider, useKeyboardMetrics, useKeyboardScrollHost } from './KeyboardScrollContext';
import { SegmentedControl } from './SegmentedControl';
import { Sheet } from './Sheet';
import { AccountPickerSheet } from '../components/AccountPickerSheet';
import { ReceiptPreviewModal } from '../components/ReceiptPreviewModal';
import { FloatingAiButton, shouldShowFloatingAi, useSuppressFloatingActions } from '../components/FloatingAiButton';
import * as AuthContextModule from '../context/AuthContext';
import { AlertProvider } from '../context/AlertContext';
import { SwipeDeck } from './SwipeDeck';
import { SwipeableRow } from './SwipeableRow';
import { isParentSwipeLocked, lockParentSwipe } from './swipeCoordinator';
import { setHapticsEnabled, selectionHaptic, impactHaptic } from '../lib/haptics';
import { EntryScreen } from '../features/transaction/EntryScreen';
import CustomAlert from '../components/CustomAlert';
import { COLORS, floatingClearance, hit, resolveSelectedIcon, space, switchColors, typeScale } from './tokens';
import { formatMonthKey, humanizeSubType } from '../lib/format';
import { DrilldownSheet } from '../components/DrilldownSheet';
import { claimUpdatePrompt, releaseUpdatePrompt, resetUpdatePromptLockForTest } from '../lib/updatePromptLock';
import { useDeleteTransaction } from '../hooks/useQueries';
import { computeScaledFontMetrics } from './Text';
import { ChartBars, ChartDonut, ChartLegend, ChartLine, ChartPillHistogram, ChartRingsRow, abbreviateCategoryLabel } from './Charts';
import { ChoiceCard, StaggerView, StepProgress } from './ChoiceCard';
import { Card, GroupedItem, groupPosition, groupRadiusStyle } from './Card';
import { InfoButton } from './InfoButton';
import { PortalHost } from './Portal';
import { SectionHeader } from './SectionHeader';
import { Screen } from './Screen';
import { TabFocusProvider } from './TabScene';
import { EmptyState } from './States';
import SettingsScreen from '../../app/(tabs)/settings';
import { SourceBadge } from '../components/SourceBadge';
import { CategoryAccountFields, EMPTY_CATEGORY_TERMS } from '../components/CategoryAccountFields';
import api from '../lib/api';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => {
    if (key === 'display_currency') return 'INR';
    if (key === 'display_locale') return 'en-IN';
    if (key === 'number_system') return 'indian';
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

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: mockPush,
    replace: jest.fn(),
    navigate: jest.fn(),
    canGoBack: () => true,
  }),
  usePathname: () => '/',
  useSegments: () => ['(tabs)', 'index'],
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
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <SnackbarProvider>
            <AlertProvider>{ui}</AlertProvider>
          </SnackbarProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

describe('UI rendering and native interaction components', () => {
  it('compiles JSX without react-native-css-interop so Pressable style callbacks stay intact', () => {
    const mobileRoot = path.resolve(__dirname, '..', '..');
    const buttonPath = path.join(__dirname, 'Button.tsx');
    const source = fs.readFileSync(buttonPath, 'utf8');
    const result = babel.transformSync(source, {
      filename: buttonPath,
      cwd: mobileRoot,
      caller: { name: 'metro', platform: 'android', supportsStaticESM: true } as babel.TransformCaller,
    });

    expect(result?.code).toBeTruthy();
    expect(result?.code).not.toContain('react-native-css-interop');
  });

  it('renders Button with filled background, height, and alignment styles', async () => {
    const { getByRole } = wrap(<Button label="Sign in" size="lg" fullWidth onPress={() => {}} />);

    await waitFor(() => {
      const btn = getByRole('button', { name: 'Sign in' });
      const flat = StyleSheet.flatten(btn.props.style);
      expect(flat.backgroundColor).toBe(COLORS.light.primarySolid);
      expect(flat.minHeight).toBe(56);
      expect(flat.alignSelf).toBe('stretch');
      expect(flat.alignItems).toBe('center');
      expect(flat.justifyContent).toBe('center');
    });
  });

  it('renders Chip with horizontal row layout, surface fill, and border', async () => {
    const { getByRole } = wrap(<Chip label="Today" selected onPress={() => {}} />);

    await waitFor(() => {
      const chip = getByRole('button', { name: 'Today' });
      const flat = StyleSheet.flatten(chip.props.style);
      expect(flat.flexDirection).toBe('row');
      expect(flat.backgroundColor).toBe(COLORS.light.primarySoft);
      expect(flat.borderWidth).toBe(1);
      expect(flat.minHeight).toBe(34);
      const hitTop = chip.props.hitSlop?.top ?? 0;
      const hitBottom = chip.props.hitSlop?.bottom ?? 0;
      expect(flat.minHeight + hitTop + hitBottom).toBeGreaterThanOrEqual(48);
    });
  });

  it('renders CustomAlert action buttons centered with minimum touch height', async () => {
    const { getByRole } = wrap(
      <CustomAlert visible title="Saved" message="Server URL updated." onClose={() => {}} />,
    );

    await waitFor(() => {
      const ok = getByRole('button', { name: 'OK' });
      const flat = StyleSheet.flatten(ok.props.style);
      expect(flat.flex).toBe(1);
      expect(flat.minHeight).toBe(52);
      expect(flat.alignItems).toBe('center');
      expect(flat.justifyContent).toBe('center');
    });
  });

  it('renders CalendarSheet with quick presets and selects a day', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const { getByText } = wrap(
      <CalendarSheet visible value="2026-12-02" onSelect={onSelect} onClose={onClose} />,
    );

    await waitFor(() => expect(getByText('Today')).toBeTruthy());
    fireEvent.press(getByText('Today'));
    expect(onSelect).toHaveBeenCalledWith(toLocalIsoDate(new Date()));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders SelectField dropdown and updates selection from its sheet', async () => {
    const onChange = jest.fn();
    const { getByRole, getByText } = wrap(
      <SelectField
        label="Category"
        value="Food"
        options={[
          { value: 'Food', label: 'Food' },
          { value: 'Rent', label: 'Rent' },
        ]}
        onChange={onChange}
      />,
    );

    await waitFor(() => expect(getByRole('button', { name: 'Category, Food' })).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Category, Food' }));
    await waitFor(() => expect(getByText('Rent')).toBeTruthy());
    fireEvent.press(getByText('Rent'));
    expect(onChange).toHaveBeenCalledWith('Rent');
  });

  it('renders AccountPickerSheet with search and selects an account', async () => {
    const onPick = jest.fn();
    const accounts = [
      { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '250000' },
      { id: 2, name: 'Groceries', type: 'EXPENSE', subType: 'Food', balance: '12000' },
    ];
    const { getByPlaceholderText, getByText, queryByText } = wrap(
      <AccountPickerSheet
        visible
        accounts={accounts}
        title="Money lands in"
        onClose={() => {}}
        onPick={onPick}
        onCreate={async () => null}
      />,
    );

    await waitFor(() => expect(getByText('Groceries')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('Search ledger or account…'), 'Grocer');
    expect(queryByText('HDFC Bank')).toBeNull();
    fireEvent.press(getByText('Groceries'));
    expect(onPick).toHaveBeenCalledWith(accounts[1]);
  });

  it('switches to inline account and ledger group steps inside AccountPickerSheet without nested modals', async () => {
    const onCreate = jest.fn(async (input) => ({ id: 99, name: input.name, type: input.type, subType: input.subType, balance: '0' }));
    const onPick = jest.fn();
    const { getByText, getByPlaceholderText, getByRole } = wrap(
      <AccountPickerSheet
        visible
        accounts={[]}
        title="Pick account"
        onClose={() => {}}
        onPick={onPick}
        onCreate={onCreate}
      />,
    );

    await waitFor(() => expect(getByText('New ledger')).toBeTruthy());
    fireEvent.press(getByText('New ledger'));
    await waitFor(() => expect(getByPlaceholderText('e.g. Groceries, HDFC Savings')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('e.g. Groceries, HDFC Savings'), 'Coffee');
    fireEvent.press(getByRole('button', { name: /Ledger group,/ }));
    await waitFor(() => expect(getByText('Choose group')).toBeTruthy());
    fireEvent.press(getByText('Groceries'));
    await waitFor(() => expect(getByText('Create & select')).toBeTruthy());
    fireEvent.press(getByText('Create & select'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({ name: 'Coffee', type: 'EXPENSE', subType: 'Groceries' }));
  });

  it('offers create in the empty Expense ledger picker when only a cash ledger exists (B3)', async () => {
    const onCreate = jest.fn(async (input) => ({ id: 99, name: input.name, type: input.type, subType: input.subType, balance: '0' }));
    const onPick = jest.fn();
    const { getByText, getByPlaceholderText, queryByText } = wrap(
      <AccountPickerSheet
        visible
        accounts={[{ id: 1, name: 'Cash', type: 'ASSET', subType: 'Cash', balance: '0' }]}
        title="Expense ledger"
        types={['EXPENSE']}
        defaultFilter="EXPENSE"
        onClose={() => {}}
        onPick={onPick}
        onCreate={onCreate}
      />,
    );

    await waitFor(() => expect(getByText('No accounts yet. Create one to continue.')).toBeTruthy());
    expect(queryByText('Cash')).toBeNull();
    fireEvent.press(getByText('Create ledger'));
    await waitFor(() => expect(getByPlaceholderText('e.g. Groceries, HDFC Savings')).toBeTruthy());
    fireEvent.press(getByText('Create & select'));
    await waitFor(() => expect(getByText('Enter a name for this account or category.')).toBeTruthy());
    expect(onCreate).not.toHaveBeenCalled();
    fireEvent.changeText(getByPlaceholderText('e.g. Groceries, HDFC Savings'), 'Food');
    fireEvent.press(getByText('Create & select'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith({ name: 'Food', type: 'EXPENSE', subType: 'Food' }));
    await waitFor(() => expect(onPick).toHaveBeenCalled());
  });

  it('names the missing ledger when Record entry is tapped with no ledgers (B3)', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') return { data: [] } as any;
      if (url === '/transactions/tags') return { data: { data: [] } } as any;
      return { data: [] } as any;
    });
    const { getByRole, getByText, getAllByText, getByPlaceholderText } = wrap(<EntryScreen mode="create" />);
    await waitFor(() => expect(getByRole('button', { name: 'Record entry' })).toBeTruthy());
    // Zero amount is reported inline on the field and footer first, not masked by ledger error (m16).
    fireEvent.press(getByRole('button', { name: 'Record entry' }));
    await waitFor(() => expect(getAllByText('Enter an amount above zero').length).toBeGreaterThanOrEqual(2));
    fireEvent.changeText(getByPlaceholderText('0.00'), '250');
    fireEvent.press(getByRole('button', { name: 'Record entry' }));
    await waitFor(() => expect(getAllByText('Pick which account paid').length).toBeGreaterThan(0));
    expect(getAllByText('Required. Tap to pick or create a ledger.').length).toBeGreaterThan(0);
    getSpy.mockRestore();
  });

  it('renders EntryScreen with native decimal input and Advanced split controls', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            { id: 2, name: 'Food Expense', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/tags') {
        return { data: { data: [{ name: 'groceries', count: 3 }] } } as any;
      }
      return { data: [] } as any;
    });

    const { getByPlaceholderText, getByRole, getByText, queryByLabelText, queryByText } = wrap(
      <EntryScreen mode="create" />,
    );

    await waitFor(() => expect(getByPlaceholderText('0.00')).toBeTruthy());
    expect(queryByLabelText('Delete last digit')).toBeNull();
    expect(getByText('Quick entry')).toBeTruthy();
    expect(getByText('Expense')).toBeTruthy();
    expect(getByText('Income')).toBeTruthy();
    expect(queryByText('Move money')).toBeNull();
    expect(getByText('+ Tags')).toBeTruthy();
    expect(getByRole('button', { name: 'Save & another' })).toBeTruthy();
    expect(getByRole('button', { name: 'Record entry' })).toBeTruthy();

    fireEvent.press(getByRole('tab', { name: 'Journal' }));
    await waitFor(() => expect(getByText('Add posting')).toBeTruthy());
    getSpy.mockRestore();
  });

  it('renders Money on a single auto-fitting line and ListItem with proper horizontal padding', async () => {
    const { getByText, getByRole } = wrap(
      <>
        <Money value={52745940n} size="display" />
        <ListItem title="Insights" icon="sparkles-outline" onPress={() => {}} />
      </>,
    );

    await waitFor(() => {
      const amount = getByText('₹5,27,459.40');
      expect(amount.props.numberOfLines).toBe(1);
      expect(amount.props.adjustsFontSizeToFit).toBe(true);
      const rowButton = getByRole('button', { name: 'Insights' });
      const rowView = rowButton.find(
        (node: { props?: { style?: unknown } }) => (StyleSheet.flatten(node.props?.style as any)?.minHeight ?? 0) >= 60,
      );
      expect(StyleSheet.flatten(rowView.props.style).paddingHorizontal).toBe(space.lg);
    });
  });

  it('selects accounts listed at the end of AccountPickerSheet "ALL" section without clipping hits', async () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      id: i + 1,
      name: `Account ${i + 1}`,
      type:
        i < 10
          ? 'ASSET'
          : i < 18
            ? 'LIABILITY'
            : i < 25
              ? 'INCOME'
              : i < 40
                ? 'EXPENSE'
                : 'EQUITY',
      subType: i < 10 ? 'Savings' : i < 18 ? 'Credit Card' : i < 25 ? 'Salary' : i < 40 ? 'Food' : 'Capital',
      balance: '1000',
    }));
    const onPick = jest.fn();
    const { getByText, getByRole } = wrap(
      <AccountPickerSheet
        visible
        accounts={many}
        title="Pick account"
        onClose={() => {}}
        onPick={onPick}
        onCreate={async () => null}
      />,
    );

    await waitFor(() => expect(getByText('Account 45')).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Expense' }));
    fireEvent.press(getByRole('button', { name: 'All' }));
    await waitFor(() => expect(getByText('Account 45')).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Account 45' }));
    expect(onPick).toHaveBeenCalledWith(many[44]);
  });

  it('updates EntryScreen amount smoothly across typed digits and quick amount chips', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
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

    const { getByPlaceholderText, getByText } = wrap(<EntryScreen mode="create" />);
    const input = await waitFor(() => getByPlaceholderText('0.00'));
    fireEvent.changeText(input, '1250');
    await waitFor(() => expect(getByPlaceholderText('0.00').props.value).toBe('1250'));

    fireEvent.press(getByText('+₹500'));
    await waitFor(() => expect(getByPlaceholderText('0.00').props.value).toBe('1750'));
    getSpy.mockRestore();
  });

  it('configures numeric/amount TextFields without text-class flags or autofill', () => {
    const { getByPlaceholderText } = wrap(
      <TextField label="Amount" placeholder="0.00" keyboardType="decimal-pad" amount />,
    );
    const input = getByPlaceholderText('0.00');
    expect(input.props.autoCorrect).toBeUndefined();
    expect(input.props.spellCheck).toBe(false);
    expect(input.props.autoCapitalize).toBe('none');
    expect(input.props.autoComplete).toBe('off');
    expect(input.props.importantForAutofill).toBe('no');
    expect(input.props.disableFullscreenUI).toBe(true);
  });

  it('disables autocorrect, spellcheck and capitalisation on email TextFields', () => {
    const { getByPlaceholderText } = wrap(
      <TextField label="Email" placeholder="name@example.com" keyboardType="email-address" />,
    );
    const input = getByPlaceholderText('name@example.com');
    expect(input.props.autoCorrect).toBe(false);
    expect(input.props.spellCheck).toBe(false);
    expect(input.props.autoCapitalize).toBe('none');
  });

  it('scrolls a focused TextField above the virtual keyboard when hidden underneath it', async () => {
    const originalMeasure = View.prototype.measureInWindow;
    View.prototype.measureInWindow = function (cb: (x: number, y: number, w: number, h: number) => void) {
      const testID = (this as { props?: { testID?: string } })?.props?.testID;
      if (typeof testID === 'string' && testID.startsWith('pad-')) {
        cb(0, 60, 400, 760);
      } else {
        cb(16, 680, 368, 60);
      }
    };

    let capturedHandler: ((event: { endCoordinates: { height: number; screenY: number } }) => void) | null = null;
    const addListenerSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: any) => {
      if (event === 'keyboardWillShow' || event === 'keyboardDidShow') {
        capturedHandler = fn;
      }
      return { remove: jest.fn() };
    }) as any);

    const scrollToMock = jest.fn();

    function Harness() {
      const scrollRef = useRef({ scrollTo: scrollToMock });
      const { viewportRef, extraPaddingBottom, contextValue } = useKeyboardScrollHost({
        scrollRef,
        getScrollY: () => 40,
      });
      return (
        <View ref={viewportRef} testID={`pad-${extraPaddingBottom}`}>
          <KeyboardScrollProvider value={contextValue}>
            <TextField placeholder="Target field" />
          </KeyboardScrollProvider>
        </View>
      );
    }

    const { getByPlaceholderText, getByTestId } = wrap(<Harness />);
    const input = getByPlaceholderText('Target field');

    await act(async () => {
      capturedHandler?.({ endCoordinates: { height: 300, screenY: 520 } });
      fireEvent(input, 'focus');
    });

    await waitFor(() => expect(getByTestId('pad-332')).toBeTruthy());
    await waitFor(() => expect(scrollToMock).toHaveBeenCalledWith({ y: 288, animated: true }));

    // Repeated keyboard events (or <=3px Android jitter) should not trigger state churn loops
    let rendersBefore = 0;
    const TrackedHarness = () => {
      rendersBefore += 1;
      return <Harness />;
    };
    wrap(<TrackedHarness />);
    const baseline = rendersBefore;
    await act(async () => {
      for (let i = 0; i < 60; i += 1) {
        capturedHandler?.({ endCoordinates: { height: 300 + (i % 2), screenY: 520 + (i % 2) } });
      }
    });
    expect(rendersBefore - baseline).toBeLessThanOrEqual(2);

    addListenerSpy.mockRestore();
    View.prototype.measureInWindow = originalMeasure;
  });

  it('tracks child swipe lock in swipeCoordinator and renders SwipeDeck', () => {
    lockParentSwipe(500);
    expect(isParentSwipeLocked()).toBe(true);

    const { getByText } = wrap(
      <SwipeDeck onSwipeLeft={jest.fn()} onSwipeRight={jest.fn()}>
        <Button label="Deck child" onPress={jest.fn()} />
      </SwipeDeck>,
    );
    expect(getByText('Deck child')).toBeTruthy();
  });

  it('fires calibrated Android Vibration pulses for haptics and respects enable toggle', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const vibrateSpy = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});

    setHapticsEnabled(true);
    await selectionHaptic();
    await impactHaptic();
    expect(vibrateSpy).toHaveBeenCalledTimes(2);

    vibrateSpy.mockClear();
    setHapticsEnabled(false);
    await selectionHaptic();
    expect(vibrateSpy).not.toHaveBeenCalled();

    setHapticsEnabled(true);
    vibrateSpy.mockRestore();
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  it('renders upgraded ribbon/node line charts, capsule bars, pill histogram, and progress rings', () => {
    const { getAllByLabelText, getByText } = wrap(
      <>
        <ChartLine
          variant="ribbon"
          data={[
            { label: 'Jan', value: 1000 },
            { label: 'Feb', value: 1500 },
            { label: 'Mar', value: 2200 },
          ]}
        />
        <ChartLine
          variant="nodes"
          data={[
            { label: 'Jan', value: 1200 },
            { label: 'Feb', value: 1100 },
            { label: 'Mar', value: 1674 },
          ]}
        />
        <ChartBars
          data={[
            { label: 'Jan', income: 4000, expense: 2500 },
            { label: 'Feb', income: 4500, expense: 2100 },
          ]}
        />
        <ChartPillHistogram
          data={[
            { label: 'Mon', value: 100 },
            { label: 'Tue', value: 420 },
          ]}
          showLabels
        />
        <ChartRingsRow
          items={[
            { key: '1', label: 'Food', valueLabel: '₹6.2K', progress: 0.62, onPress: jest.fn() },
            { key: '2', label: 'Rent', valueLabel: '₹20K', progress: 1 },
          ]}
        />
      </>,
    );

    expect(getAllByLabelText(/Line chart with 3 points/)).toHaveLength(2);
    expect(getByText('Tap bars to inspect')).toBeTruthy();
    expect(getByText('Mon')).toBeTruthy();
    expect(getByText('Food')).toBeTruthy();
    expect(getByText('62%')).toBeTruthy();
    expect(getByText('₹6.2K')).toBeTruthy();
  });

  it('renders transaction SourceBadge pills and hides MANUAL unless showManual is set', () => {
    const { getByText, queryByText } = wrap(
      <>
        <SourceBadge source="MANUAL" />
        <SourceBadge source="AUTOMATION" />
        <SourceBadge source="RECURRING" />
      </>,
    );
    expect(queryByText('Manual')).toBeNull();
    expect(getByText('Automation')).toBeTruthy();
    expect(getByText('Recurring')).toBeTruthy();
  });

  it('renders ChoiceCard, StepProgress, and StaggerView interactions cleanly', () => {
    const onSelectCard = jest.fn();
    const onSelectStep = jest.fn();
    const { getByText, getByRole } = wrap(
      <StaggerView index={1}>
        <StepProgress
          steps={[
            { id: 'look', label: 'Look', icon: 'color-palette-outline' },
            { id: 'comfort', label: 'Comfort', icon: 'resize-outline' },
          ]}
          currentIndex={1}
          onSelectStep={onSelectStep}
        />
        <ChoiceCard
          title="Compact layout"
          subtitle="Fit more rows on screen"
          badge="Dense"
          icon="contract-outline"
          selected
          onPress={onSelectCard}
        />
      </StaggerView>,
    );

    expect(getByText('Compact layout')).toBeTruthy();
    expect(getByText('Dense')).toBeTruthy();
    fireEvent.press(getByRole('button', { name: 'Compact layout' }));
    expect(onSelectCard).toHaveBeenCalled();

    fireEvent.press(getByRole('button', { name: 'Step 1: Look' }));
    expect(onSelectStep).toHaveBeenCalledWith(0);
  });

  it('opens InfoButton explanation sheet with updated example from both InfoButton and SectionHeader', async () => {
    const { getByRole, getByText } = wrap(
      <>
        <SectionHeader title="Group posting" info="myPostingAccount" />
        <InfoButton topic="crossNet" size="xs" />
        <PortalHost />
      </>,
    );

    fireEvent.press(getByRole('button', { name: 'About Cross-net settlement' }));
    await waitFor(() => expect(getByText('Cross-net settlement')).toBeTruthy());
    expect(getByText(/A owes B ₹100 and B owes C ₹200/)).toBeTruthy();

    fireEvent.press(getByRole('button', { name: 'Got it' }));

    fireEvent.press(getByRole('button', { name: 'About My posting account' }));
    await waitFor(() => expect(getByText('My posting account')).toBeTruthy());
    expect(getByText(/Expense, Asset, Liability, and Income category accounts differ per entry/)).toBeTruthy();
  });

  it('propagates flex layout onto Pressable Card wrapper and centers EmptyState CTA', async () => {
    const { getByTestId, getByRole } = wrap(
      <>
        <View testID="row" style={{ flexDirection: 'row' }}>
          <Card onPress={() => {}} style={{ flex: 1 }}>
            <View />
          </Card>
          <Card onPress={() => {}} style={{ flex: 1 }}>
            <View />
          </Card>
        </View>
        <View testID="choice-row" style={{ flexDirection: 'row' }}>
          <ChoiceCard title="Cloud API" subtitle="Online" icon="cloud-outline" onPress={() => {}} style={{ flex: 1 }} />
          <ChoiceCard title="Offline AI" subtitle="Local" icon="phone-portrait-outline" onPress={() => {}} style={{ flex: 1 }} />
        </View>
        <EmptyState title="Empty" actionLabel="Create rule" onAction={() => {}} />
      </>,
    );

    await waitFor(() => {
      const row = getByTestId('row');
      const cardWrappers = row.children as any[];
      expect(cardWrappers).toHaveLength(2);
      expect(StyleSheet.flatten(cardWrappers[0].props.style).flex).toBe(1);
      expect(StyleSheet.flatten(cardWrappers[1].props.style).flex).toBe(1);

      const choiceRow = getByTestId('choice-row');
      const choiceWrappers = choiceRow.children as any[];
      expect(choiceWrappers).toHaveLength(2);
      expect(StyleSheet.flatten(choiceWrappers[0].props.style).flex).toBe(1);
      expect(StyleSheet.flatten(choiceWrappers[1].props.style).flex).toBe(1);

      const ctaBtn = getByRole('button', { name: 'Create rule' });
      let node: any = ctaBtn.parent;
      let alignSelf: string | undefined;
      while (node) {
        const flat = StyleSheet.flatten(node.props?.style);
        if (flat?.alignSelf) {
          alignSelf = flat.alignSelf;
          break;
        }
        node = node.parent;
      }
      expect(alignSelf).toBe('center');
    });
  });

  it('shares a single Keyboard.addListener pair across hosts and skips listeners for closed Sheets', async () => {
    const showHandlers: Array<(event: { endCoordinates: { height: number; screenY: number } }) => void> = [];
    const hideHandlers: Array<() => void> = [];
    const addListenerSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, fn: any) => {
      if (event === 'keyboardWillShow' || event === 'keyboardDidShow') showHandlers.push(fn);
      if (event === 'keyboardWillHide' || event === 'keyboardDidHide') hideHandlers.push(fn);
      return { remove: jest.fn() };
    }) as any);
    const consoleErrSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      // Closed sheets must not subscribe to native Keyboard events
      const closedTree = wrap(
        <Sheet visible={false} onClose={() => {}} title="Closed sheet">
          <TextField placeholder="Hidden" />
        </Sheet>,
      );
      expect(addListenerSpy).not.toHaveBeenCalled();
      closedTree.unmount();

      function MultiHost() {
        const ref1 = useRef(null);
        const ref2 = useRef(null);
        useKeyboardScrollHost({ scrollRef: ref1 });
        useKeyboardScrollHost({ scrollRef: ref2 });
        useKeyboardMetrics(true);
        return (
          <Sheet visible onClose={() => {}} title="Open sheet">
            <TextField placeholder="Sheet field" />
          </Sheet>
        );
      }

      const openTree = wrap(<MultiHost />);
      expect(showHandlers).toHaveLength(1);
      expect(hideHandlers).toHaveLength(1);

      await act(async () => {
        for (let i = 0; i < 65; i += 1) {
          showHandlers[0]?.({ endCoordinates: { height: 290 + (i % 2), screenY: 540 + (i % 2) } });
          if (i % 10 === 0) hideHandlers[0]?.();
        }
      });

      const loopErrors = consoleErrSpy.mock.calls.filter((args) =>
        String(args[0] ?? '').includes('Maximum update depth exceeded'),
      );
      expect(loopErrors).toHaveLength(0);
      openTree.unmount();
    } finally {
      addListenerSpy.mockRestore();
      consoleErrSpy.mockRestore();
    }
  });

  it('renders Material 3 primary tabs and outlined segmented variants and handles selection', async () => {
    const onTabChange = jest.fn();
    const onSegChange = jest.fn();
    const { getByRole } = wrap(
      <>
        <SegmentedControl
          variant="tabs"
          value="LEDGER"
          onChange={onTabChange}
          accessibilityLabel="Activity tabs"
          options={[
            { value: 'LEDGER', label: 'Ledger' },
            { value: 'DRAFTS', label: 'Drafts', count: 2 },
          ]}
        />
        <SegmentedControl
          variant="segmented"
          value="comfortable"
          onChange={onSegChange}
          accessibilityLabel="Density choices"
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </>,
    );

    await waitFor(() => expect(getByRole('tab', { name: 'Drafts, 2' })).toBeTruthy());
    fireEvent.press(getByRole('tab', { name: 'Drafts, 2' }));
    expect(onTabChange).toHaveBeenCalledWith('DRAFTS');

    fireEvent.press(getByRole('tab', { name: 'Compact' }));
    expect(onSegChange).toHaveBeenCalledWith('compact');
  });

  it('caps combined text scaling, dampens display headings, and preserves minimum readable floor', () => {
    const scaleSpy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
    try {
      const bodyStandard = computeScaledFontMetrics(typeScale.body, {
        screenWidth: 390,
        userScale: 1,
      });
      expect(bodyStandard.fontSize).toBe(14);
      expect(bodyStandard.lineHeight).toBe(20);

      // Extreme OS scale (2.0) + Large preset: body respects clamp while display heading is dampened
      scaleSpy.mockReturnValue(2);
      const bodyLarge = computeScaledFontMetrics(typeScale.body, {
        screenWidth: 390,
        userScale: 1.08,
        maxMultiplier: 1.28,
      });
      const displayLarge = computeScaledFontMetrics(typeScale.display, {
        screenWidth: 390,
        userScale: 1.08,
        maxMultiplier: 1.28,
      });
      expect(bodyLarge.fontSize).toBe(17.9);
      expect(displayLarge.fontSize).toBeLessThan(30 * 1.15);

      // Small 320dp screen never pushes eyebrow below readable 10.5px floor
      scaleSpy.mockReturnValue(1);
      const narrowEyebrow = computeScaledFontMetrics(typeScale.eyebrow, {
        screenWidth: 320,
        userScale: 0.93,
      });
      expect(narrowEyebrow.fontSize).toBeGreaterThanOrEqual(10.5);
    } finally {
      scaleSpy.mockRestore();
    }
  });

  it('renders ProgressBar, Fab, and Dialog with accessible roles and GPU-safe layout transitions', async () => {
    const onFab = jest.fn();
    const { getByRole } = wrap(
      <>
        <ProgressBar value={0.65} />
        <Fab label="Quick add" onPress={onFab} />
      </>,
    );

    await waitFor(() => {
      const bar = getByRole('progressbar');
      expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 65 });
      fireEvent(bar, 'layout', { nativeEvent: { layout: { width: 200, height: 8 } } });
      expect(bar.props.accessibilityValue.now).toBe(65);
    });

    fireEvent.press(getByRole('button', { name: 'Quick add' }));
    expect(onFab).toHaveBeenCalledTimes(1);

    const onDialogAction = jest.fn();
    const dialogTree = wrap(
      <Dialog
        visible
        title="Confirm update"
        message="Changes apply across devices."
        onClose={() => {}}
        actions={[{ label: 'Apply', variant: 'filled', onPress: onDialogAction }]}
      />,
    );

    await waitFor(() => expect(dialogTree.getByText('Confirm update')).toBeTruthy());
    fireEvent.press(dialogTree.getByRole('button', { name: 'Apply' }));
    expect(onDialogAction).toHaveBeenCalledTimes(1);
  });

  it('renders ReceiptPreviewModal with accessible share and close actions', async () => {
    const onShare = jest.fn();
    const onClose = jest.fn();
    const { getByRole, getByText } = wrap(
      <ReceiptPreviewModal
        visible
        uri="file:///receipt.jpg"
        title="dinner-receipt.jpg"
        onShare={onShare}
        onClose={onClose}
      />,
    );

    await waitFor(() => expect(getByText('dinner-receipt.jpg')).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'Share receipt' }));
    expect(onShare).toHaveBeenCalledTimes(1);
    fireEvent.press(getByRole('button', { name: 'Close preview' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('controls FloatingAiButton visibility across routes and navigates to /ai-agent on tap', async () => {
    // Only Home keeps the floating AI orb; tabs with their own FAB and dense screens hide it.
    expect(shouldShowFloatingAi('/', true, false)).toBe(true);
    expect(shouldShowFloatingAi('/', true, false, true)).toBe(false);
    expect(shouldShowFloatingAi('/transactions', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/accounts', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/investments', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/debts', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/plan', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/settings', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/splits', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/recurring', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/reports', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/analytics', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/trash', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/notifications', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/settings/data-backup', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/reconcile', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/ai-agent', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/add-transaction', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/auth/login', true, false)).toBe(false);
    expect(shouldShowFloatingAi('/', false, false)).toBe(false);
    expect(shouldShowFloatingAi('/', true, true)).toBe(false);

    mockPush.mockClear();
    const authSpy = jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      token: 'test-token',
      isLocalMode: false,
    } as any);
    try {
      const { getByRole } = wrap(<FloatingAiButton />);
      await waitFor(() => expect(getByRole('button', { name: 'Ask fynd.money AI' })).toBeTruthy());
      fireEvent.press(getByRole('button', { name: 'Ask fynd.money AI' }));
      expect(mockPush).toHaveBeenCalledWith('/ai-agent');
    } finally {
      authSpy.mockRestore();
    }
  });

  it('hides Fab and FabMenu when floating actions are suppressed while searching or typing', async () => {
    function Harness({ searching }: { searching: boolean }) {
      useSuppressFloatingActions(searching);
      return (
        <>
          <Fab label="Add entry" onPress={() => {}} />
          <FabMenu
            label="Quick add"
            actions={[{ label: 'Expense', icon: 'remove-outline', onPress: () => {} }]}
          />
        </>
      );
    }

    const { queryByRole, rerender } = wrap(<Harness searching={false} />);
    await waitFor(() => {
      expect(queryByRole('button', { name: 'Add entry' })).toBeTruthy();
      expect(queryByRole('button', { name: 'Quick add' })).toBeTruthy();
    });

    rerender(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
          <ThemeProvider>
            <SnackbarProvider>
              <AlertProvider>
                <PortalHost />
                <Harness searching />
              </AlertProvider>
            </SnackbarProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(queryByRole('button', { name: 'Add entry' })).toBeNull();
      expect(queryByRole('button', { name: 'Quick add' })).toBeNull();
    });

    expect(floatingClearance.stack).toBeGreaterThanOrEqual(96);
    expect(floatingClearance.tab).toBeGreaterThanOrEqual(96);
  });

  it('wraps ChipRow at 360px or 200% font scale and allows 2-line AppBar titles', async () => {
    const scaleSpy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
    try {
      expect(shouldWrapChips(1, 412)).toBe(false);
      expect(shouldWrapChips(1, 360)).toBe(true);
      expect(shouldWrapChips(2.0, 412)).toBe(true);

      scaleSpy.mockReturnValue(2.0);
      expect(shouldWrapChips(1, 412)).toBe(true);
      const { getByText } = wrap(
        <>
          <AppBar title="Very Long Account Management Heading That Must Wrap" />
          <ChipRow>
            <Chip label="All" compact />
            <Chip label="Income" compact />
            <Chip label="Expense" compact />
          </ChipRow>
          <Money value={123456789n} size="title" />
        </>,
      );

      await waitFor(() => {
        const heading = getByText('Very Long Account Management Heading That Must Wrap');
        expect(heading.props.numberOfLines).toBe(2);
      });
    } finally {
      scaleSpy.mockRestore();
    }
  });

  it('renders SwipeableRow with rowKey recycling and Sheet with modal accessibility', async () => {
    const onDelete = jest.fn();
    const rowTree = wrap(
      <SwipeableRow
        rowKey={1}
        actions={[{ label: 'Delete', icon: 'trash-outline', tone: '#EF4444', onPress: onDelete }]}
      >
        <View accessibilityLabel="Row 1" />
      </SwipeableRow>,
    );
    await waitFor(() => expect(rowTree.getByLabelText('Row 1')).toBeTruthy());

    rowTree.rerender(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
          <ThemeProvider>
            <SwipeableRow
              rowKey={2}
              actions={[{ label: 'Delete', icon: 'trash-outline', tone: '#EF4444', onPress: onDelete }]}
            >
              <View accessibilityLabel="Row 2" />
            </SwipeableRow>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    await waitFor(() => expect(rowTree.getByLabelText('Row 2')).toBeTruthy());

    const sheetTree = wrap(
      <Sheet visible onClose={() => {}} title="Filter">
        <View accessibilityLabel="Filter body" />
      </Sheet>,
    );
    await waitFor(() => expect(sheetTree.getByLabelText('Drag down to close')).toBeTruthy());
    expect(sheetTree.getByText('Filter')).toBeTruthy();
  });

  it('keeps Hermes bundle uncompressed for mmap and runs Android widget bridge off the JS/module thread', () => {
    const mobileRoot = path.resolve(__dirname, '..', '..');
    const compressionPlugin = fs.readFileSync(
      path.join(mobileRoot, 'plugins', 'withAndroidRemoveBundleCompression.js'),
      'utf8',
    );
    const widgetPlugin = fs.readFileSync(
      path.join(mobileRoot, 'plugins', 'withAndroidWidgets.js'),
      'utf8',
    );
    const metroCfg = fs.readFileSync(path.join(mobileRoot, 'metro.config.js'), 'utf8');

    expect(compressionPlugin).toContain('noCompress += ["bundle"]');
    expect(widgetPlugin).toContain('Executors.newSingleThreadExecutor()');
    expect(widgetPlugin).toContain('ioExecutor.execute');
    expect(metroCfg).toContain('experimentalImportSupport: true');
  });

  it('computes grouped card radii and renders GroupedItem rows cleanly', async () => {
    expect(groupPosition(0, 1)).toBe('single');
    expect(groupPosition(0, 3)).toBe('first');
    expect(groupPosition(1, 3)).toBe('middle');
    expect(groupPosition(2, 3)).toBe('last');

    const middleRadii = groupRadiusStyle('middle');
    expect(middleRadii.borderTopLeftRadius).toBe(0);
    expect(middleRadii.borderBottomLeftRadius).toBe(0);

    const { getByLabelText } = wrap(
      <>
        <GroupedItem position="first">
          <View accessibilityLabel="Grouped row 1" />
        </GroupedItem>
        <GroupedItem position="last">
          <View accessibilityLabel="Grouped row 2" />
        </GroupedItem>
      </>,
    );
    await waitFor(() => {
      expect(getByLabelText('Grouped row 1')).toBeTruthy();
      expect(getByLabelText('Grouped row 2')).toBeTruthy();
    });
  });

  it('supports searchable MultiSelectField selection and Apply footer', async () => {
    const onChange = jest.fn();
    const { getByText, getByRole } = wrap(
      <MultiSelectField
        label="Categories"
        values={[]}
        options={[
          { value: 'food', label: 'Food & Dining' },
          { value: 'rent', label: 'Rent' },
          { value: 'travel', label: 'Travel' },
        ]}
        onChange={onChange}
        placeholder="All categories"
      />,
    );

    await waitFor(() => expect(getByText('All categories')).toBeTruthy());
    fireEvent.press(getByRole('button', { name: 'All categories' }));

    await waitFor(() => expect(getByText('Food & Dining')).toBeTruthy());
    fireEvent.press(getByText('Food & Dining'));
    fireEvent.press(getByText('Rent'));

    await waitFor(() => expect(getByText('Apply (2)')).toBeTruthy());
    fireEvent.press(getByText('Apply (2)'));
    expect(onChange).toHaveBeenCalledWith(['food', 'rent']);
  });

  it('encodes multimodal image attachments across Gemini, OpenAI, and Anthropic', async () => {
    const originalFetch = global.fetch;
    const mockFetch = jest.fn();
    global.fetch = mockFetch as any;

    const sampleMsg = {
      role: 'user' as const,
      content: 'Log this bill',
      images: [{ uri: 'file:///receipt.jpg', mimeType: 'image/jpeg', base64: 'YWJj' }],
    };

    try {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Saved' }] } }] }),
      });
      await callCloudProviderDirect({ provider: 'gemini', apiKey: 'test-key', messages: [sampleMsg] });
      const gemBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(gemBody.contents[0].parts).toEqual([
        { text: 'Log this bill' },
        { inlineData: { mimeType: 'image/jpeg', data: 'YWJj' } },
      ]);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'Done' } }] }),
      });
      await callCloudProviderDirect({ provider: 'openai', apiKey: 'sk-test', messages: [sampleMsg] });
      const oaiBody = JSON.parse(mockFetch.mock.calls[1][1].body);
      expect(oaiBody.messages[0].content).toEqual([
        { type: 'text', text: 'Log this bill' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,YWJj' } },
      ]);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ content: [{ type: 'text', text: 'Reviewed' }] }),
      });
      await callCloudProviderDirect({ provider: 'anthropic', apiKey: 'ant-test', messages: [sampleMsg] });
      const antBody = JSON.parse(mockFetch.mock.calls[2][1].body);
      expect(antBody.messages[0].content).toEqual([
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'YWJj' } },
        { type: 'text', text: 'Log this bill' },
      ]);

      // OpenRouter text-only model automatically falls back to a vision-capable model
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          text: async () => JSON.stringify({ error: { message: 'No endpoints found that support image input' } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: [
              {
                id: 'google/gemini-2.0-flash-exp:free',
                architecture: { input_modalities: ['text', 'image'] },
                supported_parameters: ['tools'],
                pricing: { prompt: '0' },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ choices: [{ message: { content: 'Receipt parsed' } }] }),
        });

      const recovered = await callCloudProviderDirect({
        provider: 'openai_compatible',
        apiKey: 'or-test',
        model: 'llama-3.3-70b-versatile:free',
        baseUrl: 'https://openrouter.ai/api/v1',
        messages: [sampleMsg],
      });
      expect(recovered.model).toBe('google/gemini-2.0-flash-exp:free');
      expect(recovered.text).toBe('Receipt parsed');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('opens 2-leg DRAFT entries in normal Quick entry mode with Save draft and Save & post', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            { id: 2, name: 'Food Expense', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/42') {
        return {
          data: {
            id: 42,
            description: 'Coffee Shop',
            date: '2026-12-12T00:00:00.000Z',
            status: 'DRAFT',
            source: 'MCP',
            tags: [],
            splits: [
              { id: 1, accountId: 2, amount: '24000', account: { id: 2, name: 'Food Expense', type: 'EXPENSE' } },
              { id: 2, accountId: 1, amount: '-24000', account: { id: 1, name: 'HDFC Bank', type: 'ASSET' } },
            ],
          },
        } as any;
      }
      return { data: [] } as any;
    });
    const putSpy = jest.spyOn(api, 'put').mockResolvedValue({ data: { id: 42, status: 'COMPLETED' } } as any);

    try {
      const { getByDisplayValue, getByRole, queryByText } = wrap(
        <EntryScreen mode="edit" transactionId={42} />,
      );

      await waitFor(() => expect(getByDisplayValue('240')).toBeTruthy());
      expect(getByDisplayValue('Coffee Shop')).toBeTruthy();
      expect(queryByText('Add posting')).toBeNull();
      expect(getByRole('button', { name: 'Save draft' })).toBeTruthy();
      expect(getByRole('button', { name: 'Save & post' })).toBeTruthy();

      fireEvent.changeText(getByDisplayValue('240'), '250');
      fireEvent.press(getByRole('button', { name: 'Save & post' }));

      await waitFor(() => expect(putSpy.mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(putSpy.mock.calls[0][0]).toBe('/transactions/42');
      expect(putSpy.mock.calls[1][0]).toBe('/transactions/42/approve');
    } finally {
      getSpy.mockRestore();
      putSpy.mockRestore();
    }
  });

  it('resolves selected -outline icons to filled glyphs safely', () => {
    const glyphMap = { wallet: 1, 'wallet-outline': 1, 'custom-only-outline': 1 };
    expect(resolveSelectedIcon('wallet-outline', false, glyphMap)).toBe('wallet-outline');
    expect(resolveSelectedIcon('wallet-outline', true, glyphMap)).toBe('wallet');
    expect(resolveSelectedIcon('custom-only-outline', true, glyphMap)).toBe('custom-only-outline');
    expect(resolveSelectedIcon('wallet-outline', true)).toBe('wallet');
  });

  it('applies optimistic delete updates immediately and rolls back on failure', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 30_000 }, mutations: { retry: false, gcTime: 0 } },
    });
    const sampleRows = [
      { id: 1, description: 'Coffee', date: '2026-12-12', splits: [], status: 'COMPLETED' },
      { id: 2, description: 'Lunch', date: '2026-12-12', splits: [], status: 'COMPLETED' },
    ];
    client.setQueryData(['transactions', 'COMPLETED', 200], sampleRows);

    let rejectDelete: ((err: Error) => void) | undefined;
    const delSpy = jest.spyOn(api, 'delete').mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectDelete = reject;
        }),
    );

    let triggerDelete!: (id: number) => void;
    function Harness() {
      const del = useDeleteTransaction();
      triggerDelete = (id) => del.mutate(id);
      return null;
    }

    const view = render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );

    try {
      act(() => {
        triggerDelete(1);
      });

      await waitFor(() => {
        const cached = client.getQueryData<Array<{ id: number }>>(['transactions', 'COMPLETED', 200]);
        expect(cached?.map((r) => r.id)).toEqual([2]);
      });

      await waitFor(() => expect(delSpy).toHaveBeenCalledWith('/transactions/1'));

      act(() => {
        rejectDelete?.(new Error('Network down'));
      });

      await waitFor(() => {
        const rolledBack = client.getQueryData<Array<{ id: number }>>(['transactions', 'COMPLETED', 200]);
        expect(rolledBack?.map((r) => r.id)).toEqual([1, 2]);
      });
    } finally {
      rejectDelete?.(new Error('cleanup'));
      view.unmount();
      delSpy.mockRestore();
      client.clear();
    }
  });

  it('supports any two ledgers in Quick entry Transfer mode and shows computed avg investment price', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            {
              id: 2,
              name: 'Nifty 50 Index',
              type: 'ASSET',
              subType: 'mutual-fund',
              balance: '100000',
              units: 10,
              averageBuyPrice: 10000,
            },
            { id: 3, name: 'Food Expense', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/tags') {
        return { data: { data: [] } } as any;
      }
      return { data: [] } as any;
    });

    const { getAllByText, getByPlaceholderText, getByRole, getByText } = wrap(<EntryScreen mode="create" />);
    await waitFor(() => expect(getByText('Transfer')).toBeTruthy());

    fireEvent.press(getByText('Transfer'));
    await waitFor(() => expect(getByText('FROM LEDGER')).toBeTruthy());
    expect(getByText('TO LEDGER')).toBeTruthy();

    fireEvent.press(getAllByText('Nifty 50 Index')[0]);
    await waitFor(() => expect(getByPlaceholderText('0.0000')).toBeTruthy());

    fireEvent.changeText(getByPlaceholderText('0.00'), '2000');
    fireEvent.changeText(getByPlaceholderText('0.0000'), '10');

    await waitFor(() => {
      expect(getByText(/Trade price: ₹200\.00\/unit · New avg purchase price: ₹150\.00\/unit/)).toBeTruthy();
    });

    // Switching to Journal and back to Quick entry between balance accounts works seamlessly
    fireEvent.press(getByRole('tab', { name: 'Journal' }));
    await waitFor(() => expect(getByText('Add posting')).toBeTruthy());
    fireEvent.press(getByRole('tab', { name: 'Quick entry' }));
    await waitFor(() => expect(getByText('TO LEDGER')).toBeTruthy());
    getSpy.mockRestore();
  });

  it('renders non-editable computed purchase price from amount and quantity in CategoryAccountFields', async () => {
    const onChange = jest.fn();
    const onOpeningChange = jest.fn();
    const { getByLabelText } = wrap(
      <CategoryAccountFields
        type="ASSET"
        subType="mutual-fund"
        terms={{ ...EMPTY_CATEGORY_TERMS, units: '20' }}
        onChange={onChange}
        openingBalance="3000"
        onOpeningBalanceChange={onOpeningChange}
      />,
    );

    const priceField = getByLabelText('Purchase price / unit (computed)');
    expect(priceField.props.editable).toBe(false);
    expect(priceField.props.value).toBe('150.00');

    const amountField = getByLabelText('Invested amount');
    fireEvent.changeText(amountField, '4000');
    expect(onOpeningChange).toHaveBeenCalledWith('4000');
  });

  it('displays before and after field changes in EntryScreen history sheet', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'HDFC Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            { id: 2, name: 'Dining', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/77') {
        return {
          data: {
            id: 77,
            description: 'Team dinner',
            date: '2026-12-12',
            status: 'COMPLETED',
            tags: ['work'],
            splits: [
              { id: 10, accountId: 1, amount: '-50000', account: { id: 1, name: 'HDFC Bank', type: 'ASSET' } },
              { id: 11, accountId: 2, amount: '50000', account: { id: 2, name: 'Dining', type: 'EXPENSE' } },
            ],
          },
        } as any;
      }
      if (url === '/transactions/77/history') {
        return {
          data: [
            {
              id: 2,
              action: 'UPDATE',
              actor: 'USER',
              createdAt: '2026-12-12T10:15:00.000Z',
              before: {
                description: 'Lunch',
                splits: [
                  { accountId: 1, amount: '-25000', units: null },
                  { accountId: 2, amount: '25000', units: null },
                ],
              },
              after: {
                description: 'Team dinner',
                splits: [
                  { accountId: 1, amount: '-50000', units: null },
                  { accountId: 2, amount: '50000', units: null },
                ],
              },
              user: { name: 'Subin' },
            },
          ],
        } as any;
      }
      if (url === '/transactions/tags') {
        return { data: { data: [] } } as any;
      }
      return { data: [] } as any;
    });

    const { getByLabelText, getByText } = wrap(<EntryScreen mode="edit" transactionId={77} />);
    await waitFor(() => expect(getByLabelText('More actions')).toBeTruthy());

    fireEvent.press(getByLabelText('More actions'));
    await waitFor(() => expect(getByText('Edit history')).toBeTruthy());
    fireEvent.press(getByText('Edit history'));
    await waitFor(() => expect(getByText('Edited')).toBeTruthy());
    expect(getByText('Lunch')).toBeTruthy();
    expect(getByText('Team dinner')).toBeTruthy();
    expect(getByText(/HDFC Bank: -₹250\.00/)).toBeTruthy();
    expect(getByText(/Dining: \+₹500\.00/)).toBeTruthy();
    getSpy.mockRestore();
  });

  it('Screen renders top-left back button inside tabs when onBack is provided and hooks Android BackHandler', async () => {
    const prevOs = Platform.OS;
    Platform.OS = 'android';
    let backCallback: (() => boolean) | null = null;
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_ev, cb) => {
      backCallback = cb as () => boolean;
      return { remove: jest.fn() } as unknown as { remove: () => void };
    });

    const onBack = jest.fn();
    try {
      const { getByLabelText } = wrap(
        <TabFocusProvider focused>
          <Screen title="Mutual funds" eyebrow="Holdings" onBack={onBack} backLabel="Back to portfolio">
            <View />
          </Screen>
        </TabFocusProvider>,
      );

      await waitFor(() => expect(getByLabelText('Back to portfolio')).toBeTruthy());
      fireEvent.press(getByLabelText('Back to portfolio'));
      expect(onBack).toHaveBeenCalledTimes(1);

      expect(backCallback).not.toBeNull();
      expect(backCallback!()).toBe(true);
      expect(onBack).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
      Platform.OS = prevOs;
    }
  });

  it('SettingsScreen searches across settings and workspace tools and clears cleanly', async () => {
    const authSpy = jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      token: null,
      isLoading: false,
      isLocalMode: true,
      hasCompletedOnboarding: true,
      signIn: jest.fn(),
      signUp: jest.fn(),
      signInLocal: jest.fn(),
      signOut: jest.fn(),
      refreshUser: jest.fn(),
    } as never);

    try {
      const { getByLabelText, getByRole, getByText, queryByText } = wrap(<SettingsScreen />);
      // Hub opens on the anchored Daily rail category with its items visible immediately.
      await waitFor(() => {
        expect(getByText('Everyday')).toBeTruthy();
        expect(getByText('Shared groups & splits')).toBeTruthy();
        expect(getByLabelText('Settings, 9 items')).toBeTruthy();
      });

      const searchInput = getByLabelText('Search settings and tools');
      fireEvent.changeText(searchInput, 'telegram');
      await waitFor(() => {
        expect(getByText('Receipt storage')).toBeTruthy();
        expect(queryByText('Shared groups & splits')).toBeNull();
      });

      fireEvent.press(getByLabelText('Clear settings search'));
      await waitFor(() => expect(getByText('Shared groups & splits')).toBeTruthy());

      fireEvent.press(getByLabelText('Settings, 9 items'));
      await waitFor(() => expect(getByText('Appearance')).toBeTruthy());
    } finally {
      authSpy.mockRestore();
    }
  });

  it('Hub sidebar rail switches live categories without accordions or duplicating Overview buttons', async () => {
    const authSpy = jest.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      token: null,
      isLoading: false,
      isLocalMode: true,
      hasCompletedOnboarding: true,
      signIn: jest.fn(),
      signUp: jest.fn(),
      signInLocal: jest.fn(),
      signOut: jest.fn(),
      refreshUser: jest.fn(),
    } as never);

    try {
      const { getByLabelText, getByRole, getByText, queryByText } = wrap(<SettingsScreen />);
      await waitFor(() => expect(getByText('Shared groups & splits')).toBeTruthy());

      // No duplicated Overview quick-action shortcut row inside Hub.
      expect(queryByText('AI Chat')).toBeNull();
      expect(queryByText('Split bill')).toBeNull();

      // Switching rail to Reports & tax immediately swaps the content pane.
      fireEvent.press(getByLabelText('Reports & tax, 4 items'));
      await waitFor(() => {
        expect(getByText('Reports & tax')).toBeTruthy();
        expect(getByText('Analytics')).toBeTruthy();
        expect(queryByText('Shared groups & splits')).toBeNull();
      });

      // Next-section chip also navigates cleanly as a one-thumb alternative.
      fireEvent.press(getByLabelText('Next section: AI & automation'));
      await waitFor(() => {
        expect(getByText('AI & automation')).toBeTruthy();
        expect(queryByText('Analytics')).toBeNull();
      });

      // Default bottom bar already shows Wealth (accounts), so it is deduplicated from Hub.
      fireEvent.press(getByLabelText('Money & wealth, 4 items'));
      await waitFor(() => {
        expect(queryByText('Bank, cash & cards')).toBeNull();
        expect(getByText('Investments')).toBeTruthy();
      });

      // Hiding the sidebar collapses it to full-width horizontal pills and back.
      fireEvent.press(getByLabelText('Hide sidebar'));
      await waitFor(() => expect(getByLabelText('Show sidebar')).toBeTruthy());
      fireEvent.press(getByLabelText('Show sidebar'));
      await waitFor(() => expect(getByLabelText('Hide sidebar')).toBeTruthy());

      // Tapping the profile avatar opens the SVG avatar picker sheet.
      fireEvent.press(getByLabelText('Change profile icon'));
      await waitFor(() => expect(getByText('Choose profile icon')).toBeTruthy());
      fireEvent.press(getByLabelText('Orbit avatar'));
    } finally {
      authSpy.mockRestore();
    }
  });

  it('SegmentedControl ignores duplicate active taps and supports web keyboard stepping', () => {
    const prevOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    const onChange = jest.fn();
    try {
      const { getByRole } = wrap(
        <SegmentedControl
          value="ALL"
          onChange={onChange}
          accessibilityLabel="Categories"
          options={[
            { value: 'ALL', label: 'All' },
            { value: 'SHARED', label: 'Shared' },
            { value: 'INSIGHTS', label: 'Insights' },
          ]}
        />,
      );

      const allTab = getByRole('tab', { name: 'All' });
      expect(allTab.props.accessibilityState?.selected).toBe(true);
      fireEvent.press(allTab);
      expect(onChange).not.toHaveBeenCalled();

      // ArrowRight steps from All -> Shared.
      allTab.props.onKeyDown?.({ key: 'ArrowRight', preventDefault: jest.fn() });
      expect(onChange).toHaveBeenCalledWith('SHARED');

      // ArrowLeft wraps from All -> Insights.
      allTab.props.onKeyDown?.({ key: 'ArrowLeft', preventDefault: jest.fn() });
      expect(onChange).toHaveBeenCalledWith('INSIGHTS');

      // End jumps to the last tab.
      allTab.props.onKeyDown?.({ key: 'End', preventDefault: jest.fn() });
      expect(onChange).toHaveBeenLastCalledWith('INSIGHTS');
    } finally {
      Object.defineProperty(Platform, 'OS', { value: prevOs, configurable: true });
    }
  });

  it('Chip and SegmentedControl render and commit cleanly under reduced motion', async () => {
    const themeMod = require('./ThemeProvider') as typeof import('./ThemeProvider');
    const origUseTheme = themeMod.useTheme;
    const themeSpy = jest.spyOn(themeMod, 'useTheme').mockImplementation(() => ({
      ...origUseTheme(),
      reduceMotion: true,
    }));
    const onChipPress = jest.fn();
    const onTabChange = jest.fn();

    try {
      const { getByText, getByRole } = wrap(
        <View>
          <SegmentedControl
            value="A"
            onChange={onTabChange}
            options={[
              { value: 'A', label: 'Explore' },
              { value: 'B', label: 'Settings' },
            ]}
          />
          <Chip label="Shared · 2" selected onPress={onChipPress} compact />
        </View>,
      );

      fireEvent.press(getByRole('tab', { name: 'Settings' }));
      expect(onTabChange).toHaveBeenCalledWith('B');

      fireEvent.press(getByText('Shared · 2'));
      expect(onChipPress).toHaveBeenCalledTimes(1);
    } finally {
      themeSpy.mockRestore();
    }
  });

  it('stacks ListItem trailing content and wraps StepProgress at 360px and 200% font scale', () => {
    const themeMod = require('./ThemeProvider') as typeof import('./ThemeProvider');
    const origUseTheme = themeMod.useTheme;
    const pixelSpy = jest.spyOn(require('react-native').PixelRatio, 'getFontScale').mockReturnValue(2);
    const themeSpy = jest.spyOn(themeMod, 'useTheme').mockImplementation(() => ({
      ...origUseTheme(),
      screenWidth: 360,
      textScale: 1,
    }));
    try {
      const { getByText } = wrap(
        <View>
          <ListItem
            title="Monthly apartment rent payment"
            subtitle="Housing expense"
            trailing={<Money value={-4500000n} size="title" />}
          />
          <StepProgress
            steps={[
              { id: 'look', label: 'Look', icon: 'color-palette-outline' },
              { id: 'comfort', label: 'Comfort', icon: 'resize-outline' },
              { id: 'modules', label: 'Modules', icon: 'apps-outline' },
            ]}
            currentIndex={1}
          />
        </View>,
      );
      expect(getByText('Monthly apartment rent payment')).toBeTruthy();
      expect(getByText('Look')).toBeTruthy();
      expect(getByText('Modules')).toBeTruthy();
    } finally {
      pixelSpy.mockRestore();
      themeSpy.mockRestore();
    }
  });

  it('masks ChartLine accessibility label when hide balances privacy mode is enabled', () => {
    const themeMod = require('./ThemeProvider') as typeof import('./ThemeProvider');
    const origUseTheme = themeMod.useTheme;
    const themeSpy = jest.spyOn(themeMod, 'useTheme').mockImplementation(() => ({
      ...origUseTheme(),
      privacy: true,
    }));
    try {
      const { getByLabelText } = wrap(
        <ChartLine
          data={[
            { label: 'Jan', value: 12000 },
            { label: 'Feb', value: 15000 },
          ]}
          formatValue={(v) => `Rs ${v}`}
        />,
      );
      expect(getByLabelText('Line chart, balances hidden')).toBeTruthy();
    } finally {
      themeSpy.mockRestore();
    }
  });

  it('enforces 48dp minimum touch targets on IconButton, Button, and compact Chip and labels every Switch', async () => {
    expect(hit.min).toBe(48);
    expect(hit.icon).toBe(48);

    const { getByRole } = wrap(
      <>
        <IconButton icon="trash-outline" label="Delete entry" size={30} onPress={() => {}} />
        <Button label="Dismiss" size="sm" variant="ghost" onPress={() => {}} />
        <Chip label="Compact filter" compact onPress={() => {}} />
      </>,
    );

    await waitFor(() => {
      const iconBtn = getByRole('button', { name: 'Delete entry' });
      expect(iconBtn.props.hitSlop).toBeGreaterThanOrEqual(9);
      const smallBtn = getByRole('button', { name: 'Dismiss' });
      const smallMinH = Number((StyleSheet.flatten(smallBtn.props.style) as { minHeight?: number })?.minHeight ?? 0);
      const smallHit = smallBtn.props.hitSlop as { top: number; bottom: number };
      expect(smallHit.top + smallHit.bottom + smallMinH).toBeGreaterThanOrEqual(48);
      const chipBtn = getByRole('button', { name: 'Compact filter' });
      const chipMinH = Number((StyleSheet.flatten(chipBtn.props.style) as { minHeight?: number })?.minHeight ?? 0);
      const chipHit = chipBtn.props.hitSlop as { top: number; bottom: number };
      expect(chipHit.top + chipHit.bottom + chipMinH).toBeGreaterThanOrEqual(48);
    });

    // Verify every <Switch> in mobile/app and mobile/src declares an accessibilityLabel.
    const mobileRoot = path.resolve(__dirname, '..', '..');
    const missingLabels: string[] = [];
    const scanDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'node_modules') scanDir(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name) || entry.name.endsWith('.test.ts') || entry.name.endsWith('.test.tsx')) {
          continue;
        }
        const source = fs.readFileSync(full, 'utf8');
        const matches = source.matchAll(/<Switch\b([\s\S]*?)\/>/g);
        for (const m of matches) {
          if (!m[1].includes('accessibilityLabel')) {
            missingLabels.push(path.relative(mobileRoot, full));
          }
        }
      }
    };
    scanDir(path.join(mobileRoot, 'app'));
    scanDir(path.join(mobileRoot, 'src'));
    expect(missingLabels).toEqual([]);
  });

  it('honors destructive accent color on outline and ghost Buttons and fires Snackbar Undo callbacks', async () => {
    const onUndo = jest.fn();
    function SaveWithUndoTrigger() {
      const snackbar = useSnackbar();
      return (
        <Button
          label="Save entry"
          onPress={() => snackbar.show({ message: 'Saved', tone: 'income', actionLabel: 'Undo', onAction: onUndo })}
        />
      );
    }

    const { getByRole, getByText } = wrap(
      <View>
        <Button label="Delete account" variant="outline" accent={COLORS.light.expense} onPress={() => {}} />
        <Button label="Remove bucket" variant="ghost" accent={COLORS.light.expense} onPress={() => {}} />
        <SaveWithUndoTrigger />
      </View>,
    );

    const outlineBtn = getByRole('button', { name: 'Delete account' });
    expect(StyleSheet.flatten(outlineBtn.props.style).borderColor).toBe(COLORS.light.expense);
    expect(StyleSheet.flatten(getByText('Delete account').props.style).color).toBe(COLORS.light.expense);
    expect(StyleSheet.flatten(getByText('Remove bucket').props.style).color).toBe(COLORS.light.expense);

    fireEvent.press(getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(getByText('Saved')).toBeTruthy());
    fireEvent.press(getByText('Undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('renders y-axis gridline labels on ChartBars, abbreviates tight categories, and bolds selected period tabs', () => {
    expect(abbreviateCategoryLabel('Food & Dining', 8)).toBe('Food.');
    expect(abbreviateCategoryLabel('Groceries', 8)).toBe('Groceri.');

    const { getByLabelText, getByText } = wrap(
      <View>
        <ChartBars
          data={[
            { label: 'Oct', income: 10000, expense: 4000 },
            { label: 'Nov', income: 12000, expense: 6000 },
          ]}
          formatValue={(v) => `Rs ${Math.round(v)}`}
        />
        <SegmentedControl
          variant="tabs"
          value="QUARTER"
          onChange={() => {}}
          options={[
            { value: 'MONTH', label: 'This month' },
            { value: 'QUARTER', label: 'This quarter' },
            { value: 'YEAR', label: 'This year' },
          ]}
        />
      </View>,
    );

    const barPlot = getByLabelText('Bar chart with 2 columns');
    fireEvent(barPlot, 'layout', { nativeEvent: { layout: { width: 320, height: 140 } } });
    expect(getByText('Rs 12000')).toBeTruthy();
    expect(getByText('Rs 9000')).toBeTruthy();
    expect(getByText('Rs 4800')).toBeTruthy();

    expect(StyleSheet.flatten(getByText('This quarter').props.style).fontWeight).toBe('700');
  });

  it('masks ChartDonut, ChartLegend, and ChartPillHistogram under hide-balances and supports tap-to-reveal in DrilldownSheet', async () => {
    const themeMod = require('./ThemeProvider') as typeof import('./ThemeProvider');
    const origUseTheme = themeMod.useTheme;
    const themeSpy = jest.spyOn(themeMod, 'useTheme').mockImplementation(() => ({
      ...origUseTheme(),
      privacy: true,
    }));
    try {
      const { getByLabelText, getByRole, getByText, queryByText } = wrap(
        <View>
          <ChartDonut
            segments={[{ label: 'Food', value: 500, color: COLORS.light.primary }]}
            centerLabel="Spent"
            centerValue="Rs 5,000"
          />
          <ChartLegend items={[{ label: 'Food', color: COLORS.light.primary, value: '62%' }]} />
          <ChartPillHistogram data={[{ label: 'Food', value: 500 }]} />
          <DrilldownSheet
            data={{
              kind: 'accounts',
              title: 'Assets',
              total: 500000n,
              totalLabel: 'Total assets',
              accounts: [],
            }}
            onClose={() => {}}
          />
        </View>,
      );

      expect(getByLabelText('Allocation chart, balances hidden')).toBeTruthy();
      expect(getByLabelText('Category breakdown chart, balances hidden')).toBeTruthy();
      expect(queryByText('Rs 5,000')).toBeNull();
      expect(getByText('••%')).toBeTruthy();

      fireEvent.press(getByRole('button', { name: 'Tap to reveal' }));
      await waitFor(() => expect(getByText('Hide balances')).toBeTruthy());
    } finally {
      themeSpy.mockRestore();
    }
  });

  it('coordinates update prompts via lock and keeps dark Switch thumb legible', () => {
    resetUpdatePromptLockForTest();
    expect(claimUpdatePrompt('ota')).toBe(true);
    expect(claimUpdatePrompt('store')).toBe(false);
    expect(claimUpdatePrompt('store', { force: true })).toBe(true);
    releaseUpdatePrompt('store');
    expect(claimUpdatePrompt('ota')).toBe(true);
    releaseUpdatePrompt('ota');

    const offDark = switchColors(COLORS.dark, true, false);
    expect(offDark.thumbColor).toBe(COLORS.dark.foreground);
    expect(offDark.thumbColor).not.toBe(COLORS.dark.onPrimary);
  });

  it('formats YYYY-MM plan keys as Month Year, humanizes subType slugs, and contains no em dashes in mobile app or src', () => {
    expect(formatMonthKey('2026-12', 'en-IN')).toBe('December 2026');
    expect(humanizeSubType('credit-card')).toBe('Credit card');
    expect(humanizeSubType('bank_account')).toBe('Bank account');

    const mobileRoot = path.resolve(__dirname, '..', '..');
    const emDashFiles: string[] = [];
    const scanDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== 'android' && entry.name !== 'ios') scanDir(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(entry.name)) continue;
        const source = fs.readFileSync(full, 'utf8');
        if (source.includes('\u2014')) {
          emDashFiles.push(path.relative(mobileRoot, full));
        }
      }
    };
    scanDir(path.join(mobileRoot, 'app'));
    scanDir(path.join(mobileRoot, 'src'));
    expect(emDashFiles).toEqual([]);
  });

  it('infers default currency and numbering system from device locale when unset and persists theme preferences', async () => {
    expect(detectDefaultCurrencyForLocale('en-GB')).toEqual({ code: 'GBP', locale: 'en-GB', numberSystem: 'millions' });
    expect(detectDefaultCurrencyForLocale('en-US')).toEqual({ code: 'USD', locale: 'en-US', numberSystem: 'millions' });
    expect(detectDefaultCurrencyForLocale('de-DE')).toEqual({ code: 'EUR', locale: 'de-DE', numberSystem: 'millions' });
    expect(detectDefaultCurrencyForLocale('hi-IN')).toEqual({ code: 'INR', locale: 'en-IN', numberSystem: 'indian' });
    expect(detectDefaultCurrencyForLocale('en-IN')).toEqual({ code: 'INR', locale: 'en-IN', numberSystem: 'indian' });

    const secureStoreMock = require('expo-secure-store') as {
      setItemAsync: jest.Mock;
      getItemAsync: jest.Mock;
    };
    secureStoreMock.setItemAsync.mockClear();
    await setPrefItemAsync('theme_mode', 'dark');
    expect(secureStoreMock.setItemAsync).toHaveBeenCalledWith('theme_mode', 'dark');
    secureStoreMock.getItemAsync.mockResolvedValueOnce('dark');
    expect(await getPrefItemAsync('theme_mode')).toBe('dark');
  });

  it('enables selectTextOnFocus for Note and Amount fields in EntryScreen edit mode', async () => {
    const getSpy = jest.spyOn(api, 'get').mockImplementation(async (url: string) => {
      if (url === '/accounts') {
        return {
          data: [
            { id: 1, name: 'Bank', type: 'ASSET', subType: 'bank', balance: '500000' },
            { id: 2, name: 'Food', type: 'EXPENSE', subType: 'Food', balance: '0' },
          ],
        } as any;
      }
      if (url === '/transactions/88') {
        return {
          data: {
            id: 88,
            date: '2026-12-10T10:00:00.000Z',
            description: 'Existing note',
            tags: [],
            source: 'MANUAL',
            splits: [
              { id: 1, accountId: 1, amount: '-50000', account: { id: 1, name: 'Bank', type: 'ASSET' } },
              { id: 2, accountId: 2, amount: '50000', account: { id: 2, name: 'Food', type: 'EXPENSE' } },
            ],
          },
        } as any;
      }
      return { data: [] } as any;
    });

    try {
      const { getByPlaceholderText } = wrap(<EntryScreen mode="edit" transactionId={88} />);
      await waitFor(() => expect(getByPlaceholderText('Coffee, groceries, rent…').props.selectTextOnFocus).toBe(true));
      expect(getByPlaceholderText('0.00').props.selectTextOnFocus).toBe(true);
    } finally {
      getSpy.mockRestore();
    }
  });
});
