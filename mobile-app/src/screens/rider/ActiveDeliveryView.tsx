import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CheckSquare,
  Clock,
  CreditCard,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  Play,
  QrCode,
  Radio,
  Square,
  Store,
  Wrench,
  X,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { LiveTrackingMap } from '../../components/LiveTrackingMap';
import { SlideToConfirm } from '../../components/SlideToConfirm';
import { callPhoneNumber } from '../../utils/phone';
import {
  RazorpayCheckoutModal,
  type RazorpaySuccessPayload,
} from '../../components/RazorpayCheckoutModal';
import { COLORS } from '../../constants/theme';

interface ActiveDeliveryViewProps {
  onMapInteractionChange?: (interacting: boolean) => void;
  onDeliveryCompleted?: (receipt: { feeEarned: number; orderNumber: string; isService: boolean }) => void;
}

const CANCEL_QUICK_REASONS = [
  'Vehicle Breakdown / Puncture',
  'Sudden Family Emergency',
  'Customer Asked to Reschedule',
  'Heavy Rain / Bad Weather',
];

function getServiceChecklistItems(serviceTitle: string) {
  const titleLower = serviceTitle.toLowerCase();
  if (titleLower.includes('plumb')) {
    return [
      { id: 'plumb_inspect', label: '1. Site inspection & leak/blockage diagnosis' },
      { id: 'plumb_valve', label: '2. Main valve shut-off & water pressure check' },
      { id: 'plumb_repair', label: '3. Pipe fitting / fixture repair or replacement' },
      { id: 'plumb_seal', label: '4. Joint sealant & leakage testing' },
      { id: 'plumb_demo', label: '5. Clean work area & operation demo to customer' },
    ];
  }
  if (titleLower.includes('electr')) {
    return [
      { id: 'elec_safe', label: '1. MCB / circuit safety isolation & earthing test' },
      { id: 'elec_volt', label: '2. Voltage, socket & wiring continuity check' },
      { id: 'elec_repair', label: '3. Switch, appliance or wiring repair/replacement' },
      { id: 'elec_load', label: '4. Load test & thermal inspection' },
      { id: 'elec_demo', label: '5. Final testing & customer handover' },
    ];
  }
  if (titleLower.includes('ac') || titleLower.includes('hvac') || titleLower.includes('cool')) {
    return [
      { id: 'ac_safe', label: '1. Initial safety & electrical check' },
      { id: 'ac_filter', label: '2. High-pressure jet cleaning / filter wash' },
      { id: 'ac_coil', label: '3. Evaporator & outdoor coil deep clean' },
      { id: 'ac_gas', label: '4. Gas pressure & airflow test' },
      { id: 'ac_demo', label: '5. Post-service cooling run test with customer' },
    ];
  }
  return [
    { id: 'siteInspection', label: '1. Initial on-site inspection & problem diagnosis' },
    { id: 'safetySetup', label: '2. Safety precautions & work area setup' },
    { id: 'coreService', label: '3. Execution of requested doorstep service/repair' },
    { id: 'qualityCheck', label: '4. Quality verification & functional testing' },
    { id: 'customerDemo', label: '5. Work area cleanup & customer sign-off' },
  ];
}

