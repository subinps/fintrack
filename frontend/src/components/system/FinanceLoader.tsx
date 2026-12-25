import { useEffect, useState } from 'react';
import { FyndMark } from './FyndLogo';

const DEFAULT_STATUS_MESSAGES = [
  'Balancing your ledger',
  'Syncing your accounts',
  'Preparing fynd.money',
] as const;

export interface FinanceLoaderProps {
  /** "screen" fills the viewport; "compact" renders an inline status pill; "inline" fits inside cards/tables. */
  variant?: 'screen' | 'compact' | 'inline';
  /** Optional explicit label. When omitted in screen mode, messages cycle calmly. */
  label?: string;
}

/**
 * Compact cashflow sparkline equalizer bars (inspired by CRED 1664886709)
 * for buttons, inline table states, and async badges.
 */
export function SparkBars({
  size = 'sm',
  bars = 4,
  className = '',
}: {
  size?: 'xs' | 'sm' | 'md';
  bars?: 3 | 4 | 5;
  className?: string;
}) {
  const scaleClass = size === 'xs' ? 'scale-75' : size === 'md' ? 'scale-110' : '';
  const items = Array.from({ length: bars }, (_, idx) => idx);
  return (
    <span className={`ft-spark-bars ${scaleClass} ${className}`.trim()} aria-hidden="true">
      {items.map((idx) => (
        <span
          key={idx}
          className="ft-spark-bar"
          style={{ animationDelay: `${idx * 110}ms` }}
        />
      ))}
    </span>
  );
}

/**
 * Branded finance loader representing double-entry balance:
 * dual counter-rotating debit/credit orbital arcs around the fynd.money coin
 * paired with staggered cashflow sparkline bars.
 * Pure CSS + SVG, accent-theme aware, and pauses cleanly under reduced motion.
 */
export function FinanceLoader({ variant = 'screen', label }: FinanceLoaderProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (variant !== 'screen' || label) return;
    const id = window.setInterval(() => {
      setStep((prev) => (prev + 1) % DEFAULT_STATUS_MESSAGES.length);
    }, 1650);
    return () => window.clearInterval(id);
  }, [variant, label]);

  const activeText = label ?? DEFAULT_STATUS_MESSAGES[step];

  if (variant === 'inline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-3 py-8 text-center"
      >
        <div className="relative flex h-12 w-12 items-center justify-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 96 96"
            className="ft-loader-orbit-outer absolute inset-0 h-full w-full"
          >
            <circle cx="48" cy="48" r="42" fill="none" stroke="hsl(var(--primary) / 0.16)" strokeWidth="3" />
            <circle
              cx="48"
              cy="48"
              r="42"
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="76 200"
            />
          </svg>
          <SparkBars size="sm" bars={4} />
        </div>
        {label ? <p className="text-xs font-medium text-muted-foreground">{label}</p> : null}
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-2.5 rounded-full border border-border/80 bg-card/80 px-3.5 py-1.5 backdrop-blur-sm"
      >
        <SparkBars size="sm" bars={4} />
        <span className="text-xs font-medium text-muted-foreground">
          {label ?? 'Loading view'}
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-background px-6"
    >
      {/* Subtle ambient financial glow */}
      <div
        aria-hidden="true"
        className="ft-loader-glow pointer-events-none absolute left-1/2 top-1/2 h-[320px] w-[320px] -translate-x-1/2 -translate-y-1/2 rounded-full"
      />

      <div className="relative flex flex-col items-center gap-7">
        {/* Dual counter-rotating orbital arcs (debit & credit in balance) + floating coin */}
        <div className="relative flex h-24 w-24 items-center justify-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 96 96"
            className="ft-loader-orbit-outer absolute inset-0 h-full w-full"
          >
            <circle
              cx="48"
              cy="48"
              r="44"
              fill="none"
              stroke="hsl(var(--primary) / 0.14)"
              strokeWidth="2"
            />
            <circle
              cx="48"
              cy="48"
              r="44"
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="76 200"
            />
          </svg>

          <svg
            aria-hidden="true"
            viewBox="0 0 96 96"
            className="ft-loader-orbit-inner absolute inset-0 h-full w-full"
          >
            <circle
              cx="48"
              cy="48"
              r="34"
              fill="none"
              stroke="hsl(var(--income) / 0.16)"
              strokeWidth="1.5"
            />
            <circle
              cx="48"
              cy="48"
              r="34"
              fill="none"
              stroke="hsl(var(--income))"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="48 166"
            />
          </svg>

          <div className="ft-loader-coin relative flex h-12 w-12 items-center justify-center rounded-full border border-primary/30 bg-card shadow-[0_10px_30px_-10px_hsl(var(--primary)/0.45)]">
            <FyndMark className="h-6 w-6 text-primary" />
          </div>
        </div>

        {/* Brand + live cashflow sparkline pulse + status caption */}
        <div className="flex flex-col items-center gap-2.5 text-center">
          <span className="text-base font-semibold tracking-[-0.02em] text-foreground">
            fynd<span className="text-primary">.</span>money
          </span>

          <div className="flex items-center gap-2.5">
            <span className="ft-spark-bars" aria-hidden="true">
              <span className="ft-spark-bar" style={{ animationDelay: '0ms' }} />
              <span className="ft-spark-bar" style={{ animationDelay: '110ms' }} />
              <span className="ft-spark-bar" style={{ animationDelay: '220ms' }} />
              <span className="ft-spark-bar" style={{ animationDelay: '330ms' }} />
              <span className="ft-spark-bar" style={{ animationDelay: '440ms' }} />
            </span>
            <span
              key={activeText}
              className="ft-loader-caption text-xs font-medium text-muted-foreground"
            >
              {activeText}
            </span>
          </div>
        </div>
      </div>

      <span className="sr-only">{activeText}</span>
    </div>
  );
}
