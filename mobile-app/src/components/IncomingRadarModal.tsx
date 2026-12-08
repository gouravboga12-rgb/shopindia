import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Zap, Store, MapPin, X, Wrench } from 'lucide-react-native';
import { useRider } from '../context/RiderContext';
import { COLORS } from '../constants/theme';

export const IncomingRadarModal: React.FC = () => {
  const { incomingBroadcast, acceptOrder, declineOrder } = useRider();
  const [secondsLeft, setSecondsLeft] = useState(66);
  const [claiming, setClaiming] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!incomingBroadcast?.id) {
      setSecondsLeft(66);
      setErr(null);
      return;
    }
    setSecondsLeft(66);
    const t = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          declineOrder(incomingBroadcast.id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [incomingBroadcast?.id, declineOrder]);

  if (!incomingBroadcast) return null;

  const ord = incomingBroadcast.order || {};
  const isService = ord.type === 'hvac_service';
  const vendor = ord.vendor || {};

  const handleAccept = async () => {
    setErr(null);
    setClaiming(true);
    try {
      await acceptOrder(incomingBroadcast.id);
    } catch (e: any) {
      setErr(e?.message || 'Unable to claim dispatch.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.badge}>
              {isService ? (
                <Wrench size={14} color={COLORS.white} />
              ) : (
                <Zap size={14} color={COLORS.white} />
              )}
              <Text style={styles.badgeText}>
                {isService ? 'NEW SERVICE JOB' : 'NEW QUICK DISPATCH'}
              </Text>
            </View>
            <View style={styles.timerPill}>
              <Text style={styles.timerText}>{secondsLeft}s</Text>
            </View>
          </View>

          <Text style={styles.orderNum}>
            Order #{ord.orderNumber || incomingBroadcast.id.slice(-6)}
          </Text>

          <View style={styles.payoutBox}>
            <View>
              <Text style={styles.payoutLbl}>Your Earning</Text>
              <Text style={styles.payoutVal}>
                ₹{Number(incomingBroadcast.deliveryFee || 50)}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.payoutLbl}>Order Value</Text>
              <Text style={styles.orderVal}>₹{Number(ord.total || 0)}</Text>
            </View>
          </View>

          <View style={styles.locRow}>
            <Store size={15} color={COLORS.quickOrange} />
            <Text style={styles.locText}>
              Pickup: {vendor.businessName || incomingBroadcast.pickupName || 'Store'} (
              {vendor.city || incomingBroadcast.pickupAddress || ''})
            </Text>
          </View>

          <View style={styles.locRow}>
            <MapPin size={15} color={COLORS.quickGreen} />
            <Text style={styles.locText}>
              Dropoff: {incomingBroadcast.dropoffAddress || ord.deliveryLine1 || 'Customer Doorstep'}
            </Text>
          </View>

          {err ? <Text style={styles.errText}>{err}</Text> : null}

          <View style={styles.actions}>
            <TouchableOpacity
              disabled={claiming}
              onPress={() => declineOrder(incomingBroadcast.id)}
              style={styles.declineBtn}
            >
              <X size={16} color={COLORS.slate} />
              <Text style={styles.declineText}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={claiming}
              onPress={handleAccept}
              style={styles.acceptBtn}
            >
              {claiming ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.acceptText}>Accept Dispatch</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#0F172A',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1.5,
    borderColor: '#F97316',
    gap: 12,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EA580C',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  badgeText: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  timerPill: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#F97316',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
  },
  timerText: { color: '#FDBA74', fontSize: 13, fontWeight: '900' },
  orderNum: { color: COLORS.white, fontSize: 18, fontWeight: '900' },
  payoutBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 14,
  },
  payoutLbl: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  payoutVal: { color: '#34D399', fontSize: 22, fontWeight: '900', marginTop: 2 },
  orderVal: { color: COLORS.white, fontSize: 18, fontWeight: '800', marginTop: 2 },
  locRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  locText: { color: '#E2E8F0', fontSize: 13, flex: 1 },
  errText: { color: '#FCA5A5', fontSize: 12, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  declineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 14,
    paddingVertical: 13,
  },
  declineText: { color: '#CBD5E1', fontWeight: '800', fontSize: 13.5 },
  acceptBtn: {
    flex: 2,
    backgroundColor: '#F97316',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptText: { color: COLORS.white, fontWeight: '900', fontSize: 14.5 },
});