export const ActiveDeliveryView: React.FC<ActiveDeliveryViewProps> = ({
  onMapInteractionChange,
  onDeliveryCompleted,
}) => {
  const {
    activeDelivery,
    currentCoords,
    backgroundLocationGranted,
    advanceStage,
    completeDelivery,
    verifyServiceOtp,
    refreshData,
    dismissBroadcastLocally,
    ensureBackgroundTrackingForNavigation,
  } = useRider();
  const { showInAppBanner } = useNotifications();

  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [serviceOtp, setServiceOtp] = useState('');
  const [serviceOtpError, setServiceOtpError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Item checklist & Service timer/checklist
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [serviceStarted, setServiceStarted] = useState(false);
  const [serviceStartTime, setServiceStartTime] = useState<number>(Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);
  const [serviceChecklist, setServiceChecklist] = useState<Record<string, boolean>>({});

  // Doorstep payment states
  const [doorstepPaidVia, setDoorstepPaidVia] = useState<'razorpay' | 'upi_qr' | null>(null);
  const [onlinePaymentId, setOnlinePaymentId] = useState<string | null>(null);
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [cashConfirmModalOpen, setCashConfirmModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrData, setQrData] = useState<{
    total: number;
    orderNumber: string;
    token: string;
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
  const paymentCleared = alreadyPaid || cashConfirmed;

  const ordNum = ord.orderNumber || activeDelivery?.orderId?.slice(0, 8) || activeDelivery?.id?.slice(-6) || '';
  const shortToken = String(ordNum).replace(/^OD-/, '').slice(-4) || '9786';

  // Restore persisted service start state across reloads so OTP is never asked twice
  useEffect(() => {
    setDoorstepPaidVia(null);
    setOnlinePaymentId(null);
    setCashConfirmed(false);
    setOtpInput('');
    setOtpError(null);
    setServiceOtp('');
    setServiceOtpError(null);

    if (!activeDelivery?.id) return;
    if (activeDelivery.serviceStarted || activeDelivery.serviceStartedAt) {
      setServiceStarted(true);
      setServiceStartTime(
        activeDelivery.serviceStartedAt
          ? new Date(activeDelivery.serviceStartedAt).getTime()
          : Date.now()
      );
      return;
    }

    AsyncStorage.getItem(`service_started_${activeDelivery.id}`)
      .then((val) => {
        if (val === 'true') {
          setServiceStarted(true);
          AsyncStorage.getItem(`service_start_time_${activeDelivery.id}`).then((t) => {
            if (t) setServiceStartTime(parseInt(t, 10));
          });
        } else {
          setServiceStarted(false);
        }
      })
      .catch(() => setServiceStarted(false));
  }, [activeDelivery?.id, activeDelivery?.serviceStarted, activeDelivery?.serviceStartedAt]);

  useEffect(() => {
    if (!serviceStarted) return;
    const t = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - serviceStartTime) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [serviceStarted, serviceStartTime]);

  // 4s polling backup while waiting for vendor handover confirmation
  useEffect(() => {
    if (stage !== 'arrived_pickup' || !isQuick || handoverConfirmed) return;
    const t = setInterval(refreshData, 4000);
    return () => clearInterval(t);
  }, [stage, isQuick, handoverConfirmed, refreshData]);

  const serviceChecklistItems = useMemo(
    () => getServiceChecklistItems(ord.items?.[0]?.name || activeDelivery?.pickupName || ''),
    [ord.items, activeDelivery?.pickupName]
  );

  if (!activeDelivery) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const cleanPickupAddr =
    activeDelivery.pickupAddress && activeDelivery.pickupAddress.replace(/[,\s]/g, '').length > 0
      ? activeDelivery.pickupAddress
      : 'Vendor Store';

  const formatCleanServiceSlot = (raw?: string | null): string => {
    if (!raw) return 'Scheduled Booking';
    const seen = new Set<string>();
    const parts = String(raw)
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((seg) => !/^(service\s*address|contact|whatsapp|site)\s*:/i.test(seg))
      .filter((seg) => {
        const key = seg.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    return parts.length > 0 ? parts.join(' • ') : 'Scheduled Booking';
  };

  const formatCleanAddress = (raw?: string | null): string => {
    if (!raw) return 'Customer Doorstep';
    return String(raw)
      .replace(/(-\s*\d{6})\s*,\s*\d{6}\b/g, '$1')
      .replace(/\b(\d{6})\s*,\s*\1\b/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const cleanDropAddr =
    activeDelivery.dropoffAddress && activeDelivery.dropoffAddress.replace(/[,\s]/g, '').length > 0
      ? formatCleanAddress(activeDelivery.dropoffAddress)
      : formatCleanAddress(ord.deliveryLine1 || 'Customer Doorstep');

  const customerPhone = activeDelivery.dropoffPhone || ord.customer?.phone || '';
  const cleanCustDigits = String(customerPhone).replace(/\D/g, '').slice(-10);

  const openGoogleMapsNav = async (lat?: number | null, lng?: number | null, fallbackAddr?: string) => {
    await ensureBackgroundTrackingForNavigation();
    const validCoords =
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      !isNaN(lat) &&
      !isNaN(lng) &&
      Math.abs(lat) > 0.1 &&
      Math.abs(lng) > 0.1;
    const dest = validCoords
      ? `${lat},${lng}`
      : encodeURIComponent((fallbackAddr && fallbackAddr.trim()) || 'Hyderabad');
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`
    );
  };

  const openWhatsAppCustomer = () => {
    if (!cleanCustDigits) return;
    const msg = `Hi ${activeDelivery.dropoffName || ord.customer?.name || 'Customer'}, I am your ShopIndia assigned partner for Order #${ordNum}.`;
    Linking.openURL(`https://wa.me/91${cleanCustDigits}?text=${encodeURIComponent(msg)}`).catch(() => {
      Alert.alert('Notice', 'Unable to open WhatsApp on this device.');
    });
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
    if (serviceOtp.trim().length !== 4) {
      setServiceOtpError('Please enter the 4-digit OTP provided by the customer.');
      return;
    }
    setServiceOtpError(null);
    setBusy(true);
    const res = await verifyServiceOtp(activeDelivery.id, serviceOtp.trim());
    setBusy(false);
    if (res.success) {
      const startedMs = res.serviceStartedAt ? new Date(res.serviceStartedAt).getTime() : Date.now();
      setServiceStarted(true);
      setServiceStartTime(startedMs);
      setOtpInput(serviceOtp.trim());
      setServiceOtp('');
      AsyncStorage.setItem(`service_started_${activeDelivery.id}`, 'true').catch(() => {});
      AsyncStorage.setItem(`service_start_time_${activeDelivery.id}`, String(startedMs)).catch(() => {});
      showInAppBanner({ title: 'Customer OTP Verified', body: 'Work timer started. Do not ask OTP again!' });
    } else {
      setServiceOtpError(res.error || 'Incorrect OTP. Ask the customer for their 4-digit PIN.');
    }
  };

  const handleOpenUpiQr = async () => {
    const total = Number(ord.total || 0);
    const upiVpa = 'shopindia36@icici';
    const upiLink = `upi://pay?pa=${upiVpa}&pn=ShopIndia&am=${total}&cu=INR&tn=Order_${ordNum}&tr=${activeDelivery.id}`;
    setQrData({
      total,
      orderNumber: ordNum,
      token: shortToken,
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
          orderNumber: res.orderNumber || ordNum,
          token: res.token || shortToken,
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
      setOnlinePaymentId('UPI-QR-VERIFIED');
      setOtpError(null);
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
        orderNumber: res.orderNumber || ordNum,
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
      setDoorstepPaidVia('razorpay');
      setOnlinePaymentId(payload.razorpay_payment_id);
      setOtpError(null);
      showInAppBanner({ title: 'Online Payment Verified', body: 'Razorpay payment settled.' });
    } catch (err: any) {
      Alert.alert('Verification Failed', err?.message || 'Unable to verify Razorpay payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalComplete = async () => {
    if (!paymentCleared) {
      setOtpError('Confirm physical cash receipt or collect via UPI QR / Razorpay first.');
      return;
    }
    if (!isService && otpInput.trim().length !== 4) {
      setOtpError('Please enter the 4-digit Customer Delivery OTP.');
      return;
    }
    setOtpError(null);
    setBusy(true);
    const via =
      doorstepPaidVia === 'upi_qr'
        ? 'upi_qr'
        : alreadyPaid
        ? 'razorpay'
        : 'cash';
    const receipt = {
      feeEarned: Number(activeDelivery.deliveryFee || 50),
      orderNumber: ordNum,
      isService,
    };
    const res = await completeDelivery(activeDelivery.id, isService ? otpInput.trim() || undefined : otpInput.trim(), via);
    setBusy(false);
    if (res.success) {
      AsyncStorage.removeItem(`service_started_${activeDelivery.id}`).catch(() => {});
      AsyncStorage.removeItem(`service_start_time_${activeDelivery.id}`).catch(() => {});
      onDeliveryCompleted?.(receipt);
    } else {
      setOtpError(res.error || 'Incorrect OTP code. Please ask the customer.');
    }
  };

  const handleCancelJob = async () => {
    if (cancelReason.trim().length < 5) {
      Alert.alert('Reason Required', 'Enter at least 5 characters explaining why you cannot complete this order.');
      return;
    }
    setCancelling(true);
    const cancelledId = activeDelivery.id;
    try {
      const res = await api.post<any>(`/api/rider/orders/${cancelledId}/cancel-active`, {
        reason: cancelReason.trim(),
      });
      setCancelModalOpen(false);
      setCancelReason('');
      await dismissBroadcastLocally(cancelledId, true);
      await refreshData();
      showInAppBanner({
        title: 'Order Cancelled & Re-broadcasted',
        body: res?.message || 'Delivery returned to nearby partners.',
      });
    } catch (err: any) {
      Alert.alert('Cancel Error', err?.message || 'Unable to cancel active job.');
    } finally {
      setCancelling(false);
    }
  };

  const navLat = stage === 'assigned' && !isService ? activeDelivery.pickupLat : activeDelivery.dropoffLat;
  const navLng = stage === 'assigned' && !isService ? activeDelivery.pickupLng : activeDelivery.dropoffLng;
  const navAddr = stage === 'assigned' && !isService ? cleanPickupAddr : cleanDropAddr;

  return (
    <View style={styles.wrap}>
      {/* Active Trip Header Banner + 3/4-Step Stage Stepper */}
      <View style={styles.card}>
        <View style={styles.topRow}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={styles.pillLine}>
              <View style={styles.liveDot} />
              <Text style={styles.modeKicker}>
                {isService ? 'ACTIVE SERVICE APPOINTMENT' : 'ACTIVE QUICK DELIVERY'}
              </Text>
              <View style={styles.tokenBadge}>
                <Text style={styles.tokenBadgeTxt}>Token: #{shortToken}</Text>
              </View>
            </View>
            <Text style={styles.orderNum}>Order #{ordNum}</Text>
            <TouchableOpacity
              onPress={() => {
                if (!backgroundLocationGranted) ensureBackgroundTrackingForNavigation();
              }}
              activeOpacity={backgroundLocationGranted ? 1 : 0.7}
              style={styles.gpsChip}
            >
              <Radio size={11} color={backgroundLocationGranted ? '#1D4ED8' : '#B45309'} />
              <Text style={[styles.gpsChipTxt, !backgroundLocationGranted && { color: '#B45309' }]}>
                {backgroundLocationGranted
                  ? 'Live GPS Broadcasting (BG Ready)'
                  : 'GPS Active • Tap to Allow Always for Maps'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={styles.feeKicker}>Guaranteed Fee</Text>
            <Text style={styles.feeVal}>₹{Number(activeDelivery.deliveryFee || 50)}</Text>
            <TouchableOpacity onPress={() => setCancelModalOpen(true)} style={styles.cancelChip}>
              <AlertTriangle size={11} color="#BE123C" />
              <Text style={styles.cancelChipTxt}>Cancel Job</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stage Progress Stepper */}
        <View style={styles.stepperWrap}>
          {isService ? (
            <View style={styles.stepperRow}>
              <View style={[styles.stepCell, stage !== 'arrived_customer' && styles.stepCellTeal]}>
                <Text style={[styles.stepTxt, stage !== 'arrived_customer' && styles.stepTxtTeal]}>
                  1. To Customer
                </Text>
              </View>
              <View style={[styles.stepCell, stage === 'arrived_customer' && !serviceStarted && styles.stepCellTeal]}>
                <Text style={[styles.stepTxt, stage === 'arrived_customer' && !serviceStarted && styles.stepTxtTeal]}>
                  2. Customer OTP
                </Text>
              </View>
              <View style={[styles.stepCell, stage === 'arrived_customer' && serviceStarted && styles.stepCellEmerald]}>
                <Text style={[styles.stepTxt, stage === 'arrived_customer' && serviceStarted && styles.stepTxtEmerald]}>
                  3. Work & Finish
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.stepperRow}>
              <View style={[styles.stepCell, stage === 'assigned' && styles.stepCellOrange]}>
                <Text style={[styles.stepTxt, stage === 'assigned' && styles.stepTxtOrange]}>1. To Store</Text>
              </View>
              <View style={[styles.stepCell, stage === 'arrived_pickup' && styles.stepCellOrange]}>
                <Text style={[styles.stepTxt, stage === 'arrived_pickup' && styles.stepTxtOrange]}>2. Handover</Text>
              </View>
              <View style={[styles.stepCell, stage === 'picked_up' && styles.stepCellOrange]}>
                <Text style={[styles.stepTxt, stage === 'picked_up' && styles.stepTxtOrange]}>3. Transit</Text>
              </View>
              <View style={[styles.stepCell, stage === 'arrived_customer' && styles.stepCellOrange]}>
                <Text style={[styles.stepTxt, stage === 'arrived_customer' && styles.stepTxtOrange]}>4. OTP Drop</Text>
              </View>
            </View>
          )}
        </View>
      </View>

      {/* Live Map with 2D Top-Down Rotating Delivery Bike & Google Maps Launcher */}
      <LiveTrackingMap
        pickup={{
          name: ord.vendor?.businessName || activeDelivery.pickupName || 'Pickup Store',
          address: cleanPickupAddr,
          lat: activeDelivery.pickupLat || ord.vendor?.lat || 17.3732,
          lng: activeDelivery.pickupLng || ord.vendor?.lng || 78.5385,
        }}
        dropoff={{
          name: ord.customer?.name || activeDelivery.dropoffName || 'Customer Doorstep',
          address: cleanDropAddr,
          lat: activeDelivery.dropoffLat ?? ord.deliveryLat ?? undefined,
          lng: activeDelivery.dropoffLng ?? ord.deliveryLng ?? undefined,
        }}
        rider={{
          lat: currentCoords?.lat ?? activeDelivery.riderLat ?? activeDelivery.pickupLat,
          lng: currentCoords?.lng ?? activeDelivery.riderLng ?? activeDelivery.pickupLng,
          bearing: currentCoords?.heading ?? 0,
          speed: currentCoords?.speed ?? 0,
          name: 'You',
        }}
        currentStage={stage}
        viewerRole="rider"
        height={240}
        onInteractionChange={onMapInteractionChange}
        onOpenNavigation={() => openGoogleMapsNav(navLat, navLng, navAddr)}
      />

      {/* ── DOORSTEP SERVICE FLOW (Zero Store Pickup, Zero Item Checklist) ── */}
      {isService && stage !== 'arrived_customer' && (
        <View style={[styles.card, { borderWidth: 1.5, borderColor: '#2DD4BF' }]}>
          <View style={styles.partyRow}>
            <View style={[styles.partyBadge, { backgroundColor: '#F0FDFA', borderColor: '#99F6E4' }]}>
              <Wrench size={18} color="#0F766E" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.partyLbl, { color: '#0F766E' }]}>DOORSTEP SERVICE DESTINATION</Text>
              <Text style={styles.partyName}>{activeDelivery.dropoffName || ord.customer?.name || 'Customer Doorstep'}</Text>
              <Text style={styles.partyAddr}>{cleanDropAddr}</Text>
              <Text style={styles.slotNote}>🗓️ Slot: {formatCleanServiceSlot(ord.notes || activeDelivery.pickupAddress)}</Text>
            </View>
          </View>

          <View style={styles.quickActionRow}>
            {customerPhone ? (
              <>
                <TouchableOpacity
                  onPress={() => callPhoneNumber(customerPhone, activeDelivery.dropoffName || 'Customer')}
                  style={styles.callBtn}
                >
                  <Phone size={15} color="#1D4ED8" />
                  <Text style={styles.callBtnTxt}>Call</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={openWhatsAppCustomer} style={styles.waBtn}>
                  <MessageSquare size={15} color="#047857" />
                  <Text style={styles.waBtnTxt}>WhatsApp</Text>
                </TouchableOpacity>
              </>
            ) : null}
            <TouchableOpacity
              onPress={() => openGoogleMapsNav(activeDelivery.dropoffLat, activeDelivery.dropoffLng, cleanDropAddr)}
              style={[styles.navSmallBtn, { backgroundColor: '#0D9488' }]}
            >
              <Navigation size={15} color={COLORS.white} />
              <Text style={styles.navSmallTxt}>Navigate</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.infoBoxTeal}>
            <Text style={styles.infoBoxTealTxt}>
              💡 Doorstep Service Mode: Store pickup is skipped. Once you reach the customer site, slide below to verify the Customer PIN once.
            </Text>
          </View>

          <SlideToConfirm
            label="Slide: Arrived at Customer Site"
            color="emerald"
            loading={busy}
            onSlideStateChange={onMapInteractionChange}
            onConfirm={() => handleStageAdvance('arrived_customer')}
          />
        </View>
      )}

      {/* ── QUICK-COMMERCE FLOW (Store Pickup & Vendor Handover — ZERO VENDOR OTP) ── */}
      {!isService && (
        <>
          {/* STAGE 1: Heading to Store */}
          {stage === 'assigned' && (
            <View style={styles.card}>
              <View style={styles.partyRow}>
                <View style={[styles.partyBadge, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}>
                  <Store size={18} color={COLORS.quickOrange} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.partyLbl, { color: COLORS.quickOrange }]}>PICKUP LOCATION</Text>
                  <Text style={styles.partyName}>{ord.vendor?.businessName || activeDelivery.pickupName}</Text>
                  <Text style={styles.partyAddr}>{cleanPickupAddr}</Text>
                </View>
              </View>

              <View style={styles.quickActionRow}>
                {(ord.vendor?.phone || activeDelivery.pickupPhone) ? (
                  <TouchableOpacity
                    onPress={() =>
                      callPhoneNumber(
                        ord.vendor?.phone || activeDelivery.pickupPhone,
                        ord.vendor?.businessName || activeDelivery.pickupName || 'Store'
                      )
                    }
                    style={styles.callBtn}
                  >
                    <Phone size={15} color="#1D4ED8" />
                    <Text style={styles.callBtnTxt}>Call Store</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => openGoogleMapsNav(activeDelivery.pickupLat, activeDelivery.pickupLng, cleanPickupAddr)}
                  style={[styles.navSmallBtn, { backgroundColor: '#2563EB' }]}
                >
                  <Navigation size={15} color={COLORS.white} />
                  <Text style={styles.navSmallTxt}>Navigate to Store</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.vendorOrderBanner}>
                <Text style={styles.vendorOrderTxt}>
                  📦 Tell vendor <Text style={{ fontWeight: '900' }}>Order #{ordNum}</Text> (Token #{shortToken}) at pickup — <Text style={{ fontWeight: '900' }}>No OTP needed at vendor.</Text>
                </Text>
              </View>

              <SlideToConfirm
                label="Slide: Arrived at Store Pickup"
                color="orange"
                loading={busy}
                onSlideStateChange={onMapInteractionChange}
                onConfirm={() => handleStageAdvance('arrived_pickup')}
              />
            </View>
          )}

          {/* STAGE 2: At Vendor Store — Check Order Number + Items, Wait for Vendor Confirm Handover (NO OTP!) */}
          {stage === 'arrived_pickup' && (
            <View style={styles.card}>
              <View style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.partyLbl, { color: '#D97706' }]}>ITEM VERIFICATION & HANDOVER</Text>
                  <Text style={styles.partyName}>Verify Order #{ordNum}</Text>
                  <Text style={styles.partyAddr}>Say Order Number & check items with vendor</Text>
                </View>
                <CheckSquare size={22} color="#D97706" />
              </View>

              {isQuick && (
                <View style={styles.handoverCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.handoverKicker}>ORDER NUMBER FOR VENDOR</Text>
                    <Text style={styles.handoverCode}>#{ordNum}</Text>
                    <Text style={styles.handoverSub}>
                      Token #{shortToken} • Ref PK-{shortToken} • NO OTP REQUIRED
                    </Text>
                  </View>
                  <View style={[styles.handoverStatusPill, handoverConfirmed && styles.handoverStatusOk]}>
                    {handoverConfirmed ? (
                      <>
                        <CheckCircle2 size={13} color={COLORS.white} />
                        <Text style={styles.handoverStatusTxtOk}>Handover Done</Text>
                      </>
                    ) : (
                      <Text style={styles.handoverStatusTxtWait}>Awaiting Vendor</Text>
                    )}
                  </View>
                </View>
              )}

              {Array.isArray(ord.items) && ord.items.length > 0 && (
                <View style={styles.itemsChecklistBox}>
                  <Text style={styles.partyLbl}>ORDER ITEMS TO CHECK ({ord.items.length})</Text>
                  {ord.items.map((it: any) => {
                    const done = Boolean(checkedItems[it.id]);
                    return (
                      <TouchableOpacity
                        key={it.id}
                        onPress={() => setCheckedItems((p) => ({ ...p, [it.id]: !p[it.id] }))}
                        style={styles.checkItemCard}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          {done ? <CheckSquare size={17} color={COLORS.quickGreen} /> : <Square size={17} color={COLORS.slate} />}
                          <Text style={[styles.itemLine, done && { textDecorationLine: 'line-through', color: COLORS.slate }]}>
                            {it.name}
                          </Text>
                        </View>
                        <View style={styles.qtyPill}>
                          <Text style={styles.qtyTxt}>×{it.quantity}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {isQuick && !handoverConfirmed ? (
                <View style={styles.waitBox}>
                  <Lock size={16} color="#B45309" />
                  <Text style={styles.waitText}>
                    Tell the vendor your Order Number (#{ordNum}) & items above. Once the vendor taps "Confirm Handover", this unlocks automatically — no OTP needed here.
                  </Text>
                </View>
              ) : (
                <SlideToConfirm
                  label="Slide: Picked Up & Start Transit"
                  color="emerald"
                  loading={busy}
                  onSlideStateChange={onMapInteractionChange}
                  onConfirm={() => handleStageAdvance('picked_up')}
                />
              )}
            </View>
          )}

          {/* STAGE 3: In Transit to Customer */}
          {stage === 'picked_up' && (
            <View style={styles.card}>
              <View style={styles.partyRow}>
                <View style={[styles.partyBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                  <MapPin size={18} color={COLORS.quickGreen} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.partyLbl, { color: COLORS.quickGreen }]}>CUSTOMER DESTINATION</Text>
                  <Text style={styles.partyName}>{activeDelivery.dropoffName || ord.customer?.name || 'Customer Doorstep'}</Text>
                  <Text style={styles.partyAddr}>{cleanDropAddr}</Text>
                </View>
              </View>

              <View style={styles.quickActionRow}>
                {customerPhone ? (
                  <>
                    <TouchableOpacity
                      onPress={() => callPhoneNumber(customerPhone, activeDelivery.dropoffName || 'Customer')}
                      style={styles.callBtn}
                    >
                      <Phone size={15} color="#1D4ED8" />
                      <Text style={styles.callBtnTxt}>Call</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={openWhatsAppCustomer} style={styles.waBtn}>
                      <MessageSquare size={15} color="#047857" />
                      <Text style={styles.waBtnTxt}>WhatsApp</Text>
                    </TouchableOpacity>
                  </>
                ) : null}
                <TouchableOpacity
                  onPress={() => openGoogleMapsNav(activeDelivery.dropoffLat, activeDelivery.dropoffLng, cleanDropAddr)}
                  style={[styles.navSmallBtn, { backgroundColor: '#2563EB' }]}
                >
                  <Navigation size={15} color={COLORS.white} />
                  <Text style={styles.navSmallTxt}>Navigate</Text>
                </TouchableOpacity>
              </View>

              <SlideToConfirm
                label="Slide: Arrived at Customer"
                color="blue"
                loading={busy}
                onSlideStateChange={onMapInteractionChange}
                onConfirm={() => handleStageAdvance('arrived_customer')}
              />
            </View>
          )}
        </>
      )}

      {/* ── AT CUSTOMER DOORSTEP: SINGLE SERVICE OTP PROMPT ── */}
      {stage === 'arrived_customer' && isService && !serviceStarted && (
        <View style={[styles.card, { borderWidth: 1.5, borderColor: '#0D9488' }]}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View style={styles.otpIconTeal}>
              <KeyRound size={24} color="#0F766E" />
            </View>
            <View style={styles.arrivalBadge}>
              <Text style={styles.arrivalBadgeTxt}>DOORSTEP ARRIVAL CONFIRMED</Text>
            </View>
            <Text style={styles.otpHeading}>Enter Customer OTP to Start</Text>
            <Text style={styles.otpSub}>
              Ask the customer once for the 4-digit PIN shown on their ShopIndia order screen.
            </Text>
          </View>

          {serviceOtpError ? (
            <View style={styles.errBox}>
              <AlertCircle size={15} color="#B91C1C" />
              <Text style={styles.errBoxTxt}>{serviceOtpError}</Text>
            </View>
          ) : null}

          <TextInput
            value={serviceOtp}
            onChangeText={(t) => setServiceOtp(t.replace(/\D/g, ''))}
            placeholder="0 0 0 0"
            keyboardType="number-pad"
            maxLength={4}
            style={styles.bigOtpInput}
          />

          <TouchableOpacity
            disabled={busy || serviceOtp.trim().length !== 4}
            onPress={handleVerifyServiceOtp}
            style={[
              styles.actionBtn,
              { backgroundColor: '#0D9488' },
              (busy || serviceOtp.trim().length !== 4) && { opacity: 0.5 },
            ]}
          >
            {busy ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Play size={15} color={COLORS.white} />
                <Text style={styles.actionText}>VERIFY PIN & START SERVICE</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* ── STAGE 4: CUSTOMER COMPLETION (SERVICE WORK+PAYMENT OR QUICK OTP+PAYMENT) ── */}
      {stage === 'arrived_customer' && (!isService || serviceStarted) && (
        <View style={[styles.card, { borderWidth: 1.5, borderColor: '#10B981' }]}>
          {isService && (
            <View style={{ gap: 10 }}>
              <View style={styles.svcActiveBanner}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <View style={styles.svcPulseIcon}>
                    <Wrench size={18} color={COLORS.white} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.svcActiveKicker}>WORK IN PROGRESS • OTP VERIFIED ✓</Text>
                    <Text style={styles.svcActiveTitle} numberOfLines={1}>
                      {ord.items?.[0]?.name || activeDelivery.pickupName || 'Doorstep Service'}
                    </Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.elapsedLbl}>ELAPSED</Text>
                  <Text style={styles.elapsedClock}>{formatTimer(elapsedSec)}</Text>
                </View>
              </View>

              <View style={styles.itemsChecklistBox}>
                <Text style={styles.partyLbl}>EXECUTION QUALITY CHECKLIST</Text>
                {serviceChecklistItems.map((chk) => {
                  const ok = Boolean(serviceChecklist[chk.id]);
                  return (
                    <TouchableOpacity
                      key={chk.id}
                      onPress={() => setServiceChecklist((p) => ({ ...p, [chk.id]: !p[chk.id] }))}
                      style={styles.checkItemCard}
                    >
                      <Text style={[styles.itemLine, ok && { textDecorationLine: 'line-through', color: COLORS.slate }]}>
                        {chk.label}
                      </Text>
                      {ok ? <CheckSquare size={16} color={COLORS.quickGreen} /> : <Square size={16} color={COLORS.slate} />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* Doorstep Payment Clearance Card */}
          <Text style={[styles.partyLbl, { marginTop: 4 }]}>DOORSTEP PAYMENT STATUS</Text>
          {alreadyPaid ? (
            <View style={styles.paidBox}>
              <CheckCircle2 size={18} color={COLORS.quickGreen} />
              <View style={{ flex: 1 }}>
                <Text style={styles.paidTxt}>
                  Paid Online ✓ {onlinePaymentId ? `(${onlinePaymentId})` : ''}
                </Text>
                <Text style={styles.paidSub}>Settled to ShopIndia. Collect ₹0 cash from customer.</Text>
              </View>
            </View>
          ) : cashConfirmed ? (
            <View style={styles.paidBox}>
              <Banknote size={18} color={COLORS.quickGreen} />
              <View style={{ flex: 1 }}>
                <Text style={styles.paidTxt}>
                  ₹{Number(ord.total || 0).toLocaleString('en-IN')} Cash Collected ✓
                </Text>
                <Text style={styles.paidSub}>
                  {(() => {
                    const codBillTotal = Number(ord.total || 0);
                    const techGuaranteedPay = Number(activeDelivery.deliveryFee || 0);
                    const servicePlatformCut = isService
                      ? Math.max(0, Math.round((codBillTotal - techGuaranteedPay) * 100) / 100)
                      : 0;
                    return isService && servicePlatformCut > 0
                      ? `Your pay: ₹${techGuaranteedPay.toLocaleString('en-IN')} kept in cash • Platform fee: ₹${servicePlatformCut.toLocaleString('en-IN')} auto-adjusted in wallet. Completion unlocked.`
                      : 'Kept with you (auto-offsets wallet). Completion unlocked.';
                  })()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCashConfirmed(false)}>
                <Text style={styles.changeLink}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.collectWrap}>
              <Text style={styles.collectWarn}>
                Collect ₹{Number(ord.total || 0).toLocaleString('en-IN')} via Cash, UPI QR, or Razorpay:
              </Text>
              {(() => {
                const codBillTotal = Number(ord.total || 0);
                const techGuaranteedPay = Number(activeDelivery.deliveryFee || 0);
                const servicePlatformCut = isService
                  ? Math.max(0, Math.round((codBillTotal - techGuaranteedPay) * 100) / 100)
                  : 0;
                if (!isService || servicePlatformCut <= 0) return null;
                return (
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: '#0F766E',
                      backgroundColor: '#F0FDFA',
                      borderWidth: 1,
                      borderColor: '#99F6E4',
                      borderRadius: 8,
                      paddingHorizontal: 9,
                      paddingVertical: 6,
                    }}
                  >
                    Customer Bill: ₹{codBillTotal.toLocaleString('en-IN')} • Your Pay: ₹{techGuaranteedPay.toLocaleString('en-IN')} • Platform Fee: ₹{servicePlatformCut.toLocaleString('en-IN')} (auto-adjusted in wallet)
                  </Text>
                );
              })()}
              <View style={styles.collectGrid}>
                <TouchableOpacity onPress={() => setCashConfirmModalOpen(true)} style={styles.cashBoxBtn}>
                  <Banknote size={15} color={COLORS.white} />
                  <Text style={styles.collectBtnTxt}>Collect Cash</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleOpenUpiQr} style={styles.qrBtn}>
                  <QrCode size={15} color={COLORS.white} />
                  <Text style={styles.collectBtnTxt}>Show UPI QR</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={handleStartDoorstepRazorpay} style={styles.rzpWideBtn}>
                <CreditCard size={15} color={COLORS.shopBlue} />
                <Text style={styles.rzpWideTxt}>Pay via Card / Netbanking (Razorpay)</Text>
              </TouchableOpacity>
            </View>
          )}

          {!isService ? (
            <>
              <View style={{ alignItems: 'center', marginTop: 8, gap: 4 }}>
                <View style={styles.otpIconEmerald}>
                  <KeyRound size={22} color={COLORS.quickGreen} />
                </View>
                <Text style={styles.otpHeading}>Enter Customer Delivery OTP</Text>
                <Text style={styles.otpSub}>
                  Ask the customer for the 4-digit OTP shown on their ShopIndia tracking screen
                </Text>
              </View>

              {!paymentCleared && (
                <View style={styles.lockPayWarn}>
                  <Text style={styles.lockPayWarnTxt}>
                    🔒 Confirm Cash or UPI/Razorpay payment above to unlock OTP entry.
                  </Text>
                </View>
              )}

              {otpError ? (
                <View style={styles.errBox}>
                  <AlertCircle size={15} color="#B91C1C" />
                  <Text style={styles.errBoxTxt}>{otpError}</Text>
                </View>
              ) : null}

              <TextInput
                editable={paymentCleared}
                value={otpInput}
                onChangeText={(t) => setOtpInput(t.replace(/\D/g, ''))}
                placeholder="0 0 0 0"
                keyboardType="number-pad"
                maxLength={4}
                style={[styles.bigOtpInput, !paymentCleared && { opacity: 0.45, backgroundColor: '#F1F5F9' }]}
              />

              <TouchableOpacity
                disabled={busy || !paymentCleared || otpInput.trim().length !== 4}
                onPress={handleFinalComplete}
                style={[
                  styles.actionBtn,
                  { backgroundColor: COLORS.quickGreen },
                  (busy || !paymentCleared || otpInput.trim().length !== 4) && { opacity: 0.5 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <CheckCircle2 size={16} color={COLORS.white} />
                    <Text style={styles.actionText}>
                      VERIFY & COMPLETE DELIVERY (+₹{Number(activeDelivery.deliveryFee || 50)})
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              {otpError ? (
                <View style={styles.errBox}>
                  <AlertCircle size={15} color="#B91C1C" />
                  <Text style={styles.errBoxTxt}>{otpError}</Text>
                </View>
              ) : null}
              <TouchableOpacity
                disabled={busy || !paymentCleared}
                onPress={handleFinalComplete}
                style={[
                  styles.actionBtn,
                  { backgroundColor: COLORS.quickGreen, marginTop: 8 },
                  (busy || !paymentCleared) && { opacity: 0.5 },
                ]}
              >
                {busy ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <CheckCircle2 size={16} color={COLORS.white} />
                    <Text style={styles.actionText}>
                      COMPLETE SERVICE (+₹{Number(activeDelivery.deliveryFee || 50)})
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {/* Cash Collection Confirmation Modal */}
      <Modal
        visible={cashConfirmModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCashConfirmModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderWidth: 2, borderColor: COLORS.quickOrange }]}>
            <View style={styles.cashModalIcon}>
              <Banknote size={24} color={COLORS.quickOrange} />
            </View>
            <Text style={styles.orderNum}>Confirm Cash Receipt</Text>
            <Text style={styles.qrVpa}>
              Have you collected ₹{Number(ord.total || 0).toLocaleString('en-IN')} physical cash from the customer?
            </Text>
            <Text style={[styles.paidSub, { textAlign: 'center' }]}>
              {(() => {
                const codBillTotal = Number(ord.total || 0);
                const techGuaranteedPay = Number(activeDelivery.deliveryFee || 0);
                const servicePlatformCut = isService
                  ? Math.max(0, Math.round((codBillTotal - techGuaranteedPay) * 100) / 100)
                  : 0;
                return isService && servicePlatformCut > 0
                  ? `You keep ₹${techGuaranteedPay.toLocaleString('en-IN')} as your service pay; ShopIndia's ₹${servicePlatformCut.toLocaleString('en-IN')} platform fee auto-offsets from your wallet.`
                  : 'Physical cash stays with you and auto-offsets your wallet balance.';
              })()}
            </Text>
            <View style={styles.inlineRow}>
              <TouchableOpacity
                onPress={() => setCashConfirmModalOpen(false)}
                style={styles.modalSecondaryBtn}
              >
                <Text style={styles.modalSecondaryTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setCashConfirmed(true);
                  setCashConfirmModalOpen(false);
                  setOtpError(null);
                }}
                style={[styles.modalDangerBtn, { backgroundColor: COLORS.quickGreen }]}
              >
                <Text style={styles.actionText}>Yes, Cash Received</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Scannable Doorstep UPI QR Modal */}
      <Modal visible={qrModalOpen} transparent animationType="fade" onRequestClose={() => setQrModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderWidth: 2, borderColor: COLORS.quickOrange }]}>
            <View style={styles.topRow}>
              <Text style={styles.orderNum}>Customer UPI QR Code</Text>
              <TouchableOpacity onPress={() => setQrModalOpen(false)}>
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>
            <Text style={styles.qrAmt}>₹{Number(qrData?.total || ord.total || 0).toLocaleString('en-IN')}</Text>
            <Text style={styles.qrVpa}>
              Order #{qrData?.orderNumber || ordNum} • Token #{qrData?.token || shortToken}
            </Text>
            {qrData?.qrUrl ? <Image source={{ uri: qrData.qrUrl }} style={styles.qrImg} resizeMode="contain" /> : null}
            <View style={styles.upiAppsRow}>
              {['Google Pay', 'PhonePe', 'Paytm', 'BHIM'].map((app) => (
                <View key={app} style={styles.upiAppPill}>
                  <Text style={styles.upiAppTxt}>{app}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.qrVpa}>UPI ID: {qrData?.upiVpa || 'shopindia36@icici'}</Text>
            <TouchableOpacity
              disabled={verifyingUpi}
              onPress={handleConfirmUpiPaid}
              style={[styles.actionBtn, { backgroundColor: COLORS.quickGreen, width: '100%' }]}
            >
              {verifyingUpi ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.actionText}>Payment Received (Unlock OTP)</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setQrModalOpen(false);
                handleStartDoorstepRazorpay();
              }}
              style={[styles.rzpWideBtn, { width: '100%' }]}
            >
              <CreditCard size={14} color={COLORS.graphite} />
              <Text style={[styles.rzpWideTxt, { color: COLORS.graphite }]}>Pay via Card / Netbanking (Razorpay)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Cancel & Re-Broadcast Modal */}
      <Modal visible={cancelModalOpen} transparent animationType="fade" onRequestClose={() => setCancelModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { alignItems: 'stretch' }]}>
            <View style={styles.topRow}>
              <Text style={styles.orderNum}>Cancel & Re-Broadcast Delivery</Text>
              <TouchableOpacity onPress={() => setCancelModalOpen(false)}>
                <X size={20} color={COLORS.slate} />
              </TouchableOpacity>
            </View>
            <View style={styles.lockPayWarn}>
              <Text style={styles.lockPayWarnTxt}>
                ⚠️ Order will immediately re-broadcast to nearby partners.
              </Text>
            </View>
            <View style={styles.reasonChipsWrap}>
              {CANCEL_QUICK_REASONS.map((r) => {
                const active = cancelReason === r;
                return (
                  <TouchableOpacity
                    key={r}
                    onPress={() => setCancelReason(r)}
                    style={[styles.reasonChip, active && styles.reasonChipActive]}
                  >
                    <Text style={[styles.reasonChipTxt, active && { color: '#9F1239' }]}>{r}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="Or type specific reason (min 5 characters)..."
              multiline
              style={[styles.otpInput, { width: '100%', minHeight: 70, textAlignVertical: 'top' }]}
            />
            <View style={styles.inlineRow}>
              <TouchableOpacity onPress={() => setCancelModalOpen(false)} style={styles.modalSecondaryBtn}>
                <Text style={styles.modalSecondaryTxt}>Keep Order</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={cancelling || cancelReason.trim().length < 5}
                onPress={handleCancelJob}
                style={[styles.modalDangerBtn, (cancelling || cancelReason.trim().length < 5) && { opacity: 0.5 }]}
              >
                <Text style={styles.actionText}>{cancelling ? 'Re-broadcasting...' : 'Confirm & Release'}</Text>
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
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%', gap: 8 },
  pillLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  modeKicker: { fontSize: 10, fontWeight: '900', color: '#047857', letterSpacing: 0.5 },
  tokenBadge: {
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 7,
  },
  tokenBadgeTxt: { fontSize: 10.5, fontWeight: '900', color: '#9A3412' },
  orderNum: { fontSize: 17, fontWeight: '900', color: COLORS.graphite },
  gpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  gpsChipTxt: { fontSize: 10, fontWeight: '800', color: '#1D4ED8' },
  feeKicker: { fontSize: 10, fontWeight: '700', color: COLORS.slate },
  feeVal: { fontSize: 20, fontWeight: '900', color: COLORS.quickGreen },
  cancelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  cancelChipTxt: { fontSize: 10.5, fontWeight: '800', color: '#BE123C' },
  stepperWrap: { borderTopWidth: 1, borderTopColor: '#F1F5F9', paddingTop: 10 },
  stepperRow: { flexDirection: 'row', gap: 5 },
  stepCell: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  stepCellOrange: { backgroundColor: '#FFF7ED', borderColor: '#FDBA74' },
  stepCellTeal: { backgroundColor: '#F0FDFA', borderColor: '#5EEAD4' },
  stepCellEmerald: { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' },
  stepTxt: { fontSize: 9.5, fontWeight: '800', color: '#94A3B8', textAlign: 'center' },
  stepTxtOrange: { color: '#C2410C' },
  stepTxtTeal: { color: '#0F766E' },
  stepTxtEmerald: { color: '#047857' },
  partyRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  partyBadge: { padding: 10, borderRadius: 14, borderWidth: 1 },
  partyLbl: { fontSize: 10, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.4 },
  partyName: { fontSize: 15, fontWeight: '900', color: COLORS.graphite, marginTop: 1 },
  partyAddr: { fontSize: 12, color: COLORS.slate, marginTop: 2 },
  slotNote: { fontSize: 11.5, fontWeight: '800', color: '#0F766E', marginTop: 4 },
  quickActionRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  callBtnTxt: { fontSize: 12, fontWeight: '800', color: '#1D4ED8' },
  waBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  waBtnTxt: { fontSize: 12, fontWeight: '800', color: '#047857' },
  navSmallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  navSmallTxt: { fontSize: 12, fontWeight: '900', color: COLORS.white },
  vendorOrderBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 11,
    padding: 10,
  },
  vendorOrderTxt: { fontSize: 12, color: '#78350F', lineHeight: 17 },
  handoverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  handoverKicker: { fontSize: 9.5, fontWeight: '900', color: '#065F46' },
  handoverCode: { fontSize: 20, fontWeight: '900', color: '#022C22', letterSpacing: 0.6 },
  handoverSub: { fontSize: 10.5, fontWeight: '800', color: '#047857', marginTop: 2 },
  handoverStatusPill: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  handoverStatusOk: { backgroundColor: '#059669', borderColor: '#059669' },
  handoverStatusTxtWait: { fontSize: 11, fontWeight: '900', color: '#92400E' },
  handoverStatusTxtOk: { fontSize: 11, fontWeight: '900', color: COLORS.white },
  itemsChecklistBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 10,
    gap: 6,
  },
  checkItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  itemLine: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, flex: 1 },
  qtyPill: { backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
  qtyTxt: { fontSize: 11.5, fontWeight: '900', color: COLORS.graphite },
  waitBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
  },
  waitText: { color: '#78350F', fontSize: 12, fontWeight: '700', flex: 1, lineHeight: 17 },
  infoBoxTeal: { backgroundColor: '#F0FDFA', borderWidth: 1, borderColor: '#99F6E4', borderRadius: 12, padding: 10 },
  infoBoxTealTxt: { fontSize: 11.5, color: '#115E59', fontWeight: '700', lineHeight: 17 },
  otpIconTeal: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpIconEmerald: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrivalBadge: { backgroundColor: '#CCFBF1', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99 },
  arrivalBadgeTxt: { fontSize: 10, fontWeight: '900', color: '#115E59' },
  otpHeading: { fontSize: 17, fontWeight: '900', color: COLORS.graphite, textAlign: 'center' },
  otpSub: { fontSize: 12, color: COLORS.slate, textAlign: 'center' },
  bigOtpInput: {
    alignSelf: 'center',
    width: 190,
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 8,
    borderWidth: 2,
    borderColor: '#10B981',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    paddingVertical: 11,
    color: '#065F46',
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
  },
  errBoxTxt: { flex: 1, fontSize: 12, fontWeight: '700', color: '#B91C1C' },
  svcActiveBanner: {
    backgroundColor: '#042F2E',
    borderRadius: 16,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  svcPulseIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  svcActiveKicker: { fontSize: 9.5, fontWeight: '900', color: '#5EEAD4' },
  svcActiveTitle: { fontSize: 13.5, fontWeight: '900', color: COLORS.white, marginTop: 1 },
  elapsedLbl: { fontSize: 9.5, fontWeight: '800', color: '#CBD5E1' },
  elapsedClock: { fontSize: 18, fontWeight: '900', color: '#34D399' },
  paidBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    borderRadius: 12,
    padding: 11,
  },
  paidTxt: { fontSize: 13, fontWeight: '900', color: '#065F46' },
  paidSub: { fontSize: 11, color: '#047857', marginTop: 1 },
  changeLink: { fontSize: 11.5, fontWeight: '800', color: COLORS.slate, textDecorationLine: 'underline' },
  collectWrap: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1.5,
    borderColor: '#FED7AA',
    borderRadius: 14,
    padding: 12,
    gap: 9,
  },
  collectWarn: { fontSize: 12.5, fontWeight: '800', color: '#9A3412' },
  collectGrid: { flexDirection: 'row', gap: 8 },
  cashBoxBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingVertical: 11,
  },
  qrBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 10,
    paddingVertical: 11,
  },
  collectBtnTxt: { color: COLORS.white, fontSize: 12, fontWeight: '900' },
  rzpWideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 10,
  },
  rzpWideTxt: { color: COLORS.shopBlue, fontSize: 12, fontWeight: '800' },
  lockPayWarn: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    padding: 10,
  },
  lockPayWarnTxt: { fontSize: 11.5, fontWeight: '800', color: '#92400E', textAlign: 'center' },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 13,
    paddingVertical: 14,
  },
  actionText: { color: COLORS.white, fontSize: 13, fontWeight: '900' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    padding: 18,
    alignItems: 'center',
    gap: 10,
  },
  cashModalIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#FFEDD5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrAmt: { fontSize: 26, fontWeight: '900', color: COLORS.navy },
  qrImg: { width: 200, height: 200, borderRadius: 12, backgroundColor: '#F8FAFC' },
  upiAppsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  upiAppPill: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  upiAppTxt: { fontSize: 10, fontWeight: '800', color: COLORS.slate },
  qrVpa: { fontSize: 12, color: COLORS.slate, textAlign: 'center', fontWeight: '700' },
  reasonChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reasonChip: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  reasonChipActive: { backgroundColor: '#FFF1F2', borderColor: '#FB7185' },
  reasonChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.graphite },
  otpInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: COLORS.graphite,
  },
  inlineRow: { flexDirection: 'row', gap: 8, marginTop: 4, width: '100%' },
  modalSecondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 11,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalSecondaryTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  modalDangerBtn: {
    flex: 1,
    backgroundColor: COLORS.danger,
    borderRadius: 11,
    paddingVertical: 12,
    alignItems: 'center',
  },
});
