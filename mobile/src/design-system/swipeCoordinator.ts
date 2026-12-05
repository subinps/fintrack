let parentSwipeLockedUntil = 0;

/**
 * Child horizontal gestures (such as SwipeableRow or horizontal filter strips) call this
 * when activated so the outer screen-level swipe navigator yields cleanly.
 */
export function lockParentSwipe(durationMs = 550): void {
  const next = Date.now() + durationMs;
  if (next > parentSwipeLockedUntil) {
    parentSwipeLockedUntil = next;
  }
}

export function isParentSwipeLocked(): boolean {
  return Date.now() < parentSwipeLockedUntil;
}
