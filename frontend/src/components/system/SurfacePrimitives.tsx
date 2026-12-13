import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { prefersReducedMotion } from '@/lib/ui-prefs';

export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Signature geometric emblem for fynd.money AI (4-point prism star + orbital ledger ring).
 */
export function AiAssistantMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('h-4 w-4 shrink-0', className)}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeDasharray="40 16"
        strokeLinecap="round"
        opacity="0.45"
      />
      <path
        d="M12 4.2L13.95 10.05L19.8 12L13.95 13.95L12 19.8L10.05 13.95L4.2 12L10.05 10.05L12 4.2Z"
        fill="currentColor"
      />
      <circle cx="18.3" cy="5.7" r="1.3" fill="currentColor" opacity="0.88" />
    </svg>
  );
}

/**
 * Triggers a View Transitions API radial clip-path reveal anchored on the pointer
 * coordinates of a theme toggle click. Falls back cleanly on unsupported browsers
 * or when reduced motion is preferred.
 */
export function triggerRadialThemeTransition(
  coords: { clientX?: number; clientY?: number } | null | undefined,
  applyChange: () => void,
): void {
  if (typeof document === 'undefined') {
    applyChange();
    return;
  }

  const x = coords?.clientX ?? window.innerWidth / 2;
  const y = coords?.clientY ?? 40;
  const maxX = Math.max(x, window.innerWidth - x);
  const maxY = Math.max(y, window.innerHeight - y);
  const r = Math.hypot(maxX, maxY);

  const root = document.documentElement;
  root.style.setProperty('--vt-x', `${x}px`);
  root.style.setProperty('--vt-y', `${y}px`);
  root.style.setProperty('--vt-r', `${Math.ceil(r)}px`);

  const startVT = (
    document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    }
  ).startViewTransition;

  if (typeof startVT === 'function' && !prefersReducedMotion()) {
    startVT.call(document, () => {
      applyChange();
    });
  } else {
    applyChange();
  }
}

/**
 * Sliding Light/Dark knob pill with circular View Transitions reveal.
 */
export function RadialThemeToggle({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme !== 'light';

  const selectTheme = (next: 'light' | 'dark', e: ReactMouseEvent<HTMLButtonElement>) => {
    if ((next === 'dark' && isDark) || (next === 'light' && !isDark)) return;
    triggerRadialThemeTransition({ clientX: e.clientX, clientY: e.clientY }, () => {
      setTheme(next);
    });
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={(e) => selectTheme(isDark ? 'light' : 'dark', e)}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Light mode' : 'Dark mode'}
        className={cn(
          'relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/80 bg-surface text-foreground transition-colors hover:border-border-strong hover:bg-muted',
          className,
        )}
      >
        {isDark ? <Sun className="h-4 w-4 text-primary" /> : <Moon className="h-4 w-4 text-primary" />}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme mode"
      className={cn(
        'relative grid w-full grid-cols-2 items-center rounded-full border border-border/80 bg-surface p-1',
        className,
      )}
    >
      <button
        type="button"
        onClick={(e) => selectTheme('light', e)}
        aria-pressed={!isDark}
        className={cn(
          'relative z-10 flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-colors',
          !isDark ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {!isDark && (
          <motion.span
            layoutId="ft-theme-knob"
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="absolute inset-0 -z-10 rounded-full border border-border/70 bg-card shadow-sm"
          />
        )}
        <Sun className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Light</span>
      </button>
      <button
        type="button"
        onClick={(e) => selectTheme('dark', e)}
        aria-pressed={isDark}
        className={cn(
          'relative z-10 flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-colors',
          isDark ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {isDark && (
          <motion.span
            layoutId="ft-theme-knob"
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="absolute inset-0 -z-10 rounded-full border border-border/70 bg-card shadow-sm"
          />
        )}
        <Moon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Dark</span>
      </button>
    </div>
  );
}

/**
 * Animated numeric counter that smoothly eases toward new numeric targets
 * and briefly flashes on live changes. Uses tabular numerals throughout.
 */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString(),
  durationMs = 460,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  durationMs?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState<number>(value);
  const [flashing, setFlashing] = useState(false);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevRef.current;
    if (Math.abs(value - startVal) < 0.001) return;

    prevRef.current = value;
    setFlashing(true);
    const flashTimer = window.setTimeout(() => setFlashing(false), 540);

    if (prefersReducedMotion()) {
      setDisplay(value);
      return () => window.clearTimeout(flashTimer);
    }

    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - (1 - p) ** 3;
      setDisplay(startVal + (value - startVal) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setDisplay(value);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(flashTimer);
    };
  }, [value, durationMs]);

  return (
    <span className={cn('tabular-nums inline-block px-0.5 -mx-0.5', flashing && 'is-flash', className)}>
      {format(display)}
    </span>
  );
}

/**
 * Subtle magnetic cursor pull wrapper for hero CTA buttons.
 */
export function MagneticWrapper({
  children,
  strength = 0.22,
  maxOffset = 6,
  className,
}: {
  children: ReactNode;
  strength?: number;
  maxOffset?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 320, damping: 24 });
  const springY = useSpring(y, { stiffness: 320, damping: 24 });

  const handleMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion() || !ref.current) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
    x.set(Math.max(-maxOffset, Math.min(maxOffset, dx)));
    y.set(Math.max(-maxOffset, Math.min(maxOffset, dy)));
  };

  const reset = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={reset}
      style={{ x: springX, y: springY }}
      className={cn('inline-block', className)}
    >
      {children}
    </motion.div>
  );
}

