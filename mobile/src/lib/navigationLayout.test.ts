import {
  ALL_TAB_IDS,
  HUB_GROUP_IDS,
  MAX_VISIBLE_TABS,
  defaultHubLayout,
  defaultTabLayout,
  moveHubGroup,
  moveTabInLayout,
  normalizeHubLayout,
  normalizeTabLayout,
  parseHubLayout,
  parseTabLayout,
  toggleHubGroupVisibility,
  toggleHubScreenVisibility,
  toggleTabVisibility,
  visibleTabIds,
} from './navigationLayout';

describe('navigationLayout', () => {
  it('defaults to the core 5 bottom tabs and keeps investments/debts promotable', () => {
    const layout = defaultTabLayout();
    expect(visibleTabIds(layout)).toEqual(['index', 'transactions', 'plan', 'accounts', 'settings']);
    expect(layout.order).toHaveLength(ALL_TAB_IDS.length);
  });

  it('reorders tabs and enforces locked Home/Hub visibility plus cap', () => {
    let layout = defaultTabLayout();
    layout = moveTabInLayout(layout, 'plan', -1);
    expect(layout.order[1]).toBe('plan');
    expect(moveTabInLayout(layout, 'index', -1).order).toEqual(layout.order);

    // Locked tabs cannot be hidden
    expect(toggleTabVisibility(layout, 'index').hidden).toEqual(layout.hidden);
    expect(toggleTabVisibility(layout, 'settings').hidden).toEqual(layout.hidden);

    // Can promote investments up to MAX_VISIBLE_TABS (6)
    layout = toggleTabVisibility(layout, 'investments');
    expect(visibleTabIds(layout)).toContain('investments');
    expect(visibleTabIds(layout)).toHaveLength(MAX_VISIBLE_TABS);

    // Cannot exceed MAX_VISIBLE_TABS
    const blocked = toggleTabVisibility(layout, 'debts');
    expect(visibleTabIds(blocked)).not.toContain('debts');
  });

  it('repairs partial/corrupt stored tab and hub layouts', () => {
    expect(parseTabLayout(null)).toEqual(defaultTabLayout());
    expect(parseTabLayout('{broken')).toEqual(defaultTabLayout());
    const normalized = normalizeTabLayout({
      order: ['accounts', 'unknown', 'accounts'],
      hidden: ['index', 'plan'],
    });
    expect(normalized.order[0]).toBe('accounts');
    expect(normalized.order).toHaveLength(ALL_TAB_IDS.length);
    expect(normalized.hidden).toEqual(['plan']);

    expect(parseHubLayout(null)).toEqual(defaultHubLayout());
    const hub = normalizeHubLayout({
      groupOrder: ['wealth', 'bogus', 'wealth'],
      hiddenGroups: ['automation', 'nope'],
      hiddenScreens: ['trash', 'fake'],
    });
    expect(hub.groupOrder[0]).toBe('wealth');
    expect(hub.groupOrder).toHaveLength(HUB_GROUP_IDS.length);
    expect(hub.hiddenGroups).toEqual(['automation']);
    expect(hub.hiddenScreens).toEqual(['trash']);
  });

  it('reorders hub groups and toggles group/screen visibility', () => {
    let hub = defaultHubLayout();
    hub = moveHubGroup(hub, 'daily', -1);
    expect(hub.groupOrder.slice(0, 2)).toEqual(['daily', 'shared']);
    hub = toggleHubGroupVisibility(hub, 'automation');
    expect(hub.hiddenGroups).toEqual(['automation']);
    hub = toggleHubScreenVisibility(hub, 'trash');
    expect(hub.hiddenScreens).toEqual(['trash']);
  });
});
