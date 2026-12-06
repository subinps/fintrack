/**
 * The overview is a free canvas on a wide screen: every card owns a box on a twelve-column
 * grid with a fixed row height, so it can be dropped anywhere and resized in both directions.
 * Phones stack the same cards in reading order (row, then column). Kept free of React and the
 * DOM so the geometry can be exercised without a browser.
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

export const GRID_COLUMNS = 12;
/** The gutter between two cards, in pixels. */
export const GRID_GAP = 16;
/** One row of the canvas, gutter included: a card of height `h` is `h * ROW_PITCH - GRID_GAP` tall. */
export const ROW_PITCH = 46;

export const MIN_W = 2;
export const MAX_W = GRID_COLUMNS;
export const MIN_H = 4;
export const MAX_H = 40;

/** Where a card sits and how big it is, in grid units. */
export interface CardBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OverviewCardMeta {
  title: string;
  summary: string;
  box: CardBox;
}

export const OVERVIEW_CARDS: Record<OverviewCardId, OverviewCardMeta> = {
  networth: { title: 'Net worth', summary: 'What you own minus what you owe, with a snapshot date.', box: { x: 0, y: 0, w: 8, h: 10 } },
  budget: { title: 'Budget pulse', summary: 'This month against the plan, category by category.', box: { x: 8, y: 0, w: 4, h: 10 } },
  pulse: { title: 'Money in and out', summary: 'Cash in, cash out, savings rate and spend on one row.', box: { x: 0, y: 10, w: 8, h: 12 } },
  health: { title: 'Financial health', summary: 'The score dial and what is moving it.', box: { x: 8, y: 10, w: 4, h: 13 } },
  cashflow: { title: 'Cashflow', summary: 'Income against spending over the chosen range.', box: { x: 0, y: 23, w: 8, h: 11 } },
  spending: { title: 'Where money went', summary: 'The month’s spend split by category.', box: { x: 8, y: 23, w: 4, h: 11 } },
  trend: { title: 'Net worth trend', summary: 'Assets, liabilities and net worth month by month.', box: { x: 0, y: 34, w: 8, h: 10 } },
  signals: { title: 'Signals', summary: 'Things worth a look, with a link to each screen.', box: { x: 8, y: 34, w: 4, h: 10 } },
  recurring: { title: 'Recurring', summary: 'Detected subscriptions and bills.', box: { x: 0, y: 44, w: 4, h: 10 } },
  activity: { title: 'Recent activity', summary: 'The last postings on the ledger.', box: { x: 4, y: 44, w: 4, h: 10 } },
  accounts: { title: 'Accounts', summary: 'Balances for the accounts you hold.', box: { x: 8, y: 44, w: 4, h: 10 } },
};

/** Stable identity order: used for the hidden list and as the tie-break between equal boxes. */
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
  version: 2;
  order: OverviewCardId[];
  boxes: Record<OverviewCardId, CardBox>;
  hidden: OverviewCardId[];
  /** Cards whose height the person set by hand. Everything else follows the current default. */
  sized?: OverviewCardId[];
}

export const LAYOUT_STORAGE_KEY = 'fintrack:overview-layout';

/** Guards against a corrupt box dragging the canvas a kilometre down the page. */
const MAX_Y = 400;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

