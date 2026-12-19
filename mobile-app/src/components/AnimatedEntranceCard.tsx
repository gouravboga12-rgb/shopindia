import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native';

type ScrollListener = () => void;

interface ScrollMetrics {
  scrollY: number;
  viewportH: number;
}

interface ScrollViewportContextValue {
  subscribe: (fn: ScrollListener) => () => void;
  notifyScroll: (offsetY?: number, viewportH?: number) => void;
  getScrollMetrics: () => ScrollMetrics;
}

const DEFAULT_VIEWPORT_H = Dimensions.get('window').height;

const ScrollViewportContext = createContext<ScrollViewportContextValue>({
  subscribe: () => () => {},
  notifyScroll: () => {},
  getScrollMetrics: () => ({ scrollY: 0, viewportH: DEFAULT_VIEWPORT_H }),
});

/**
 * Provides zero-re-render, rAF-throttled viewport scroll notifications so nested
 * cards and sections animate cleanly at 60 FPS as they enter the visible screen.
 */
export const ScrollViewportProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const listenersRef = useRef<Set<ScrollListener>>(new Set());
  const metricsRef = useRef<ScrollMetrics>({ scrollY: 0, viewportH: DEFAULT_VIEWPORT_H });
  const rafRef = useRef<number | null>(null);

  const subscribe = useCallback((fn: ScrollListener) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  }, []);

  const getScrollMetrics = useCallback(() => metricsRef.current, []);

  const notifyScroll = useCallback((offsetY?: number, viewportH?: number) => {
    if (typeof offsetY === 'number' && Number.isFinite(offsetY)) {
      metricsRef.current.scrollY = offsetY;
    }
    if (typeof viewportH === 'number' && Number.isFinite(viewportH) && viewportH > 0) {
      metricsRef.current.viewportH = viewportH;
    }
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      listenersRef.current.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore unmounted listeners
        }
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return (
    <ScrollViewportContext.Provider value={{ subscribe, notifyScroll, getScrollMetrics }}>
      {children}
    </ScrollViewportContext.Provider>
  );
};

export function useScrollViewport() {
  return useContext(ScrollViewportContext);
}

interface AnimatedEntranceCardProps {
  index?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Bulletproof 60 FPS scroll-triggered entrance animation for product & service cards.
 * - Uses native-driver `transform` + `opacity` for silky motion on Android.
 * - Combines `measureInWindow` with `layoutY <= scrollY + viewportH` fallback so
 *   NO card can ever remain stuck invisible.
 */
export const AnimatedEntranceCard: React.FC<AnimatedEntranceCardProps> = ({
  index = 0,
  style,
  children,
}) => {
  const { subscribe, getScrollMetrics } = useScrollViewport();
  const viewRef = useRef<View | null>(null);
  const layoutYRef = useRef<number | null>(null);
  const revealedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.94)).current;

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    const delay = (index % 2) * 65;
    Animated.parallel([
      Animated.timing(anim, {
        toValue: 1,
        duration: 380,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        delay,
        tension: 75,
        friction: 9,
        useNativeDriver: true,
      }),
    ]).start();
  }, [anim, scaleAnim, index]);

  const checkVisibility = useCallback(() => {
    if (revealedRef.current) return;
    const { scrollY, viewportH } = getScrollMetrics();
    const winH = viewportH || Dimensions.get('window').height;

    // Fast layout-based fallback (works even if measureInWindow returns 0)
    if (layoutYRef.current !== null && layoutYRef.current <= scrollY + winH + 60) {
      triggerReveal();
      return;
    }

    if (!viewRef.current) return;
    viewRef.current.measureInWindow((_x, pageY, _w, height) => {
      if (revealedRef.current) return;
      if (height > 0 && pageY <= winH + 24) {
        triggerReveal();
      } else if (height === 0 && index < 4) {
        triggerReveal();
      }
    });
  }, [getScrollMetrics, triggerReveal, index]);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      layoutYRef.current = e.nativeEvent.layout.y;
      checkVisibility();
    },
    [checkVisibility]
  );

  useEffect(() => {
    const unsub = subscribe(checkVisibility);
    const t1 = setTimeout(checkVisibility, 60);
    // Above-the-fold safety guarantee
    const t2 = index < 4 ? setTimeout(triggerReveal, 220 + index * 55) : null;
    return () => {
      unsub();
      clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, [subscribe, checkVisibility, triggerReveal, index]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.08, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [28, 0],
  });

  return (
    <View ref={viewRef} collapsable={false} onLayout={handleLayout} style={style}>
      <Animated.View
        style={{
          width: '100%',
          opacity,
          transform: [{ translateY }, { scale: scaleAnim }],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
};

interface AnimatedSectionProps {
  delay?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Scroll-driven glide entrance for Home storefront sections (Brands, Deals, Trust, Spotlight).
 * Never hides content permanently — includes above-the-fold & layout fallback triggers.
 */
export const AnimatedSection: React.FC<AnimatedSectionProps> = ({
  delay = 0,
  style,
  children,
}) => {
  const { subscribe, getScrollMetrics } = useScrollViewport();
  const viewRef = useRef<View | null>(null);
  const layoutYRef = useRef<number | null>(null);
  const revealedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    Animated.timing(anim, {
      toValue: 1,
      duration: 420,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, delay]);

  const checkVisibility = useCallback(() => {
    if (revealedRef.current) return;
    const { scrollY, viewportH } = getScrollMetrics();
    const winH = viewportH || Dimensions.get('window').height;

    if (layoutYRef.current !== null && layoutYRef.current <= scrollY + winH + 50) {
      triggerReveal();
      return;
    }

    if (!viewRef.current) return;
    viewRef.current.measureInWindow((_x, pageY, _w, height) => {
      if (revealedRef.current) return;
      if (height > 0 && pageY <= winH + 24) {
        triggerReveal();
      }
    });
  }, [getScrollMetrics, triggerReveal]);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      layoutYRef.current = e.nativeEvent.layout.y;
      checkVisibility();
    },
    [checkVisibility]
  );

  useEffect(() => {
    const unsub = subscribe(checkVisibility);
    const t1 = setTimeout(checkVisibility, 90);
    // Guarantee reveal if user has scrolled or section is near top on Android
    const t2 = setTimeout(() => {
      if (!revealedRef.current) {
        const { scrollY, viewportH } = getScrollMetrics();
        if (layoutYRef.current === null || layoutYRef.current <= scrollY + viewportH + 140) {
          triggerReveal();
        }
      }
    }, 360);
    return () => {
      unsub();
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [subscribe, checkVisibility, getScrollMetrics, triggerReveal]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.15, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [22, 0],
  });

  return (
    <View ref={viewRef} collapsable={false} onLayout={handleLayout} style={style}>
      <Animated.View
        style={{
          width: '100%',
          opacity,
          transform: [{ translateY }],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
};