export interface HeaderStatItem {
  label: string;
  value: string;
  icon: ReactNode;
  tone?: 'primary' | 'income' | 'expense' | 'amber' | 'neutral';
  badge?: string;
  info?: ReactNode;
}

const STAT_ICON_TONES: Record<NonNullable<HeaderStatItem['tone']>, string> = {
  primary: 'bg-primary/12 text-primary border-primary/20',
  income: 'bg-success/12 text-success border-success/20',
  expense: 'bg-destructive/12 text-destructive border-destructive/20',
  amber: 'bg-warning/15 text-warning border-warning/25',
  neutral: 'bg-muted text-muted-foreground border-border',
};

/**
 * 4-column summary stat strip for section headers.
 */
export function HeaderStatStrip({
  stats,
  className,
}: {
  stats: HeaderStatItem[];
  className?: string;
}) {
  if (!stats.length) return null;
  return (
    <div
      className={cn(
        'grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4',
        stats.length === 3 && 'xl:grid-cols-3',
        stats.length === 2 && 'xl:grid-cols-2',
        className,
      )}
    >
      {stats.map((item) => {
        const tone = item.tone ?? 'primary';
        return (
          <div
            key={item.label}
            className="ft-card flex items-start gap-3.5 px-4 py-4"
          >
            <div
              className={cn(
                'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border',
                STAT_ICON_TONES[tone],
              )}
            >
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {item.label}
                </p>
                {item.info}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <span className="text-[17px] font-bold tracking-tight text-foreground tabular-nums">
                  {item.value}
                </span>
                {item.badge ? (
                  <span className="shrink-0 rounded-full bg-surface-strong px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Top header block for feature tabs with optional live status pill, help popover,
 * and multi-stat summary strip.
 */
export function SectionPageHeader({
  eyebrow,
  title,
  info,
  description,
  actions,
  stats,
  liveLabel,
  className,
}: {
  eyebrow?: string;
  title: string;
  info?: ReactNode;
  description?: string;
  actions?: ReactNode;
  stats?: HeaderStatItem[];
  liveLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          {(eyebrow || liveLabel) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {eyebrow ? (
                <span className="eyebrow inline-flex items-center rounded-full border border-border/80 bg-card/80 px-2.5 py-1 text-[10px]">
                  {eyebrow}
                </span>
              ) : null}
              {liveLabel ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success/10 px-2.5 py-0.5 text-[11px] font-semibold text-success">
                  <span className="ft-live-dot" aria-hidden="true" />
                  {liveLabel}
                </span>
              ) : null}
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <h1 className="text-[clamp(1.55rem,2.3vw,2.15rem)] font-bold tracking-[-0.035em] text-foreground">
              {title}
            </h1>
            {info}
          </div>
          {description ? (
            <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {stats && stats.length > 0 ? <HeaderStatStrip stats={stats} /> : null}
    </div>
  );
}

/**
 * Miniature sparkline for KPI cards.
 */
export function TrendSparkline({
  data,
  stroke = 'hsl(var(--primary))',
  height = 34,
  className,
}: {
  data: number[];
  stroke?: string;
  height?: number;
  className?: string;
}) {
  if (!data || data.length < 2) return null;
  const width = 120;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pad = 4;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const d = `M ${points.join(' L ')}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn('w-full overflow-visible', className)}
      style={{ height }}
      aria-hidden="true"
    >
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * KPI card featuring top-right 3D radial sphere orb, concentric ripple watermark,
 * optional sparkline, and animated value transition.
 */
export function KpiOrbCard({
  label,
  value,
  sublabel,
  delta,
  orbTone = 'primary',
  orbIcon,
  sparkline,
  sparklineColor,
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  sublabel?: ReactNode;
  delta?: ReactNode;
  orbTone?: 'primary' | 'income' | 'expense' | 'amber';
  orbIcon?: ReactNode;
  sparkline?: number[];
  sparklineColor?: string;
  onClick?: () => void;
  className?: string;
}) {
  const orbClass =
    orbTone === 'income'
      ? 'ft-orb ft-orb-income'
      : orbTone === 'expense'
        ? 'ft-orb ft-orb-expense'
        : orbTone === 'amber'
          ? 'ft-orb ft-orb-amber'
          : 'ft-orb';

  const Comp = onClick ? 'button' : 'div';

  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'ft-kpi flex w-full flex-col justify-between p-5 text-left',
        onClick && 'card-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {label}
          </p>
          <div className="mt-2 text-[1.65rem] font-bold leading-none tracking-[-0.03em] text-foreground tabular-nums">
            {value}
          </div>
        </div>
        <div
          className={cn(orbClass, 'flex items-center justify-center text-white')}
          aria-hidden="true"
        >
          {orbIcon}
        </div>
      </div>

      {sparkline && sparkline.length >= 2 ? (
        <div className="mt-3">
          <TrendSparkline
            data={sparkline}
            stroke={
              sparklineColor ??
              (orbTone === 'income'
                ? 'hsl(var(--income))'
                : orbTone === 'expense'
                  ? 'hsl(var(--expense))'
                  : orbTone === 'amber'
                    ? 'hsl(var(--warning))'
                    : 'hsl(var(--primary))')
            }
          />
        </div>
      ) : null}

      {(sublabel || delta) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{sublabel}</span>
          {delta}
        </div>
      )}
    </Comp>
  );
}

/**
 * Horizontal meter bar with optional benchmark tick and smooth fill transition.
 */
export function ProgressMeterBar({
  pct,
  tone = 'primary',
  markerPct,
  className,
}: {
  pct: number;
  tone?: 'primary' | 'income' | 'expense' | 'amber';
  markerPct?: number;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const fillClass =
    tone === 'income'
      ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
      : tone === 'expense'
        ? 'bg-gradient-to-r from-rose-500 to-orange-400'
        : tone === 'amber'
          ? 'bg-gradient-to-r from-amber-500 to-yellow-400'
          : 'bg-gradient-to-r from-primary-solid to-primary';

  return (
    <div className={cn('ft-meter', className)}>
      <div
        className={cn('ft-meter-fill', fillClass)}
        style={{ width: `${clamped}%` }}
      />
      {typeof markerPct === 'number' && Number.isFinite(markerPct) ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-0.5 bg-foreground/65"
          style={{ left: `${Math.max(2, Math.min(98, markerPct))}%` }}
        />
      ) : null}
    </div>
  );
}

export function staggerContainer(reduced: boolean) {
  return {
    hidden: reduced ? {} : { opacity: 0 },
    show: reduced
      ? {}
      : {
          opacity: 1,
          transition: {
            staggerChildren: 0.045,
          },
        },
  };
}

export function staggerItem(reduced: boolean) {
  return {
    hidden: reduced ? {} : { opacity: 0, y: 12 },
    show: reduced
      ? {}
      : {
          opacity: 1,
          y: 0,
          transition: { duration: 0.36, ease: MOTION_EASE },
        },
  };
}
