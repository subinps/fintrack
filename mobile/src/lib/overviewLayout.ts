export type OverviewRange = '1M' | '3M' | '6M' | '1Y';

export const OVERVIEW_CARD_IDS = [
  'netWorth',
  'cashFlow',
  'safeToSpend',
  'goals',
  'allocation',
  'recent',
  'topCategories',
  'insights',
] as const;

export type OverviewCardId = (typeof OVERVIEW_CARD_IDS)[number];

export const OVERVIEW_CARD_META: Record<OverviewCardId, { title: string; subtitle: string }> = {
  netWorth: { title: 'Net worth', subtitle: 'Balance trend and assets vs liabilities' },
  cashFlow: { title: 'This month', subtitle: 'Six-month income & expense cash flow' },
  safeToSpend: { title: 'Safe to spend', subtitle: 'Daily budget allowance and category rings' },
  goals: { title: 'Goals', subtitle: 'Progress toward active savings targets' },
  allocation: { title: 'Where it sits', subtitle: 'Asset allocation donut breakdown' },
  recent: { title: 'Recent activity', subtitle: 'Latest five posted transactions' },
  topCategories: { title: 'Top categories', subtitle: 'Largest expense categories this month' },
  insights: { title: 'Insights', subtitle: 'Monthly digest & pattern callout' },
};

export interface OverviewLayout {
  order: OverviewCardId[];
  hidden: OverviewCardId[];
}

export function isOverviewRange(value: string | null): value is OverviewRange {
  return value === '1M' || value === '3M' || value === '6M' || value === '1Y';
}

export function defaultOverviewLayout(): OverviewLayout {
  return {
    order: [...OVERVIEW_CARD_IDS],
    hidden: [],
  };
}

export function normalizeOverviewLayout(raw: unknown): OverviewLayout {
  const valid = new Set<string>(OVERVIEW_CARD_IDS);
  const candidate = (raw && typeof raw === 'object' ? raw : {}) as {
    order?: unknown;
    hidden?: unknown;
  };

  const seen = new Set<OverviewCardId>();
  const order: OverviewCardId[] = [];
  if (Array.isArray(candidate.order)) {
    for (const id of candidate.order) {
      if (typeof id === 'string' && valid.has(id) && !seen.has(id as OverviewCardId)) {
        seen.add(id as OverviewCardId);
        order.push(id as OverviewCardId);
      }
    }
  }
  for (const id of OVERVIEW_CARD_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  const hiddenSeen = new Set<OverviewCardId>();
  const hidden: OverviewCardId[] = [];
  if (Array.isArray(candidate.hidden)) {
    for (const id of candidate.hidden) {
      if (typeof id === 'string' && valid.has(id) && !hiddenSeen.has(id as OverviewCardId)) {
        hiddenSeen.add(id as OverviewCardId);
        hidden.push(id as OverviewCardId);
      }
    }
  }

  return { order, hidden };
}

export function parseOverviewLayout(raw: string | null): OverviewLayout {
  if (!raw) return defaultOverviewLayout();
  try {
    return normalizeOverviewLayout(JSON.parse(raw));
  } catch {
    return defaultOverviewLayout();
  }
}

export function moveOverviewCard(layout: OverviewLayout, id: OverviewCardId, delta: -1 | 1): OverviewLayout {
  const idx = layout.order.indexOf(id);
  if (idx === -1) return layout;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= layout.order.length) return layout;
  const order = [...layout.order];
  const [moved] = order.splice(idx, 1);
  order.splice(nextIdx, 0, moved);
  return { ...layout, order };
}

export function toggleOverviewCardVisibility(layout: OverviewLayout, id: OverviewCardId): OverviewLayout {
  const isHidden = layout.hidden.includes(id);
  const hidden = isHidden ? layout.hidden.filter((item) => item !== id) : [...layout.hidden, id];
  return { ...layout, hidden };
}
