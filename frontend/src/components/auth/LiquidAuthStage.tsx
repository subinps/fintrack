import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export type WaveDirection = 'toRegister' | 'toLogin';

export interface WaveSeeds {
  phaseA: number;
  phaseB: number;
  freqScale: number;
}

export function createWaveSeeds(): WaveSeeds {
  return {
    phaseA: Math.random() * Math.PI * 2,
    phaseB: Math.random() * Math.PI * 2,
    freqScale: 0.85 + Math.random() * 0.35,
  };
}

/**
 * Computes organic multi-harmonic wave offsets along y in [0, 1], pinned cleanly to 0 at top & bottom corners.
 */
export function evaluateWaveEdgeX(
  baseX: number,
  yRatio: number,
  amplitude: number,
  seeds: WaveSeeds,
  spreadSign = 1,
): number {
  const envelope = Math.sin(yRatio * Math.PI);
  const w1 = Math.sin(yRatio * Math.PI * 2.4 * seeds.freqScale + seeds.phaseA);
  const w2 = 0.55 * Math.sin(yRatio * Math.PI * 4.2 * seeds.freqScale + seeds.phaseB);
  const offset = envelope * (w1 + w2) * amplitude * spreadSign;
  return Math.max(0, Math.min(100, baseX + offset));
}

/**
 * Generates an SVG path (0..100 coordinate space) representing the sweeping liquid curtain at progress t in [0, 1].
 */
