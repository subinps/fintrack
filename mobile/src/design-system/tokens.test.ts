import { readFileSync } from 'fs';
import { join } from 'path';
import { ACCENT_PRESETS, COLORS, FONT_PRESETS, RAW_PALETTES, applyAccent, figures, floatingClearance, resolveFontSet, typeScale } from './tokens';

/**
 * Colour drift guard. The web app's `frontend/src/index.css` is the source of truth for the
 * palette; the mobile token file mirrors it. If someone changes a hue on one platform the other
 * must follow, so this compares the semantic colours rather than trusting a comment.
 */
const CSS_PATH = join(__dirname, '..', '..', '..', 'frontend', 'src', 'index.css');

const KEY_TO_VAR: Record<string, string> = {
  background: '--background',
  foreground: '--foreground',
  card: '--card',
  surface: '--surface',
  surfaceStrong: '--surface-strong',
  primary: '--primary',
  primaryStrong: '--primary-strong',
  primarySoft: '--primary-soft',
  mutedForeground: '--muted-foreground',
  border: '--border',
  borderStrong: '--border-strong',
  income: '--income',
  expense: '--expense',
};

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`Selector ${selector} not found in index.css`);
  return css.slice(start, css.indexOf('}', start));
}

function readTriples(selector: string): Record<string, [number, number, number]> {
  const css = readFileSync(CSS_PATH, 'utf8');
  const source = block(css, selector);
  const triples: Record<string, [number, number, number]> = {};
  for (const match of source.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)%\s+(\d+)%/g)) {
    triples[`--${match[1]}`] = [Number(match[2]), Number(match[3]), Number(match[4])];
  }
  return triples;
}

describe('palette parity with the web app', () => {
  it.each(['light', 'dark'] as const)('%s matches frontend/src/index.css', (scheme) => {
    const triples = readTriples(scheme === 'light' ? ':root' : '.dark');
    const missing: string[] = [];
    for (const [key, variable] of Object.entries(KEY_TO_VAR)) {
      const expected = triples[variable];
      if (!expected) {
        missing.push(variable);
        continue;
      }
      expect({ key, value: RAW_PALETTES[scheme][key as keyof (typeof RAW_PALETTES)['light']] }).toEqual({
        key,
        value: expected,
      });
    }
    expect(missing).toEqual([]);
  });

  it('AMOLED is the dark palette on true black', () => {
    expect(RAW_PALETTES.amoled.background).toEqual([0, 0, 0]);
    expect(RAW_PALETTES.amoled.foreground).toEqual(RAW_PALETTES.dark.foreground);
    expect(RAW_PALETTES.amoled.primary).toEqual(RAW_PALETTES.dark.primary);
  });

  it('applies accent presets without mutating base neutral surfaces', () => {
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(5);
    const emerald = applyAccent(COLORS.dark, 'emerald', 'dark');
    expect(emerald.background).toBe(COLORS.dark.background);
    expect(emerald.foreground).toBe(COLORS.dark.foreground);
    expect(emerald.primary).not.toBe(COLORS.dark.primary);
    expect(applyAccent(COLORS.light, 'copper', 'light')).toBe(COLORS.light);
    expect(applyAccent(COLORS.light, 'cobalt', 'light').primary).not.toBe(COLORS.light.primary);
  });

  it('resolves font presets including Poppins default, DM Sans, Jakarta, Inter, Lexend, and system', () => {
    expect(FONT_PRESETS.length).toBe(6);
    expect(FONT_PRESETS[0].id).toBe('poppins');
    expect(resolveFontSet('poppins').regular).toBe('Poppins_400Regular');
    expect(resolveFontSet('poppins').monoSemibold).toBe('Poppins_700Bold');
    expect(resolveFontSet('dmsans').regular).toBe('DMSans_400Regular');
    expect(resolveFontSet('dmsans').monoSemibold).toBe('DMSans_700Bold');
    expect(resolveFontSet('jakarta').regular).toBe('PlusJakartaSans_400Regular');
    expect(resolveFontSet('inter').semibold).toBe('Inter_600SemiBold');
    expect(resolveFontSet('lexend').bold).toBe('Lexend_700Bold');
    expect(resolveFontSet('system').regular).toBeUndefined();
    expect(resolveFontSet('system').mono).toBe('JetBrainsMono_500Medium');
  });

  it('maintains a monotonic integer type scale and aligned tabular figures ramp', () => {
    const ordered = [
      typeScale.eyebrow.size,
      typeScale.caption.size,
      typeScale.label.size,
      typeScale.body.size,
      typeScale.title.size,
      typeScale.h3.size,
      typeScale.h2.size,
      typeScale.h1.size,
      typeScale.display.size,
    ];
    expect(ordered).toEqual([11, 12, 13, 14, 15, 17, 20, 24, 30]);
    for (let i = 1; i < ordered.length; i += 1) {
      expect(ordered[i]).toBeGreaterThan(ordered[i - 1]);
    }
    expect(figures.display.size).toBe(typeScale.display.size);
    expect(figures.h1.size).toBe(typeScale.h1.size);
    expect(figures.h2.size).toBe(typeScale.h2.size);
    expect(figures.title.size).toBe(typeScale.title.size);
    expect(figures.body.size).toBe(typeScale.body.size);
    expect(figures.caption.size).toBe(typeScale.caption.size);
  });
});

describe('floating control clearance', () => {
  it('tab clearance covers the Add FAB plus the floating AI button stacked above it', () => {
    // Add FAB: 16 offset + 56 tall. AI button sits above that stack with a
    // 60dp halo, top edge near 150. Last rows must scroll past both.
    expect(floatingClearance.tab).toBeGreaterThanOrEqual(160);
  });

  it('stack clearance covers the floating AI button alone', () => {
    expect(floatingClearance.stack).toBeGreaterThanOrEqual(104);
    expect(floatingClearance.stack).toBeLessThan(floatingClearance.tab);
  });
});
