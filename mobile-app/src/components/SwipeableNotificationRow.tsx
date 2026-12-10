import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  PanResponder,
  Alert,
  StyleSheet,
} from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { COLORS } from '../constants/theme';

interface SwipeableNotificationRowProps {
  title: string;
  body: string;
  timeText?: string;
  isUnread?: boolean;
  onDelete: () => void;
  onPress?: () => void;
  accentColor?: string;
}

const SWIPE_THRESHOLD = 85;

export const SwipeableNotificationRow: React.FC<SwipeableNotificationRowProps> = ({
  title,
  body,
  timeText,
  isUnread = false,
  onDelete,
  onPress,
  accentColor = COLORS.shopBlue,
}) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const deletingRef = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const isLong = body.length > 90 || title.length > 34;

  const handleRowPress = () => {
    if (isLong) {
      setExpanded((v) => !v);
    }
    onPress?.();
  };

  const triggerDelete = (direction: -1 | 1) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    Animated.timing(translateX, {
      toValue: direction * 380,
      duration: 180,
      useNativeDriver: true,
    }).start(() => {
      onDelete();
    });
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 12 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.4,
      onPanResponderMove: (_, gs) => {
        translateX.setValue(gs.dx);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dx > SWIPE_THRESHOLD) {
          triggerDelete(1);
        } else if (gs.dx < -SWIPE_THRESHOLD) {
          triggerDelete(-1);
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 6,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  const confirmDelete = () => {
    Alert.alert('Delete Notification', 'Remove this notification from your alerts?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => onDelete(),
      },
    ]);
  };

  return (
    <View style={styles.outerWrap}>
      {/* Red Swipe Reveal Backdrop */}
      <View style={styles.backdrop}>
        <View style={styles.backdropSide}>
          <Trash2 size={16} color={COLORS.white} />
          <Text style={styles.backdropTxt}>Delete</Text>
        </View>
        <View style={styles.backdropSide}>
          <Text style={styles.backdropTxt}>Delete</Text>
          <Trash2 size={16} color={COLORS.white} />
        </View>
      </View>

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.rowCard,
          isUnread && { backgroundColor: '#F8FAFF', borderColor: '#DBEAFE' },
          { transform: [{ translateX }] },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handleRowPress}
          onLongPress={confirmDelete}
          delayLongPress={380}
          style={styles.rowInner}
        >
          <View style={styles.rowHeader}>
            <View style={styles.titleRow}>
              {isUnread && <View style={[styles.dot, { backgroundColor: accentColor }]} />}
              <Text style={styles.title} numberOfLines={expanded ? undefined : 2}>
                {title}
              </Text>
            </View>
            <TouchableOpacity
              onPress={confirmDelete}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.trashBtn}
            >
              <Trash2 size={14} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          {!!body && (
            <Text style={styles.body} numberOfLines={expanded ? undefined : 3}>
              {body}
            </Text>
          )}

          <View style={styles.footer}>
            {!!timeText && <Text style={styles.time}>{timeText}</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {isLong && (
                <Text style={[styles.expandTxt, { color: accentColor }]}>
                  {expanded ? 'Show less' : 'Read full message'}
                </Text>
              )}
              <Text style={styles.hint}>Swipe or hold</Text>
            </View>
          </View>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  outerWrap: {
    marginBottom: 8,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.danger,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  backdropSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backdropTxt: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
  },
  rowCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowInner: {
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  title: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  trashBtn: {
    padding: 4,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
  },
  body: {
    fontSize: 12,
    color: COLORS.slate,
    marginTop: 4,
    lineHeight: 17,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  time: {
    fontSize: 10.5,
    color: '#94A3B8',
    fontWeight: '600',
  },
  hint: {
    fontSize: 10,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  expandTxt: {
    fontSize: 10.5,
    fontWeight: '800',
  },
});
