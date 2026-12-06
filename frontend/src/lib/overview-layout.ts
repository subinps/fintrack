/**
 * The overview is a list of independent cards. This module owns how that list is
 * ordered, sized and hidden, kept free of React and of the DOM so the rules can be
 * exercised without a browser.
 */

export type OverviewCardId =
  | 'networth'
  | 'budget'
  | 'pulse'
  | 'health'
  | 'cashflow'
  | 'spending'
  | 'trend'
  | 'signals'
  | 'recurring'
  | 'activity'
  | 'accounts';

/** Widths are columns out of twelve on a wide screen; phones always show one card per row. */
export type Span = 3 | 4 | 6 | 8 | 12;

export const SPANS: Span[] = [3, 4, 6, 8, 12];

export const SPAN_LABEL: Record<Span, string> = {
  3: 'Quarter',
  4: 'Third',
  6: 'Half',
  8: 'Two thirds',
  12: 'Full',
};

/** Tailwind needs the class written out, so each span maps to a literal class. */
export const SPAN_CLASS: Record<Span, string> = {
  3: 'lg:col-span-3',
  4: 'lg:col-span-4',
  6: 'lg:col-span-6',
  8: 'lg:col-span-8',
  12: 'lg:col-span-12',
};

export interface OverviewCardMeta {
  title: string;
  summary: string;
  span: Span;
}

export const OVERVIEW_CARDS: Record<OverviewCardId, OverviewCardMeta> = {
  networth: { title: 'Net worth', summary: 'What you own minus what you owe, with a snapshot date.', span: 8 },
  budget: { title: 'Budget pulse', summary: 'This month against the plan, category by category.', span: 4 },
  pulse: { title: 'Money in and out', summary: 'Cash in, cash out, savings rate and spend on one row.', span: 8 },
  health: { title: 'Financial health', summary: 'The score dial and what is moving it.', span: 4 },
  cashflow: { title: 'Cashflow', summary: 'Income against spending over the chosen range.', span: 8 },
  spending: { title: 'Where money went', summary: 'The month’s spend split by category.', span: 4 },
  trend: { title: 'Net worth trend', summary: 'Assets, liabilities and net worth month by month.', span: 8 },
  signals: { title: 'Signals', summary: 'Things worth a look, with a link to each screen.', span: 4 },
  recurring: { title: 'Recurring', summary: 'Detected subscriptions and bills.', span: 4 },
  activity: { title: 'Recent activity', summary: 'The last postings on the ledger.', span: 4 },
  accounts: { title: 'Accounts', summary: 'Balances for the accounts you hold.', span: 4 },
};

export const DEFAULT_ORDER: OverviewCardId[] = [
  'networth',
  'budget',
  'pulse',
  'health',
  'cashflow',
  'spending',
  'trend',
  'signals',
  'recurring',
  'activity',
  'accounts',
];

export interface OverviewLayout {
  version: 1;
  order: OverviewCardId[];
  spans: Record<OverviewCardId, Span>;
  hidden: OverviewCardId[];
}

export const LAYOUT_STORAGE_KEY = 'fintrack:overview-layout';

const isCardId = (value: unknown): value is OverviewCardId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(OVERVIEW_CARDS, value);

export function isSpan(value: unknown): value is Span {
  return typeof value === 'number' && (SPANS as number[]).includes(value);
}

export function defaultLayout(): OverviewLayout {
  return {
    version: 1,
    order: [...DEFAULT_ORDER],
    spans: Object.fromEntries(DEFAULT_ORDER.map((id) => [id, OVERVIEW_CARDS[id].span])) as Record<OverviewCardId, Span>,
    hidden: [],
  };
}

/**
 * Reads a stored layout and repairs it: unknown cards are dropped, missing cards are
 * appended in their default place, and a span that is not on offer falls back to the
 * card's own default. A corrupt string yields the default layout rather than an error.
 */
