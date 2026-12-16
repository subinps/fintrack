import { useContext, useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

export const TAB_ROOT_PATHS = new Set([
  '/',
  '/transactions',
  '/plan',
  '/accounts',
  '/investments',
  '/debts',
  '/settings',
]);

/**
 * Resolves a sensible parent route when a pushed screen is opened directly
 * (push notification, home widget, Android share sheet, or deep link) and the
 * native router stack has no prior entry (`router.canGoBack() === false`).
 */
export function fallbackRouteForPath(pathname: string): string {
  if (!pathname || pathname === '/') return '/(tabs)';
  if (pathname.startsWith('/splits/')) return '/splits';
  if (pathname.startsWith('/recurring/')) return '/recurring';
  if (pathname.startsWith('/automations/')) return '/automations';
  if (pathname.startsWith('/automation/') && pathname !== '/automation/settings') {
    return '/automation/settings';
  }
  if (pathname.startsWith('/settings/')) return '/(tabs)/settings';
  if (pathname.startsWith('/customize/')) return '/customize-navigation';
  if (pathname.startsWith('/budget/')) return '/(tabs)/plan';
  if (pathname.startsWith('/account-details/') || pathname.startsWith('/account-history/')) {
    return '/(tabs)/accounts';
  }
  if (pathname.startsWith('/auth/')) return '/auth/login';
  return '/(tabs)';
}

/**
 * Registers an Android hardware/gesture back handler that runs only while this
 * screen is focused in React Navigation (so blurred tabs never hijack back).
 */
export function useNativeBackHandler(enabled: boolean, onBack?: () => boolean | void): void {
  const navigation = useContext(NavigationContext);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (Platform.OS !== 'android' || !enabled || !onBackRef.current) return;

    const invokeIfFocused = (): boolean => {
      if (navigation && typeof navigation.isFocused === 'function' && !navigation.isFocused()) {
        return false;
      }
      const fn = onBackRef.current;
      if (!fn) return false;
      const handled = fn();
      return handled !== false;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', invokeIfFocused);
    return () => sub.remove();
  }, [enabled, navigation]);
}
