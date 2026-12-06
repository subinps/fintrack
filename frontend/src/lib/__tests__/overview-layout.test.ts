import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORDER,
  GRID_COLUMNS,
  MAX_H,
  MIN_H,
  MIN_W,
  OVERVIEW_CARDS,
  boxesOverlap,
  canvasHeight,
  canvasRows,
  clampBox,
  compactLayout,
  defaultLayout,
  fitCardHeight,
  GRID_GAP,
  hiddenCards,
  isDefaultLayout,
  moveBox,
  nudgeBox,
  nudgeSize,
  parseLayout,
  resizeBox,
  restoreCard,
  ROW_PITCH,
  rowsForHeight,
  serializeLayout,
  toggleCard,
  visibleCards,
  type CardBox,
  type OverviewLayout,
} from '../overview-layout';

const visibleBoxes = (layout: OverviewLayout) => visibleCards(layout).map((id) => layout.boxes[id]);

/** No two visible cards may overlap, and every card must sit inside the twelve columns. */
function hasOverlap(layout: OverviewLayout): boolean {
  const ids = visibleCards(layout);
  return ids.some((id, i) => ids.slice(i + 1).some((other) => boxesOverlap(layout.boxes[id], layout.boxes[other])));
}

function expectTidy(layout: OverviewLayout) {
  const ids = visibleCards(layout);
  for (let i = 0; i < ids.length; i += 1) {
    const box = layout.boxes[ids[i]];
    expect(box.w).toBeGreaterThanOrEqual(MIN_W);
    expect(box.w).toBeLessThanOrEqual(GRID_COLUMNS);
    expect(box.h).toBeGreaterThanOrEqual(MIN_H);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w).toBeLessThanOrEqual(GRID_COLUMNS);
    expect(box.y).toBeGreaterThanOrEqual(0);
    for (let j = i + 1; j < ids.length; j += 1) {
      expect(boxesOverlap(box, layout.boxes[ids[j]])).toBe(false);
    }
  }
}

