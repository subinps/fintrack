import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Dimensions, Keyboard, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type View } from 'react-native';

interface ScrollableLike {
  scrollTo: (options: { y?: number; x?: number; animated?: boolean }) => void;
}

interface KeyboardMetrics {
  keyboardTopY: number | null;
  keyboardHeight: number;
}

interface KeyboardScrollContextValue {
  ensureVisible: (targetRef: React.RefObject<View | null>) => void;
  clearFocusedTarget: (targetRef: React.RefObject<View | null>) => void;
}

const KeyboardScrollContext = createContext<KeyboardScrollContextValue | null>(null);

const DEFAULT_KEYBOARD_METRICS: KeyboardMetrics = { keyboardTopY: null, keyboardHeight: 0 };

type KeyboardMetricsListener = (metrics: KeyboardMetrics) => void;

const keyboardSubscribers = new Set<KeyboardMetricsListener>();
let sharedMetrics: KeyboardMetrics = DEFAULT_KEYBOARD_METRICS;
let sharedShowSub: { remove: () => void } | null = null;
let sharedHideSub: { remove: () => void } | null = null;

function ensureSharedKeyboardListeners() {
  if (sharedShowSub && sharedHideSub) return;

  const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
  const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

  sharedShowSub = Keyboard.addListener(showEvent, (event) => {
    const windowHeight = Dimensions.get('window').height;
    const rawHeight = event.endCoordinates?.height ?? 0;
    const rawScreenY =
      event.endCoordinates?.screenY && event.endCoordinates.screenY > 0
        ? event.endCoordinates.screenY
        : windowHeight - rawHeight;
    const height = Math.round(rawHeight);
    const screenY = Math.round(rawScreenY);

    if (
      sharedMetrics.keyboardTopY !== null &&
      Math.abs(sharedMetrics.keyboardTopY - screenY) <= 3 &&
      Math.abs(sharedMetrics.keyboardHeight - height) <= 3
    ) {
      return;
    }
    sharedMetrics = { keyboardTopY: screenY, keyboardHeight: height };
    keyboardSubscribers.forEach((listener) => listener(sharedMetrics));
  });

  sharedHideSub = Keyboard.addListener(hideEvent, () => {
    if (sharedMetrics.keyboardTopY === null && sharedMetrics.keyboardHeight === 0) {
      return;
    }
    sharedMetrics = DEFAULT_KEYBOARD_METRICS;
    keyboardSubscribers.forEach((listener) => listener(sharedMetrics));
  });
}

function teardownSharedKeyboardListenersIfUnused() {
  if (keyboardSubscribers.size > 0) return;
  sharedShowSub?.remove();
  sharedHideSub?.remove();
  sharedShowSub = null;
  sharedHideSub = null;
  sharedMetrics = DEFAULT_KEYBOARD_METRICS;
}

/**
 * Tracks the active virtual keyboard top screen-Y coordinate and height across Android/iOS
 * using a single shared listener so mounted screens and hidden sheets do not multiply native
 * Keyboard.addListener subscriptions or fire redundant setState calls on <=3px jitter.
 */
export function useKeyboardMetrics(enabled = true): KeyboardMetrics {
  const [metrics, setMetrics] = useState<KeyboardMetrics>(() =>
    enabled ? sharedMetrics : DEFAULT_KEYBOARD_METRICS,
  );
  const latestMetricsRef = useRef(metrics);
  latestMetricsRef.current = metrics;

  useEffect(() => {
    const updateIfChanged = (next: KeyboardMetrics) => {
      const cur = latestMetricsRef.current;
      if (cur.keyboardTopY === next.keyboardTopY && cur.keyboardHeight === next.keyboardHeight) {
        return;
      }
      latestMetricsRef.current = next;
      setMetrics(next);
    };

    if (!enabled) {
      updateIfChanged(DEFAULT_KEYBOARD_METRICS);
      return;
    }

    const listener: KeyboardMetricsListener = (next) => {
      updateIfChanged(next);
    };

    keyboardSubscribers.add(listener);
    ensureSharedKeyboardListeners();
    updateIfChanged(sharedMetrics);

    return () => {
      keyboardSubscribers.delete(listener);
      teardownSharedKeyboardListenersIfUnused();
    };
  }, [enabled]);

  return metrics;
}

/**
 * Attaches keyboard-aware bottom padding and automatic focused-input scrolling to any ScrollView
 * regardless of whether Android's windowSoftInputMode resized the viewport or not.
 */
