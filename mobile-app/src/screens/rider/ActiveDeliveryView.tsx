import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Linking,
  Alert,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Phone, Navigation, KeyRound, CheckCircle2, Lock, Store, MapPin } from 'lucide-react-native';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { LiveTrackingMap } from '../../components/LiveTrackingMap';
import { COLORS } from '../../constants/theme';

interface ActiveDeliveryViewProps {
  onMapInteractionChange?: (interacting: boolean) => void;
}

export const ActiveDeliveryView: React.FC<ActiveDeliveryViewProps> = ({
  onMapInteractionChange,
}) => {
  const {
    activeDelivery,
    currentCoords,
    advanceStage,
    completeDelivery,
    verifyServiceOtp,
    refreshData,
    ensureBackgroundTrackingForNavigation,
  } = useRider();
  const { showInAppBanner } = useNotifications();

  const [otpInput, setOtpInput] = useState('');
  const [serviceOtp, setServiceOtp] = useState('');
  const [busy, setBusy] = useState(false);

  const ord = activeDelivery?.order || {};
  const stage = String(activeDelivery?.status || 'assigned');
  const isService = ord.type === 'hvac_service';
  const isQuick = ord.type === 'quick_commerce';
  const handoverConfirmed = Boolean(activeDelivery?.vendorHandoverAt || stage === 'picked_up');

  // 4s polling while waiting for store handover confirmation
  useEffect(() => {
    if (stage !== 'arrived_pickup' || !isQuick || handoverConfirmed) return;
    const t = setInterval(refreshData, 4000);
    return () => clearInterval(t);
  }, [stage, isQuick, handoverConfirmed, refreshData]);

  if (!activeDelivery) return null;

  const openGoogleMapsNav = async (lat?: number, lng?: number, fallbackAddr?: string) => {
    await ensureBackgroundTrackingForNavigation();
    const dest = lat && lng ? `${lat},${lng}` : encodeURIComponent(fallbackAddr || 'Hyderabad');
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`);
  };

  const handleStageAdvance = async (next: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => {
    setBusy(true);
    try {
      await advanceStage(activeDelivery.id, next);
    } catch (err: any) {
      Alert.alert('Stage Update Notice', err?.message || 'Unable to advance stage.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyServiceOtp = async () => {
    if (!serviceOtp.trim()) return;
    setBusy(true);
    try {
      await verifyServiceOtp(activeDelivery.id, serviceOtp.trim());
      setServiceOtp('');
      showInAppBanner({ title: 'Service OTP Verified', body: 'Job timer active!' });
    } catch (err: any) {
      Alert.alert('Invalid Service OTP', err?.message || 'Check OTP with customer.');
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (via: 'cash' | 'upi_qr') => {
    setBusy(true);
    try {
      await completeDelivery(activeDelivery.id, otpInput, via);
      setOtpInput('');
      showInAppBanner({ title: 'Job Completed!', body: 'Earnings credited to your Wallet.' });
    } catch (err: any) {
      Alert.alert('Verification Required', err?.message || 'Check customer Delivery OTP.');
    } finally {
      setBusy(false);
    }
  };

  const navLat = stage === 'assigned' ? activeDelivery.pickupLat : activeDelivery.dropoffLat;
  const navLng = stage === 'assigned' ? activeDelivery.pickupLng : activeDelivery.dropoffLng;
  const navAddr = stage === 'assigned' ? activeDelivery.pickupAddress : activeDelivery.dropoffAddress;

  return (
    <View style={styles.wrap}>
      {/* Live Map with Top-Down Rotating Bike & Google Maps Launcher */}
      <LiveTrackingMap
        pickup={{
          name: ord.vendor?.businessName || activeDelivery.pickupName || 'Pickup Store',
          address: activeDelivery.pickupAddress,
          lat: activeDelivery.pickupLat || ord.vendor?.lat || 17.3732,
          lng: activeDelivery.pickupLng || ord.vendor?.lng || 78.5385,
        }}
        dropoff={{
          name: ord.customer?.name || activeDelivery.dropoffName || 'Customer',
          address: activeDelivery.dropoffAddress || ord.deliveryLine1,
          lat: activeDelivery.dropoffLat || 17.3912,
          lng: activeDelivery.dropoffLng || 78.5285,
        }}
        rider={{
          lat: currentCoords?.lat ?? activeDelivery.pickupLat ?? ord.vendor?.lat,
          lng: currentCoords?.lng ?? activeDelivery.pickupLng ?? ord.vendor?.lng,
          bearing: currentCoords?.heading ?? 0,
          speed: currentCoords?.speed ?? 0,
          name: 'You',
        }}
        currentStage={stage}
        viewerRole="rider"
        height={250}
        onInteractionChange={onMapInteractionChange}
        onOpenNavigation={() => openGoogleMapsNav(navLat, navLng, navAddr)}
      />

      {/* Order & Stage Header */}
      <View style={styles.card}>
        <View style={styles.topRow}>
          <Text style={styles.orderNum}>#{ord.orderNumber}</Text>
          <View style={styles.stagePill}>
            <Text style={styles.stageText}>{stage.replace(/_/g, ' ').toUpperCase()}</Text>
          </View>
        </View>
        <Text style={styles.subAmt}>
          Collect / Value: ₹{Number(ord.total || 0)} •{' '}
          {String(ord.paymentMethod || 'cod').toUpperCase()}
        </Text>
        {activeDelivery.pickupOtp ? (
          <View style={styles.codeBox}>
            <KeyRound size={14} color={COLORS.shopBlue} />
            <Text style={styles.codeText}>Store Pickup Handover Code: {activeDelivery.pickupOtp}</Text>
          </View>
        ) : null}
      </View>

      {/* Pickup & Dropoff Contact Cards */}
      <View style={styles.card}>
        <View style={styles.partyRow}>
          <Store size={15} color={COLORS.quickOrange} />
          <View style={{ flex: 1 }}>
            <Text style={styles.partyLbl}>STORE PICKUP</Text>
            <Text style={styles.partyName}>{ord.vendor?.businessName || activeDelivery.pickupName}</Text>
            <Text style={styles.partyAddr}>{activeDelivery.pickupAddress}</Text>
          </View>
          {ord.vendor?.phone ? (
            <TouchableOpacity onPress={() => Linking.openURL(`tel:${ord.vendor.phone}`)} style={styles.iconCircle}>
              <Phone size={15} color={COLORS.navy} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={[styles.partyRow, { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginTop: 6 }]}>
          <MapPin size={15} color={COLORS.quickGreen} />
          <View style={{ flex: 1 }}>
            <Text style={styles.partyLbl}>CUSTOMER DROPOFF</Text>
            <Text style={styles.partyName}>{ord.customer?.name || activeDelivery.dropoffName}</Text>
            <Text style={styles.partyAddr}>{activeDelivery.dropoffAddress || ord.deliveryLine1}</Text>
          </View>
          {ord.customer?.phone ? (
            <TouchableOpacity onPress={() => Linking.openURL(`tel:${ord.customer.phone}`)} style={styles.iconCircle}>
              <Phone size={15} color={COLORS.navy} />
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={() => openGoogleMapsNav(navLat, navLng, navAddr)}
          style={styles.gmapsBtn}
        >
          <Navigation size={15} color={COLORS.white} />
          <Text style={styles.gmapsText}>
            Navigate to {stage === 'assigned' ? 'Store Pickup' : 'Customer Doorstep'} (GPS Background Active)
          </Text>
        </TouchableOpacity>
      </View>

      {/* Items */}
      {Array.isArray(ord.items) && ord.items.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.partyLbl}>ORDER ITEMS</Text>
          {ord.items.map((it: any) => (
            <Text key={it.id} style={styles.itemLine}>
              • {it.name} × {it.quantity}
            </Text>
          ))}
        </View>
      )}

      {/* Stage Action Panel */}
      <View style={styles.card}>
        {stage === 'assigned' && (
          <TouchableOpacity
            disabled={busy}
            onPress={() => handleStageAdvance('arrived_pickup')}
            style={styles.actionBtn}
          >
            {busy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.actionText}>Slide / Confirm Arrived at Pickup</Text>}
          </TouchableOpacity>
        )}

        {stage === 'arrived_pickup' && (
          isQuick && !handoverConfirmed ? (
            <View style={styles.waitBox}>
              <Lock size={16} color={COLORS.quickOrange} />
              <Text style={styles.waitText}>
                Waiting for merchant handover confirmation (Code: {activeDelivery.pickupOtp || '---'})...
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              disabled={busy}
              onPress={() => handleStageAdvance('picked_up')}
              style={styles.actionBtn}
            >
              {busy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.actionText}>Confirm Package Picked Up</Text>}
            </TouchableOpacity>
          )
        )}

        {stage === 'picked_up' && (
          <TouchableOpacity
            disabled={busy}
            onPress={() => handleStageAdvance('arrived_customer')}
            style={styles.actionBtn}
          >
            {busy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.actionText}>Arrived at Customer Doorstep</Text>}
          </TouchableOpacity>
        )}

        {stage === 'arrived_customer' && (
          <>
            {isService && (
              <View style={{ marginBottom: 10, gap: 8 }}>
                <Text style={styles.partyLbl}>SERVICE START OTP VERIFICATION</Text>
                <View style={styles.inlineRow}>
                  <TextInput
                    value={serviceOtp}
                    onChangeText={setServiceOtp}
                    placeholder="Service OTP"
                    keyboardType="number-pad"
                    style={[styles.otpInput, { flex: 1 }]}
                  />
                  <TouchableOpacity onPress={handleVerifyServiceOtp} style={styles.verifySmallBtn}>
                    <Text style={styles.actionText}>Verify</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <Text style={styles.partyLbl}>CUSTOMER COMPLETION OTP</Text>
            <TextInput
              value={otpInput}
              onChangeText={setOtpInput}
              placeholder="Enter 4-digit Customer Delivery OTP"
              keyboardType="number-pad"
              maxLength={6}
              style={styles.otpInput}
            />
            <View style={styles.inlineRow}>
              <TouchableOpacity
                disabled={busy}
                onPress={() => handleComplete('cash')}
                style={[styles.actionBtn, { flex: 1, backgroundColor: COLORS.quickGreen }]}
              >
                <CheckCircle2 size={15} color={COLORS.white} />
                <Text style={styles.actionText}>Complete (Cash/Paid)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busy}
                onPress={() => handleComplete('upi_qr')}
                style={[styles.actionBtn, { flex: 1, backgroundColor: COLORS.shopBlue }]}
              >
                <Text style={styles.actionText}>Complete (UPI QR)</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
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
  stagePill: { backgroundColor: '#FFF7ED', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  stageText: { fontSize: 10.5, fontWeight: '900', color: COLORS.quickOrange },
  subAmt: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  codeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    padding: 8,
    borderRadius: 10,
    marginTop: 4,
  },
  codeText: { fontSize: 12.5, fontWeight: '800', color: COLORS.shopBlue },
  partyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  partyLbl: { fontSize: 10, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.4 },
  partyName: { fontSize: 14, fontWeight: '800', color: COLORS.graphite },
  partyAddr: { fontSize: 12, color: COLORS.slate, marginTop: 1 },
  iconCircle: { backgroundColor: '#EFF6FF', padding: 9, borderRadius: 99 },
  gmapsBtn: {
    marginTop: 8,
    backgroundColor: COLORS.navy,
    borderRadius: 11,
    paddingVertical: 11,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  gmapsText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  itemLine: { fontSize: 12.5, color: COLORS.graphite },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 4,
  },
  actionText: { color: COLORS.white, fontSize: 13, fontWeight: '900' },
  waitBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF7ED',
    borderRadius: 10,
    padding: 12,
  },
  waitText: { color: COLORS.quickOrange, fontSize: 12, fontWeight: '700', flex: 1 },
  inlineRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  otpInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '800',
  },
  verifySmallBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