describe('overview layout', () => {
  it('opens on the same arrangement for everyone, with no overlaps', () => {
    const layout = defaultLayout();
    expect(layout.version).toBe(2);
    expect(Object.keys(layout.boxes)).toHaveLength(DEFAULT_ORDER.length);
    expect(visibleCards(layout)).toEqual(DEFAULT_ORDER);
    expect(layout.hidden).toEqual([]);
    expect(isDefaultLayout(layout)).toBe(true);
    expectTidy(layout);
  });

  it('places the first row side by side and the last row as three equal cards', () => {
    const layout = defaultLayout();
    expect(layout.boxes.networth).toMatchObject({ x: 0, y: 0, w: 8 });
    expect(layout.boxes.budget).toMatchObject({ x: 8, y: 0, w: 4 });
    const lastRow = ['recurring', 'activity', 'accounts'].map((id) => layout.boxes[id as 'recurring']);
    expect(lastRow.map((box) => box.x)).toEqual([0, 4, 8]);
    expect(new Set(lastRow.map((box) => box.y)).size).toBe(1);
  });

  it('drops a card anywhere on the canvas and pushes what it lands on downwards', () => {
    const layout = defaultLayout();
    const moved = moveBox(layout, 'accounts', 0, 0);
    expect(moved.boxes.accounts).toMatchObject({ x: 0, y: 0 });
    // Net worth was there: it keeps its column width and no longer overlaps.
    expect(moved.boxes.networth.y).toBeGreaterThanOrEqual(moved.boxes.accounts.y + moved.boxes.accounts.h);
    expectTidy(moved);
  });

  it('lets a card sit in a gap it was dropped into, without pulling it back up', () => {
    const layout = moveBox(defaultLayout(), 'accounts', 0, 0);
    const networthTop = layout.boxes.networth.y;
    const lowered = moveBox(layout, 'networth', 0, networthTop + 2);
    expect(lowered.boxes.networth.y).toBe(networthTop + 2);
  });

  it('keeps a card inside the canvas when dragged past an edge', () => {
    const layout = defaultLayout();
    expect(moveBox(layout, 'budget', 99, -5).boxes.budget).toMatchObject({ x: 8, y: 0 });
    expect(moveBox(layout, 'networth', -4, 3).boxes.networth.x).toBe(0);
    expect(moveBox(layout, 'networth', 20, 3).boxes.networth.x).toBe(GRID_COLUMNS - 8);
  });

  it('resizes width and height independently and pushes what it grows into', () => {
    const layout = defaultLayout();
    const taller = resizeBox(layout, 'networth', 8, 14);
    expect(taller.boxes.networth).toMatchObject({ w: 8, h: 14 });
    expect(taller.boxes.pulse.y).toBeGreaterThanOrEqual(14);
    expectTidy(taller);

    const unchanged = layout.boxes.budget;
    expect(resizeBox(layout, 'budget', unchanged.w, unchanged.h)).toBe(layout);

    const both = resizeBox(layout, 'budget', 12, 12);
    expect(both.boxes.budget).toMatchObject({ x: 0, w: 12, h: 12 });
    expectTidy(both);
  });

  it('clamps sizes to what the app can draw', () => {
    expect(clampBox({ x: -3, y: -2, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: MIN_W, h: MIN_H });
    expect(clampBox({ x: 40, y: 9999, w: 40, h: 900 })).toMatchObject({ x: 0, w: GRID_COLUMNS, h: MAX_H });
    expect(resizeBox(defaultLayout(), 'cashflow', 1, 1).boxes.cashflow).toMatchObject({ w: MIN_W, h: MIN_H });
  });

  it('moves and resizes one column or row at a time for the keyboard', () => {
    const layout = defaultLayout();
    const box = layout.boxes.signals;
    expect(nudgeBox(layout, 'signals', -1, 0).boxes.signals.x).toBe(box.x - 1);
    expect(nudgeBox(layout, 'signals', 0, 1).boxes.signals.y).toBe(box.y + 1);
    expect(nudgeSize(layout, 'signals', 1, 1).boxes.signals).toMatchObject({ w: box.w + 1, h: box.h + 1 });
    expectTidy(nudgeSize(layout, 'signals', 1, 1));
  });

  it('compacts the holes a drag leaves behind without moving cards between columns', () => {
    const messy = moveBox(defaultLayout(), 'accounts', 0, 0);
    const tidy = compactLayout(messy);
    expectTidy(tidy);
    expect(canvasRows(tidy)).toBeLessThanOrEqual(canvasRows(messy));
    expect(new Set(visibleCards(tidy))).toEqual(new Set(visibleCards(messy)));
    // A card keeps its column and width; only the empty rows above it close.
    for (const id of visibleCards(tidy)) {
      expect(tidy.boxes[id].x).toBe(messy.boxes[id].x);
      expect(tidy.boxes[id].y).toBeLessThanOrEqual(messy.boxes[id].y);
    }
    expect(compactLayout(tidy)).toBe(tidy);
  });

  it('reports the rows the canvas needs', () => {
    const layout = defaultLayout();
    const tallest = Math.max(...visibleBoxes(layout).map((box) => box.y + box.h));
    expect(canvasRows(layout)).toBe(tallest);
    expect(canvasHeight(layout)).toBe(tallest * 46 - 16);
    expect(canvasRows({ ...layout, hidden: [...DEFAULT_ORDER] })).toBe(0);
  });

  it('hides a card, keeps its box, and brings it back below whatever took the spot', () => {
    const layout = defaultLayout();
    const without = toggleCard(layout, 'budget');
    expect(hiddenCards(without)).toEqual(['budget']);
    expect(visibleCards(without)).not.toContain('budget');
    expect(isDefaultLayout(without)).toBe(false);

    const taken = moveBox(without, 'networth', 8, 0);
    const back = restoreCard(taken, 'budget');
    const replaced = restoreCard(back, 'budget');
    expect(replaced).toBe(back);
    expect(visibleCards(back)).toContain('budget');
    expect(back.boxes.budget.x).toBe(8);
    expectTidy(back);
  });

  it('round-trips through storage', () => {
    const layout = resizeBox(moveBox(defaultLayout(), 'trend', 4, 3), 'trend', 7, 11);
    const restored = parseLayout(serializeLayout(layout));
    expect(restored.boxes.trend).toEqual(layout.boxes.trend);
    expect(isDefaultLayout(restored)).toBe(false);
  });

  it('grows a stored card back to its default height when the person never sized it', () => {
    // A layout saved before the default boxes were corrected: too short, so the card's content
    // spilled past its frame and read as an overlap.
    const stale = JSON.stringify({
      version: 2,
      order: [...DEFAULT_ORDER],
      boxes: Object.fromEntries(
        DEFAULT_ORDER.map((id): [string, CardBox] => [id, { ...OVERVIEW_CARDS[id].box, h: MIN_H }])
      ),
      hidden: [],
    });
    const layout = parseLayout(stale);
    for (const id of DEFAULT_ORDER) expect(layout.boxes[id].h).toBe(OVERVIEW_CARDS[id].box.h);
    expectTidy(layout);
  });

  it('keeps a height the person set, even across a reload', () => {
    const shorter = resizeBox(defaultLayout(), 'health', 4, 9);
    const reloaded = parseLayout(serializeLayout(shorter));
    expect(reloaded.sized).toEqual(['health']);
    expect(reloaded.boxes.health.h).toBe(9);
    expectTidy(reloaded);
  });

  it('never changes a card box on its own: only a move or a resize does', () => {
    const layout = defaultLayout();
    // A reload returns the same boxes, an already-tidy layout has nothing to close, and asking for
    // the size a card already has is a no-op — the canvas no longer grows or shrinks cards itself.
    expect(parseLayout(serializeLayout(layout))).toEqual(layout);
    expect(compactLayout(layout)).toBe(layout);
    expect(resizeBox(layout, 'signals', OVERVIEW_CARDS.signals.box.w, OVERVIEW_CARDS.signals.box.h)).toBe(layout);
  });

  it('opens a layout saved before the canvas existed, keeping the widths people chose', () => {
    const legacy = JSON.stringify({
      version: 1,
      order: ['signals', 'networth', 'budget'],
      spans: { signals: 6, networth: 8, budget: 4 },
      hidden: ['activity'],
    });
    const layout = parseLayout(legacy);
    // The first card in the stored list keeps the top-left corner; the rest pack in around it.
    expect(visibleCards(layout)[0]).toBe('signals');
    expect(layout.boxes.signals).toMatchObject({ x: 0, y: 0, w: 6 });
    expect(layout.boxes.networth.w).toBe(8);
    expect(layout.boxes.budget.w).toBe(4);
    expect(hiddenCards(layout)).toEqual(['activity']);
    expect(canvasRows(layout)).toBeGreaterThan(0);
    expectTidy(layout);
  });

  it('repairs a corrupt or partial layout instead of throwing', () => {
    for (const raw of ['', 'not json', '[]', 'null', '{"boxes":"nope"}', '{}']) {
      expect(isDefaultLayout(parseLayout(raw))).toBe(true);
    }
    const partial = parseLayout(
      JSON.stringify({
        version: 2,
        order: ['networth', 'mystery'],
        boxes: { networth: { x: 0, y: 0, w: 99, h: 0 } },
        hidden: ['mystery'],
      })
    );
    // An unknown card is dropped, its size is clamped, and cards the data never mentioned return.
    expect(visibleCards(partial)).not.toContain('mystery');
    expect(visibleCards(partial)).toContain('networth');
    expect(partial.boxes.networth).toMatchObject({ w: GRID_COLUMNS, h: OVERVIEW_CARDS.networth.box.h });
    expect(partial.boxes.budget).toMatchObject({ w: OVERVIEW_CARDS.budget.box.w, h: OVERVIEW_CARDS.budget.box.h });
    expectTidy(partial);
  });

  it('pushes apart overlapping boxes in stored data', () => {
    const overlap = JSON.stringify({
      version: 2,
      order: [...DEFAULT_ORDER],
      boxes: Object.fromEntries(
        DEFAULT_ORDER.map((id): [string, CardBox] => [id, { x: 0, y: 0, w: 4, h: 6 }])
      ),
      hidden: [],
    });
    const layout = parseLayout(overlap);
    expectTidy(layout);
    expect(new Set(visibleBoxes(layout).map((box) => box.y)).size).toBeGreaterThan(1);
  });

  it('tidies a hand-made arrangement without growing it or moving a card down', () => {
    let seed = 987654321;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

    for (let round = 0; round < 250; round += 1) {
      let messy = defaultLayout();
      for (let step = 0; step < 6; step += 1) {
        const id = DEFAULT_ORDER[between(0, DEFAULT_ORDER.length - 1)];
        const kind = between(0, 3);
        if (kind === 0) {
          messy = moveBox(messy, id, messy.boxes[id].x + between(-4, 4), messy.boxes[id].y + between(-3, 6));
        } else if (kind === 1) {
          messy = resizeBox(messy, id, between(MIN_W, 8), between(MIN_H, 16));
        } else if (kind === 2) {
          messy = nudgeBox(messy, id, between(-1, 1), between(0, 2));
        } else {
          messy = nudgeSize(messy, id, between(-1, 1), between(-1, 3));
        }
        const hidden = hiddenCards(messy);
        if (hidden.length > 0 && random() > 0.4) messy = restoreCard(messy, hidden[0]);
        else if (!messy.hidden.includes(id)) messy = toggleCard(messy, id);
        expect(hasOverlap(messy)).toBe(false);
      }

      const tidy = compactLayout(messy);
      expectTidy(tidy);
      expect(canvasRows(tidy)).toBeLessThanOrEqual(canvasRows(messy));
      for (const id of visibleCards(messy)) {
        expect(tidy.boxes[id].y).toBeLessThanOrEqual(messy.boxes[id].y);
        expect(tidy.boxes[id]).toMatchObject({ x: messy.boxes[id].x, w: messy.boxes[id].w, h: messy.boxes[id].h });
      }
      expect(compactLayout(tidy)).toBe(tidy);
    }
  });

  it('brings a reset back to the opening arrangement after a tidy', () => {
    const messy = moveBox(resizeBox(defaultLayout(), 'health', 6, 16), 'accounts', 0, 0);
    const tidy = compactLayout(messy);
    expect(tidy).not.toEqual(defaultLayout());
    expect(isDefaultLayout(tidy)).toBe(false);
    const reset = defaultLayout();
    expect(reset).toEqual(parseLayout(serializeLayout(reset)));
    expect(reset.sized).toEqual([]);
    expect(reset.hidden).toEqual([]);
    expect(isDefaultLayout(reset)).toBe(true);
  });

  it('fits a card to its content instead of holding empty space, and repacks after it', () => {
    const layout = defaultLayout();
    // The opening pulse box is taller than the row of stats it holds, which is the empty space.
    expect(layout.boxes.pulse.h).toBe(13);

    const fitted = fitCardHeight(layout, 'pulse', 250);
    expect(fitted.boxes.pulse.h).toBe(rowsForHeight(250));
    expect(fitted.boxes.pulse.h).toBeLessThan(13);
    // Same column and width: fitting is height-only.
    expect(fitted.boxes.pulse).toMatchObject({ x: layout.boxes.pulse.x, w: layout.boxes.pulse.w });
    expectTidy(fitted);
    // The space it gave back is closed, not left as a gap.
    expect(fitted.boxes.cashflow.y).toBe(fitted.boxes.pulse.y + fitted.boxes.pulse.h);
    expect(fitted.boxes.cashflow.y).toBeLessThan(layout.boxes.cashflow.y);
    expect(canvasRows(fitted)).toBeLessThanOrEqual(canvasRows(layout));
    // Measuring again changes nothing, so the measurement can never oscillate.
    expect(fitCardHeight(fitted, 'pulse', 250)).toBe(fitted);

    // Taller content grows the card and pushes what sits below it, still tidily.
    const taller = fitCardHeight(layout, 'pulse', 900);
    expect(taller.boxes.pulse.h).toBe(rowsForHeight(900));
    expect(taller.boxes.cashflow.y).toBeGreaterThanOrEqual(taller.boxes.pulse.y + taller.boxes.pulse.h);
    expectTidy(taller);

    // A size the person set by hand is never overridden.
    const handSized = resizeBox(layout, 'pulse', 8, 7);
    expect(handSized.sized).toContain('pulse');
    expect(fitCardHeight(handSized, 'pulse', 900).boxes.pulse).toEqual(handSized.boxes.pulse);

    // A reset drops every hand size, so the content decides the size again.
    const reset = defaultLayout();
    expect(reset.sized).toEqual([]);
    expect(reset.arranged).toBe(false);
    expect(fitCardHeight(handSized, 'pulse', 900).sized).toContain('pulse');
    expect(fitCardHeight(reset, 'pulse', 900).boxes.pulse.h).toBe(rowsForHeight(900));

    // An arrangement the person made by hand is never re-tidied behind their back: a card that
    // shrinks leaves the gap instead of pulling the board up.
    const arranged = moveBox(layout, 'pulse', 0, 30);
    expect(arranged.arranged).toBe(true);
    const fittedArranged = fitCardHeight(arranged, 'pulse', 250);
    expect(fittedArranged.boxes.pulse.h).toBe(rowsForHeight(250));
    expect(fittedArranged.boxes.cashflow.y).toBe(arranged.boxes.cashflow.y);
    // A tidy is the person asking for a packed canvas, and packing resumes from there.
    expect(compactLayout(fittedArranged).arranged).toBe(false);
    expect(compactLayout(fittedArranged).boxes.cashflow.y).toBeLessThan(fittedArranged.boxes.cashflow.y);
  });

  it('translates content pixels into whole grid rows', () => {
    // Below the smallest card the floor wins, above the tallest the ceiling does.
    expect(rowsForHeight(0)).toBe(MIN_H);
    expect(rowsForHeight(30)).toBe(MIN_H);
    expect(rowsForHeight(100000)).toBe(MAX_H);
    // The grid rule: h rows hold h * ROW_PITCH - GRID_GAP pixels, so the chosen h must hold the
    // content and one row less must not.
    const pixels = 900;
    const h = rowsForHeight(pixels);
    expect(h * ROW_PITCH - GRID_GAP).toBeGreaterThanOrEqual(pixels);
    expect((h - 1) * ROW_PITCH - GRID_GAP).toBeLessThan(pixels);
  });
});
