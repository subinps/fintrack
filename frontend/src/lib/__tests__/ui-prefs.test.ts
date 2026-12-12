import { describe, expect, it } from 'vitest';
import {
  countEnabledWebModules,
  defaultWorkspacePrefs,
  isWebTabEnabled,
  WEB_MODULES_META,
} from '../ui-prefs';

describe('Web workspace preferences', () => {
  it('enables all modules and floating AI by default', () => {
    const prefs = defaultWorkspacePrefs();
    expect(prefs.showFloatingAi).toBe(true);
    expect(countEnabledWebModules(prefs)).toBe(WEB_MODULES_META.length);
    expect(isWebTabEnabled('shared', prefs)).toBe(true);
    expect(isWebTabEnabled('ai-agent', prefs)).toBe(true);
  });

  it('hides module tabs when disabled while keeping core books accessible', () => {
    const prefs = defaultWorkspacePrefs();
    prefs.modules.shared = false;
    prefs.modules.recurring = false;
    prefs.modules.ai = false;

    expect(isWebTabEnabled('shared', prefs)).toBe(false);
    expect(isWebTabEnabled('recurring', prefs)).toBe(false);
    expect(isWebTabEnabled('automations', prefs)).toBe(false);
    expect(isWebTabEnabled('ai-agent', prefs)).toBe(false);
    expect(isWebTabEnabled('connect-ai', prefs)).toBe(false);

    expect(isWebTabEnabled('overview', prefs)).toBe(true);
    expect(isWebTabEnabled('transactions', prefs)).toBe(true);
    expect(isWebTabEnabled('accounts', prefs)).toBe(true);
    expect(isWebTabEnabled('profile', prefs)).toBe(true);
    expect(countEnabledWebModules(prefs)).toBe(WEB_MODULES_META.length - 3);
  });
});
