import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { io } from 'socket.io-client';
import { Phone, Navigation, CheckCircle2, Truck } from 'lucide-react-native';
import { API_BASE, api } from '../../api/client';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

export const RiderActiveJobScreen: React.FC = () => {
  const { showInAppBanner } = useNotifications();
  const [job, setJob] = useState<any | null>(null);
  const [scheduled, setScheduled] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);

  const loadActiveJob = useCallback(async () => {
    try {
      const res = await api.get<any>('/api/rider/active-job');
      setJob(res?.activeJob || null);
      setScheduled(res?.scheduledDelivery || null);
    } catch {
      // keep previous
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadActiveJob();
  }, [loadActiveJob]);

  // Broadcast live GPS pings while delivery is in progress
  useEffect(() => {
    if (!job?.id) return;
    const socket = io(API_BASE, { transports: ['websocket'] });
    let timer: ReturnType<typeof setInterval> | null = null;

    const sendPing = async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        socket.emit('rider:location_ping', {
          deliveryId: job.id,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          bearing: pos.coords.heading || 0,
          speed: pos.coords.speed || 0,
          stage: job.status,
        });
      } catch {
        // ignore GPS error on emulator
      }
    };

    sendPing();
    timer = setInterval(sendPing, 12000);

    return () => {
      if (timer) clearInterval(timer);
      socket.disconnect();
    };
  }, [job?.id, job?.status]);

  const callPhone = (phone?: string) => {
    if (!phone) return;
    Linking.openURL(`tel:${phone}`);
  };

  const openMaps = (lat?: number, lng?: number, addr?: string) => {
    const dest = lat && lng ? `${lat},${lng}` : encodeURIComponent(addr || 'Hyderabad');
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}`);
  };

  const advanceStage = async (nextStage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => {
    if (!job?.id) return;
    setBusy(true);
    try {
      await api.patch(`/api/rider/orders/${job.id}/stage`, { stage: nextStage });
      loadActiveJob();
    } catch (err: any) {
      Alert.alert('Stage Update Blocked', err?.message || 'Unable to update stage.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartScheduled = async (id: string) => {
    setBusy(true);
    try {
      await api.post(`/api/rider/orders/${id}/start-service`, {});
      loadActiveJob();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not start service.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteDelivery = async (via: 'cash' | 'upi_qr') => {
    if (!job?.id) return;
    setBusy(true);
    try {
      await api.post(`/api/rider/orders/${job.id}/complete`, {
        otp: otp.trim() || undefined,
        paymentCollectedVia: via,
      });
      setOtp('');
      showInAppBanner({
        title: 'Delivery Completed!',
        body: 'Earnings credited to your Rider Wallet.',
      });
      loadActiveJob();
    } catch (err: any) {
      Alert.alert('Verification Failed', err?.message || 'Check OTP or payment status.');
    } finally {
      setBusy(false);
    }
  };

  const ord = job?.order || {};
  const stage = String(job?.status || 'assigned');

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Active Job & Live Navigation</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadActiveJob();
            }}
          />
        }
      >
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.quickOrange} style={{ marginTop: 40 }} />
        ) : !job ? (
          <View style={styles.emptyCard}>
            <Truck size={40} color={COLORS.slate} />
            <Text style={styles.emptyTitle}>No Active Delivery Right Now</Text>
            <Text style={styles.emptySub}>Accept a broadcast job from the Radar tab to begin.</Text>

            {scheduled && (
              <View style={styles.schedBox}>
                <Text style={styles.schedTitle}>
                  Upcoming Scheduled Service: #{scheduled.order?.orderNumber}
                </Text>
                <TouchableOpacity
                  disabled={busy}
                  onPress={() => handleStartScheduled(scheduled.id)}
                  style={styles.startBtn}
                >
                  <Text style={styles.startBtnText}>Start Travel Now</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.topRow}>
                <Text style={styles.orderNum}>#{ord.orderNumber}</Text>
                <View style={styles.stageBadge}>
                  <Text style={styles.stageBadgeText}>{stage.replace(/_/g, ' ').toUpperCase()}</Text>
                </View>
              </View>
              <Text style={styles.amountText}>
                Order Amount: ₹{Number(ord.total || 0)} ({String(ord.paymentMethod || 'COD').toUpperCase()})
              </Text>
              {job.pickupOtp ? (
                <Text style={styles.pickupOtp}>Store Pickup Code: {job.pickupOtp}</Text>
              ) : null}
            </View>

            {/* Pickup Store Card */}
            <View style={styles.card}>
              <Text style={styles.cardHead}>Pickup Location</Text>
              <Text style={styles.partyName}>{ord.vendor?.businessName || job.pickupName || 'Store'}</Text>
              <Text style={styles.partyAddr}>
                {job.pickupAddress || `${ord.vendor?.street || ''}, ${ord.vendor?.city || ''}`}
              </Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => callPhone(ord.vendor?.phone)}
                  style={styles.callBtn}
                >
                  <Phone size={14} color={COLORS.navy} />
                  <Text style={styles.callText}>Call Store</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => openMaps(job.pickupLat, job.pickupLng, job.pickupAddress)}
                  style={styles.navBtn}
                >
                  <Navigation size={14} color={COLORS.white} />
                  <Text style={styles.navText}>Navigate</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Customer Card */}
            <View style={styles.card}>
              <Text style={styles.cardHead}>Customer Dropoff</Text>
              <Text style={styles.partyName}>{ord.customer?.name || job.dropoffName || 'Customer'}</Text>
              <Text style={styles.partyAddr}>{job.dropoffAddress || ord.deliveryLine1}</Text>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => callPhone(ord.customer?.phone)}
                  style={styles.callBtn}
                >
                  <Phone size={14} color={COLORS.navy} />
                  <Text style={styles.callText}>Call Customer</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => openMaps(job.dropoffLat, job.dropoffLng, job.dropoffAddress)}
                  style={styles.navBtn}
                >
                  <Navigation size={14} color={COLORS.white} />
                  <Text style={styles.navText}>Navigate</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Stage Controls */}
            <View style={styles.card}>
              <Text style={styles.cardHead}>Stage Progression</Text>
              {stage === 'assigned' && (
                <TouchableOpacity
                  disabled={busy}
                  onPress={() => advanceStage('arrived_pickup')}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Mark Arrived at Pickup</Text>
                </TouchableOpacity>
              )}
              {stage === 'arrived_pickup' && (
                <TouchableOpacity
                  disabled={busy}
                  onPress={() => advanceStage('picked_up')}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Confirm Picked Up</Text>
                </TouchableOpacity>
              )}
              {stage === 'picked_up' && (
                <TouchableOpacity
                  disabled={busy}
                  onPress={() => advanceStage('arrived_customer')}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Arrived at Customer Doorstep</Text>
                </TouchableOpacity>
              )}
              {stage === 'arrived_customer' && (
                <>
                  <TextInput
                    value={otp}
                    onChangeText={setOtp}
                    placeholder="Enter 4-digit Customer Delivery OTP"
                    keyboardType="number-pad"
                    maxLength={6}
                    style={styles.otpInput}
                  />
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => handleCompleteDelivery('cash')}
                      style={[styles.primaryBtn, { flex: 1, backgroundColor: COLORS.quickGreen }]}
                    >
                      <CheckCircle2 size={15} color={COLORS.white} />
                      <Text style={styles.primaryBtnText}>Complete (Cash/Paid)</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={busy}
                      onPress={() => handleCompleteDelivery('upi_qr')}
                      style={[styles.primaryBtn, { flex: 1, backgroundColor: COLORS.shopBlue }]}
                    >
                      <Text style={styles.primaryBtnText}>Complete (UPI QR)</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: COLORS.graphite, marginTop: 10 },
  emptySub: { fontSize: 12.5, color: COLORS.slate, textAlign: 'center', marginTop: 4 },
  schedBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFF7ED',
    width: '100%',
    alignItems: 'center',
    gap: 8,
  },
  schedTitle: { fontSize: 13, fontWeight: '800', color: COLORS.quickOrange },
  startBtn: {
    backgroundColor: COLORS.quickOrange,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  startBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  stageBadge: {
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  stageBadgeText: { fontSize: 10.5, fontWeight: '900', color: COLORS.quickOrange },
  amountText: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  pickupOtp: { fontSize: 12.5, fontWeight: '800', color: COLORS.shopBlue },
  cardHead: { fontSize: 12, fontWeight: '900', color: COLORS.slate, textTransform: 'uppercase' },
  partyName: { fontSize: 15, fontWeight: '800', color: COLORS.graphite },
  partyAddr: { fontSize: 12.5, color: COLORS.slate },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  callBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
  },
  callText: { fontSize: 13, fontWeight: '800', color: COLORS.navy },
  navBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
  },
  navText: { fontSize: 13, fontWeight: '800', color: COLORS.white },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 4,
  },
  primaryBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '900' },
  otpInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },
});