const isCardId = (value: unknown): value is OverviewCardId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(OVERVIEW_CARDS, value);

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function boxesOverlap(a: CardBox, b: CardBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Keeps a box inside the canvas and above the smallest card the app will draw. */
export function clampBox(box: CardBox): CardBox {
  const w = clamp(Math.round(box.w), MIN_W, MAX_W);
  const h = clamp(Math.round(box.h), MIN_H, MAX_H);
  return {
    x: clamp(Math.round(box.x), 0, GRID_COLUMNS - w),
    y: clamp(Math.round(box.y), 0, MAX_Y),
    w,
    h,
  };
}

export function boxHeight(box: CardBox): number {
  return box.h * ROW_PITCH - GRID_GAP;
}

export function defaultLayout(): OverviewLayout {
  return {
    version: 2,
    order: [...DEFAULT_ORDER],
    boxes: Object.fromEntries(
      DEFAULT_ORDER.map((id) => [id, { ...OVERVIEW_CARDS[id].box }]),
    ) as Record<OverviewCardId, CardBox>,
    hidden: [],
    sized: [],
  };
}

/**
 * A card the person never sized follows the default height for its card. Without this a layout
 * saved before the defaults were corrected keeps the old, too-short boxes, and the card's content
 * spills below its own frame — which reads as cards overlapping even though the boxes never do.
 */
function adoptDefaultHeights(
  boxes: Record<OverviewCardId, CardBox>,
  order: OverviewCardId[],
  sized: OverviewCardId[],
): Record<OverviewCardId, CardBox> {
  const result = { ...boxes };
  for (const id of order) {
    if (sized.includes(id)) continue;
    const base = OVERVIEW_CARDS[id].box.h;
    if (result[id].h !== base) result[id] = { ...result[id], h: base };
  }
  return result;
}

/** Reading order: top to bottom, then left to right. */
function byPosition(boxes: Record<OverviewCardId, CardBox>) {
  return (a: OverviewCardId, b: OverviewCardId) => {
    const left = boxes[a];
    const right = boxes[b];
    return left.y - right.y || left.x - right.x || DEFAULT_ORDER.indexOf(a) - DEFAULT_ORDER.indexOf(b);
  };
}

function inOrder(order: OverviewCardId[]): OverviewCardId[] {
  const seen: OverviewCardId[] = [];
  for (const id of order) if (isCardId(id) && !seen.includes(id)) seen.push(id);
  for (const id of DEFAULT_ORDER) if (!seen.includes(id)) seen.push(id);
  return seen;
}

function readHidden(value: unknown, order: OverviewCardId[]): OverviewCardId[] {
  const hidden: OverviewCardId[] = [];
  for (const id of Array.isArray(value) ? value : []) {
    if (isCardId(id) && !hidden.includes(id)) hidden.push(id);
  }
  return hidden.filter((id) => order.includes(id));
}

/**
 * Pins `activeId` first, then slides every other card down until it clears the ones already
 * placed. Nothing is pulled upwards: a gap someone leaves on purpose stays a gap.
 */
function settle(
  boxes: Record<OverviewCardId, CardBox>,
  ids: OverviewCardId[],
  activeId?: OverviewCardId,
): Record<OverviewCardId, CardBox> {
  const result = { ...boxes };
  const compare = byPosition(boxes);
  const placed: OverviewCardId[] = [];
  const queue =
    activeId && ids.includes(activeId)
      ? [activeId, ...ids.filter((id) => id !== activeId).sort(compare)]
      : [...ids].sort(compare);

  for (const id of queue) {
    let box = result[id];
    for (let guard = 0; guard < 200; guard += 1) {
      const hits = placed.filter((other) => boxesOverlap(box, result[other]));
      if (hits.length === 0) break;
      const below = Math.max(...hits.map((other) => result[other].y + result[other].h));
      if (below <= box.y) break;
      box = { ...box, y: below };
    }
    result[id] = box;
    placed.push(id);
  }
  return result;
}

function sameBoxes(
  a: Record<OverviewCardId, CardBox>,
  b: Record<OverviewCardId, CardBox>,
  ids: OverviewCardId[],
): boolean {
  return ids.every((id) => {
    const left = a[id];
    const right = b[id];
    return left.x === right.x && left.y === right.y && left.w === right.w && left.h === right.h;
  });
}

/** The first slot where a `w × h` box fits without overlapping anything already placed. */
function firstFree(placed: CardBox[], w: number, h: number): { x: number; y: number } {
  for (let y = 0; y <= MAX_Y; y += 1) {
    for (let x = 0; x <= GRID_COLUMNS - w; x += 1) {
      const box = { x, y, w, h };
      if (!placed.some((other) => boxesOverlap(other, box))) return { x, y };
    }
  }
  return { x: 0, y: MAX_Y };
}

/**
 * Layouts saved before the canvas existed stored an order and five allowed widths. Those still
 * open the way the person left them: same order, same widths, packed into the new grid.
 */
function fromOrderAndSpans(order: OverviewCardId[], spans: unknown, hidden: OverviewCardId[]): OverviewLayout {
  const boxes = {} as Record<OverviewCardId, CardBox>;
  const placed: CardBox[] = [];
  for (const id of order) {
    const stored = spans && typeof spans === 'object' ? (spans as Record<string, unknown>)[id] : undefined;
    const w = isNumber(stored) ? clamp(Math.round(stored), MIN_W, MAX_W) : OVERVIEW_CARDS[id].box.w;
    const h = OVERVIEW_CARDS[id].box.h;
    const slot = firstFree(placed, w, h);
    boxes[id] = { ...slot, w, h };
    placed.push(boxes[id]);
  }
  return { version: 2, order, boxes, hidden, sized: [] };
}

/**
 * Reads a stored layout and repairs it: unknown cards are dropped, missing cards take their
 * default box, sizes are clamped and any overlap the data carried is pushed apart. A corrupt
 * string yields the default layout rather than an error.
 */
export function parseLayout(raw: string | null | undefined): OverviewLayout {
  if (!raw) return defaultLayout();
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return defaultLayout();
  }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return defaultLayout();
  const source = stored as Partial<OverviewLayout> & { boxes?: unknown; spans?: unknown };
  const order = inOrder(Array.isArray(source.order) ? (source.order as OverviewCardId[]) : DEFAULT_ORDER);
  const hidden = readHidden(source.hidden, order);
  const sized: OverviewCardId[] = Array.isArray(source.sized)
    ? (source.sized as unknown[]).filter(isCardId)
    : [];

  if (!source.boxes || typeof source.boxes !== 'object') {
    if (source.spans && typeof source.spans === 'object') return fromOrderAndSpans(order, source.spans, hidden);
    return defaultLayout();
  }

  const base = defaultLayout();
  const boxes = {} as Record<OverviewCardId, CardBox>;
  for (const id of order) {
    const entry = (source.boxes as Record<string, unknown>)[id] as Partial<CardBox> | undefined;
    boxes[id] =
      entry && isNumber(entry.x) && isNumber(entry.y) && isNumber(entry.w) && isNumber(entry.h)
        ? clampBox({ x: entry.x, y: entry.y, w: entry.w, h: entry.h })
        : { ...base.boxes[id] };
  }
  const restored = adoptDefaultHeights(boxes, order, sized);
  const visible = order.filter((id) => !hidden.includes(id));
  return { version: 2, order, boxes: settle(restored, visible), hidden, sized };
}

