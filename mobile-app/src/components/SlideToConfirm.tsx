import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { ChevronsRight } from 'lucide-react-native';
import { COLORS } from '../constants/theme';

interface SlideToConfirmProps {
  label: string;
  color?: 'orange' | 'emerald' | 'blue';
  disabled?: boolean;
  loading?: boolean;
  onSlideStateChange?: (sliding: boolean) => void;
  onConfirm: () => Promise<void> | void;
}

const THEME_MAP = {
  orange: {
    trackBg: '#FFF7ED',
    trackBorder: '#FDBA74',
    fillBg: '#FED7AA',
    thumbBg: COLORS.quickOrange,
    text: '#9A3412',
  },
  emerald: {
    trackBg: '#ECFDF5',
    trackBorder: '#6EE7B7',
    fillBg: '#A7F3D0',
    thumbBg: COLORS.quickGreen,
    text: '#065F46',
  },
  blue: {
    trackBg: '#EFF6FF',
    trackBorder: '#93C5FD',
    fillBg: '#BFDBFE',
    thumbBg: COLORS.shopBlue,
    text: '#1E3A8A',
  },
};

export const SlideToConfirm: React.FC<SlideToConfirmProps> = ({
  label,
  color = 'orange',
  disabled = false,
  loading = false,
  onSlideStateChange,
  onConfirm,
}) => {
  const palette = THEME_MAP[color];
  const [trackWidth, setTrackWidth] = useState(280);
  const [confirming, setConfirming] = useState(false);
  const thumbSize = 46;
  const maxSlide = Math.max(80, trackWidth - thumbSize - 8);
  const slideX = useRef(new Animated.Value(0)).current;

  const maxSlideRef = useRef(maxSlide);
  maxSlideRef.current = maxSlide;
  const disabledRef = useRef(disabled || loading || confirming);
  disabledRef.current = disabled || loading || confirming;
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;
  const slideStateRef = useRef(onSlideStateChange);
  slideStateRef.current = onSlideStateChange;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabledRef.current,
      onMoveShouldSetPanResponder: (_, gs) =>
        !disabledRef.current && Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        slideStateRef.current?.(true);
      },
      onPanResponderMove: (_, gs) => {
        if (disabledRef.current) return;
        const clamped = Math.max(0, Math.min(gs.dx, maxSlideRef.current));
        slideX.setValue(clamped);
      },
      onPanResponderRelease: async (_, gs) => {
        slideStateRef.current?.(false);
        if (disabledRef.current) return;
        if (gs.dx >= maxSlideRef.current * 0.78) {
          Animated.spring(slideX, {
            toValue: maxSlideRef.current,
            useNativeDriver: false,
          }).start();
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setConfirming(true);
          try {
            await onConfirmRef.current();
          } finally {
            setConfirming(false);
            slideX.setValue(0);
          }
        } else {
          Animated.spring(slideX, {
            toValue: 0,
            useNativeDriver: false,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        slideStateRef.current?.(false);
        Animated.spring(slideX, {
          toValue: 0,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 100) setTrackWidth(w);
  };

  const busy = loading || confirming;
  const fillWidth = slideX.interpolate({
    inputRange: [0, maxSlide],
    outputRange: [thumbSize + 4, trackWidth],
    extrapolate: 'clamp',
  });

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.track,
        {
          backgroundColor: palette.trackBg,
          borderColor: palette.trackBorder,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.fill,
          {
            width: fillWidth,
            backgroundColor: palette.fillBg,
          },
        ]}
      />
      <Text style={[styles.label, { color: palette.text }]} numberOfLines={1}>
        {busy ? 'Confirming...' : label}
      </Text>
      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.thumb,
          {
            backgroundColor: palette.thumbBg,
            transform: [{ translateX: slideX }],
          },
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={COLORS.white} />
        ) : (
          <ChevronsRight size={22} color={COLORS.white} strokeWidth={2.8} />
        )}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    height: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    paddingHorizontal: 4,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 14,
  },
  label: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '900',
    paddingLeft: 42,
    paddingRight: 10,
  },
  thumb: {
    position: 'absolute',
    left: 4,
    width: 46,
    height: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
