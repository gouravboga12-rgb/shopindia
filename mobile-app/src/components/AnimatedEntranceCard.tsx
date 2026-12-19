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
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const delay = Math.min(index, 6) * 35;
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, index]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 1],
  });

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [12, 0],
  });

  return (
    <View style={style}>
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
