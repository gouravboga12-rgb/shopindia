import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Power,
  Radar,
  RefreshCw,
  Sparkles,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { ActiveDeliveryView } from './ActiveDeliveryView';
import { COLORS } from '../../constants/theme';

function formatCleanSlot(raw?: string | null): string {
  if (!raw) return 'Scheduled Today';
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
  return parts.length > 0 ? parts.join(' • ') : 'Scheduled Today';
}

function formatCleanAddr(raw?: string | null): string {
  if (!raw) return 'Customer Doorstep';
  return String(raw)
    .replace(/(-\s*\d{6})\s*,\s*\d{6}\b/g, '$1')
    .replace(/\b(\d{6})\s*,\s*\1\b/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const RiderRadarScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, logout } = useAuth();
  const {
    profile,
    isOnline,
    locationGranted,
    activeDelivery,
    scheduledDelivery,
    totalScheduledCount,
    broadcasts,
    requestLocationPrompt,
    toggleOnline,
    syncGpsLocation,
    refreshData,
    acceptOrder,
    declineOrder,
    startServiceJob,
  } = useRider();
  const { serverNotifications, unreadCount, pushStatus, refreshNotifications } = useNotifications();

  const [refreshing, setRefreshing] = useState(false);
  const [syncingGps, setSyncingGps] = useState(false);
  const [locFeedback, setLocFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [mapTouching, setMapTouching] = useState(false);
  const [startingSvc, setStartingSvc] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [snoozedCardId, setSnoozedCardId] = useState<string | null>(null);
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);

  const handleAcceptCard = async (deliveryId: string) => {
    if (acceptingId) return;
    setAcceptingId(deliveryId);
    try {
      const res = await acceptOrder(deliveryId);
      if (!res.success && !res.isClaimedByOther) {
        Alert.alert('Unable to Accept Job', res.error || 'Please try again.');
      } else if (res.success && res.isScheduled) {
        Alert.alert('Appointment Reserved', 'Added to your Scheduled Services roster.');
      }
    } finally {
      setAcceptingId(null);
    }
  };
  const [completedReceipt, setCompletedReceipt] = useState<{
    feeEarned: number;
    orderNumber: string;
    isService: boolean;
  } | null>(null);

  useEffect(() => {
    refreshNotifications();
  }, [refreshNotifications]);

  // Animated Radar Sweep + Pulse (matching website RiderDashboard.tsx)
  const spinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!isOnline || broadcasts.length > 0 || activeDelivery) {
      spinAnim.setValue(0);
      pulseAnim.setValue(0);
      return;
    }
    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    spinLoop.start();
    pulseLoop.start();
    return () => {
      spinLoop.stop();
      pulseLoop.stop();
    };
  }, [isOnline, broadcasts.length, activeDelivery, spinAnim, pulseAnim]);

  const spinDeg = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  const outerScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.9, 1.38],
  });
  const outerOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.4, 1],
    outputRange: [0.75, 0.35, 0],
  });

  const handleSyncGps = async () => {
    setSyncingGps(true);
    setLocFeedback(null);
    const res = await syncGpsLocation();
    setSyncingGps(false);
    if (res.success) {
      setLocFeedback({
        ok: true,
        text: res.address ? `GPS updated: ${res.address}` : 'GPS & base station synchronized.',
      });
      setTimeout(() => setLocFeedback(null), 4000);
    } else {
      setLocFeedback({ ok: false, text: res.error || 'Enable location services on your phone.' });
    }
  };

  const handleDismissAlert = async (alertId: string) => {
    setDismissedAlerts((prev) => [...prev, alertId]);
    await api.put(`/api/rider/notifications/${alertId}/read`, {}).catch(() => {});
    refreshNotifications();
  };

  const handleStartScheduled = async (deliveryId: string) => {
    setStartingSvc(true);
    const res = await startServiceJob(deliveryId);
    setStartingSvc(false);
    if (!res.success && res.error) {
      Alert.alert('Notice', res.error);
    }
  };

  const unreadBanners = serverNotifications
    .filter((n: any) => !n.isRead && !dismissedAlerts.includes(n.id))
    .slice(0, 2);

  const walletBal = Number(profile?.walletBalance || 0);
  const codFloat = Number(profile?.codCashFloat || 0);
  const isNegative = walletBal < 0;
  const avatarUri = profile?.photoUrl || user?.photoUrl || user?.avatar;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Sticky RiderHeader Clone Matching Website RiderHeader.tsx */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.avatarWrap}>
            {avatarUri ? (
              <Image source={{ uri: resolveImageUrl(avatarUri) }} style={styles.avatarImg} />
            ) : (
              <Text style={styles.avatarTxt}>
                {(user?.name || 'R').charAt(0).toUpperCase()}
              </Text>
            )}
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isOnline ? '#10B981' : '#94A3B8' },
              ]}
            />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={styles.riderName} numberOfLines={1}>
                {user?.name || 'Delivery Partner'}
              </Text>
              {profile?.isApproved !== false ? (
                <CheckCircle2 size={14} color="#059669" />
              ) : (
                <AlertCircle size={14} color="#D97706" />
              )}
            </View>
            <Text style={styles.riderSub} numberOfLines={1}>
              {profile?.vehicleType ? `${String(profile.vehicleType).toUpperCase()} • ` : ''}
              Radius: {profile?.serviceRadiusKm || 25} km
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          {/* Wallet Balance Pill */}
          <TouchableOpacity
            onPress={() => navigation.navigate('Wallet')}
            style={[styles.walletPill, isNegative && styles.walletPillNeg]}
          >
            <Wallet size={13} color={isNegative ? '#92400E' : '#047857'} />
            <Text style={[styles.walletPillTxt, isNegative && { color: '#92400E' }]}>
              {isNegative
                ? `-₹${Math.abs(Math.round(walletBal))}`
                : `₹${Math.round(walletBal)}`}
            </Text>
          </TouchableOpacity>

          {/* Header Bell Shortcut */}
          <TouchableOpacity
            onPress={() => navigation.navigate('Profile', { initialTab: 'alerts' })}
            style={styles.bellBtn}
          >
            <Bell size={16} color={COLORS.graphite} />
            {unreadCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeTxt}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
            <LogOut size={15} color={COLORS.danger} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        scrollEnabled={!mapTouching || !activeDelivery}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([refreshData(), refreshNotifications()]);
              setRefreshing(false);
            }}
          />
        }
      >
        {/* Mandatory Location Prompt Banner if Denied */}
        {!locationGranted && (
          <TouchableOpacity onPress={() => requestLocationPrompt(false)} style={styles.locAlertBanner}>
            <AlertTriangle size={18} color="#B45309" />
            <View style={{ flex: 1 }}>
              <Text style={styles.locAlertTitle}>Turn On Location Required</Text>
              <Text style={styles.locAlertSub}>
                Tap here to enable GPS so stores & customers receive live tracking.
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {pushStatus === 'denied' && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => Linking.openSettings().catch(() => {})}
            style={styles.locAlertBanner}
          >
            <Bell size={18} color="#B45309" />
            <View style={{ flex: 1 }}>
              <Text style={styles.locAlertTitle}>Notification Permission Disabled</Text>
              <Text style={styles.locAlertSub}>
                Tap here to enable notifications in Phone Settings so incoming ride calls ring when outside the app.
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Active Turn-by-Turn Delivery View OR Dashboard */}
        {activeDelivery ? (
          <ActiveDeliveryView
            onMapInteractionChange={setMapTouching}
            onDeliveryCompleted={(receipt) => setCompletedReceipt(receipt)}
          />
        ) : (
          <>
            {/* 1. Imminent Scheduled Service Reminder Card */}
            {scheduledDelivery && (
              <View style={styles.imminentCard}>
                <View style={styles.imminentTop}>
                  <View style={styles.liveDotTeal} />
                  <Text style={styles.imminentKicker}>DOORSTEP SERVICE REMINDER</Text>
                </View>
                <Text style={styles.imminentTitle}>{scheduledDelivery.pickupName || 'Service Booking'}</Text>
                <Text style={styles.imminentSub}>
                  🗓️ {formatCleanSlot(scheduledDelivery.order?.notes)} • +₹{scheduledDelivery.deliveryFee} Payout
                </Text>
                <Text style={styles.imminentAddr} numberOfLines={2}>
                  {formatCleanAddr(scheduledDelivery.dropoffAddress || scheduledDelivery.order?.deliveryLine1)}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <TouchableOpacity
                    disabled={startingSvc}
                    onPress={() => handleStartScheduled(scheduledDelivery.id)}
                    style={styles.startSvcBtn}
                  >
                    <Navigation size={14} color={COLORS.white} />
                    <Text style={styles.startSvcText}>
                      {startingSvc ? 'Starting...' : '🚀 Start Navigation & Head to Site'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => navigation.navigate('Deliveries', { initialSubTab: 'scheduled_services' })}
                    style={styles.rosterArrowBtn}
                  >
                    <ArrowRight size={16} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* 2. Advance Scheduled Services Summary Pill */}
            {!scheduledDelivery && totalScheduledCount > 0 && (
              <View style={styles.schedSummaryPill}>
                <View style={styles.schedCalIcon}>
                  <Calendar size={16} color={COLORS.white} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.schedSumTitle}>
                    {totalScheduledCount} Advance Service{totalScheduledCount > 1 ? 's' : ''} Reserved
                  </Text>
                  <Text style={styles.schedSumSub}>
                    Alert appears here before departure time.
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Deliveries', { initialSubTab: 'scheduled_services' })}
                  style={styles.viewRosterBtn}
                >
                  <Text style={styles.viewRosterTxt}>View Roster</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 3. Shift Overview Banner (Matches Website RiderDashboard.tsx) */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <View
                  style={[
                    styles.shiftDot,
                    { backgroundColor: isOnline ? '#10B981' : '#94A3B8' },
                  ]}
                />
                <Text style={styles.shiftKicker}>
                  {isOnline ? 'ACTIVE ON DISPATCH RADAR' : 'STANDBY / OFFLINE'}
                </Text>
              </View>
              <Text style={styles.shiftHeadline}>
                {isOnline ? 'Scanning Nearby Quick Orders 🛵' : 'Ready to Start Delivering?'}
              </Text>
              <Text style={styles.shiftSub}>
                Operating within{' '}
                <Text style={{ color: COLORS.quickOrange, fontWeight: '900' }}>
                  {profile?.serviceRadiusKm || 25} km
                </Text>{' '}
                radius of your base station
              </Text>
              <TouchableOpacity
                onPress={toggleOnline}
                style={[styles.shiftBtn, isOnline ? styles.shiftBtnOffline : styles.shiftBtnOnline]}
              >
                <Power size={16} color={isOnline ? '#DC2626' : COLORS.white} />
                <Text style={[styles.shiftBtnTxt, isOnline && { color: '#DC2626' }]}>
                  {isOnline ? 'GO OFFLINE' : 'GO ONLINE & RECEIVE ORDERS'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* 4. Fleet Broadcast Alert Banners */}
            {unreadBanners.map((al: any) => (
              <View key={al.id} style={styles.fleetAlertCard}>
                <View style={styles.fleetAlertIcon}>
                  <Bell size={15} color={COLORS.white} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fleetAlertTitle}>{al.title}</Text>
                  <Text style={styles.fleetAlertMsg}>{al.message}</Text>
                </View>
                <TouchableOpacity onPress={() => handleDismissAlert(al.id)} style={styles.dismissBtn}>
                  <Text style={styles.dismissTxt}>Dismiss</Text>
                </TouchableOpacity>
              </View>
            ))}

            {/* 5. Offline Cash Kept in Pocket Statement Card */}
            {(codFloat > 0 || isNegative) && (
              <View style={styles.cashCard}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={styles.cashIconBox}>
                    <Banknote size={18} color={COLORS.white} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cashTitle}>
                      Offline Cash Kept: ₹{codFloat.toLocaleString('en-IN')}
                    </Text>
                    <Text style={styles.cashSub}>
                      Cash collected on COD stays with you. Future trip fees automatically pay down negative balance.
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Deliveries', { initialSubTab: 'trips' })}
                  style={styles.stmtBtn}
                >
                  <Clock size={13} color={COLORS.quickOrange} />
                  <Text style={styles.stmtBtnTxt}>View Statement</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 6. Manual GPS Base Station Bar */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={styles.gpsStationIcon}>
                  <MapPin size={18} color={COLORS.quickOrange} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gpsTitle}>Rider Base Station GPS</Text>
                  <Text style={styles.gpsAddr} numberOfLines={2}>
                    {profile?.address || 'Tap Update GPS below to record base coordinates'}
                  </Text>
                  {profile?.currentLat && profile?.currentLng ? (
                    <Text style={styles.gpsCoords}>
                      Coords: {Number(profile.currentLat).toFixed(4)}°N, {Number(profile.currentLng).toFixed(4)}°E
                    </Text>
                  ) : null}
                  {locFeedback ? (
                    <Text style={[styles.locFeedbackTxt, !locFeedback.ok && { color: COLORS.danger }]}>
                      {locFeedback.text}
                    </Text>
                  ) : null}
                </View>
              </View>
              <TouchableOpacity
                disabled={syncingGps}
                onPress={handleSyncGps}
                style={styles.updateGpsBtn}
              >
                <RefreshCw size={14} color={COLORS.white} />
                <Text style={styles.updateGpsTxt}>
                  {syncingGps ? 'Detecting GPS...' : 'Update GPS Location'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* 7. Live Partner KPI Cards */}
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { width: '100%' }]}>
                <View style={styles.kpiHead}>
                  <Text style={styles.kpiLabel}>Wallet Balance</Text>
                  <TrendingUp size={14} color={isNegative ? '#D97706' : '#059669'} />
                </View>
                <Text style={[styles.kpiVal, { color: isNegative ? '#D97706' : '#059669' }]}>
                  {isNegative ? `-₹${Math.abs(Math.round(walletBal))}` : `₹${Math.round(walletBal)}`}
                </Text>
                <Text style={styles.kpiSub}>
                  {isNegative ? `Holds ₹${Math.round(codFloat)} cash` : 'Instant withdrawable'}
                </Text>
              </View>

              <View style={styles.kpiCard}>
                <View style={styles.kpiHead}>
                  <Text style={styles.kpiLabel}>Completed Trips</Text>
                  <Package size={14} color={COLORS.quickOrange} />
                </View>
                <Text style={styles.kpiVal}>{profile?.totalDeliveries || 0}</Text>
                <Text style={styles.kpiSub}>Lifetime deliveries</Text>
              </View>

              <View style={styles.kpiCard}>
                <View style={styles.kpiHead}>
                  <Text style={styles.kpiLabel}>Service Radius</Text>
                  <Navigation size={14} color="#2563EB" />
                </View>
                <Text style={styles.kpiVal}>{profile?.serviceRadiusKm || 25} km</Text>
                <Text style={styles.kpiSub}>Coverage distance</Text>
              </View>
            </View>

            {/* 8. Radar Standby Screen OR Available Broadcasts */}
            {!isOnline ? (
              <View style={styles.standbyCard}>
                <View style={styles.standbyIconOffline}>
                  <Power size={26} color={COLORS.slate} />
                </View>
                <Text style={styles.standbyTitle}>You are Currently Offline</Text>
                <Text style={styles.standbySub}>
                  Switch Online above to start receiving delivery broadcast alerts and earn instantly.
                </Text>
                <TouchableOpacity onPress={toggleOnline} style={styles.goOnlineSmallBtn}>
                  <Text style={styles.goOnlineSmallTxt}>GO ONLINE NOW</Text>
                </TouchableOpacity>
              </View>
            ) : broadcasts.length === 0 ? (
              <View style={styles.standbyCard}>
                <View style={styles.radarRingWrap}>
                  <Animated.View
                    style={[
                      styles.radarPingRing,
                      {
                        opacity: outerOpacity,
                        transform: [{ scale: outerScale }],
                      },
                    ]}
                  />
                  <View style={styles.radarRingOuter}>
                    <View style={styles.radarRingInner}>
                      <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
                        <Radar size={28} color={COLORS.quickOrange} />
                      </Animated.View>
                    </View>
                  </View>
                </View>
                <Text style={styles.standbyTitle}>Radar Active — Listening for Dispatches</Text>
                <Text style={styles.standbySub}>
                  Incoming orders within {profile?.serviceRadiusKm || 25} km will pop up immediately with sound & 66s timer.
                </Text>
              </View>
            ) : (
              broadcasts.map((d) => {
                const ord = d.order || {};
                const vendor = ord.vendor || {};
                return (
                  <View key={d.id} style={styles.jobCard}>
                    <View style={styles.jobTop}>
                      <Text style={styles.orderNum}>Order #{ord.orderNumber || d.id.slice(-6)}</Text>
                      <Text style={styles.feeText}>Payout ₹{Number(d.deliveryFee || 50)}</Text>
                    </View>
                    <View style={styles.rowGap}>
                      <Store size={14} color={COLORS.quickOrange} />
                      <Text style={styles.locLine} numberOfLines={2}>
                        {vendor.businessName || d.pickupName || 'Store'} ({vendor.city || ''})
                      </Text>
                    </View>
                    <View style={styles.rowGap}>
                      <MapPin size={14} color={COLORS.shopBlue} />
                      <Text style={styles.locLine} numberOfLines={2}>
                        {formatCleanAddr(d.dropoffAddress || ord.deliveryLine1)}
                      </Text>
                    </View>
                    <View style={styles.btnRow}>
                      <TouchableOpacity
                        disabled={acceptingId === d.id}
                        onPress={() => {
                          declineOrder(d.id);
                          setSnoozedCardId(d.id);
                          setTimeout(() => {
                            setSnoozedCardId((cur) => (cur === d.id ? null : cur));
                          }, 3000);
                        }}
                        style={styles.declineBtn}
                      >
                        <Text style={styles.declineText}>
                          {snoozedCardId === d.id ? 'Muted 25s' : 'Snooze 25s'}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={Boolean(acceptingId)}
                        onPress={() => handleAcceptCard(d.id)}
                        style={[styles.acceptBtn, acceptingId === d.id && { opacity: 0.7 }]}
                      >
                        <Text style={styles.acceptText}>
                          {acceptingId === d.id ? 'Accepting...' : 'Accept Job'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      {/* Delivery Completed Celebration Modal (Matches Website) */}
      <Modal
        visible={Boolean(completedReceipt)}
        transparent
        animationType="fade"
        onRequestClose={() => setCompletedReceipt(null)}
      >
        <View style={styles.celebBackdrop}>
          <View style={styles.celebCard}>
            <View style={styles.celebIcon}>
              <Sparkles size={32} color={COLORS.quickGreen} />
            </View>
            <Text style={styles.celebTitle}>
              {completedReceipt?.isService ? 'Service Completed!' : 'Delivery Completed!'}
            </Text>
            <Text style={styles.celebEarn}>
              +₹{completedReceipt?.feeEarned || 50} Credited to Wallet
            </Text>
            <Text style={styles.celebSub}>
              Order #{completedReceipt?.orderNumber} finished cleanly. You are ready for your next dispatch!
            </Text>
            <TouchableOpacity onPress={() => setCompletedReceipt(null)} style={styles.celebBtn}>
              <Text style={styles.celebBtnTxt}>Return to Radar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  avatarWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.quickOrange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: 38, height: 38, borderRadius: 19 },
  avatarTxt: { color: COLORS.white, fontSize: 16, fontWeight: '900' },
  statusDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  riderName: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  riderSub: { fontSize: 11, color: COLORS.slate, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 99,
  },
  walletPillNeg: { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' },
  walletPillTxt: { fontSize: 11.5, fontWeight: '900', color: '#047857' },
  bellBtn: { padding: 7, borderRadius: 10, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0' },
  bellBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.quickOrange,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeTxt: { color: COLORS.white, fontSize: 9, fontWeight: '900' },
  logoutBtn: { padding: 7, borderRadius: 10, backgroundColor: '#FEF2F2' },
  body: { padding: 14, gap: 11, paddingBottom: 30 },
  locAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 14,
    padding: 12,
  },
  locAlertTitle: { fontSize: 13, fontWeight: '900', color: '#92400E' },
  locAlertSub: { fontSize: 11.5, color: '#92400E', marginTop: 1 },
  imminentCard: {
    backgroundColor: '#042F2E',
    borderWidth: 2,
    borderColor: '#14B8A6',
    borderRadius: 20,
    padding: 15,
    gap: 5,
  },
  imminentTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDotTeal: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#34D399' },
  imminentKicker: { fontSize: 10.5, fontWeight: '900', color: '#34D399' },
  imminentTitle: { fontSize: 16, fontWeight: '900', color: COLORS.white },
  imminentSub: { fontSize: 12, fontWeight: '800', color: '#5EEAD4' },
  imminentAddr: { fontSize: 11.5, color: '#CBD5E1' },
  startSvcBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#10B981',
    borderRadius: 12,
    paddingVertical: 11,
  },
  startSvcText: { color: COLORS.white, fontWeight: '900', fontSize: 12 },
  rosterArrowBtn: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    paddingHorizontal: 13,
    justifyContent: 'center',
  },
  schedSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 16,
    padding: 12,
  },
  schedCalIcon: { padding: 8, backgroundColor: '#0D9488', borderRadius: 11 },
  schedSumTitle: { fontSize: 13, fontWeight: '900', color: '#134E4A' },
  schedSumSub: { fontSize: 11, color: '#115E59' },
  viewRosterBtn: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#5EEAD4',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  viewRosterTxt: { fontSize: 11.5, fontWeight: '800', color: '#134E4A' },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  shiftDot: { width: 10, height: 10, borderRadius: 5 },
  shiftKicker: { fontSize: 10.5, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.4 },
  shiftHeadline: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  shiftSub: { fontSize: 12, color: COLORS.slate },
  shiftBtn: {
    marginTop: 4,
    borderRadius: 13,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  shiftBtnOnline: { backgroundColor: '#059669' },
  shiftBtnOffline: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' },
  shiftBtnTxt: { color: COLORS.white, fontSize: 12.5, fontWeight: '900' },
  fleetAlertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDBA74',
    borderRadius: 16,
    padding: 12,
  },
  fleetAlertIcon: { padding: 8, borderRadius: 10, backgroundColor: COLORS.quickOrange },
  fleetAlertTitle: { fontSize: 12, fontWeight: '900', color: '#7C2D12' },
  fleetAlertMsg: { fontSize: 11.5, color: COLORS.graphite, marginTop: 2 },
  dismissBtn: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#FDBA74',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  dismissTxt: { fontSize: 10.5, fontWeight: '800', color: '#9A3412' },
  cashCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#FDBA74',
    borderRadius: 18,
    padding: 13,
    gap: 8,
  },
  cashIconBox: { padding: 10, backgroundColor: COLORS.quickOrange, borderRadius: 13 },
  cashTitle: { fontSize: 14, fontWeight: '900', color: '#7C2D12' },
  cashSub: { fontSize: 11.5, color: '#78350F', marginTop: 2 },
  stmtBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  stmtBtnTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  gpsStationIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gpsTitle: { fontSize: 12, fontWeight: '800', color: COLORS.graphite },
  gpsAddr: { fontSize: 12.5, fontWeight: '700', color: COLORS.navy, marginTop: 2 },
  gpsCoords: { fontSize: 10.5, color: COLORS.slate, marginTop: 2 },
  locFeedbackTxt: { fontSize: 11, fontWeight: '800', color: '#047857', marginTop: 3 },
  updateGpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 11,
    paddingVertical: 10,
  },
  updateGpsTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  kpiCard: {
    width: '48.5%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 3,
  },
  kpiHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kpiLabel: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
  kpiVal: { fontSize: 20, fontWeight: '900', color: COLORS.graphite, marginTop: 2 },
  kpiSub: { fontSize: 10, color: COLORS.slate },
  standbyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  standbyIconOffline: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarRingWrap: {
    width: 108,
    height: 108,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  radarPingRing: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2,
    borderColor: COLORS.quickOrange,
  },
  radarRingOuter: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarRingInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    alignItems: 'center',
    justifyContent: 'center',
  },
  standbyTitle: { fontSize: 15.5, fontWeight: '900', color: COLORS.graphite, textAlign: 'center' },
  standbySub: { fontSize: 12, color: COLORS.slate, textAlign: 'center', lineHeight: 17 },
  goOnlineSmallBtn: {
    marginTop: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 11,
  },
  goOnlineSmallTxt: { color: COLORS.white, fontSize: 12, fontWeight: '900' },
  jobCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  jobTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  feeText: { fontSize: 12.5, fontWeight: '900', color: COLORS.quickGreen },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  locLine: { fontSize: 12.5, color: COLORS.slate, flex: 1 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  declineBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingVertical: 10,
    alignItems: 'center',
  },
  declineText: { fontSize: 13, fontWeight: '800', color: COLORS.slate },
  acceptBtn: {
    flex: 2,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 11,
    paddingVertical: 10,
    alignItems: 'center',
  },
  acceptText: { fontSize: 13.5, fontWeight: '900', color: COLORS.white },
  celebBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.7)',
    justifyContent: 'center',
    padding: 24,
  },
  celebCard: {
    backgroundColor: COLORS.white,
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
    gap: 8,
  },
  celebIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  celebTitle: { fontSize: 20, fontWeight: '900', color: COLORS.graphite },
  celebEarn: { fontSize: 15, fontWeight: '900', color: COLORS.quickGreen },
  celebSub: { fontSize: 12, color: COLORS.slate, textAlign: 'center', lineHeight: 17 },
  celebBtn: {
    marginTop: 10,
    width: '100%',
    backgroundColor: COLORS.quickGreen,
    paddingVertical: 13,
    borderRadius: 13,
    alignItems: 'center',
  },
  celebBtnTxt: { color: COLORS.white, fontSize: 13.5, fontWeight: '900' },
});
