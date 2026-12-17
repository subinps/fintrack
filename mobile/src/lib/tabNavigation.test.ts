jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: jest.fn() }),
}));

import { defaultEnabledModules } from './modulesLayout';
import { defaultTabLayout, normalizeTabLayout } from './navigationLayout';
import {
  buildSpatialTabSequence,
  consumeTabSlideDirection,
  getAdjacentTab,
  markTabTransition,
  resetTabNavigationStateForTest,
} from './tabNavigation';

describe('tabNavigation spatial sequence and slide direction', () => {
  beforeEach(() => {
    resetTabNavigationStateForTest();
  });

  it('builds spatial sequence with hidden wealth sub-tabs inserted after accounts', () => {
    const seq = buildSpatialTabSequence(defaultTabLayout(), defaultEnabledModules());
    expect(seq).toEqual([
      'index',
      'transactions',
      'plan',
      'accounts',
      'investments',
      'debts',
      'settings',
    ]);
  });

  it('omits disabled modules and walks custom tab order cleanly', () => {
    const mods = { ...defaultEnabledModules(), investments: false };
    const layout = normalizeTabLayout({
      order: ['index', 'plan', 'transactions', 'accounts', 'investments', 'debts', 'settings'],
      hidden: ['investments', 'debts'],
    });
    const seq = buildSpatialTabSequence(layout, mods);
    expect(seq).toEqual(['index', 'plan', 'transactions', 'accounts', 'debts', 'settings']);
    expect(getAdjacentTab('index', 'prev', layout, mods)).toBeNull();
    expect(getAdjacentTab('index', 'next', layout, mods)).toBe('plan');
    expect(getAdjacentTab('accounts', 'next', layout, mods)).toBe('debts');
    expect(getAdjacentTab('settings', 'next', layout, mods)).toBeNull();
  });

  it('consumes explicit swipe hints and spatial tap directions accurately', () => {
    expect(consumeTabSlideDirection('index')).toBe('none');
    markTabTransition('index', 'plan');
    expect(consumeTabSlideDirection('plan')).toBe('next');

    markTabTransition('plan', 'transactions', 'prev');
    expect(consumeTabSlideDirection('transactions')).toBe('prev');

    // Implicit focus shift without explicit mark still resolves direction from sequence
    expect(consumeTabSlideDirection('accounts')).toBe('next');
    expect(consumeTabSlideDirection('transactions')).toBe('prev');
  });
});
