import {
  MODULE_PRESETS,
  applyModulesToLayouts,
  countEnabledModules,
  defaultEnabledModules,
  detectModulePreset,
  isOverviewCardAllowedByModules,
  parseEnabledModules,
} from './modulesLayout';
import { defaultHubLayout, defaultTabLayout } from './navigationLayout';
import { defaultOverviewLayout } from './overviewLayout';

describe('modulesLayout', () => {
  it('defaults to all 6 modules enabled and parses safely', () => {
    const defaults = defaultEnabledModules();
    expect(countEnabledModules(defaults)).toBe(6);
    expect(detectModulePreset(defaults)).toBe('full');
    expect(parseEnabledModules(null)).toEqual(defaults);
    expect(parseEnabledModules('not-json')).toEqual(defaults);
  });

  it('essential preset hides optional tabs, hub groups, and overview cards without touching core ledger', () => {
    const essential = MODULE_PRESETS.find((p) => p.id === 'essential')!.modules;
    const synced = applyModulesToLayouts(
      essential,
      defaultTabLayout(),
      defaultHubLayout(),
      defaultOverviewLayout(),
    );

    expect(synced.tabs.hidden).toContain('plan');
    expect(synced.tabs.hidden).toContain('investments');
    expect(synced.tabs.hidden).toContain('debts');
    expect(synced.tabs.hidden).not.toContain('index');
    expect(synced.tabs.hidden).not.toContain('transactions');
    expect(synced.tabs.hidden).not.toContain('accounts');
    expect(synced.tabs.hidden).not.toContain('settings');

    expect(synced.hub.hiddenGroups).toEqual(expect.arrayContaining(['shared', 'insights', 'automation']));
    expect(synced.overview.hidden).toEqual(
      expect.arrayContaining(['safeToSpend', 'goals', 'topCategories', 'insights']),
    );
    expect(isOverviewCardAllowedByModules('netWorth', essential)).toBe(true);
    expect(isOverviewCardAllowedByModules('cashFlow', essential)).toBe(true);
    expect(isOverviewCardAllowedByModules('safeToSpend', essential)).toBe(false);
  });

  it('re-enabling budgets brings back plan tab, safeToSpend/goals cards, and recurring screen', () => {
    const essential = MODULE_PRESETS.find((p) => p.id === 'essential')!.modules;
    const afterOff = applyModulesToLayouts(
      essential,
      defaultTabLayout(),
      defaultHubLayout(),
      defaultOverviewLayout(),
    );
    const withBudgets = { ...essential, budgets: true };
    const afterOn = applyModulesToLayouts(
      withBudgets,
      afterOff.tabs,
      afterOff.hub,
      afterOff.overview,
      'budgets',
    );

    expect(afterOn.tabs.hidden).not.toContain('plan');
    expect(afterOn.overview.hidden).not.toContain('safeToSpend');
    expect(afterOn.overview.hidden).not.toContain('goals');
    expect(afterOn.hub.hiddenScreens).not.toContain('recurring');
  });
});
