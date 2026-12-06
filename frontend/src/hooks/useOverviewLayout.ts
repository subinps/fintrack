import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LAYOUT_STORAGE_KEY,
  defaultLayout,
  isDefaultLayout,
  moveCardTo,
  nudgeCard,
  parseLayout,
  serializeLayout,
  setSpan,
  stepSpan,
  toggleCard,
  visibleCards,
  type OverviewCardId,
  type OverviewLayout,
  type Span,
} from '@/lib/overview-layout';
import { CUSTOMISE_OVERVIEW_EVENT, clearCustomiseRequest, customiseRequested, applyMotionPreference, readMotionPreference, writeMotionPreference, type MotionPreference } from '@/lib/ui-prefs';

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
  const hidden = useMemo(
    () => layout.order.filter((id) => layout.hidden.includes(id)),
    [layout],
  );

  const move = useCallback((id: OverviewCardId, toIndex: number) => {
    setLayout((current) => moveCardTo(current, id, toIndex));
  }, []);
  const nudge = useCallback((id: OverviewCardId, steps: number) => {
    setLayout((current) => nudgeCard(current, id, steps));
  }, []);
  const resize = useCallback((id: OverviewCardId, span: Span) => {
    setLayout((current) => setSpan(current, id, span));
  }, []);
  const widen = useCallback((id: OverviewCardId, direction: 1 | -1) => {
    setLayout((current) => stepSpan(current, id, direction));
  }, []);
  const toggle = useCallback((id: OverviewCardId) => {
    setLayout((current) => toggleCard(current, id));
  }, []);
  const reset = useCallback(() => setLayout(defaultLayout()), []);

  return {
    layout,
    editing,
    setEditing,
    cards,
    hidden,
    move,
    nudge,
    resize,
    widen,
    toggle,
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