export function serializeLayout(layout: OverviewLayout): string {
  return JSON.stringify(layout);
}

/** True when the layout is untouched — used to disable "Reset" in the UI. */
export function isDefaultLayout(layout: OverviewLayout): boolean {
  if (layout.hidden.length > 0) return false;
  return DEFAULT_ORDER.every((id) => {
    const box = layout.boxes[id];
    const base = OVERVIEW_CARDS[id].box;
    return box.x === base.x && box.y === base.y && box.w === base.w && box.h === base.h;
  });
}

/** Cards in the order they are drawn, hidden ones removed. */
export function visibleCards(layout: OverviewLayout): OverviewCardId[] {
  return layout.order.filter((id) => !layout.hidden.includes(id)).sort(byPosition(layout.boxes));
}

/** Hidden cards in their stable order — the order the "add back" chips read in. */
export function hiddenCards(layout: OverviewLayout): OverviewCardId[] {
  return layout.order.filter((id) => layout.hidden.includes(id));
}

export function isHidden(layout: OverviewLayout, id: OverviewCardId): boolean {
  return layout.hidden.includes(id);
}

/** Drops a card anywhere on the canvas, pushing whatever it lands on out of the way. */
export function moveBox(layout: OverviewLayout, id: OverviewCardId, x: number, y: number): OverviewLayout {
  const current = layout.boxes[id];
  if (!current) return layout;
  const box = clampBox({ ...current, x, y });
  if (box.x === current.x && box.y === current.y) return layout;
  const visible = visibleCards(layout);
  const boxes = settle({ ...layout.boxes, [id]: box }, visible, id);
  if (sameBoxes(boxes, layout.boxes, visible)) return layout;
  return { ...layout, boxes };
}

