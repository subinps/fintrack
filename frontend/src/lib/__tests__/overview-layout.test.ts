import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORDER,
  OVERVIEW_CARDS,
  defaultLayout,
  isDefaultLayout,
  isSpan,
  moveCardTo,
  nudgeCard,
  parseLayout,
  serializeLayout,
  setSpan,
  snapSpan,
  stepSpan,
  toggleCard,
  visibleCards,
} from '../overview-layout';

describe('overview layout', () => {
  it('starts with every card visible in the default order', () => {
    const layout = defaultLayout();
    expect(layout.order).toEqual(DEFAULT_ORDER);
    expect(layout.hidden).toEqual([]);
    expect(visibleCards(layout)).toEqual(DEFAULT_ORDER);
    expect(isDefaultLayout(layout)).toBe(true);
  });

  it('default spans add up to whole rows of twelve', () => {
    const sums = [
      ['networth', 'budget'],
      ['pulse', 'health'],
      ['cashflow', 'spending'],
      ['trend', 'signals'],
      ['recurring', 'activity', 'accounts'],
    ].map((row) => row.reduce((total, id) => total + OVERVIEW_CARDS[id as keyof typeof OVERVIEW_CARDS].span, 0));
    expect(sums).toEqual([12, 12, 12, 12, 12]);
  });

  it('keeps a stored order, size and hidden list', () => {
    const stored = serializeLayout({
      version: 1,
      order: ['accounts', 'networth'],
      spans: { ...defaultLayout().spans, networth: 12 },
      hidden: ['budget'],
    });
    const layout = parseLayout(stored);
    expect(layout.order.slice(0, 2)).toEqual(['accounts', 'networth']);
    expect(layout.order).toHaveLength(DEFAULT_ORDER.length);
    expect(layout.spans.networth).toBe(12);
    expect(layout.hidden).toEqual(['budget']);
    expect(visibleCards(layout)).not.toContain('budget');
  });

  it('repairs junk instead of throwing', () => {
    for (const raw of ['', 'not json', '[]', 'null', '{"order":5,"hidden":"x"}']) {
      expect(parseLayout(raw)).toEqual(defaultLayout());
    }
  });

  it('drops unknown cards, duplicates and sizes that are not on offer', () => {
    const layout = parseLayout(
      JSON.stringify({
        order: ['ghost', 'pulse', 'pulse'],
        spans: { pulse: 7, ghost: 4, accounts: 'wide' },
        hidden: ['ghost', 'pulse', 12],
      }),
    );
    expect(layout.order[0]).toBe('pulse');
    expect(layout.order).toHaveLength(DEFAULT_ORDER.length);
    expect(new Set(layout.order).size).toBe(DEFAULT_ORDER.length);
    expect(layout.spans.pulse).toBe(OVERVIEW_CARDS.pulse.span);
    expect(layout.spans.accounts).toBe(OVERVIEW_CARDS.accounts.span);
    expect(layout.hidden).toEqual(['pulse']);
  });

  it('moves a card to an index, keeping the relative order of the rest', () => {
    const layout = defaultLayout();
    const moved = moveCardTo(layout, 'accounts', 0);
    expect(moved.order[0]).toBe('accounts');
    expect(moved.order.slice(1)).toEqual(DEFAULT_ORDER.filter((id) => id !== 'accounts'));
    expect(moved.order).toHaveLength(DEFAULT_ORDER.length);
  });

  it('clamps a move that points past either end', () => {
    const layout = defaultLayout();
    expect(moveCardTo(layout, 'networth', -5).order[0]).toBe('networth');
    expect(moveCardTo(layout, 'networth', 99).order.at(-1)).toBe('networth');
  });

  it('ignores a move for a card that is not in the layout', () => {
    const layout = defaultLayout();
    expect(moveCardTo(layout, 'ghost' as never, 0)).toBe(layout);
    expect(nudgeCard(layout, 'ghost' as never, 1)).toBe(layout);
  });

  it('nudges by one place in either direction', () => {
    const layout = defaultLayout();
    expect(nudgeCard(layout, 'budget', -1).order[0]).toBe('budget');
    expect(nudgeCard(layout, 'networth', 1).order[1]).toBe('networth');
    expect(nudgeCard(layout, 'networth', -1)).toBe(layout);
  });

  it('steps through the offered widths and stops at the ends', () => {
    const layout = defaultLayout();
    expect(stepSpan(layout, 'budget', 1).spans.budget).toBe(6);
    expect(stepSpan(layout, 'budget', -1).spans.budget).toBe(3);
    expect(setSpan(layout, 'budget', 3).spans.budget).toBe(3);
    const narrow = setSpan(layout, 'budget', 3);
    expect(stepSpan(narrow, 'budget', -1).spans.budget).toBe(3);
    const full = setSpan(layout, 'budget', 12);
    expect(stepSpan(full, 'budget', 1).spans.budget).toBe(12);
  });

  it('snaps a dragged column count to the nearest offered width', () => {
    expect(snapSpan(1)).toBe(3);
    expect(snapSpan(3.4)).toBe(3);
    expect(snapSpan(5)).toBe(4);
    expect(snapSpan(7.9)).toBe(8);
    expect(snapSpan(11)).toBe(12);
  });

  it('hides and restores a card without losing its place', () => {
    const layout = defaultLayout();
    const hidden = toggleCard(layout, 'trend');
    expect(hidden.hidden).toEqual(['trend']);
    expect(visibleCards(hidden)).not.toContain('trend');
    expect(hidden.order).toEqual(DEFAULT_ORDER);
    const back = toggleCard(hidden, 'trend');
    expect(back.hidden).toEqual([]);
  });

  it('only accepts the spans the app can draw', () => {
    expect(isSpan(4)).toBe(true);
    expect(isSpan(5)).toBe(false);
    expect(isSpan('4')).toBe(false);
  });
});
