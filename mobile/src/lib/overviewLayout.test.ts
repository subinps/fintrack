import {
  OVERVIEW_CARD_IDS,
  defaultOverviewLayout,
  isOverviewRange,
  moveOverviewCard,
  normalizeOverviewLayout,
  parseOverviewLayout,
  toggleOverviewCardVisibility,
} from './overviewLayout';

describe('overviewLayout', () => {
  it('validates overview range values', () => {
    expect(isOverviewRange('1M')).toBe(true);
    expect(isOverviewRange('3M')).toBe(true);
    expect(isOverviewRange('6M')).toBe(true);
    expect(isOverviewRange('1Y')).toBe(true);
    expect(isOverviewRange('5Y')).toBe(false);
    expect(isOverviewRange(null)).toBe(false);
  });

  it('returns defaults for missing or malformed stored layout', () => {
    expect(parseOverviewLayout(null)).toEqual(defaultOverviewLayout());
    expect(parseOverviewLayout('not-json')).toEqual(defaultOverviewLayout());
  });

  it('repairs partial, duplicate, or unknown card IDs when normalizing', () => {
    const normalized = normalizeOverviewLayout({
      order: ['recent', 'unknownCard', 'recent', 'netWorth'],
      hidden: ['insights', 'bogus', 'insights'],
    });
    expect(normalized.order.slice(0, 2)).toEqual(['recent', 'netWorth']);
    expect(normalized.order).toHaveLength(OVERVIEW_CARD_IDS.length);
    expect(new Set(normalized.order).size).toBe(OVERVIEW_CARD_IDS.length);
    expect(normalized.hidden).toEqual(['insights']);
  });

  it('moves cards up and down while clamping at bounds', () => {
    const start = defaultOverviewLayout();
    expect(moveOverviewCard(start, 'netWorth', -1).order).toEqual(start.order);
    const moved = moveOverviewCard(start, 'cashFlow', -1);
    expect(moved.order[0]).toBe('cashFlow');
    expect(moved.order[1]).toBe('netWorth');
    expect(moveOverviewCard(start, 'insights', 1).order).toEqual(start.order);
  });

  it('toggles card visibility cleanly without duplicates', () => {
    const start = defaultOverviewLayout();
    const hiddenOnce = toggleOverviewCardVisibility(start, 'goals');
    expect(hiddenOnce.hidden).toEqual(['goals']);
    const shownAgain = toggleOverviewCardVisibility(hiddenOnce, 'goals');
    expect(shownAgain.hidden).toEqual([]);
  });
});
