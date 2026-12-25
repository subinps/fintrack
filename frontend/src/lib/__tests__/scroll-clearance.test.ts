import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf8');

function remValue(css: string, name: string): number {
  const match = css.match(new RegExp(`${name}:\\s*([0-9.]+)rem`));
  if (!match) throw new Error(`Missing ${name}`);
  return Number(match[1]) * 16;
}

describe('fixed shell scroll clearance at 320px', () => {
  const css = read('index.css');
  const dashboard = read('pages/Dashboard.tsx');
  const profile = read('components/ProfileTab.tsx');

  it('reserves top clearance covering the sticky header plus a gap', () => {
    // Header: h-14 (56px) sticky at max(0.625rem, safe-area top).
    expect(dashboard).toContain('sticky top-[max(0.625rem,env(safe-area-inset-top))]');
    expect(dashboard).toContain('flex h-14 items-center');
    expect(remValue(css, '--ft-topbar-height')).toBe(56);
    expect(css).toContain('--ft-topbar-offset: max(0.625rem, env(safe-area-inset-top))');
    expect(css).toContain(
      'scroll-padding-top: calc(var(--ft-topbar-offset) + var(--ft-topbar-height) + 0.75rem)',
    );
    // 10px offset + 56px bar + 12px gap = 78px before content is sliced.
    expect(10 + remValue(css, '--ft-topbar-height') + 12).toBe(78);
  });

  it('reserves bottom clearance covering the fixed dock plus a gap', () => {
    // Dock: 46px buttons, py-1.5 (6px each side), bottom offset 0.75rem.
    expect(dashboard).toContain('fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))]');
    expect(dashboard).toContain('min-h-[46px]');
    expect(remValue(css, '--ft-dock-height')).toBe(58);
    expect(css).toContain('--ft-dock-offset: max(0.75rem, env(safe-area-inset-bottom))');
    expect(css).toContain(
      'scroll-padding-bottom: calc(var(--ft-dock-offset) + var(--ft-dock-height) + 0.75rem)',
    );
    // 12px offset + 58px dock + 12px gap = 82px of bottom clearance.
    expect(12 + remValue(css, '--ft-dock-height') + 12).toBe(82);
  });

  it('keeps end-of-page padding beyond the dock so the last card clears it', () => {
    const paddings = [...dashboard.matchAll(/pb-\[calc\(([0-9.]+)rem\+env\(safe-area-inset-bottom\)\)\]/g)].map(
      (match) => Number(match[1]) * 16,
    );
    expect(paddings.length).toBeGreaterThanOrEqual(2);
    for (const padding of paddings) {
      expect(padding).toBeGreaterThan(12 + 58);
    }
  });

  it('scrolls Settings section tabs into view on section change', () => {
    expect(profile).toContain('sectionTabsRef.current?.scrollIntoView');
    expect(profile).toContain('ref={sectionTabsRef}');
  });
});
