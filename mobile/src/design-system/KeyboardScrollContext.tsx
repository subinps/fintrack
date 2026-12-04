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

/** Tracks the active virtual keyboard top screen-Y coordinate and height across Android/iOS. */
export function useKeyboardMetrics(): KeyboardMetrics {
  const [metrics, setMetrics] = useState<KeyboardMetrics>({ keyboardTopY: null, keyboardHeight: 0 });

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      const windowHeight = Dimensions.get('window').height;
      const height = event.endCoordinates?.height ?? 0;
      const screenY =
        event.endCoordinates?.screenY && event.endCoordinates.screenY > 0
          ? event.endCoordinates.screenY
          : windowHeight - height;
      setMetrics({ keyboardTopY: screenY, keyboardHeight: height });
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setMetrics({ keyboardTopY: null, keyboardHeight: 0 });
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return metrics;
}

/**
 * Attaches keyboard-aware bottom padding and automatic focused-input scrolling to any ScrollView
 * regardless of whether Android's windowSoftInputMode resized the viewport or not.
 */
export function useKeyboardScrollHost({
  scrollRef,
  getScrollY,
}: {
  scrollRef: React.RefObject<ScrollableLike | null>;
  getScrollY?: () => number;
}) {
  const viewportRef = useRef<View | null>(null);
  const internalScrollYRef = useRef(0);
  const viewportTopRef = useRef(0);
  const focusedTargetRef = useRef<React.RefObject<View | null> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [extraPaddingBottom, setExtraPaddingBottom] = useState(0);
  const { keyboardTopY } = useKeyboardMetrics();

  const readScrollY = useCallback(
    () => (getScrollY ? getScrollY() : internalScrollYRef.current),
    [getScrollY],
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
        const scroller = scrollRef.current;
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
    [readScrollY, scrollRef],
  );

  useEffect(() => {
    if (keyboardTopY === null) {
      setExtraPaddingBottom(0);
      return;
    }

    const vp = viewportRef.current;
    if (vp && typeof vp.measureInWindow === 'function') {
      vp.measureInWindow((_x, y, _w, h) => {
        viewportTopRef.current = y;
        const overlap = h > 0 ? Math.max(0, y + h - keyboardTopY) : 0;
        setExtraPaddingBottom(overlap > 0 ? overlap + 32 : 24);
      });
    } else {
      setExtraPaddingBottom(24);
    }

    if (focusedTargetRef.current) {
      scrollTargetIntoView(focusedTargetRef.current, keyboardTopY);
    }
  }, [keyboardTopY, scrollTargetIntoView]);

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
      if (keyboardTopY !== null) {
        scrollTargetIntoView(targetRef, keyboardTopY);
      }
    },
    [keyboardTopY, scrollTargetIntoView],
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
