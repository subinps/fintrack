/**
 * Keyboard shortcut rules for the workspace, kept free of React and of the DOM so the
 * exact behaviour can be exercised without a browser.
 */

/** `g` then this letter jumps straight to the tab, from anywhere in the app. */
export const JUMP_TABS: Record<string, string> = {
  o: 'overview',
  e: 'income-expense',
  b: 'budgets',
  l: 'goals',
  i: 'investments',
  a: 'accounts',
  v: 'insights',
  t: 'transactions',
  k: 'reconcile',
  c: 'recurring',
  m: 'automations',
  h: 'chart-of-accounts',
  x: 'trash',
  d: 'debts',
  s: 'shared',
  r: 'reports',
  y: 'tax',
  w: 'connect-ai',
  p: 'profile',
};

const ALT_TABS: Record<string, string> = {
  e: 'income-expense',
  i: 'investments',
  t: 'transactions',
  s: 'shared',
};

export type ShortcutContext = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  /** Focus is in a field that should receive the keystroke instead. */
  typing: boolean;
  /** The shortcut sheet or the search palette is open. */
  ownOverlay: boolean;
  /** Any other dialog is open and owns the keyboard. */
  otherDialog: boolean;
  /** `g` was pressed less than a moment ago. */
  jumpArmed: boolean;
};

export type Shortcut =
  | { type: 'none' }
  | { type: 'toggle-search' }
  | { type: 'open-search' }
  | { type: 'toggle-shortcuts' }
  | { type: 'page-help' }
  | { type: 'new-transaction' }
  | { type: 'jump'; tab: string }
  | { type: 'arm-jump' };

const NONE: Shortcut = { type: 'none' };

export function resolveShortcut(input: ShortcutContext): Shortcut {
  if (input.defaultPrevented || input.repeat) return NONE;
  const key = input.key.toLowerCase();
  const command = input.metaKey || input.ctrlKey;

  // The two toggles also close themselves, so they are read before the overlay guards.
  if (command && key === 'k' && !input.otherDialog) return { type: 'toggle-search' };
  // The shortcut sheet moved to ⌘/ so `?` can explain the page you are standing on.
  if (command && input.key === '/' && !input.otherDialog) return { type: 'toggle-shortcuts' };
  // `?` is Shift+/ on most layouts, so it has to be read before the Shift guard below.
  if (input.key === '?' && !input.typing && !input.otherDialog) return { type: 'page-help' };

  if (input.typing || input.ownOverlay || input.otherDialog) return NONE;
  if (command && input.key === 'Enter') return { type: 'new-transaction' };
  if (command) return NONE;
  if (input.altKey) {
    const tab = ALT_TABS[key];
    return tab ? { type: 'jump', tab } : NONE;
  }
  // `g` then a letter is case-insensitive, so it is read before the Shift guard.
  if (input.jumpArmed) {
    const tab = JUMP_TABS[key];
    if (tab) return { type: 'jump', tab };
  }
  // Letters are case-insensitive: Shift+G arms the jump like g does, and
  // Shift+N still opens a new entry (typing fields already returned above).
  if (key === 'g') return { type: 'arm-jump' };
  if (key === 'n' || key === 'c') return { type: 'new-transaction' };
  if (input.shiftKey) return NONE;
  if (input.key === '/') return { type: 'open-search' };
  return NONE;
}
