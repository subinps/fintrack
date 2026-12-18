import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { prefersReducedMotion } from '@/lib/ui-prefs';

/**
 * Scrolls to the URL fragment target after lazy content mounts (H15).
 * The browser's native fragment scroll fires before lazy sections exist,
 * so retry until the node appears, then scroll and move focus to its
 * heading. Reduced motion gets an instant jump.
 */
export function scrollToHashTarget(hash: string): boolean {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  if (!id) return false;
  const target = document.getElementById(id);
  if (!target) return false;
  target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  const heading =
    target instanceof HTMLHeadingElement
      ? target
      : target.querySelector<HTMLElement>('h1, h2, h3, [data-hash-heading]');
  const focusTarget = heading ?? target;
  if (!focusTarget.hasAttribute('tabindex')) focusTarget.setAttribute('tabindex', '-1');
  focusTarget.focus({ preventScroll: true });
  return true;
}

export function useHashScroll(): void {
  const { hash, pathname } = useLocation();

  useEffect(() => {
    if (!hash) return;
    let cancelled = false;
    let attempts = 0;
    const timers: number[] = [];

    const tryScroll = () => {
      if (cancelled) return;
      attempts += 1;
      if (scrollToHashTarget(hash)) return;
      if (attempts < 40) timers.push(window.setTimeout(tryScroll, 50));
    };

    // Two frames so lazy chunks can paint, then retry until the node exists.
    const raf = requestAnimationFrame(() => requestAnimationFrame(tryScroll));
    const onHashChange = () => {
      attempts = 0;
      tryScroll();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [hash, pathname]);
}
