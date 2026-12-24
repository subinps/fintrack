import { Ionicons } from '@expo/vector-icons';
import {
  MAX_VISIBLE_TABS,
  type HubGroupId,
  type HubLayout,
  type TabLayout,
  type TabRouteId,
} from './navigationLayout';
import type { OverviewCardId, OverviewLayout } from './overviewLayout';

export const MODULE_IDS = [
  'budgets',
  'investments',
  'debts',
  'splits',
  'reports',
  'automation',
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

export type EnabledModules = Record<ModuleId, boolean>;

export type ModulePresetId = 'essential' | 'everyday' | 'full';

export interface ModuleMeta {
  id: ModuleId;
  title: string;
  subtitle: string;
  includes: string;
  icon: keyof typeof Ionicons.glyphMap;
  toneKey: 'primary' | 'income' | 'expense' | 'investments' | 'liabilities' | 'info' | 'warning';
}

export const MODULES_META: readonly ModuleMeta[] = [
  {
    id: 'budgets',
    title: 'Budgets & Goals',
    subtitle: 'Monthly spending limits, safe-to-spend & recurring bills',
    includes: 'Plan tab · Safe to spend · Goals · Bills & recurring',
    icon: 'compass-outline',
    toneKey: 'income',
  },
  {
    id: 'splits',
    title: 'Shared Groups & Splits',
    subtitle: 'Track trips, flatmates, shared entries & settlements',
    includes: 'Splits hub · Quick split button · Member balances',
    icon: 'people-outline',
    toneKey: 'primary',
  },
  {
    id: 'investments',
    title: 'Investments & Portfolio',
    subtitle: 'Stocks, mutual funds, ETFs, crypto & market pricing',
    includes: 'Portfolio tab · Allocation mix · Price updates',
    icon: 'trending-up-outline',
    toneKey: 'investments',
  },
  {
    id: 'debts',
    title: 'Debts & Loans',
    subtitle: 'Loans, EMIs, credit cards & money owed both ways',
    includes: 'Debts tab · Receivables · Person-wise ledger balances',
    icon: 'card-outline',
    toneKey: 'liabilities',
  },
  {
    id: 'reports',
    title: 'Reports, Insights & Tax',
    subtitle: 'P&L, balance sheet, category trends & tax calculator',
    includes: 'Insights · Analytics · Financial statements · Tax',
    icon: 'bar-chart-outline',
    toneKey: 'info',
  },
  {
    id: 'automation',
    title: 'AI, Imports & Statements',
    subtitle: 'Alert auto-capture, rule scripts (FinScript), CSV import & AI apps (MCP)',
    includes: 'Auto-capture · Receipts · Bank CSV import · Connect AI',
    icon: 'sparkles-outline',
    toneKey: 'warning',
  },
] as const;

export const MODULE_PRESETS: readonly {
  id: ModulePresetId;
  label: string;
  hint: string;
  modules: EnabledModules;
}[] = [
  {
    id: 'essential',
    label: 'Essentials only',
    hint: 'Just Overview, Activity & Accounts - zero clutter',
    modules: {
      budgets: false,
      investments: false,
      debts: false,
      splits: false,
      reports: false,
      automation: false,
    },
  },
  {
    id: 'everyday',
    label: 'Everyday',
    hint: 'Accounts, budgets, goals, shared splits & reports',
    modules: {
      budgets: true,
      investments: false,
      debts: false,
      splits: true,
      reports: true,
      automation: false,
    },
  },
  {
    id: 'full',
    label: 'Everything',
    hint: 'All fynd.money modules enabled',
    modules: {
      budgets: true,
      investments: true,
      debts: true,
      splits: true,
      reports: true,
      automation: true,
    },
  },
] as const;

export function defaultEnabledModules(): EnabledModules {
  return {
    budgets: true,
    investments: true,
    debts: true,
    splits: true,
    reports: true,
    automation: true,
  };
}

export function normalizeEnabledModules(raw: unknown): EnabledModules {
  const base = defaultEnabledModules();
  if (!raw || typeof raw !== 'object') return base;
  const candidate = raw as Record<string, unknown>;
  for (const id of MODULE_IDS) {
    if (typeof candidate[id] === 'boolean') {
      base[id] = candidate[id] as boolean;
    }
  }
  return base;
}

export function parseEnabledModules(raw: string | null): EnabledModules {
  if (!raw) return defaultEnabledModules();
  try {
    return normalizeEnabledModules(JSON.parse(raw));
  } catch {
    return defaultEnabledModules();
  }
}

export function countEnabledModules(modules: EnabledModules): number {
  return MODULE_IDS.filter((id) => modules[id]).length;
}

export function detectModulePreset(modules: EnabledModules): ModulePresetId | null {
  for (const preset of MODULE_PRESETS) {
    if (MODULE_IDS.every((id) => preset.modules[id] === modules[id])) {
      return preset.id;
    }
  }
  return null;
}

const MODULE_TAB_MAP: Partial<Record<ModuleId, TabRouteId>> = {
  budgets: 'plan',
  investments: 'investments',
  debts: 'debts',
};

const MODULE_HUB_GROUPS: Partial<Record<ModuleId, HubGroupId[]>> = {
  splits: ['shared'],
  reports: ['insights'],
  automation: ['automation'],
};

const MODULE_HUB_SCREENS: Partial<Record<ModuleId, string[]>> = {
  budgets: ['recurring'],
  investments: ['investments'],
  debts: ['debts'],
  automation: ['receipts'],
};

const MODULE_OVERVIEW_CARDS: Partial<Record<ModuleId, OverviewCardId[]>> = {
  budgets: ['safeToSpend', 'goals'],
  reports: ['topCategories', 'insights'],
};

export function isOverviewCardAllowedByModules(cardId: OverviewCardId, modules: EnabledModules): boolean {
  if (cardId === 'safeToSpend' || cardId === 'goals') return modules.budgets;
  if (cardId === 'topCategories' || cardId === 'insights') return modules.reports;
  return true;
}

/**
 * Applies module toggles cleanly onto Tab, Hub, and Home overview layouts without losing order.
 */
export function applyModulesToLayouts(
  modules: EnabledModules,
  prevTabs: TabLayout,
  prevHub: HubLayout,
  prevOverview: OverviewLayout,
  changedModule?: ModuleId,
): { tabs: TabLayout; hub: HubLayout; overview: OverviewLayout } {
  // 1. Sync Tabs
  const hiddenTabs = new Set<TabRouteId>(prevTabs.hidden);
  for (const mod of MODULE_IDS) {
    const tabId = MODULE_TAB_MAP[mod];
    if (!tabId) continue;
    if (!modules[mod]) {
      hiddenTabs.add(tabId);
    } else if (mod === 'budgets' && (!changedModule || changedModule === 'budgets')) {
      hiddenTabs.delete('plan');
    }
  }
  // Enforce visible cap if turning Plan back on brought us over limit.
  let visibleCount = prevTabs.order.filter((id) => !hiddenTabs.has(id)).length;
  if (visibleCount > MAX_VISIBLE_TABS) {
    for (const id of ['debts', 'investments'] as const) {
      if (visibleCount <= MAX_VISIBLE_TABS) break;
      if (!hiddenTabs.has(id)) {
        hiddenTabs.add(id);
        visibleCount -= 1;
      }
    }
  }
  const tabs: TabLayout = {
    order: prevTabs.order,
    hidden: prevTabs.order.filter((id) => hiddenTabs.has(id)),
  };

  // 2. Sync Hub Groups & Screens
  const hiddenGroups = new Set<HubGroupId>(prevHub.hiddenGroups);
  const hiddenScreens = new Set<string>(prevHub.hiddenScreens);
  for (const mod of MODULE_IDS) {
    const enabled = modules[mod];
    for (const groupId of MODULE_HUB_GROUPS[mod] ?? []) {
      if (!enabled) hiddenGroups.add(groupId);
      else if (!changedModule || changedModule === mod) hiddenGroups.delete(groupId);
    }
    for (const screenId of MODULE_HUB_SCREENS[mod] ?? []) {
      if (!enabled) hiddenScreens.add(screenId);
      else if (!changedModule || changedModule === mod) hiddenScreens.delete(screenId);
    }
  }
  const hub: HubLayout = {
    groupOrder: prevHub.groupOrder,
    hiddenGroups: Array.from(hiddenGroups),
    hiddenScreens: Array.from(hiddenScreens),
  };

  // 3. Sync Home Overview Cards
  const hiddenCards = new Set<OverviewCardId>(prevOverview.hidden);
  for (const mod of MODULE_IDS) {
    const enabled = modules[mod];
    for (const cardId of MODULE_OVERVIEW_CARDS[mod] ?? []) {
      if (!enabled) hiddenCards.add(cardId);
      else if (!changedModule || changedModule === mod) hiddenCards.delete(cardId);
    }
  }
  const overview: OverviewLayout = {
    order: prevOverview.order,
    hidden: Array.from(hiddenCards),
  };

  return { tabs, hub, overview };
}
