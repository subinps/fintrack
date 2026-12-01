/** Tabs that belong in the bottom bar, in order. Hidden routes live in the same group. */
export const TAB_ROUTES = ['index', 'transactions', 'plan', 'accounts', 'settings'] as const;

/**
 * The tab bar must list only the visible tabs. `(tabs)` also holds routes registered with
 * `href: null` (investments, debts); expo-router does not surface that option on the descriptor,
 * so filtering on it let them render as two extra, unlabelled tabs.
 */
export function visibleTabs<T extends { name: string }>(routes: readonly T[]): T[] {
  return routes.filter((route) => (TAB_ROUTES as readonly string[]).includes(route.name));
}
