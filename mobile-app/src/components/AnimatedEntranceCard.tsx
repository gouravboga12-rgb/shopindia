import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleProp, View, ViewStyle } from 'react-native';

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
 * cards and sections animate cleanly at 60 FPS strictly when they enter the screen.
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
 * Noticeably smooth, cinematic 60 FPS scroll-triggered card entrance.
 * Uses `measureInWindow` strictly so off-screen cards WAIT until the user
 * actually scrolls them into the visible window before animating.
 */
export const AnimatedEntranceCard: React.FC<AnimatedEntranceCardProps> = ({
  index = 0,
  style,
  children,
}) => {
  const { subscribe, getScrollMetrics } = useScrollViewport();
  const viewRef = useRef<View | null>(null);
  const revealedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    const delay = (index % 2) * 120;
    Animated.parallel([
      Animated.timing(anim, {
        toValue: 1,
        duration: 650,
        delay,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        delay,
        tension: 40,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start();
  }, [anim, scaleAnim, index]);

  const checkVisibility = useCallback(() => {
    if (revealedRef.current || !viewRef.current) return;
    const winH = Dimensions.get('window').height;
    viewRef.current.measureInWindow((_x, pageY, _w, height) => {
      if (revealedRef.current) return;
      if (height > 0 && pageY <= winH - 35 && pageY + height >= 0) {
        triggerReveal();
      } else if (height === 0 && getScrollMetrics().scrollY > 0) {
        triggerReveal();
      }
    });
  }, [getScrollMetrics, triggerReveal]);

  useEffect(() => {
    const unsub = subscribe(checkVisibility);
    const t1 = setTimeout(checkVisibility, 120);
    return () => {
      unsub();
      clearTimeout(t1);
    };
  }, [subscribe, checkVisibility]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.05, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [46, 0],
  });

  return (
    <View ref={viewRef} collapsable={false} onLayout={checkVisibility} style={style}>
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
 * Waits until the section genuinely enters the viewport on scroll.
 */
export const AnimatedSection: React.FC<AnimatedSectionProps> = ({
  delay = 0,
  style,
  children,
}) => {
  const { subscribe, getScrollMetrics } = useScrollViewport();
  const viewRef = useRef<View | null>(null);
  const revealedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    Animated.timing(anim, {
      toValue: 1,
      duration: 700,
      delay,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [anim, delay]);

  const checkVisibility = useCallback(() => {
    if (revealedRef.current || !viewRef.current) return;
    const winH = Dimensions.get('window').height;
    viewRef.current.measureInWindow((_x, pageY, _w, height) => {
      if (revealedRef.current) return;
      if (height > 0 && pageY <= winH - 35 && pageY + height >= 0) {
        triggerReveal();
      } else if (height === 0 && getScrollMetrics().scrollY > 0) {
        triggerReveal();
      }
    });
  }, [getScrollMetrics, triggerReveal]);

  useEffect(() => {
    const unsub = subscribe(checkVisibility);
    const t1 = setTimeout(checkVisibility, 120);
    return () => {
      unsub();
      clearTimeout(t1);
    };
  }, [subscribe, checkVisibility]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.05, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [38, 0],
  });

  return (
    <View ref={viewRef} collapsable={false} onLayout={checkVisibility} style={style}>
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
