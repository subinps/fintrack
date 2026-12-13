/**
 * Small interface preferences that apply across the app rather than to one screen.
 * Kept free of React so the rules can be read and tested without a browser.
 */

export type MotionPreference = 'system' | 'reduced';

export const MOTION_STORAGE_KEY = 'fintrack:motion';
export const RANGE_STORAGE_KEY = 'fintrack:overview-range';

/**
 * Asks the overview to drop its current arrangement and restore the default one. The hook owns
 * the live state, so a screen that only sees storage (Profile) cannot reset it by deleting the
 * key: the next change would save the old layout straight back.
 */
export const OVERVIEW_LAYOUT_RESET_EVENT = 'fintrack:overview-layout-reset';
export function requestOverviewLayoutReset() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OVERVIEW_LAYOUT_RESET_EVENT));
}
export const CUSTOMISE_OVERVIEW_EVENT = 'fintrack:customise-overview';
export const CUSTOMISE_FLAG_KEY = 'fintrack:overview-customise';

export function readMotionPreference(): MotionPreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return window.localStorage.getItem(MOTION_STORAGE_KEY) === 'reduced' ? 'reduced' : 'system';
  } catch {
    return 'system';
  }
}

export function writeMotionPreference(value: MotionPreference): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === 'system') window.localStorage.removeItem(MOTION_STORAGE_KEY);
    else window.localStorage.setItem(MOTION_STORAGE_KEY, value);
  } catch {
    /* storage disabled: the attribute below still applies for this visit */
  }
  applyMotionPreference(value);
}

/** Mirrors the preference onto <html data-motion> so CSS can honour it before React runs. */
export function applyMotionPreference(value: MotionPreference = readMotionPreference()): void {
  if (typeof document === 'undefined') return;
  if (value === 'reduced') document.documentElement.setAttribute('data-motion', 'reduced');
  else document.documentElement.removeAttribute('data-motion');
}

/** True when either the person or their operating system asked for less motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (readMotionPreference() === 'reduced') return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const OVERVIEW_RANGES = ['1M', '3M', '6M', '1Y'] as const;

/** The reporting range last chosen on the overview, remembered for the next visit. */
export function readStoredRange(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = window.localStorage.getItem(RANGE_STORAGE_KEY);
    return stored && (OVERVIEW_RANGES as readonly string[]).includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function writeStoredRange(value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RANGE_STORAGE_KEY, value);
  } catch {
    /* storage disabled: the range still applies for this visit */
  }
}

/** Asks the overview to open in customise mode from anywhere else in the app. */
export function requestOverviewCustomise(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CUSTOMISE_FLAG_KEY, '1');
  } catch {
    /* storage disabled: the event below still works when the overview is already open */
  }
  window.dispatchEvent(new CustomEvent(CUSTOMISE_OVERVIEW_EVENT));
}

/**
 * Whether another screen asked for customise mode. Reading is idempotent so a double-invoked
 * state initializer cannot lose the request; the overview clears it once it is mounted.
 */
export function customiseRequested(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(CUSTOMISE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearCustomiseRequest(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CUSTOMISE_FLAG_KEY);
  } catch {
    /* storage disabled: nothing was stored */
  }
}

export type DensityMode = 'comfortable' | 'compact';
export type TextSizeMode = 'small' | 'default' | 'large';
export type WebModuleId =
  | 'budgets'
  | 'investments'
  | 'debts'
  | 'shared'
  | 'recurring'
  | 'insights'
  | 'tax'
  | 'ai';

export interface WebWorkspacePrefs {
  modules: Record<WebModuleId, boolean>;
  showFloatingAi: boolean;
}

export const DENSITY_STORAGE_KEY = 'fintrack:density';
export const TEXT_SIZE_STORAGE_KEY = 'fintrack:text-size';
export const PRIVACY_STORAGE_KEY = 'fintrack:privacy';
export const RAIL_COLLAPSED_STORAGE_KEY = 'fintrack:rail-collapsed';
export const WORKSPACE_PREFS_KEY = 'fintrack:workspace-prefs';
export const WORKSPACE_PREFS_EVENT = 'fintrack:workspace-prefs-changed';
export const PRIVACY_CHANGED_EVENT = 'fintrack:privacy-changed';

