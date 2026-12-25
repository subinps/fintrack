import { Ionicons } from '@expo/vector-icons';

export const ALL_TAB_IDS = [
  'index',
  'transactions',
  'plan',
  'accounts',
  'investments',
  'debts',
  'settings',
] as const;

export type TabRouteId = (typeof ALL_TAB_IDS)[number];

export const LOCKED_TAB_IDS: ReadonlySet<TabRouteId> = new Set(['index', 'settings']);
export const MAX_VISIBLE_TABS = 6;

export interface TabMeta {
  id: TabRouteId;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export const TAB_META: Record<TabRouteId, TabMeta> = {
  index: { id: 'index', label: 'Home', description: 'Overview dashboard & net worth', icon: 'home' },
  transactions: { id: 'transactions', label: 'Activity', description: 'Ledger entries, drafts & search', icon: 'receipt' },
  plan: { id: 'plan', label: 'Plan', description: 'Budgets, goals & bills', icon: 'pie-chart' },
  accounts: { id: 'accounts', label: 'Wealth', description: 'Bank, cash & card accounts', icon: 'wallet' },
  investments: { id: 'investments', label: 'Invest', description: 'Stocks, mutual funds & holdings', icon: 'trending-up' },
  debts: { id: 'debts', label: 'Debts', description: 'Loans, EMIs & receivables', icon: 'card' },
  settings: { id: 'settings', label: 'Hub', description: 'All tools, splits, widgets & settings', icon: 'apps' },
};

export interface TabLayout {
  order: TabRouteId[];
  hidden: TabRouteId[];
}

export function defaultTabLayout(): TabLayout {
  return {
    order: ['index', 'transactions', 'plan', 'accounts', 'investments', 'debts', 'settings'],
    hidden: ['investments', 'debts'],
  };
}

export function normalizeTabLayout(raw: unknown): TabLayout {
  const valid = new Set<string>(ALL_TAB_IDS);
  const candidate = (raw && typeof raw === 'object' ? raw : {}) as { order?: unknown; hidden?: unknown };

  const seen = new Set<TabRouteId>();
  const order: TabRouteId[] = [];
  if (Array.isArray(candidate.order)) {
    for (const id of candidate.order) {
      if (typeof id === 'string' && valid.has(id) && !seen.has(id as TabRouteId)) {
        seen.add(id as TabRouteId);
        order.push(id as TabRouteId);
      }
    }
  }
  for (const id of ALL_TAB_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  const hiddenSet = new Set<TabRouteId>();
  if (Array.isArray(candidate.hidden)) {
    for (const id of candidate.hidden) {
      if (typeof id === 'string' && valid.has(id) && !LOCKED_TAB_IDS.has(id as TabRouteId)) {
        hiddenSet.add(id as TabRouteId);
      }
    }
  }

  // Enforce at most MAX_VISIBLE_TABS visible entries.
  const visible = order.filter((id) => !hiddenSet.has(id));
  if (visible.length > MAX_VISIBLE_TABS) {
    for (const id of [...visible].reverse()) {
      if (!LOCKED_TAB_IDS.has(id) && order.filter((x) => !hiddenSet.has(x)).length > MAX_VISIBLE_TABS) {
        hiddenSet.add(id);
      }
    }
  }

  return { order, hidden: order.filter((id) => hiddenSet.has(id)) };
}

export function parseTabLayout(raw: string | null): TabLayout {
  if (!raw) return defaultTabLayout();
  try {
    return normalizeTabLayout(JSON.parse(raw));
  } catch {
    return defaultTabLayout();
  }
}

export function visibleTabIds(layout: TabLayout): TabRouteId[] {
  const visible = layout.order.filter((id) => !layout.hidden.includes(id));
  return visible.slice(0, MAX_VISIBLE_TABS);
}

export function moveTabInLayout(layout: TabLayout, id: TabRouteId, delta: -1 | 1): TabLayout {
  const idx = layout.order.indexOf(id);
  if (idx === -1) return layout;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= layout.order.length) return layout;
  const order = [...layout.order];
  const [moved] = order.splice(idx, 1);
  order.splice(nextIdx, 0, moved);
  return { ...layout, order };
}

export function toggleTabVisibility(layout: TabLayout, id: TabRouteId): TabLayout {
  if (LOCKED_TAB_IDS.has(id)) return layout;
  const isHidden = layout.hidden.includes(id);
  if (isHidden) {
    if (visibleTabIds(layout).length >= MAX_VISIBLE_TABS) return layout;
    return { ...layout, hidden: layout.hidden.filter((item) => item !== id) };
  }
  return { ...layout, hidden: [...layout.hidden, id] };
}

// ---------------------------------------------------------------------------
// Hub screen feature groups & customizable screen order
// ---------------------------------------------------------------------------

export const HUB_GROUP_IDS = ['shared', 'daily', 'wealth', 'insights', 'automation'] as const;
export type HubGroupId = (typeof HUB_GROUP_IDS)[number];

export interface HubScreenDef {
  id: string;
  groupId: HubGroupId;
  title: string;
  subtitle: string;
  keywords?: string;
  route: string;
  isTabRoute?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  toneKey: 'primary' | 'income' | 'expense' | 'investments' | 'liabilities' | 'info' | 'warning' | 'mutedForeground';
  serverOnlyNote?: string;
}

export const HUB_GROUP_META: Record<
  HubGroupId,
  {
    title: string;
    hint: string;
    icon: keyof typeof Ionicons.glyphMap;
    toneKey: HubScreenDef['toneKey'];
  }
> = {
  shared: { title: 'Shared & splits', hint: 'Groups, split expenses & settlements', icon: 'people-outline', toneKey: 'primary' },
  daily: { title: 'Daily money', hint: 'Recurring bills, receipts & widgets', icon: 'calendar-outline', toneKey: 'warning' },
  wealth: { title: 'Wealth & ledgers', hint: 'Accounts, investments, loans & categories', icon: 'wallet-outline', toneKey: 'income' },
  insights: { title: 'Insights & tax', hint: 'Trends, reports & tax summary', icon: 'bar-chart-outline', toneKey: 'investments' },
  automation: { title: 'Automation & AI', hint: 'Rule scripts, bank alerts & external AI apps', icon: 'sparkles-outline', toneKey: 'info' },
};

export const HUB_SCREENS: readonly HubScreenDef[] = [
  {
    id: 'splits',
    groupId: 'shared',
    title: 'Shared groups & splits',
    subtitle: 'Trips, flatmates and shared expenses',
    route: '/splits',
    icon: 'people-outline',
    toneKey: 'primary',
  },
  {
    id: 'splitsQuickAdd',
    groupId: 'shared',
    title: 'Add shared expense',
    subtitle: 'Jump straight into splitting a bill',
    route: '/splits?quickAdd=1',
    icon: 'add-circle-outline',
    toneKey: 'income',
  },
  {
    id: 'recurring',
    groupId: 'daily',
    title: 'Bills & recurring',
    subtitle: 'Upcoming charges, income & 30-day forecast',
    route: '/recurring',
    icon: 'repeat-outline',
    toneKey: 'warning',
  },
  {
    id: 'receipts',
    groupId: 'daily',
    title: 'Receipts & documents',
    subtitle: 'Upload photos/PDFs and link transactions',
    route: '/receipts',
    icon: 'document-attach-outline',
    toneKey: 'info',
  },
  {
    id: 'widgets',
    groupId: 'daily',
    title: 'Home screen widgets',
    subtitle: 'Live net worth, quick add & split balance widgets',
    route: '/widgets',
    icon: 'apps-outline',
    toneKey: 'primary',
  },
  {
    id: 'reconcile',
    groupId: 'daily',
    title: 'Reconcile balances',
    subtitle: 'Match ledger accounts to your bank statement',
    keywords: 'bank statement match verify balance audit',
    route: '/reconcile',
    icon: 'checkmark-done-outline',
    toneKey: 'income',
  },
  {
    id: 'globalSearch',
    groupId: 'daily',
    title: 'Search everything',
    subtitle: 'Find entries, notes, tags and accounts',
    keywords: 'find filter lookup transaction note tag merchant',
    route: '/search',
    icon: 'search-outline',
    toneKey: 'info',
  },
  {
    id: 'notifications',
    groupId: 'daily',
    title: 'Notifications',
    subtitle: 'Budget alerts, reminders and updates',
    keywords: 'alerts inbox reminders updates',
    route: '/notifications',
    icon: 'notifications-outline',
    toneKey: 'warning',
  },
  {
    id: 'guidedSetup',
    groupId: 'daily',
    title: 'Starter setup',
    subtitle: 'Starter packs and quick ledger templates',
    keywords: 'onboarding template pack starter csv import',
    route: '/onboarding-ledger?fromSettings=1',
    icon: 'compass-outline',
    toneKey: 'income',
  },
  {
    id: 'accounts',
    groupId: 'wealth',
    title: 'Bank, cash & cards',
    subtitle: 'Balances for banks, cash and cards',
    route: '/(tabs)/accounts',
    isTabRoute: true,
    icon: 'wallet-outline',
    toneKey: 'primary',
  },
  {
    id: 'investments',
    groupId: 'wealth',
    title: 'Investments',
    subtitle: 'Stocks, mutual funds & current value',
    keywords: 'stocks mutual funds portfolio sip crypto gold holdings cost basis',
    route: '/(tabs)/investments',
    isTabRoute: true,
    icon: 'trending-up-outline',
    toneKey: 'investments',
  },
  {
    id: 'debts',
    groupId: 'wealth',
    title: 'Loans & dues',
    subtitle: 'EMIs, credit cards and money owed',
    keywords: 'debts loans emi receivable payable lent borrowed',
    route: '/(tabs)/debts',
    isTabRoute: true,
    icon: 'card-outline',
    toneKey: 'liabilities',
  },
  {
    id: 'chartOfAccounts',
    groupId: 'wealth',
    title: 'All accounts & categories',
    subtitle: 'See every account and category in one tree',
    keywords: 'chart of accounts ledger tree asset liability income expense',
    route: '/chart-of-accounts',
    icon: 'git-branch-outline',
    toneKey: 'mutedForeground',
  },
  {
    id: 'categories',
    groupId: 'wealth',
    title: 'Categories',
    subtitle: 'Rename, recolour, reorder',
    route: '/settings/categories',
    icon: 'pricetags-outline',
    toneKey: 'warning',
  },
  {
    id: 'insights',
    groupId: 'insights',
    title: 'Insights',
    subtitle: 'Spending pattern and monthly digest',
    route: '/insights',
    icon: 'sparkles-outline',
    toneKey: 'primary',
  },
  {
    id: 'analytics',
    groupId: 'insights',
    title: 'Analytics',
    subtitle: '6-month trend and top categories',
    route: '/analytics',
    icon: 'bar-chart-outline',
    toneKey: 'investments',
  },
  {
    id: 'reports',
    groupId: 'insights',
    title: 'Reports',
    subtitle: 'P&L, balance sheet, cash flow',
    route: '/reports',
    icon: 'document-text-outline',
    toneKey: 'info',
  },
  {
    id: 'tax',
    groupId: 'insights',
    title: 'Tax',
    subtitle: 'Deductions and regime comparison',
    route: '/tax',
    icon: 'calculator-outline',
    toneKey: 'income',
  },
  {
    id: 'automations',
    groupId: 'automation',
    title: 'Smart rules',
    subtitle: 'Auto-tag, schedule & script your entries',
    keywords: 'finscript automation schedule trigger webhook rule script',
    serverOnlyNote: 'Smart scripts need a fynd.money server',
    route: '/automations',
    icon: 'code-slash-outline',
    toneKey: 'investments',
  },
  {
    id: 'aiAgent',
    groupId: 'automation',
    title: 'fynd.money AI',
    subtitle: 'Log entries & ask questions by chat or receipt',
    keywords: 'chat assistant ocr receipt scan gemini openrouter llm',
    route: '/ai-agent',
    icon: 'sparkles-outline',
    toneKey: 'primary',
  },
  {
    id: 'capturedQueue',
    groupId: 'automation',
    title: 'Captured alerts',
    subtitle: 'Review auto-captured bank & UPI notifications',
    keywords: 'queue notification listener pending sms upi drafts',
    route: '/automation',
    icon: 'file-tray-full-outline',
    toneKey: 'warning',
  },
  {
    id: 'monitoredApps',
    groupId: 'automation',
    title: 'Alert apps',
    subtitle: 'Pick which bank, UPI & SMS apps to watch',
    keywords: 'notification capture whitelist gpay phonepe paytm sms system apps',
    route: '/automation/alert-apps',
    icon: 'apps-outline',
    toneKey: 'income',
  },
  {
    id: 'shareHistory',
    groupId: 'automation',
    title: 'Shared items log',
    subtitle: 'Track screenshots & texts sent via Share to fynd',
    keywords: 'share intent screenshot receipt history status',
    route: '/automation/share-history',
    icon: 'share-social-outline',
    toneKey: 'info',
  },
  {
    id: 'aiMemories',
    groupId: 'automation',
    title: 'AI memories',
    subtitle: 'Default accounts and rules AI always remembers',
    keywords: 'memory rules default merchant account preferences',
    route: '/automation/memories',
    icon: 'bulb-outline',
    toneKey: 'investments',
  },
  {
    id: 'notificationCapture',
    groupId: 'automation',
    title: 'AI & alert settings',
    subtitle: 'API keys, models, keywords & safety rules',
    keywords: 'gemini openrouter custom provider api key keywords filter otp safety',
    route: '/automation/settings',
    icon: 'flash-outline',
    toneKey: 'primary',
  },
  {
    id: 'import',
    groupId: 'automation',
    title: 'Import bank file',
    subtitle: 'Upload a CSV or bank statement file',
    keywords: 'csv ofx xlsx excel upload bank statement',
    route: '/import',
    icon: 'cloud-upload-outline',
    toneKey: 'primary',
  },
  {
    id: 'connectAi',
    groupId: 'automation',
    title: 'Connect AI apps',
    subtitle: 'Link Claude, ChatGPT or Muse (optional)',
    keywords: 'mcp oauth token api claude chatgpt muse cursor',
    serverOnlyNote: 'Needs a synced account - tap to learn more',
    route: '/connect-ai',
    icon: 'hardware-chip-outline',
    toneKey: 'info',
  },
  {
    id: 'trash',
    groupId: 'automation',
    title: 'Trash',
    subtitle: 'Restore voided transactions',
    route: '/trash',
    icon: 'trash-outline',
    toneKey: 'expense',
  },
];

export interface HubLayout {
  groupOrder: HubGroupId[];
  hiddenGroups: HubGroupId[];
  hiddenScreens: string[];
}

export function defaultHubLayout(): HubLayout {
  return {
    groupOrder: [...HUB_GROUP_IDS],
    hiddenGroups: [],
    hiddenScreens: [],
  };
}

export function normalizeHubLayout(raw: unknown): HubLayout {
  const validGroups = new Set<string>(HUB_GROUP_IDS);
  const validScreens = new Set<string>(HUB_SCREENS.map((s) => s.id));
  const candidate = (raw && typeof raw === 'object' ? raw : {}) as {
    groupOrder?: unknown;
    hiddenGroups?: unknown;
    hiddenScreens?: unknown;
  };

  const seenGroups = new Set<HubGroupId>();
  const groupOrder: HubGroupId[] = [];
  if (Array.isArray(candidate.groupOrder)) {
    for (const id of candidate.groupOrder) {
      if (typeof id === 'string' && validGroups.has(id) && !seenGroups.has(id as HubGroupId)) {
        seenGroups.add(id as HubGroupId);
        groupOrder.push(id as HubGroupId);
      }
    }
  }
  for (const id of HUB_GROUP_IDS) {
    if (!seenGroups.has(id)) {
      seenGroups.add(id);
      groupOrder.push(id);
    }
  }

  const hiddenGroups: HubGroupId[] = Array.isArray(candidate.hiddenGroups)
    ? Array.from(new Set(candidate.hiddenGroups.filter((id): id is HubGroupId => typeof id === 'string' && validGroups.has(id))))
    : [];

  const hiddenScreens: string[] = Array.isArray(candidate.hiddenScreens)
    ? Array.from(new Set(candidate.hiddenScreens.filter((id): id is string => typeof id === 'string' && validScreens.has(id))))
    : [];

  return { groupOrder, hiddenGroups, hiddenScreens };
}

export function parseHubLayout(raw: string | null): HubLayout {
  if (!raw) return defaultHubLayout();
  try {
    return normalizeHubLayout(JSON.parse(raw));
  } catch {
    return defaultHubLayout();
  }
}

export function moveHubGroup(layout: HubLayout, groupId: HubGroupId, delta: -1 | 1): HubLayout {
  const idx = layout.groupOrder.indexOf(groupId);
  if (idx === -1) return layout;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= layout.groupOrder.length) return layout;
  const groupOrder = [...layout.groupOrder];
  const [moved] = groupOrder.splice(idx, 1);
  groupOrder.splice(nextIdx, 0, moved);
  return { ...layout, groupOrder };
}

export function toggleHubGroupVisibility(layout: HubLayout, groupId: HubGroupId): HubLayout {
  const isHidden = layout.hiddenGroups.includes(groupId);
  return {
    ...layout,
    hiddenGroups: isHidden
      ? layout.hiddenGroups.filter((g) => g !== groupId)
      : [...layout.hiddenGroups, groupId],
  };
}

export function toggleHubScreenVisibility(layout: HubLayout, screenId: string): HubLayout {
  const isHidden = layout.hiddenScreens.includes(screenId);
  return {
    ...layout,
    hiddenScreens: isHidden
      ? layout.hiddenScreens.filter((s) => s !== screenId)
      : [...layout.hiddenScreens, screenId],
  };
}
