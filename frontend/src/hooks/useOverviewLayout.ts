import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LAYOUT_STORAGE_KEY,
  canvasRows,
  compactLayout,
  defaultLayout,
  fitCardHeight,
  hiddenCards,
  isDefaultLayout,
  moveBox,
  nudgeBox,
  nudgeSize as nudgeSizeBox,
  parseLayout,
  resizeBox,
  restoreCard,
  serializeLayout,
  toggleCard,
  visibleCards,
  type OverviewCardId,
  type OverviewLayout,
} from '@/lib/overview-layout';
import { CUSTOMISE_OVERVIEW_EVENT, OVERVIEW_LAYOUT_RESET_EVENT, clearCustomiseRequest, customiseRequested, applyMotionPreference, readMotionPreference, writeMotionPreference, type MotionPreference } from '@/lib/ui-prefs';

/**
 * The overview layout as the person arranged it. Stored in this browser only, repaired on
 * read (see parseLayout), and written back on every change so a reload keeps the arrangement.
 */
export function useOverviewLayout() {
  const [layout, setLayout] = useState<OverviewLayout>(() => {
    if (typeof window === 'undefined') return defaultLayout();
    try {
      return parseLayout(window.localStorage.getItem(LAYOUT_STORAGE_KEY));
    } catch {
      return defaultLayout();
    }
  });
  const [editing, setEditing] = useState(() => customiseRequested());

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, serializeLayout(layout));
    } catch {
      /* storage disabled: the arrangement still applies for this visit */
    }
  }, [layout]);

  useEffect(() => {
    clearCustomiseRequest();
    const open = () => setEditing(true);
    window.addEventListener(CUSTOMISE_OVERVIEW_EVENT, open);
    return () => window.removeEventListener(CUSTOMISE_OVERVIEW_EVENT, open);
  }, []);

  const cards = useMemo(() => visibleCards(layout), [layout]);
  const hidden = useMemo(() => hiddenCards(layout), [layout]);
  const rows = useMemo(() => canvasRows(layout), [layout]);

  const move = useCallback((id: OverviewCardId, x: number, y: number) => {
    setLayout((current) => moveBox(current, id, x, y));
  }, []);
  const nudge = useCallback((id: OverviewCardId, dx: number, dy: number) => {
    setLayout((current) => nudgeBox(current, id, dx, dy));
  }, []);
  const resize = useCallback((id: OverviewCardId, w: number, h: number) => {
    setLayout((current) => resizeBox(current, id, w, h));
  }, []);
  const nudgeSize = useCallback((id: OverviewCardId, dw: number, dh: number) => {
    setLayout((current) => nudgeSizeBox(current, id, dw, dh));
  }, []);
  const toggle = useCallback((id: OverviewCardId) => {
    setLayout((current) => (current.hidden.includes(id) ? restoreCard(current, id) : toggleCard(current, id)));
  }, []);
  const tidy = useCallback(() => setLayout((current) => compactLayout(current)), []);
  const fit = useCallback((id: OverviewCardId, height: number) => {
    setLayout((current) => fitCardHeight(current, id, height));
  }, []);
  const reset = useCallback(() => setLayout(defaultLayout()), []);

  // A reset from another screen (Profile) must also reach the overview that is already open.
  useEffect(() => {
    const onReset = () => {
      setLayout(defaultLayout());
      try {
        window.localStorage.setItem(LAYOUT_STORAGE_KEY, serializeLayout(defaultLayout()));
      } catch {
        /* storage disabled: the arrangement still applies for this visit */
      }
    };
    window.addEventListener(OVERVIEW_LAYOUT_RESET_EVENT, onReset);
    return () => window.removeEventListener(OVERVIEW_LAYOUT_RESET_EVENT, onReset);
  }, []);

  return {
    layout,
    editing,
    setEditing,
    cards,
    hidden,
    rows,
    move,
    nudge,
    resize,
    nudgeSize,
    toggle,
    tidy,
    fit,
    reset,
    isDefault: isDefaultLayout(layout),
  };
}

/** The motion preference, mirrored onto <html data-motion> for the CSS rules. */
export function useMotionPreference() {
  const [motion, setMotion] = useState<MotionPreference>(() => readMotionPreference());

  useEffect(() => {
    applyMotionPreference(motion);
  }, [motion]);

  const update = useCallback((value: MotionPreference) => {
    writeMotionPreference(value);
    setMotion(value);
  }, []);

  return { motion, setMotion: update };
}
