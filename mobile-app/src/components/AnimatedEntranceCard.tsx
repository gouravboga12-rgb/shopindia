import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleProp, View, ViewStyle } from 'react-native';

type ScrollListener = () => void;

interface ScrollViewportContextValue {
  subscribe: (fn: ScrollListener) => () => void;
  notifyScroll: () => void;
}

const ScrollViewportContext = createContext<ScrollViewportContextValue>({
  subscribe: () => () => {},
  notifyScroll: () => {},
});

/**
 * Provides zero-re-render viewport scroll notifications so nested cards
 * animate cleanly as they scroll into the visible screen area.
 */
export const ScrollViewportProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const listenersRef = useRef<Set<ScrollListener>>(new Set());

  const subscribe = useCallback((fn: ScrollListener) => {
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current.delete(fn);
    };
  }, []);

  const notifyScroll = useCallback(() => {
    listenersRef.current.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore unmounted listeners
      }
    });
  }, []);

  return (
    <ScrollViewportContext.Provider value={{ subscribe, notifyScroll }}>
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
 * Scroll-triggered entrance animation matching website ScrollRevealCard (whileInView):
 * Cards below the fold wait until they enter the viewport on scroll, then smoothly fade,
 * slide upward, and scale into place.
 */
export const AnimatedEntranceCard: React.FC<AnimatedEntranceCardProps> = ({
  index = 0,
  style,
  children,
}) => {
  const { subscribe } = useScrollViewport();
  const viewRef = useRef<View | null>(null);
  const revealedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;

  const triggerReveal = useCallback(() => {
    if (revealedRef.current) return;
    revealedRef.current = true;
    const delay = (index % 4) * 45;
    Animated.timing(anim, {
      toValue: 1,
      duration: 360,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, index]);

  const checkVisibility = useCallback(() => {
    if (revealedRef.current || !viewRef.current) return;
    const winH = Dimensions.get('window').height;
    viewRef.current.measureInWindow((_x, pageY, _w, height) => {
      if (height > 0 && pageY <= winH - 12 && pageY + height >= -40) {
        triggerReveal();
      }
    });
  }, [triggerReveal]);

  useEffect(() => {
    const unsub = subscribe(checkVisibility);
    const t1 = setTimeout(checkVisibility, 60);
    const t2 = setTimeout(checkVisibility, 240);
    return () => {
      unsub();
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [subscribe, checkVisibility]);

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [24, 0],
  });

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1],
  });

  return (
    <View ref={viewRef} collapsable={false} onLayout={checkVisibility} style={style}>
      <Animated.View
        style={{
          width: '100%',
          opacity: anim,
          transform: [{ translateY }, { scale }],
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
};