/** Changes a card's width and height, pushing whatever it grows into out of the way. */
export function resizeBox(layout: OverviewLayout, id: OverviewCardId, w: number, h: number): OverviewLayout {
  const current = layout.boxes[id];
  if (!current) return layout;
  const box = clampBox({ ...current, w, h });
  if (box.w === current.w && box.h === current.h) return layout;
  const sized = layout.sized?.includes(id) ? layout.sized : [...(layout.sized ?? []), id];
  const visible = visibleCards(layout);
  const boxes = settle({ ...layout.boxes, [id]: box }, visible, id);
  if (sameBoxes(boxes, layout.boxes, visible)) return layout;
  return { ...layout, boxes, sized };
}

/** Keyboard move: one column sideways or one row up and down. */
export function nudgeBox(layout: OverviewLayout, id: OverviewCardId, dx: number, dy: number): OverviewLayout {
  const current = layout.boxes[id];
  if (!current) return layout;
  return moveBox(layout, id, current.x + dx, current.y + dy);
}

/** Keyboard resize: one column wider or narrower, one row taller or shorter. */
export function nudgeSize(layout: OverviewLayout, id: OverviewCardId, dw: number, dh: number): OverviewLayout {
  const current = layout.boxes[id];
  if (!current) return layout;
  return resizeBox(layout, id, current.w + dw, current.h + dh);
}

/**
 * Grows a card nobody has sized until its measured content fits, without marking it as sized.
 * Cards render their content at the width the canvas gives them, so the rows a card needs can
 * only be known in the browser; this is how it is applied. A card that is already tall enough,
 * or one whose height the person set by hand, is left alone.
 */
export function fitContent(layout: OverviewLayout, id: OverviewCardId, rows: number): OverviewLayout {
  const current = layout.boxes[id];
  if (!current) return layout;
  if (layout.sized?.includes(id)) return layout;
  const wanted = clamp(Math.ceil(rows), MIN_H, MAX_H);
  if (wanted <= current.h) return layout;
  const visible = visibleCards(layout);
  const boxes = settle({ ...layout.boxes, [id]: { ...current, h: wanted } }, visible, id);
  if (sameBoxes(boxes, layout.boxes, visible)) return layout;
  return { ...layout, boxes };
}

/** Closes the holes a drag leaves behind without changing the left-to-right arrangement. */
export function compactLayout(layout: OverviewLayout): OverviewLayout {
  const visible = visibleCards(layout);
  const boxes = {} as Record<OverviewCardId, CardBox>;
  const placed: CardBox[] = [];
  for (const id of visible) {
    const box = layout.boxes[id];
    let y = 0;
    for (let guard = 0; guard < 200; guard += 1) {
      const hits = placed.filter((other) => boxesOverlap({ ...box, y }, other));
      if (hits.length === 0) break;
      y = Math.max(...hits.map((other) => other.y + other.h));
    }
    boxes[id] = { ...box, y };
    placed.push(boxes[id]);
  }
  for (const id of layout.order) if (!boxes[id]) boxes[id] = layout.boxes[id];
  if (sameBoxes(boxes, layout.boxes, visible)) return layout;
  return { ...layout, boxes };
}

/** How many rows the canvas needs — the bottom edge of the lowest card. */
export function canvasRows(layout: OverviewLayout): number {
  const visible = visibleCards(layout);
  if (visible.length === 0) return 0;
  return Math.max(...visible.map((id) => layout.boxes[id].y + layout.boxes[id].h));
}

export function canvasHeight(layout: OverviewLayout): number {
  const rows = canvasRows(layout);
  return rows === 0 ? 0 : rows * ROW_PITCH - GRID_GAP;
}

export function toggleCard(layout: OverviewLayout, id: OverviewCardId): OverviewLayout {
  const hidden = layout.hidden.includes(id)
    ? layout.hidden.filter((entry) => entry !== id)
    : [...layout.hidden, id];
  return { ...layout, hidden };
}

/**
 * Puts a hidden card back. It returns underneath whatever moved onto its old spot, which is
 * why the box is settled again with the returning card pinned.
 */
export function restoreCard(layout: OverviewLayout, id: OverviewCardId): OverviewLayout {
  if (!layout.hidden.includes(id)) return layout;
  const shown = toggleCard(layout, id);
  const visible = visibleCards(shown);
  return { ...shown, boxes: settle(shown.boxes, visible, id) };
}
