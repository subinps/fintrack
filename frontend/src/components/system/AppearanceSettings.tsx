import { useEffect, useState } from 'react';
import { Check, Palette, Pipette, RotateCcw, SwatchBook } from 'lucide-react';
import { useTheme } from 'next-themes';
import { ThemeChooser } from '@/components/ThemeToggle';
import { cn } from '@/lib/utils';
import {
  ACCENTS,
  PALETTES,
  applyAccent,
  applyPalette,
  readStoredAccent,
  readStoredCustomHex,
  readStoredPalette,
  type AccentId,
  type PaletteId,
} from './accent';

/** Full colour-theme control: theme mode, canvas palette, and a free custom accent. */
export function AppearanceSettings() {
  const [accent, setAccent] = useState<AccentId>('copper');
  const [customHex, setCustomHex] = useState(() => readStoredCustomHex());
  const [palette, setPalette] = useState<PaletteId>('void');
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    setAccent(readStoredAccent());
    setCustomHex(readStoredCustomHex());
    setPalette(readStoredPalette());
  }, []);

  // A custom accent has to re-derive its tokens when light and dark swap.
  useEffect(() => {
    if (readStoredAccent() === 'custom' && resolvedTheme) {
      applyAccent('custom', readStoredCustomHex(), resolvedTheme === 'dark');
    }
  }, [resolvedTheme]);

  const chooseAccent = (id: AccentId, hex?: string) => {
    setAccent(id);
    applyAccent(id, hex);
  };

  const choosePalette = (id: PaletteId) => {
    setPalette(id);
    applyPalette(id);
  };

  return (
    <div className="rounded-panel border border-border bg-card p-5 shadow-panel">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary-strong">
            <Palette className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-body font-semibold text-foreground">Colour theme</h3>
            <p className="text-caption text-muted-foreground">Saved on this browser; the app repaints instantly.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            chooseAccent('copper');
            choosePalette('void');
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-caption font-medium text-muted-foreground transition-colors duration-feedback ease-vault hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset colours
        </button>
      </div>

      <div className="grid gap-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
        <div>
          <p className="eyebrow mb-2" id="appearance-theme">
            <SwatchBook className="mr-1 inline h-3 w-3" aria-hidden="true" />
            Theme
          </p>
          <ThemeChooser />
        </div>

        <div>
          <p className="eyebrow mb-2" id="appearance-canvas">Canvas</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="appearance-canvas">
            {PALETTES.map((option) => {
              const selected = palette === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => choosePalette(option.id)}
                  aria-pressed={selected}
                  title={option.hint}
                  className={cn(
                    'flex min-h-[44px] items-center gap-2.5 rounded-control border p-2 text-left transition-colors duration-feedback ease-vault focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                    selected ? 'border-primary/50 bg-primary/5' : 'border-border bg-surface/60 hover:border-border-strong',
                  )}
                >
                  <span
                    className="palette-preview flex h-9 w-9 shrink-0 items-center justify-center gap-0.5 rounded-lg"
                    data-palette={option.id}
                    aria-hidden="true"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-income" />
                    <span className="h-1.5 w-1.5 rounded-full bg-expense" />
                    <span className="h-1.5 w-1.5 rounded-full bg-chart-3" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-small font-medium leading-snug text-foreground">{option.label}</span>
                    <span className="block text-caption leading-snug text-muted-foreground">{option.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="eyebrow mb-2" id="appearance-accent">Accent colour</p>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby="appearance-accent">
            {ACCENTS.map((option) => {
              const selected = option.id === accent;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => chooseAccent(option.id)}
                  aria-pressed={selected}
                  title={option.label}
                  className={cn(
                    'accent-swatch relative flex h-9 w-9 items-center justify-center rounded-full ring-1 ring-inset ring-border transition-transform duration-feedback ease-vault hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                    selected && 'ring-2 ring-ring scale-105',
                  )}
                  data-swatch={option.id}
                >
                  <span className="sr-only">{option.label}</span>
                  {selected && (
                    <Check className="h-4 w-4 text-primary-foreground" strokeWidth={3} aria-hidden="true" />
                  )}
                </button>
              );
            })}

            <label
              title="Pick any colour"
              className={cn(
                'relative flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-xl ring-1 ring-inset ring-border transition-transform duration-feedback ease-vault hover:scale-105 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-card',
                accent === 'custom' && 'ring-2 ring-ring',
              )}
              style={{ background: customHex }}
            >
              <input
                type="color"
                value={customHex}
                aria-label="Custom accent colour"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(event) => {
                  const value = event.target.value;
                  setCustomHex(value);
                  chooseAccent('custom', value);
                }}
              />
              {accent === 'custom' ? (
                <Check className="h-4 w-4 text-white drop-shadow" strokeWidth={3} aria-hidden="true" />
              ) : (
                <Pipette className="h-3.5 w-3.5 text-white/80 drop-shadow" aria-hidden="true" />
              )}
              <span className="sr-only">Custom accent colour, currently {customHex}</span>
            </label>
          </div>
          <p className="mt-2 text-caption text-muted-foreground">
            {accent === 'custom'
              ? `Custom ${customHex.toUpperCase()} - auto-tuned to stay readable.`
              : 'Tap the pipette to use any colour you like.'}
          </p>
        </div>
      </div>
    </div>
  );
}