export function useKeyboardScrollHost({
  scrollRef,
  getScrollY,
  enabled = true,
}: {
  scrollRef: React.RefObject<ScrollableLike | null>;
  getScrollY?: () => number;
  enabled?: boolean;
}) {
  const viewportRef = useRef<View | null>(null);
  const internalScrollYRef = useRef(0);
  const viewportTopRef = useRef(0);
  const focusedTargetRef = useRef<React.RefObject<View | null> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [extraPaddingBottom, setExtraPaddingBottom] = useState(0);
  const extraPaddingRef = useRef(0);
  extraPaddingRef.current = extraPaddingBottom;
  const { keyboardTopY } = useKeyboardMetrics(enabled);

  // Keep latest callbacks/values in refs so contextValue and effect dependencies remain stable
  // even when callers pass inline getScrollY arrows (e.g. `() => y.value` in Screen.tsx).
  const getScrollYRef = useRef(getScrollY);
  getScrollYRef.current = getScrollY;
  const scrollRefLatest = useRef(scrollRef);
  scrollRefLatest.current = scrollRef;
  const keyboardTopYRef = useRef(keyboardTopY);
  keyboardTopYRef.current = keyboardTopY;

  const readScrollY = useCallback(
    () => (getScrollYRef.current ? getScrollYRef.current() : internalScrollYRef.current),
    [],
  );

  const onScrollTrack = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    internalScrollYRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const scrollTargetIntoView = useCallback(
    (targetRef: React.RefObject<View | null>, kbTopY: number) => {
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        const target = targetRef.current;
        const scroller = scrollRefLatest.current.current;
        if (!target || !scroller || typeof target.measureInWindow !== 'function') return;
        target.measureInWindow((_x, y, _w, h) => {
          if (h <= 0) return;
          const cushion = 28;
          const bottomEdge = y + h + cushion;
          const currentY = readScrollY();
          if (bottomEdge > kbTopY) {
            const delta = bottomEdge - kbTopY;
            scroller.scrollTo({ y: Math.max(0, currentY + delta), animated: true });
          } else if (viewportTopRef.current > 0 && y < viewportTopRef.current + 12) {
            const delta = viewportTopRef.current + 12 - y;
            scroller.scrollTo({ y: Math.max(0, currentY - delta), animated: true });
          }
        });
      }, 70);
    },
    [readScrollY],
  );

  useEffect(() => {
    if (!enabled || keyboardTopY === null) {
      if (extraPaddingRef.current !== 0) {
        setExtraPaddingBottom(0);
      }
      return;
    }

    const vp = viewportRef.current;
    if (vp && typeof vp.measureInWindow === 'function') {
      vp.measureInWindow((_x, y, _w, h) => {
        viewportTopRef.current = y;
        const overlap = h > 0 ? Math.max(0, y + h - keyboardTopY) : 0;
        const nextPadding = Math.round(overlap > 0 ? overlap + 32 : 24);
        if (extraPaddingRef.current !== nextPadding) {
          setExtraPaddingBottom(nextPadding);
        }
      });
    } else if (extraPaddingRef.current !== 24) {
      setExtraPaddingBottom(24);
    }

    if (focusedTargetRef.current) {
      scrollTargetIntoView(focusedTargetRef.current, keyboardTopY);
    }
  }, [enabled, keyboardTopY, scrollTargetIntoView]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  const ensureVisible = useCallback(
    (targetRef: React.RefObject<View | null>) => {
      focusedTargetRef.current = targetRef;
      if (keyboardTopYRef.current !== null) {
        scrollTargetIntoView(targetRef, keyboardTopYRef.current);
      }
    },
    [scrollTargetIntoView],
  );

  const clearFocusedTarget = useCallback((targetRef: React.RefObject<View | null>) => {
    if (focusedTargetRef.current === targetRef) {
      focusedTargetRef.current = null;
    }
  }, []);

  const contextValue = useMemo<KeyboardScrollContextValue>(
    () => ({ ensureVisible, clearFocusedTarget }),
    [ensureVisible, clearFocusedTarget],
  );

  return {
    viewportRef,
    extraPaddingBottom,
    onScrollTrack,
    contextValue,
    keyboardTopY,
  };
}

export function KeyboardScrollProvider({
  value,
  children,
}: {
  value: KeyboardScrollContextValue;
  children: React.ReactNode;
}) {
  return <KeyboardScrollContext.Provider value={value}>{children}</KeyboardScrollContext.Provider>;
}

export function useKeyboardScroll(): KeyboardScrollContextValue | null {
  return useContext(KeyboardScrollContext);
}