export function parseLayout(raw: string | null | undefined): OverviewLayout {
  if (!raw) return defaultLayout();
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return defaultLayout();
  }
  if (!stored || typeof stored !== 'object') return defaultLayout();
  const source = stored as Partial<OverviewLayout>;
  const base = defaultLayout();

  const order: OverviewCardId[] = [];
  for (const id of Array.isArray(source.order) ? source.order : []) {
    if (isCardId(id) && !order.includes(id)) order.push(id);
  }
  for (const id of base.order) if (!order.includes(id)) order.push(id);

  const spans = { ...base.spans };
  if (source.spans && typeof source.spans === 'object') {
    for (const [id, span] of Object.entries(source.spans)) {
      if (isCardId(id) && isSpan(span)) spans[id] = span;
    }
  }

  const hidden: OverviewCardId[] = [];
  for (const id of Array.isArray(source.hidden) ? source.hidden : []) {
    if (isCardId(id) && !hidden.includes(id)) hidden.push(id);
  }

  return { version: 1, order, spans, hidden };
}

export function serializeLayout(layout: OverviewLayout): string {
  return JSON.stringify(layout);
}

/** True when the layout is untouched — used to disable "Reset" in the UI. */
export function isDefaultLayout(layout: OverviewLayout): boolean {
  const base = defaultLayout();
  return (
    layout.hidden.length === 0 &&
    layout.order.length === base.order.length &&
    layout.order.every((id, index) => id === base.order[index]) &&
    base.order.every((id) => layout.spans[id] === base.spans[id])
  );
}

/** Moves a card so it sits at `toIndex`, keeping every other card in the same relative order. */
export function moveCardTo(layout: OverviewLayout, id: OverviewCardId, toIndex: number): OverviewLayout {
  const from = layout.order.indexOf(id);
  if (from === -1) return layout;
  const target = Math.min(Math.max(toIndex, 0), layout.order.length - 1);
  if (from === target) return layout;
  const order = [...layout.order];
  order.splice(from, 1);
  order.splice(target, 0, id);
  return { ...layout, order };
}

/** Small keyboard-friendly move: negative steps towards the top, positive towards the end. */
export function nudgeCard(layout: OverviewLayout, id: OverviewCardId, steps: number): OverviewLayout {
  const from = layout.order.indexOf(id);
  if (from === -1) return layout;
  return moveCardTo(layout, id, from + steps);
}

export function setSpan(layout: OverviewLayout, id: OverviewCardId, span: Span): OverviewLayout {
  if (layout.spans[id] === span) return layout;
  return { ...layout, spans: { ...layout.spans, [id]: span } };
}

/** Walks the offered widths; a stored span that is not on offer snaps to the next one up. */
export function stepSpan(layout: OverviewLayout, id: OverviewCardId, direction: 1 | -1): OverviewLayout {
  const current = layout.spans[id];
  const index = SPANS.indexOf(current);
  const at = index === -1 ? SPANS.findIndex((span) => span >= current) : index;
  const next = SPANS[Math.min(Math.max(at + direction, 0), SPANS.length - 1)];
  return setSpan(layout, id, next);
}

/** Snaps an arbitrary column count (from a drag) to the nearest offered width. */
export function snapSpan(value: number): Span {
  return SPANS.reduce((best, span) => (Math.abs(span - value) < Math.abs(best - value) ? span : best), SPANS[0]);
}

export function toggleCard(layout: OverviewLayout, id: OverviewCardId): OverviewLayout {
  const hidden = layout.hidden.includes(id)
    ? layout.hidden.filter((entry) => entry !== id)
    : [...layout.hidden, id];
  return { ...layout, hidden };
}

export function isHidden(layout: OverviewLayout, id: OverviewCardId): boolean {
  return layout.hidden.includes(id);
}

/** Cards in the order they should be drawn, hidden ones removed. */
export function visibleCards(layout: OverviewLayout): OverviewCardId[] {
  return layout.order.filter((id) => !layout.hidden.includes(id));
}
