import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Linking,
  Alert,
  ActivityIndicator,
  Modal,
  Image,
  StyleSheet,
} from 'react-native';
import {
  Phone,
  Navigation,
  KeyRound,
  CheckCircle2,
  Lock,
  Store,
  MapPin,
  QrCode,
  CreditCard,
  Banknote,
  CheckSquare,
  Square,
  X,
  Clock,
  AlertTriangle,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { LiveTrackingMap } from '../../components/LiveTrackingMap';
import { callPhoneNumber } from '../../utils/phone';
import {
  RazorpayCheckoutModal,
  type RazorpaySuccessPayload,
} from '../../components/RazorpayCheckoutModal';
import { COLORS } from '../../constants/theme';

interface ActiveDeliveryViewProps {
  onMapInteractionChange?: (interacting: boolean) => void;
}

const SERVICE_CHECKS = [
  { id: 'inspection', label: 'Initial Unit / Site Inspection' },
  { id: 'cleaning', label: 'Core Servicing & Part Clean' },
  { id: 'testing', label: 'Pressure / Safety Test' },
  { id: 'cleanup', label: 'Final Run Check & Area Clean' },
];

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

  // Item checklist & Service timer/checklist
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [serviceStarted, setServiceStarted] = useState(false);
  const [serviceStartTime, setServiceStartTime] = useState<number>(Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);
  const [serviceChecklist, setServiceChecklist] = useState<Record<string, boolean>>({
    inspection: true,
  });

  // Doorstep payment state
  const [doorstepPaidVia, setDoorstepPaidVia] = useState<'online' | 'upi_qr' | null>(null);
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrData, setQrData] = useState<{
    total: number;
    orderNumber: string;
    upiVpa: string;
    qrUrl: string;
  } | null>(null);
  const [verifyingUpi, setVerifyingUpi] = useState(false);

  // Razorpay Doorstep Session
  const [rzpSession, setRzpSession] = useState<{
    visible: boolean;
    keyId: string;
    orderId: string;
    amount: number;
    currency: string;
    orderNumber: string;
    customer: { name?: string; email?: string; phone?: string };
  } | null>(null);

  // Cancel job modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const ord = activeDelivery?.order || {};
  const stage = String(activeDelivery?.status || 'assigned');
  const isService = ord.type === 'hvac_service';
  const isQuick = ord.type === 'quick_commerce';
  const handoverConfirmed = Boolean(activeDelivery?.vendorHandoverAt || stage === 'picked_up');
  const alreadyPaid =
    String(ord.paymentStatus || '').toLowerCase() === 'paid' || doorstepPaidVia !== null;

  useEffect(() => {
    setDoorstepPaidVia(null);
    setCashConfirmed(false);
    setServiceStarted(Boolean(activeDelivery?.serviceStartedAt));
    if (activeDelivery?.serviceStartedAt) {
      setServiceStartTime(new Date(activeDelivery.serviceStartedAt).getTime());
    }
  }, [activeDelivery?.id, activeDelivery?.serviceStartedAt]);

  useEffect(() => {
    if (!serviceStarted) return;
    const t = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - serviceStartTime) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [serviceStarted, serviceStartTime]);

  // 4s polling while waiting for store handover confirmation
  useEffect(() => {
    if (stage !== 'arrived_pickup' || !isQuick || handoverConfirmed) return;
    const t = setInterval(refreshData, 4000);
    return () => clearInterval(t);
  }, [stage, isQuick, handoverConfirmed, refreshData]);

  if (!activeDelivery) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const openGoogleMapsNav = async (lat?: number, lng?: number, fallbackAddr?: string) => {
    await ensureBackgroundTrackingForNavigation();
    const dest = lat && lng ? `${lat},${lng}` : encodeURIComponent(fallbackAddr || 'Hyderabad');
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`
    );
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
    if (!serviceOtp.trim() || serviceOtp.trim().length < 4) {
      Alert.alert('Invalid PIN', 'Enter the 4-digit customer Service Start OTP.');
      return;
    }
    setBusy(true);
    try {
      await verifyServiceOtp(activeDelivery.id, serviceOtp.trim());
      setServiceStarted(true);
      setServiceStartTime(Date.now());
      setOtpInput(serviceOtp.trim());
      setServiceOtp('');
      showInAppBanner({ title: 'Service OTP Verified', body: 'Job timer active!' });
    } catch (err: any) {
      Alert.alert('Invalid Service OTP', err?.message || 'Check OTP with customer.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenUpiQr = async () => {
    const orderNo = ord.orderNumber || activeDelivery.id.slice(0, 8);
    const total = Number(ord.total || 0);
    const upiVpa = 'shopindia36@icici';
    const upiLink = `upi://pay?pa=${upiVpa}&pn=ShopIndia&am=${total}&cu=INR&tn=Order_${orderNo}&tr=${activeDelivery.id}`;
    setQrData({
      total,
      orderNumber: orderNo,
      upiVpa,
      qrUrl: `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(
        upiLink
      )}`,
    });
    setQrModalOpen(true);

    try {
      const res = await api.get<any>(`/api/rider/orders/${activeDelivery.id}/doorstep-payment-info`);
      if (res?.success && res.qrUrl) {
        setQrData({
          total: res.total ?? total,
          orderNumber: res.orderNumber || orderNo,
          upiVpa: res.upiVpa || upiVpa,
          qrUrl: res.qrUrl,
        });
      }
    } catch {
      // keep fallback QR
    }
  };

  const handleConfirmUpiPaid = async () => {
    setVerifyingUpi(true);
    try {
      await api.post(`/api/rider/orders/${activeDelivery.id}/confirm-doorstep-upi`, {
        upiRef: `UPI-QR-${Date.now()}`,
      });
      setDoorstepPaidVia('upi_qr');
      setQrModalOpen(false);
      showInAppBanner({ title: 'UPI Payment Verified', body: 'Order marked Paid.' });
    } catch (err: any) {
      Alert.alert('UPI Error', err?.message || 'Unable to confirm UPI payment.');
    } finally {
      setVerifyingUpi(false);
    }
  };

  const handleStartDoorstepRazorpay = async () => {
    setBusy(true);
    try {
      const res = await api.post<any>(
        `/api/rider/orders/${activeDelivery.id}/create-doorstep-razorpay-order`,
        {}
      );
      setRzpSession({
        visible: true,
        keyId: res.keyId,
        orderId: res.orderId,
        amount: res.amount,
        currency: res.currency || 'INR',
        orderNumber: res.orderNumber || ord.orderNumber || '',
        customer: res.customer || {},
      });
    } catch (err: any) {
      Alert.alert('Razorpay Error', err?.message || 'Unable to initialize doorstep Razorpay.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyDoorstepRazorpay = async (payload: RazorpaySuccessPayload) => {
    setBusy(true);
    try {
      await api.post(`/api/rider/orders/${activeDelivery.id}/verify-doorstep-razorpay`, {
        razorpayOrderId: payload.razorpay_order_id,
        razorpayPaymentId: payload.razorpay_payment_id,
        razorpaySignature: payload.razorpay_signature,
      });
      setDoorstepPaidVia('online');
      showInAppBanner({ title: 'Online Payment Verified', body: 'Order marked Paid.' });
    } catch (err: any) {
      Alert.alert('Verification Failed', err?.message || 'Unable to verify Razorpay payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCashPress = () => {
    Alert.alert(
      'Confirm Cash Collection',
      `Did you collect ₹${Number(ord.total || 0).toLocaleString('en-IN')} cash from the customer?`,
      [
        { text: 'No', style: 'cancel' },
        { text: 'Yes, Cash Collected', onPress: () => setCashConfirmed(true) },
      ]
    );
  };

  const handleFinalComplete = async () => {
    if (!alreadyPaid && !cashConfirmed) {
      Alert.alert(
        'Payment Required',
        'Collect payment via UPI QR, Razorpay, or confirm Cash Collected first.'
      );
      return;
    }
    if (!otpInput.trim() || otpInput.trim().length < 4) {
      Alert.alert('OTP Required', 'Enter the 4-digit Customer Delivery OTP.');
      return;
    }

    setBusy(true);
    try {
      const via =
        doorstepPaidVia === 'upi_qr'
          ? 'upi_qr'
          : alreadyPaid
          ? 'online'
          : 'cash';
      await completeDelivery(activeDelivery.id, otpInput.trim(), via);
      setOtpInput('');
      showInAppBanner({ title: 'Job Completed!', body: 'Earnings credited to your Wallet.' });
    } catch (err: any) {
      Alert.alert('Verification Required', err?.message || 'Check customer Delivery OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelJob = async () => {
    if (cancelReason.trim().length < 5) {
      Alert.alert('Reason Required', 'Enter a short explanation (at least 5 characters).');
      return;
    }
    setCancelling(true);
    try {
      await api.post(`/api/rider/orders/${activeDelivery.id}/cancel-active`, {
        reason: cancelReason.trim(),
      });
      setCancelModalOpen(false);
      setCancelReason('');
      await refreshData();
      showInAppBanner({
        title: 'Job Re-assigned',
        body: 'Delivery returned to nearby partners.',
      });
    } catch (err: any) {
      Alert.alert('Cancel Error', err?.message || 'Unable to cancel active job.');
    } finally {
      setCancelling(false);
    }
  };

  const navLat = stage === 'assigned' ? activeDelivery.pickupLat : activeDelivery.dropoffLat;
  const navLng = stage === 'assigned' ? activeDelivery.pickupLng : activeDelivery.dropoffLng;
  const navAddr =
    stage === 'assigned' ? activeDelivery.pickupAddress : activeDelivery.dropoffAddress;

  return (
    <View style={styles.wrap}>
      {/* Live Map with 2D Top-Down Rotating Delivery Bike & Google Maps Launcher */}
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
          Order Value: ₹{Number(ord.total || 0).toLocaleString('en-IN')} •{' '}
          {alreadyPaid ? 'PAID ONLINE ✓' : `${String(ord.paymentMethod || 'COD').toUpperCase()} COLLECT`}
        </Text>
        {activeDelivery.pickupOtp ? (
          <View style={styles.codeBox}>
            <KeyRound size={14} color={COLORS.shopBlue} />
            <Text style={styles.codeText}>
              Store Pickup Handover Code: {activeDelivery.pickupOtp}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Pickup & Dropoff Contact Cards */}
      <View style={styles.card}>
        <View style={styles.partyRow}>
          <Store size={15} color={COLORS.quickOrange} />
          <View style={{ flex: 1 }}>
            <Text style={styles.partyLbl}>STORE PICKUP</Text>
            <Text style={styles.partyName}>
              {ord.vendor?.businessName || activeDelivery.pickupName}
            </Text>
            <Text style={styles.partyAddr}>{activeDelivery.pickupAddress}</Text>
          </View>
          {(ord.vendor?.phone || activeDelivery.pickupPhone) ? (
            <TouchableOpacity
              onPress={() =>
                callPhoneNumber(
                  ord.vendor?.phone || activeDelivery.pickupPhone,
                  ord.vendor?.businessName || activeDelivery.pickupName || 'Store'
                )
              }
              style={styles.iconCircle}
            >
              <Phone size={15} color={COLORS.navy} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View
          style={[
            styles.partyRow,
            { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginTop: 6 },
          ]}
        >
          <MapPin size={15} color={COLORS.quickGreen} />
          <View style={{ flex: 1 }}>
            <Text style={styles.partyLbl}>CUSTOMER DROPOFF</Text>
            <Text style={styles.partyName}>
              {ord.customer?.name || activeDelivery.dropoffName}
            </Text>
            <Text style={styles.partyAddr}>
              {activeDelivery.dropoffAddress || ord.deliveryLine1}
            </Text>
          </View>
          {(ord.customer?.phone || activeDelivery.dropoffPhone) ? (
            <TouchableOpacity
              onPress={() =>
                callPhoneNumber(
                  ord.customer?.phone || activeDelivery.dropoffPhone,
                  ord.customer?.name || activeDelivery.dropoffName || 'Customer'
                )
              }
              style={styles.iconCircle}
            >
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
            Navigate to {stage === 'assigned' ? 'Store Pickup' : 'Customer Doorstep'} (GPS Active)
          </Text>
        </TouchableOpacity>
      </View>

      {/* Interactive Item Verification Checklist */}
      {Array.isArray(ord.items) && ord.items.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.partyLbl}>PICKUP ITEM CHECKLIST (TAP TO VERIFY)</Text>
          {ord.items.map((it: any) => {
            const done = Boolean(checkedItems[it.id]);
            return (
              <TouchableOpacity
                key={it.id}
                onPress={() => setCheckedItems((p) => ({ ...p, [it.id]: !p[it.id] }))}
                style={styles.checkRow}
              >
                {done ? (
                  <CheckSquare size={16} color={COLORS.quickGreen} />
                ) : (
                  <Square size={16} color={COLORS.slate} />
                )}
                <Text
                  style={[
                    styles.itemLine,
                    done && { textDecorationLine: 'line-through', color: COLORS.slate },
                  ]}
                >
                  {it.name} × {it.quantity}
                </Text>
              </TouchableOpacity>
            );
          })}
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
            {busy ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={styles.actionText}>Confirm Arrived at Store Pickup</Text>
            )}
          </TouchableOpacity>
        )}

        {stage === 'arrived_pickup' &&
          (isQuick && !handoverConfirmed ? (
            <View style={styles.waitBox}>
              <Lock size={16} color={COLORS.quickOrange} />
              <Text style={styles.waitText}>
                Waiting for merchant handover confirmation (Code: {activeDelivery.pickupOtp || '---'}
                )...
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              disabled={busy}
              onPress={() => handleStageAdvance('picked_up')}
              style={styles.actionBtn}
            >
              {busy ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.actionText}>Confirm Package Picked Up</Text>
              )}
            </TouchableOpacity>
          ))}

        {stage === 'picked_up' && (
          <TouchableOpacity
            disabled={busy}
            onPress={() => handleStageAdvance('arrived_customer')}
            style={styles.actionBtn}
          >
            {busy ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={styles.actionText}>Arrived at Customer Doorstep</Text>
            )}
          </TouchableOpacity>
        )}

        {stage === 'arrived_customer' && (
          <>
            {isService && !serviceStarted && (
              <View style={{ marginBottom: 10, gap: 6 }}>
                <Text style={styles.partyLbl}>SERVICE START OTP VERIFICATION</Text>
                <View style={styles.inlineRow}>
                  <TextInput
                    value={serviceOtp}
                    onChangeText={setServiceOtp}
                    placeholder="4-digit Service PIN"
                    keyboardType="number-pad"
                    maxLength={6}
                    style={[styles.otpInput, { flex: 1 }]}
                  />
                  <TouchableOpacity onPress={handleVerifyServiceOtp} style={styles.verifySmallBtn}>
                    <Text style={styles.actionText}>Start</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {isService && serviceStarted && (
              <View style={styles.serviceTimerBox}>
                <View style={styles.topRow}>
                  <View style={styles.inlineIcon}>
                    <Clock size={15} color={COLORS.quickGreen} />
                    <Text style={styles.timerTitle}>Service Timer Active</Text>
                  </View>
                  <Text style={styles.timerClock}>{formatTimer(elapsedSec)}</Text>
                </View>
                {SERVICE_CHECKS.map((chk) => {
                  const ok = Boolean(serviceChecklist[chk.id]);
                  return (
                    <TouchableOpacity
                      key={chk.id}
                      onPress={() => setServiceChecklist((p) => ({ ...p, [chk.id]: !p[chk.id] }))}
                      style={styles.checkRow}
                    >
                      {ok ? (
                        <CheckSquare size={15} color={COLORS.quickGreen} />
                      ) : (
                        <Square size={15} color={COLORS.slate} />
                      )}
                      <Text style={styles.itemLine}>{chk.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Doorstep Payment Collection Section */}
            <Text style={[styles.partyLbl, { marginTop: 6 }]}>DOORSTEP PAYMENT STATUS</Text>
            {alreadyPaid ? (
              <View style={styles.paidBox}>
                <CheckCircle2 size={16} color={COLORS.quickGreen} />
                <Text style={styles.paidTxt}>
                  Paid Online ✓ (Collect ₹0 Cash)
                </Text>
              </View>
            ) : cashConfirmed ? (
              <View style={styles.paidBox}>
                <Banknote size={16} color={COLORS.quickGreen} />
                <Text style={styles.paidTxt}>
                  Cash ₹{Number(ord.total || 0).toLocaleString('en-IN')} Collected ✓
                </Text>
              </View>
            ) : (
              <View style={styles.collectWrap}>
                <Text style={styles.collectWarn}>
                  Collect ₹{Number(ord.total || 0).toLocaleString('en-IN')} before handing over order:
                </Text>
                <View style={styles.collectGrid}>
                  <TouchableOpacity onPress={handleOpenUpiQr} style={styles.qrBtn}>
                    <QrCode size={15} color={COLORS.white} />
                    <Text style={styles.collectBtnTxt}>Show UPI QR</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleStartDoorstepRazorpay} style={styles.rzpBtn}>
                    <CreditCard size={15} color={COLORS.white} />
                    <Text style={styles.collectBtnTxt}>Razorpay Link</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={handleConfirmCashPress} style={styles.cashBtn}>
                  <Banknote size={15} color={COLORS.quickGreen} />
                  <Text style={styles.cashBtnTxt}>
                    Confirm ₹{Number(ord.total || 0).toLocaleString('en-IN')} Cash Collected
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <Text style={[styles.partyLbl, { marginTop: 10 }]}>CUSTOMER COMPLETION OTP</Text>
            <TextInput
              value={otpInput}
              onChangeText={setOtpInput}
              placeholder="Enter 4-digit Customer Delivery OTP"
              keyboardType="number-pad"
              maxLength={6}
              style={styles.otpInput}
            />
            <TouchableOpacity
              disabled={busy || (!alreadyPaid && !cashConfirmed)}
              onPress={handleFinalComplete}
              style={[
                styles.actionBtn,
                { backgroundColor: COLORS.quickGreen },
                (busy || (!alreadyPaid && !cashConfirmed)) && { opacity: 0.5 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <CheckCircle2 size={16} color={COLORS.white} />
                  <Text style={styles.actionText}>Verify OTP & Complete Delivery</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}

        {(stage === 'assigned' || stage === 'arrived_pickup') && (
          <TouchableOpacity
            onPress={() => setCancelModalOpen(true)}
            style={styles.cancelJobBtn}
          >
            <AlertTriangle size={14} color={COLORS.danger} />
            <Text style={styles.cancelJobTxt}>Cancel / Re-assign Job</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Scannable Doorstep UPI QR Modal */}
      <Modal
        visible={qrModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setQrModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.topRow}>
              <Text style={styles.orderNum}>Scan UPI QR to Pay</Text>
              <TouchableOpacity onPress={() => setQrModalOpen(false)}>
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>
            <Text style={styles.qrAmt}>
              ₹{Number(qrData?.total || ord.total || 0).toLocaleString('en-IN')}
            </Text>
            {qrData?.qrUrl ? (
              <Image source={{ uri: qrData.qrUrl }} style={styles.qrImg} resizeMode="contain" />
            ) : null}
            <Text style={styles.qrVpa}>
              UPI ID: {qrData?.upiVpa || 'shopindia36@icici'} • #{qrData?.orderNumber}
            </Text>
            <TouchableOpacity
              disabled={verifyingUpi}
              onPress={handleConfirmUpiPaid}
              style={[styles.actionBtn, { backgroundColor: COLORS.quickGreen, width: '100%' }]}
            >
              {verifyingUpi ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.actionText}>Confirm Customer Paid via UPI</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Cancel Active Delivery Modal */}
      <Modal
        visible={cancelModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.orderNum}>Cancel & Re-assign Job?</Text>
            <Text style={[styles.qrVpa, { textAlign: 'left', marginTop: 4 }]}>
              This delivery will immediately broadcast to nearby partners.
            </Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="Reason (e.g. bike breakdown, store closed...)"
              multiline
              style={[styles.otpInput, { width: '100%', minHeight: 70, textAlignVertical: 'top' }]}
            />
            <View style={styles.inlineRow}>
              <TouchableOpacity
                onPress={() => setCancelModalOpen(false)}
                style={styles.modalSecondaryBtn}
              >
                <Text style={styles.modalSecondaryTxt}>Keep Job</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={cancelling}
                onPress={handleCancelJob}
                style={styles.modalDangerBtn}
              >
                <Text style={styles.actionText}>
                  {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Doorstep Razorpay Checkout Modal */}
      {rzpSession && (
        <RazorpayCheckoutModal
          visible={rzpSession.visible}
          keyId={rzpSession.keyId}
          razorpayOrderId={rzpSession.orderId}
          amount={rzpSession.amount}
          currency={rzpSession.currency}
          description={`Doorstep Payment — Order #${rzpSession.orderNumber}`}
          themeColor={COLORS.quickOrange}
          prefill={{
            name: rzpSession.customer.name,
            email: rzpSession.customer.email,
            contact: rzpSession.customer.phone,
          }}
          onSuccess={(payload) => {
            setRzpSession(null);
            handleVerifyDoorstepRazorpay(payload);
          }}
          onDismiss={() => setRzpSession(null)}
          onError={(msg) => {
            setRzpSession(null);
            Alert.alert('Payment Cancelled', msg || 'Doorstep online payment was cancelled.');
          }}
        />
      )}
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
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%' },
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
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  itemLine: { fontSize: 12.5, color: COLORS.graphite, flex: 1 },
  serviceTimerBox: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  inlineIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timerTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.quickGreen },
  timerClock: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  paidBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
  },
  paidTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.quickGreen },
  collectWrap: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  collectWarn: { fontSize: 12, fontWeight: '800', color: '#92400E' },
  collectGrid: { flexDirection: 'row', gap: 8 },
  qrBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
  },
  rzpBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.shopBlue,
    borderRadius: 10,
    paddingVertical: 10,
  },
  collectBtnTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  cashBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.quickGreen,
    borderRadius: 10,
    paddingVertical: 9,
  },
  cashBtnTxt: { color: COLORS.quickGreen, fontSize: 12, fontWeight: '900' },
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
  cancelJobBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: 4,
  },
  cancelJobTxt: { color: COLORS.danger, fontSize: 12, fontWeight: '800' },
  waitBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF7ED',
    borderRadius: 10,
    padding: 12,
  },
  waitText: { color: COLORS.quickOrange, fontSize: 12, fontWeight: '700', flex: 1 },
  inlineRow: { flexDirection: 'row', gap: 8, marginTop: 6, width: '100%' },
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
    borderRadius: 10,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 18,
    alignItems: 'center',
    gap: 10,
  },
  qrAmt: { fontSize: 24, fontWeight: '900', color: COLORS.navy },
  qrImg: { width: 210, height: 210, borderRadius: 12, backgroundColor: '#F8FAFC' },
  qrVpa: { fontSize: 11.5, color: COLORS.slate, textAlign: 'center', fontWeight: '700' },
  modalSecondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalSecondaryTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  modalDangerBtn: {
    flex: 1,
    backgroundColor: COLORS.danger,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
});
