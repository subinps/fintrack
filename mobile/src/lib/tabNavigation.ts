import { useCallback, useMemo } from 'react';
import { useRouter } from 'expo-router';
import { useTheme } from '../design-system/ThemeProvider';
import type { EnabledModules } from './modulesLayout';
import type { TabLayout, TabRouteId } from './navigationLayout';
import { visibleTabIds } from './navigationLayout';

export type SlideDirection = 'next' | 'prev' | 'none';

/**
 * Full left-to-right spatial order of mobile tabs, placing hidden Wealth sub-tabs
 * (`investments`, `debts`) directly after `accounts` unless promoted into the dock.
 */
export function buildSpatialTabSequence(
  tabLayout: TabLayout,
  enabledModules: EnabledModules,
): TabRouteId[] {
  const visible = visibleTabIds(tabLayout);
  const sequence: TabRouteId[] = [];
  const pushUnique = (id: TabRouteId) => {
    if (!sequence.includes(id)) sequence.push(id);
  };

  for (const id of visible) {
    pushUnique(id);
    if (id === 'accounts') {
      if (enabledModules.investments && !visible.includes('investments')) {
        pushUnique('investments');
      }
      if (enabledModules.debts && !visible.includes('debts')) {
        pushUnique('debts');
      }
    }
  }
  return sequence;
}

export function getAdjacentTab(
  current: TabRouteId,
  step: 'next' | 'prev',
  tabLayout: TabLayout,
  enabledModules: EnabledModules,
): TabRouteId | null {
  const seq = buildSpatialTabSequence(tabLayout, enabledModules);
  const idx = seq.indexOf(current);
  if (idx === -1) return null;
  const nextIdx = step === 'next' ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= seq.length) return null;
  return seq[nextIdx];
}

export const TAB_ROUTE_PATHS: Record<TabRouteId, string> = {
  index: '/(tabs)',
  transactions: '/(tabs)/transactions',
  plan: '/(tabs)/plan',
  accounts: '/(tabs)/accounts',
  investments: '/(tabs)/investments',
  debts: '/(tabs)/debts',
  settings: '/(tabs)/settings',
};

const BASE_ORDER: readonly TabRouteId[] = [
  'index',
  'transactions',
  'plan',
  'accounts',
  'investments',
  'debts',
  'settings',
];

let pendingHint: { to?: string; dir: SlideDirection; at: number } | null = null;
let lastFocusedRoute: string | null = null;

export function markTabTransition(
  fromRoute: string | null | undefined,
  toRoute: string,
  explicitDir?: SlideDirection,
  sequence: readonly TabRouteId[] = BASE_ORDER,
): void {
  if (explicitDir && explicitDir !== 'none') {
    pendingHint = { to: toRoute, dir: explicitDir, at: Date.now() };
    return;
  }
  const fromIdx = fromRoute ? sequence.indexOf(fromRoute as TabRouteId) : -1;
  const toIdx = sequence.indexOf(toRoute as TabRouteId);
  if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
    pendingHint = {
      to: toRoute,
      dir: toIdx > fromIdx ? 'next' : 'prev',
      at: Date.now(),
    };
  }
}

export function consumeTabSlideDirection(
  currentRoute: string,
  sequence: readonly TabRouteId[] = BASE_ORDER,
): SlideDirection {
  const prevRoute = lastFocusedRoute;
  lastFocusedRoute = currentRoute;

  const hint = pendingHint;
  if (hint && Date.now() - hint.at < 800 && (!hint.to || hint.to === currentRoute)) {
    pendingHint = null;
    return hint.dir;
  }
  pendingHint = null;

  if (!prevRoute || prevRoute === currentRoute) return 'none';
  const prevIdx = sequence.indexOf(prevRoute as TabRouteId);
  const currIdx = sequence.indexOf(currentRoute as TabRouteId);
  if (prevIdx >= 0 && currIdx >= 0 && prevIdx !== currIdx) {
    return currIdx > prevIdx ? 'next' : 'prev';
  }
  return 'none';
}

export function resetTabNavigationStateForTest(): void {
  pendingHint = null;
  lastFocusedRoute = null;
}

/**
 * Provides directional tap & swipe navigation between top-level and Wealth tabs,
 * respecting the user's custom tab order and enabled modules.
 */
export function useTabNavigation(currentTab: TabRouteId) {
  const router = useRouter();
  const { tabLayout, enabledModules } = useTheme();

  const sequence = useMemo(
    () => buildSpatialTabSequence(tabLayout, enabledModules),
    [tabLayout, enabledModules],
  );
  const nextTab = useMemo(
    () => getAdjacentTab(currentTab, 'next', tabLayout, enabledModules),
    [currentTab, tabLayout, enabledModules],
  );
  const prevTab = useMemo(
    () => getAdjacentTab(currentTab, 'prev', tabLayout, enabledModules),
    [currentTab, tabLayout, enabledModules],
  );

  const goToTab = useCallback(
    (target: TabRouteId, explicitDir?: SlideDirection) => {
      markTabTransition(currentTab, target, explicitDir, sequence);
      router.navigate(TAB_ROUTE_PATHS[target] as never);
    },
    [currentTab, router, sequence],
  );

  const swipeNextTab = useMemo(
    () => (nextTab ? () => goToTab(nextTab, 'next') : undefined),
    [nextTab, goToTab],
  );
  const swipePrevTab = useMemo(
    () => (prevTab ? () => goToTab(prevTab, 'prev') : undefined),
    [prevTab, goToTab],
  );

  return {
    sequence,
    nextTab,
    prevTab,
    goToTab,
    swipeNextTab,
    swipePrevTab,
  };
}
