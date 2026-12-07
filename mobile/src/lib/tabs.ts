import { visibleTabIds, type TabLayout } from './navigationLayout';

/** Default tabs that belong in the bottom bar, in order. */
export const TAB_ROUTES = ['index', 'transactions', 'plan', 'accounts', 'settings'] as const;

/**
 * The tab bar must list only the visible tabs. `(tabs)` also holds routes registered with
 * `href: null` (or hidden by user customization); expo-router does not surface that option
 * cleanly on the descriptor, so filtering keeps the bar exact and in user-chosen order.
 */
export function visibleTabs<T extends { name: string }>(
  routes: readonly T[],
  layout?: TabLayout,
): T[] {
  if (!layout) {
    return routes.filter((route) => (TAB_ROUTES as readonly string[]).includes(route.name));
  }
  const byName = new Map(routes.map((route) => [route.name, route]));
  const ids = visibleTabIds(layout);
  return ids.map((id) => byName.get(id)).filter((route): route is T => Boolean(route));
}