export const WEB_MODULES_META: readonly {
  id: WebModuleId;
  label: string;
  description: string;
  tabIds: readonly string[];
}[] = [
  {
    id: 'budgets',
    label: 'Budgets & Goals',
    description: 'Monthly income plans, spending limits and savings targets',
    tabIds: ['budgets', 'goals'],
  },
  {
    id: 'shared',
    label: 'Shared & Splitwise',
    description: 'Group expenses, net settlements and shared receipts',
    tabIds: ['shared'],
  },
  {
    id: 'recurring',
    label: 'Recurring & Automations',
    description: 'Scheduled bills, SIPs and FinScript rules',
    tabIds: ['recurring', 'automations'],
  },
  {
    id: 'investments',
    label: 'Investments',
    description: 'Stocks, mutual funds, FDs and portfolio tracking',
    tabIds: ['investments'],
  },
  {
    id: 'debts',
    label: 'Debts & Loans',
    description: 'Credit cards, loans, EMIs and people balances',
    tabIds: ['debts'],
  },
  {
    id: 'insights',
    label: 'Insights',
    description: 'Runway, monthly digest and spending anomalies',
    tabIds: ['insights'],
  },
  {
    id: 'tax',
    label: 'Tax',
    description: 'Tax estimates, deductions and advance tax breakdown',
    tabIds: ['tax'],
  },
  {
    id: 'ai',
    label: 'FinTrack AI & MCP',
    description: 'In-house AI chat assistant, BYOK keys and MCP connections',
    tabIds: ['ai-agent', 'connect-ai'],
  },
] as const;

export function defaultWorkspacePrefs(): WebWorkspacePrefs {
  return {
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      shared: true,
      recurring: true,
      insights: true,
      tax: true,
      ai: true,
    },
    showFloatingAi: true,
  };
}

export function readWorkspacePrefs(): WebWorkspacePrefs {
  const defaults = defaultWorkspacePrefs();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<WebWorkspacePrefs>;
    const nextModules = { ...defaults.modules };
    if (parsed.modules && typeof parsed.modules === 'object') {
      for (const key of Object.keys(defaults.modules) as WebModuleId[]) {
        if (typeof parsed.modules[key] === 'boolean') {
          nextModules[key] = parsed.modules[key];
        }
      }
    }
    return {
      modules: nextModules,
      showFloatingAi: typeof parsed.showFloatingAi === 'boolean' ? parsed.showFloatingAi : defaults.showFloatingAi,
    };
  } catch {
    return defaults;
  }
}

export function writeWorkspacePrefs(next: WebWorkspacePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WORKSPACE_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage limits */
  }
  window.dispatchEvent(new CustomEvent(WORKSPACE_PREFS_EVENT, { detail: next }));
}

export function isWebTabEnabled(tabId: string, prefs: WebWorkspacePrefs): boolean {
  for (const mod of WEB_MODULES_META) {
    if (mod.tabIds.includes(tabId)) {
      return prefs.modules[mod.id] !== false;
    }
  }
  return true;
}

export function countEnabledWebModules(prefs: WebWorkspacePrefs): number {
  return WEB_MODULES_META.filter((m) => prefs.modules[m.id] !== false).length;
}

export function readDensityPreference(): DensityMode {
  if (typeof window === 'undefined') return 'comfortable';
  try {
    return window.localStorage.getItem(DENSITY_STORAGE_KEY) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function applyDensityPreference(value: DensityMode = readDensityPreference()): void {
  if (typeof document === 'undefined') return;
  if (value === 'compact') document.documentElement.setAttribute('data-density', 'compact');
  else document.documentElement.removeAttribute('data-density');
}

export function writeDensityPreference(value: DensityMode): void {
  if (typeof window !== 'undefined') {
    try {
      if (value === 'comfortable') window.localStorage.removeItem(DENSITY_STORAGE_KEY);
      else window.localStorage.setItem(DENSITY_STORAGE_KEY, value);
    } catch {
      /* ignore */
    }
  }
  applyDensityPreference(value);
}

export function readTextSizePreference(): TextSizeMode {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    return raw === 'small' || raw === 'large' ? raw : 'default';
  } catch {
    return 'default';
  }
}

export function applyTextSizePreference(value: TextSizeMode = readTextSizePreference()): void {
  if (typeof document === 'undefined') return;
  if (value === 'default') document.documentElement.removeAttribute('data-text-size');
  else document.documentElement.setAttribute('data-text-size', value);
}

export function writeTextSizePreference(value: TextSizeMode): void {
  if (typeof window !== 'undefined') {
    try {
      if (value === 'default') window.localStorage.removeItem(TEXT_SIZE_STORAGE_KEY);
      else window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, value);
    } catch {
      /* ignore */
    }
  }
  applyTextSizePreference(value);
}

export function readPrivacyMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PRIVACY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function applyPrivacyMode(enabled: boolean = readPrivacyMode()): void {
  if (typeof document === 'undefined') return;
  if (enabled) document.documentElement.setAttribute('data-privacy', '1');
  else document.documentElement.removeAttribute('data-privacy');
}

export function writePrivacyMode(enabled: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      if (enabled) window.localStorage.setItem(PRIVACY_STORAGE_KEY, '1');
      else window.localStorage.removeItem(PRIVACY_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent(PRIVACY_CHANGED_EVENT, { detail: enabled }));
  }
  applyPrivacyMode(enabled);
}

export function readRailCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(RAIL_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeRailCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (collapsed) window.localStorage.setItem(RAIL_COLLAPSED_STORAGE_KEY, '1');
    else window.localStorage.removeItem(RAIL_COLLAPSED_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function applyAllUiPreferences(): void {
  applyMotionPreference();
  applyDensityPreference();
  applyTextSizePreference();
  applyPrivacyMode();
}
