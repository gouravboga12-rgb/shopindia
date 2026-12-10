import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Truck, CheckCircle2 } from 'lucide-react-native';

interface FreeDeliveryProgressBarProps {
  enabled: boolean;
  threshold: number;
  currentSubtotal: number;
  verticalLabel?: string;
  compact?: boolean;
}

export const FreeDeliveryProgressBar: React.FC<FreeDeliveryProgressBarProps> = ({
  enabled,
  threshold,
  currentSubtotal,
  verticalLabel,
  compact = false,
}) => {
  if (!enabled || !threshold || threshold <= 0) return null;

  const remaining = Math.max(0, Math.round(threshold - currentSubtotal));
  const unlocked = currentSubtotal >= threshold;
  const pct = Math.min(100, Math.max(0, (currentSubtotal / threshold) * 100));

  return (
    <View
      style={[
        styles.card,
        compact && styles.cardCompact,
        unlocked ? styles.cardUnlocked : styles.cardLocked,
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.leftRow}>
          <View style={[styles.iconBox, unlocked ? styles.iconUnlocked : styles.iconLocked]}>
            {unlocked ? (
              <CheckCircle2 size={compact ? 15 : 17} color="#34D399" />
            ) : (
              <Truck size={compact ? 15 : 17} color="#FBBF24" />
            )}
          </View>
          <View style={{ flex: 1 }}>
            {verticalLabel ? (
              <Text
                style={[
                  styles.vertLabel,
                  { color: unlocked ? '#6EE7B7' : '#94A3B8' },
                ]}
              >
                {verticalLabel}
              </Text>
            ) : null}
            <Text style={[styles.headline, compact && styles.headlineCompact]}>
              {unlocked
                ? 'Free delivery unlocked!'
                : `Add ₹${remaining.toLocaleString('en-IN')} more to unlock free delivery`}
            </Text>
          </View>
        </View>

        <View style={[styles.pill, unlocked ? styles.pillUnlocked : styles.pillLocked]}>
          <Text style={[styles.pillTxt, { color: unlocked ? '#6EE7B7' : '#FCD34D' }]}>
            {unlocked ? 'FREE' : `₹${Math.round(threshold).toLocaleString('en-IN')}`}
          </Text>
        </View>
      </View>

      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            {
              width: `${pct}%`,
              backgroundColor: unlocked ? '#10B981' : '#F59E0B',
            },
          ]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  cardCompact: {
    padding: 11,
  },
  cardLocked: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
  },
  cardUnlocked: {
    backgroundColor: '#064E3B',
    borderColor: 'rgba(16, 185, 129, 0.45)',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconLocked: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
  },
  iconUnlocked: {
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
  },
  vertLabel: {
    fontSize: 9.5,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 1,
  },
  headline: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  headlineCompact: {
    fontSize: 11.5,
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  pillLocked: {
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  pillUnlocked: {
    backgroundColor: 'rgba(16, 185, 129, 0.25)',
    borderColor: 'rgba(16, 185, 129, 0.45)',
  },
  pillTxt: {
    fontSize: 11,
    fontWeight: '900',
  },
  track: {
    width: '100%',
    height: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    overflow: 'hidden',
    marginTop: 10,
  },
  fill: {
    height: '100%',
    borderRadius: 99,
  },
});
