import React from 'react';
import { BackHandler, Platform } from 'react-native';
import { render } from '@testing-library/react-native';
import { NavigationContext } from '@react-navigation/native';
import { fallbackRouteForPath, useNativeBackHandler } from './navigationBack';

function Harness({
  enabled,
  onBack,
  focused = true,
}: {
  enabled: boolean;
  onBack: () => boolean | void;
  focused?: boolean;
}) {
  useNativeBackHandler(enabled, onBack);
  return null;
}

describe('navigationBack', () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOs;
    jest.restoreAllMocks();
  });

  it('resolves deep-link and cold-launch parent routes cleanly', () => {
    expect(fallbackRouteForPath('/splits/42')).toBe('/splits');
    expect(fallbackRouteForPath('/recurring/9')).toBe('/recurring');
    expect(fallbackRouteForPath('/automations/3')).toBe('/automations');
    expect(fallbackRouteForPath('/automation/engine-cloud')).toBe('/automation/settings');
    expect(fallbackRouteForPath('/automation/settings')).toBe('/(tabs)');
    expect(fallbackRouteForPath('/settings/storage')).toBe('/(tabs)/settings');
    expect(fallbackRouteForPath('/customize/tabs')).toBe('/customize-navigation');
    expect(fallbackRouteForPath('/budget/12')).toBe('/(tabs)/plan');
    expect(fallbackRouteForPath('/account-details/5')).toBe('/(tabs)/accounts');
    expect(fallbackRouteForPath('/ai-agent')).toBe('/(tabs)');
  });

  it('invokes Android BackHandler only when focused and enabled', () => {
    Platform.OS = 'android';
    let registeredHandler: (() => boolean) | null = null;
    const remove = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, cb) => {
      registeredHandler = cb as () => boolean;
      return { remove } as unknown as { remove: () => void };
    });

    const onBack = jest.fn(() => true);
    let focused = false;
    const navigation = { isFocused: () => focused } as never;
    const { rerender, unmount } = render(
      React.createElement(
        NavigationContext.Provider,
        { value: navigation },
        React.createElement(Harness, { enabled: true, onBack }),
      ),
    );

    expect(registeredHandler).not.toBeNull();
    expect(registeredHandler!()).toBe(false);
    expect(onBack).not.toHaveBeenCalled();

    focused = true;
    rerender(
      React.createElement(
        NavigationContext.Provider,
        { value: navigation },
        React.createElement(Harness, { enabled: true, onBack }),
      ),
    );

    expect(registeredHandler!()).toBe(true);
    expect(onBack).toHaveBeenCalledTimes(1);

    unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