export function buildLiquidCurtainPath(
  t: number,
  direction: WaveDirection,
  seeds: WaveSeeds,
  isDesktopSplit = true,
): string {
  const clamped = Math.max(0, Math.min(1, t));
  const steps = 26;
  const amp = Math.sin(clamped * Math.PI) * 11.5;

  let leftEdgeBase = 0;
  let rightEdgeBase = 100;

  if (isDesktopSplit) {
    if (direction === 'toRegister') {
      // Hero starts on left (0..50), floods to cover 0..100 at midpoint, then uncovers left to settle on right (50..100)
      if (clamped <= 0.5) {
        const p = clamped / 0.5;
        leftEdgeBase = 0;
        rightEdgeBase = 50 + 50 * p;
      } else {
        const p = (clamped - 0.5) / 0.5;
        leftEdgeBase = 50 * p;
        rightEdgeBase = 100;
      }
    } else {
      // Hero starts on right (50..100), floods to cover 0..100 at midpoint, then uncovers right to settle on left (0..50)
      if (clamped <= 0.5) {
        const p = clamped / 0.5;
        leftEdgeBase = 50 - 50 * p;
        rightEdgeBase = 100;
      } else {
        const p = (clamped - 0.5) / 0.5;
        leftEdgeBase = 0;
        rightEdgeBase = 100 - 50 * p;
      }
    }
  } else {
    // Single-column mobile web sweep: floods from one edge to 100, then recedes out opposite edge
    if (direction === 'toRegister') {
      if (clamped <= 0.5) {
        leftEdgeBase = 0;
        rightEdgeBase = (clamped / 0.5) * 100;
      } else {
        leftEdgeBase = ((clamped - 0.5) / 0.5) * 100;
        rightEdgeBase = 100;
      }
    } else {
      if (clamped <= 0.5) {
        leftEdgeBase = 100 - (clamped / 0.5) * 100;
        rightEdgeBase = 100;
      } else {
        leftEdgeBase = 0;
        rightEdgeBase = 100 - ((clamped - 0.5) / 0.5) * 100;
      }
    }
  }

  const pts: string[] = [];
  // Top-left to bottom-left along left boundary
  for (let i = 0; i <= steps; i += 1) {
    const yRatio = i / steps;
    const x =
      leftEdgeBase <= 0.01
        ? 0
        : evaluateWaveEdgeX(leftEdgeBase, yRatio, amp, seeds, -1);
    const y = (yRatio * 100).toFixed(2);
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y}`);
  }
  // Bottom-right to top-right along right boundary
  for (let i = steps; i >= 0; i -= 1) {
    const yRatio = i / steps;
    const x =
      rightEdgeBase >= 99.99
        ? 100
        : evaluateWaveEdgeX(rightEdgeBase, yRatio, amp, seeds, 1);
    const y = (yRatio * 100).toFixed(2);
    pts.push(`L ${x.toFixed(2)} ${y}`);
  }
  pts.push('Z');
  return pts.join(' ');
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function FloatingOrb({
  size,
  className,
  variant = 'hero',
  delay = 0,
  duration = 7.5,
}: {
  size: number;
  className?: string;
  variant?: 'hero' | 'subtle';
  delay?: number;
  duration?: number;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      aria-hidden="true"
      className={cn('pointer-events-none rounded-full', className)}
      style={{
        width: size,
        height: size,
        background:
          variant === 'hero'
            ? 'radial-gradient(circle at 30% 26%, rgba(255,255,255,0.78) 0%, color-mix(in srgb, hsl(var(--primary)) 65%, white 35%) 22%, hsl(var(--primary-solid)) 58%, color-mix(in srgb, hsl(var(--primary-solid)) 42%, black 58%) 100%)'
            : 'radial-gradient(circle at 32% 28%, color-mix(in srgb, hsl(var(--primary)) 45%, white 55%) 0%, hsl(var(--primary) / 0.72) 50%, color-mix(in srgb, hsl(var(--primary-solid)) 55%, black 45%) 100%)',
        boxShadow:
          variant === 'hero'
            ? 'inset 0 2px 6px rgba(255,255,255,0.48), 0 24px 48px -14px hsl(var(--primary-solid) / 0.55)'
            : 'inset 0 1px 4px rgba(255,255,255,0.45), 0 14px 28px -12px hsl(var(--primary) / 0.45)',
      }}
      animate={
        reduceMotion
          ? undefined
          : {
              y: [-8, 9, -8],
              x: [-4, 5, -4],
              scale: [1, 1.035, 1],
            }
      }
      transition={{
        duration,
        delay,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    />
  );
}

export function LiquidWaveCurtain({
  active,
  direction,
  onMidpoint,
  onComplete,
}: {
  active: boolean;
  direction: WaveDirection;
  onMidpoint: () => void;
  onComplete: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const [pathD, setPathD] = useState('');
  const midpointFiredRef = useRef(false);
  const onMidpointRef = useRef(onMidpoint);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onMidpointRef.current = onMidpoint;
  }, [onMidpoint]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    if (!active) {
      setPathD('');
      return;
    }

    if (reduceMotion) {
      onMidpointRef.current();
      onCompleteRef.current();
      return;
    }

    midpointFiredRef.current = false;
    const seeds = createWaveSeeds();
    const isDesktop = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    const durationMs = 780;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const raw = Math.min(1, (now - start) / durationMs);
      const eased = easeInOutCubic(raw);

      if (!midpointFiredRef.current && eased >= 0.48) {
        midpointFiredRef.current = true;
        onMidpointRef.current();
      }

      setPathD(buildLiquidCurtainPath(eased, direction, seeds, isDesktop));

      if (raw < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setPathD('');
        onCompleteRef.current();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, direction, reduceMotion]);

  if (!active || !pathD || reduceMotion) return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
    >
      <defs>
        <linearGradient id="fintrack-liquid-sweep" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style={{ stopColor: 'color-mix(in srgb, hsl(var(--primary)) 82%, white 18%)' }} />
          <stop offset="52%" style={{ stopColor: 'hsl(var(--primary-solid))' }} />
          <stop offset="100%" style={{ stopColor: 'color-mix(in srgb, hsl(var(--primary-solid)) 56%, black 44%)' }} />
        </linearGradient>
      </defs>
      <path d={pathD} fill="url(#fintrack-liquid-sweep)" />
    </svg>
  );
}
