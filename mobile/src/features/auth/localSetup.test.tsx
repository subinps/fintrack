import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../design-system';
import LocalSetup from '../../../app/auth/local-setup';

const mockEnterLocalMode = jest.fn().mockResolvedValue(undefined);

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

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
}));

jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ enterLocalMode: mockEnterLocalMode }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe('LocalSetup offline name validation (B2, M5)', () => {
  beforeEach(() => mockEnterLocalMode.mockClear());

  it('keeps Start disabled with a hint while the name is blank, then enables it', async () => {
    const utils = render(
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <ThemeProvider>
          <LocalSetup />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(utils.getByText('Enter your name to continue.')).toBeTruthy();
    const start = utils.getByRole('button', { name: 'Start with this device' });
    expect(start.props.accessibilityState?.disabled).toBe(true);
    fireEvent.press(start);
    expect(mockEnterLocalMode).not.toHaveBeenCalled();

    fireEvent.changeText(utils.getByPlaceholderText('What should the ledger call you?'), '  ');
    expect(
      utils.getByRole('button', { name: 'Start with this device' }).props.accessibilityState
        ?.disabled,
    ).toBe(true);

    fireEvent.changeText(utils.getByPlaceholderText('What should the ledger call you?'), 'Asha');
    expect(utils.queryByText('Enter your name to continue.')).toBeNull();
    const enabled = utils.getByRole('button', { name: 'Start with this device' });
    expect(enabled.props.accessibilityState?.disabled).toBeFalsy();
    await act(async () => { fireEvent.press(enabled); });
    expect(mockEnterLocalMode).toHaveBeenCalledWith('Asha');
  });
});
