import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { io } from 'socket.io-client';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  MessageSquare,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Store,
  Wrench,
  X,
} from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { callPhoneNumber } from '../../utils/phone';
import { COLORS } from '../../constants/theme';

function formatCleanSlot(raw?: string | null): string {
  if (!raw) return 'Scheduled Slot';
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
  return parts.length > 0 ? parts.join(' • ') : 'Scheduled Slot';
}

function formatCleanAddr(raw?: string | null): string {
  if (!raw) return 'Customer Doorstep';
  return String(raw)
    .replace(/(-\s*\d{6})\s*,\s*\d{6}\b/g, '$1')
    .replace(/\b(\d{6})\s*,\s*\1\b/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

type OrdersSubTab = 'trips' | 'cod_history' | 'scheduled_services';

function getTradeBadge(pickupName: string, items?: Array<{ name: string }>) {
  const text = `${pickupName || ''} ${(items || []).map((i) => i.name).join(' ')}`.toLowerCase();
  if (text.includes('plumb')) return { label: '🔧 Plumbing & Sanitary', bg: '#DBEAFE', text: '#1E3A8A' };
  if (text.includes('electr') || text.includes('wiring') || text.includes('switch'))
    return { label: '⚡ Electrician & Wiring', bg: '#FEF3C7', text: '#78350F' };
  if (text.includes('ac') || text.includes('cooling') || text.includes('hvac'))
    return { label: '❄️ AC Repair & Service', bg: '#CCFBF1', text: '#134E4A' };
  if (text.includes('clean') || text.includes('pest'))
    return { label: '✨ Deep Cleaning & Pest', bg: '#D1FAE5', text: '#065F46' };
  if (text.includes('appliance') || text.includes('machine') || text.includes('refrigerator'))
    return { label: '🧺 Appliance Care', bg: '#E0E7FF', text: '#312E81' };
  return { label: '🛠️ Doorstep Service', bg: '#F1F5F9', text: '#1E293B' };
}

export const RiderOrdersScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user } = useAuth();
  const { activeDelivery, startServiceJob, dismissBroadcastLocally } = useRider();
  const { showInAppBanner } = useNotifications();

  const [subTab, setSubTab] = useState<OrdersSubTab>(
    route.params?.initialSubTab || 'trips'
  );
  const [trips, setTrips] = useState<any[]>([]);
  const [codHistory, setCodHistory] = useState<any[]>([]);
  const [scheduledServices, setScheduledServices] = useState<any[]>([]);
  const [availableServices, setAvailableServices] = useState<any[]>([]);
  const [groupedServices, setGroupedServices] = useState<{
    today: any[];
    tomorrow: any[];
    upcoming: any[];
  }>({ today: [], tomorrow: [], upcoming: [] });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  // Mandatory Cancel Reason + Expired Checkbox Modal State
  const [serviceToCancel, setServiceToCancel] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isSlotExpired, setIsSlotExpired] = useState(false);
  const [submittingCancel, setSubmittingCancel] = useState(false);

  useEffect(() => {
    if (route.params?.initialSubTab) {
      setSubTab(route.params.initialSubTab);
    }
  }, [route.params?.initialSubTab]);

  const loadAll = useCallback(async () => {
    try {
      const [hRes, codRes, schRes] = await Promise.all([
        api.get<any>('/api/rider/orders/history').catch(() => ({ history: [] })),
        api.get<any>('/api/rider/cod/history').catch(() => ({ history: [] })),
        api.get<any>('/api/rider/orders/scheduled-services').catch(() => ({ services: [] })),
      ]);

      setTrips(
        hRes?.history || hRes?.deliveries || hRes?.orders || (Array.isArray(hRes) ? hRes : [])
      );
      setCodHistory(codRes?.history || codRes?.remittances || []);
      setScheduledServices(schRes?.services || []);
      setAvailableServices(schRes?.available || []);
      if (schRes?.grouped) {
        setGroupedServices({
          today: schRes.grouped.today || [],
          tomorrow: schRes.grouped.tomorrow || [],
          upcoming: schRes.grouped.upcoming || [],
        });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  // Live socket refresh for incoming/claimed service dispatches
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    let socket: any = null;
    (async () => {
      const token = await getStoredToken();
      if (cancelled) return;
      socket = io(API_BASE, {
        transports: ['websocket'],
        auth: token ? { token } : undefined,
      });
      socket.on('connect', () => {
        socket.emit('join_panel', {
          role: 'rider',
          userId: user.id,
          riderProfileId: user.riderProfileId,
          token,
        });
      });
      socket.on('radar:new_dispatch', () => loadAll());
      socket.on('order:updated', () => loadAll());
    })();
    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, [user?.id, user?.riderProfileId, loadAll]);

  const handleClaimService = async (serviceId: string) => {
    setClaimingId(serviceId);
    try {
      const res = await api.post<any>(`/api/rider/orders/${serviceId}/accept`, {});
      if (res?.success) {
        showInAppBanner({
          title: 'Appointment Accepted!',
          body: 'Added to your Scheduled Services roster.',
        });
        loadAll();
      } else {
        Alert.alert('Notice', res?.message || res?.error || 'Failed to accept appointment.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Unable to accept appointment.');
    } finally {
      setClaimingId(null);
    }
  };

  const handleStartService = async (serviceId: string) => {
    setStartingId(serviceId);
    const res = await startServiceJob(serviceId);
    setStartingId(null);
    if (res.success) {
      navigation.navigate('Radar');
    } else if (res.error) {
      Alert.alert('Notice', res.error);
    }
  };

  const handleConfirmCancelService = async () => {
    if (!serviceToCancel) return;
    if (cancelReason.trim().length < 5) {
      Alert.alert('Reason Required', 'Please enter at least 5 characters explaining cancellation.');
      return;
    }
    setSubmittingCancel(true);
    const cancelledSvcId = serviceToCancel.id;
    try {
      const res = await api.post<any>(`/api/rider/orders/${cancelledSvcId}/cancel-service`, {
        reason: cancelReason.trim(),
        isExpired: isSlotExpired,
      });
      setServiceToCancel(null);
      setCancelReason('');
      setIsSlotExpired(false);
      await dismissBroadcastLocally(cancelledSvcId, false);
      showInAppBanner({
        title: 'Appointment Cancelled',
        body: res?.message || 'Re-broadcasted for replacement technician.',
      });
      loadAll();
    } catch (err: any) {
      Alert.alert('Cancel Failed', err?.message || 'Unable to cancel scheduled appointment.');
    } finally {
      setSubmittingCancel(false);
    }
  };

  const openWhatsApp = (phone: string, name: string, serviceName: string) => {
    const clean = phone.replace(/\D/g, '').slice(-10);
    if (!clean) return;
    const text = `Hi ${name || 'Customer'}, I am your ShopIndia technician for ${serviceName || 'your service booking'}.`;
    Linking.openURL(`https://wa.me/91${clean}?text=${encodeURIComponent(text)}`).catch(() => {});
  };

  const openMaps = (srv: any) => {
    const lat = Number(srv.dropoffLat);
    const lng = Number(srv.dropoffLng);
    const validCoords =
      srv.dropoffLat != null &&
      srv.dropoffLng != null &&
      !isNaN(lat) &&
      !isNaN(lng) &&
      Math.abs(lat) > 0.1 &&
      Math.abs(lng) > 0.1;
    const dest = validCoords
      ? `${lat},${lng}`
      : encodeURIComponent((srv.dropoffAddress && String(srv.dropoffAddress).trim()) || 'Hyderabad');
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`
    ).catch(() => {});
  };

  const activeToken =
    (activeDelivery?.order?.orderNumber || activeDelivery?.orderId || '')
      .replace(/^OD-/, '')
      .slice(-4) || '9786';

  const totalServicesCount = scheduledServices.length + availableServices.length;

  const renderScheduledGroup = (
    title: string,
    dotColor: string,
    borderColor: string,
    list: any[],
    allowStartWork: boolean
  ) => {
    if (!list || list.length === 0) return null;
    return (
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor }} />
          <Text style={styles.groupHeading}>
            {title} ({list.length})
          </Text>
        </View>
        {list.map((srv) => {
          const badge = getTradeBadge(srv.pickupName, srv.order?.items);
          const phone = srv.dropoffPhone || srv.order?.customer?.phone || '';
          return (
            <View key={srv.id} style={[styles.card, { borderColor, borderWidth: 1.5, gap: 7 }]}>
              <View style={styles.rowBetween}>
                <View style={[styles.tradeBadge, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.tradeTxt, { color: badge.text }]}>{badge.label}</Text>
                </View>
                <Text style={styles.fee}>+₹{Number(srv.deliveryFee || 0)} Payout</Text>
              </View>
              <Text style={styles.title}>{srv.pickupName}</Text>
              <Text style={styles.slotTxt}>🗓️ {formatCleanSlot(srv.order?.notes || srv.pickupAddress)}</Text>
              <Text style={styles.sub}>{formatCleanAddr(srv.dropoffAddress)}</Text>

              <View style={styles.custBox}>
                <Text style={styles.custLine}>
                  Customer: {srv.dropoffName || srv.order?.customer?.name || 'Customer'}{' '}
                  {phone ? `(${phone})` : ''}
                </Text>
                <View style={styles.miniActions}>
                  {phone ? (
                    <>
                      <TouchableOpacity
                        onPress={() => callPhoneNumber(phone, srv.dropoffName || 'Customer')}
                        style={styles.miniCallBtn}
                      >
                        <Phone size={12} color="#1D4ED8" />
                        <Text style={styles.miniCallTxt}>Call</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => openWhatsApp(phone, srv.dropoffName, srv.pickupName)}
                        style={styles.miniWaBtn}
                      >
                        <MessageSquare size={12} color="#047857" />
                        <Text style={styles.miniWaTxt}>WhatsApp</Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                  <TouchableOpacity onPress={() => openMaps(srv)} style={styles.miniMapBtn}>
                    <Navigation size={12} color={COLORS.graphite} />
                    <Text style={styles.miniMapTxt}>Maps</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                {allowStartWork && (
                  <TouchableOpacity
                    disabled={startingId === srv.id}
                    onPress={() => handleStartService(srv.id)}
                    style={[styles.startBtn, { flex: 1, marginTop: 0 }]}
                  >
                    <Text style={styles.startText}>
                      {startingId === srv.id ? 'Starting...' : '🚀 Start Work & Travel'}
                    </Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => setServiceToCancel(srv)}
                  style={[styles.cancelSvcBtn, !allowStartWork && { flex: 1, alignItems: 'center' }]}
                >
                  <Text style={styles.cancelSvcText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.headerTitle}>Your Deliveries</Text>
            <Text style={styles.headerSub}>Trips, COD passbook & service roster</Text>
          </View>
          <TouchableOpacity onPress={loadAll} style={styles.refreshIconBtn}>
            <RefreshCw size={15} color={COLORS.navy} />
          </TouchableOpacity>
        </View>
        <View style={styles.tabsRow}>
          <TouchableOpacity
            onPress={() => setSubTab('trips')}
            style={[styles.tabPill, subTab === 'trips' && styles.tabPillActive]}
          >
            <Package size={13} color={subTab === 'trips' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'trips' && { color: COLORS.white }]}>
              Trips ({trips.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('cod_history')}
            style={[styles.tabPill, subTab === 'cod_history' && styles.tabPillActive]}
          >
            <Banknote size={13} color={subTab === 'cod_history' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'cod_history' && { color: COLORS.white }]}>
              COD ({codHistory.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('scheduled_services')}
            style={[
              styles.tabPill,
              subTab === 'scheduled_services' && { backgroundColor: '#0D9488' },
            ]}
          >
            <Wrench size={13} color={subTab === 'scheduled_services' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'scheduled_services' && { color: COLORS.white }]}>
              Services ({totalServicesCount})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadAll();
            }}
          />
        }
      >
        {/* Active Delivery Highlight Banner */}
        {activeDelivery && (
          <View style={styles.activeHighlight}>
            <View style={styles.rowBetween}>
              <View style={styles.inProgPill}>
                <Text style={styles.inProgTxt}>● IN PROGRESS</Text>
              </View>
              <Text style={styles.activeFee}>₹{Number(activeDelivery.deliveryFee || 0)}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <View style={styles.tokenChip}>
                <Text style={styles.tokenChipTxt}>Token: #{activeToken}</Text>
              </View>
              <Text style={styles.title}>
                Order #{activeDelivery.order?.orderNumber || activeDelivery.orderId?.slice(0, 8)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
              <Store size={13} color={COLORS.quickOrange} />
              <Text style={styles.sub} numberOfLines={1}>{activeDelivery.pickupName}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <MapPin size={13} color={COLORS.quickGreen} />
              <Text style={styles.sub} numberOfLines={1}>{activeDelivery.dropoffName}</Text>
            </View>
          </View>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.quickOrange} style={{ marginTop: 40 }} />
        ) : subTab === 'trips' ? (
          trips.length === 0 ? (
            <View style={styles.emptyCard}>
              <Package size={28} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>No Completed Trips Yet</Text>
              <Text style={styles.meta}>Accept orders on Radar to view your completed trip log.</Text>
            </View>
          ) : (
            trips.map((t: any) => {
              const rawNo =
                t.orderNumber || t.order?.orderNumber || t.orderId?.slice(0, 8) || t.id?.slice(0, 8);
              const tok = String(rawNo).replace(/^OD-/, '').slice(-4) || '9786';
              const isCancelled = t.status === 'cancelled' || t.settlementType === 'cancelled';
              const isCodCash = !isCancelled && t.settlementType === 'cod_cash_in_hand';
              const isCodOffset = !isCancelled && t.settlementType === 'cod_auto_offset';
              const cleanPickup = String(t.pickupName || 'Store').replace(/glacons/gi, 'ShopIndia');
              const cleanDrop = String(t.dropoffName || t.dropoffAddress || 'Customer');
              return (
                <View
                  key={t.id}
                  style={[
                    styles.card,
                    isCancelled && { borderColor: '#FECACA', backgroundColor: '#FEF2F2' },
                  ]}
                >
                  <View style={[styles.rowBetween, { gap: 10 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                      {isCancelled ? (
                        <X size={15} color="#DC2626" />
                      ) : isCodCash ? (
                        <Banknote size={15} color="#D97706" />
                      ) : (
                        <CheckCircle2 size={15} color={COLORS.quickGreen} />
                      )}
                      <View style={styles.tokenChip}>
                        <Text style={styles.tokenChipTxt}>#{tok}</Text>
                      </View>
                      <Text
                        style={[styles.title, { flex: 1, flexShrink: 1 }]}
                        numberOfLines={1}
                        ellipsizeMode="middle"
                      >
                        Order #{rawNo}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      {isCancelled ? (
                        <>
                          <Text style={[styles.fee, { color: '#DC2626' }]}>₹0</Text>
                          <Text style={[styles.meta, { color: '#DC2626', fontWeight: '800' }]}>
                            Cancelled
                          </Text>
                        </>
                      ) : isCodCash ? (
                        <>
                          <Text style={[styles.fee, { color: '#B45309' }]}>
                            ₹{Number(t.deliveryFee || 0)}
                          </Text>
                          <Text style={[styles.meta, { color: '#B45309', fontWeight: '800' }]}>
                            Cash in Hand (COD)
                          </Text>
                          <Text style={[styles.meta, { fontSize: 10 }]}>Wallet +₹0</Text>
                        </>
                      ) : isCodOffset ? (
                        <>
                          <Text style={[styles.fee, { color: '#B45309' }]}>
                            ₹{Number(t.deliveryFee || 0)}
                          </Text>
                          <Text style={[styles.meta, { color: '#B45309', fontWeight: '800' }]}>
                            COD Offset (-₹{Math.abs(Number(t.walletNetChange || 0))})
                          </Text>
                        </>
                      ) : (
                        <>
                          <Text style={styles.fee}>+₹{Number(t.deliveryFee || 0)}</Text>
                          <Text style={styles.meta}>Wallet Credited</Text>
                        </>
                      )}
                    </View>
                  </View>
                  <Text style={styles.sub}>
                    {cleanPickup} ➔ {cleanDrop}
                  </Text>
                  <Text style={styles.meta}>
                    {new Date(t.deliveredAt || t.createdAt).toLocaleString('en-IN', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
              );
            })
          )
        ) : subTab === 'cod_history' ? (
          codHistory.length === 0 ? (
            <View style={styles.emptyCard}>
              <Banknote size={28} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>No COD Passbook Entries</Text>
              <Text style={styles.meta}>COD collection & auto-offset records appear here.</Text>
            </View>
          ) : (
            codHistory.map((item: any) => {
              const isCollection =
                item.entryType === 'cash_collection' || item.clearanceMode === 'customer_cash';
              return (
                <View key={item.id} style={styles.card}>
                  <View style={[styles.rowBetween, { gap: 10 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
                      <View
                        style={[
                          styles.codIcon,
                          { backgroundColor: isCollection ? '#FFFBEB' : '#ECFDF5' },
                        ]}
                      >
                        {isCollection ? (
                          <Banknote size={15} color="#B45309" />
                        ) : (
                          <CreditCard size={15} color="#047857" />
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.title} numberOfLines={1}>
                          {isCollection ? 'Customer Cash Collected' : 'Online Float Settlement'}
                        </Text>
                        <Text style={styles.meta} numberOfLines={1}>
                          {item.displayStatus ||
                            (isCollection ? 'Cash in Pocket (Auto-Offset)' : 'Settled Online')}
                        </Text>
                      </View>
                    </View>
                    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      <Text
                        style={[
                          styles.fee,
                          { color: isCollection ? '#B45309' : COLORS.quickGreen },
                        ]}
                      >
                        {isCollection
                          ? `₹${Number(item.amount || 0).toLocaleString('en-IN')}`
                          : `+₹${Number(item.amount || 0).toLocaleString('en-IN')}`}
                      </Text>
                      {typeof item.netImpact === 'number' && isCollection ? (
                        <Text style={styles.meta}>
                          Net: {item.netImpact > 0 ? `+₹${item.netImpact}` : `-₹${Math.abs(item.netImpact)}`}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {item.orderNumber ? (
                    <Text style={styles.sub}>
                      Order #{item.orderNumber} {item.token ? `• Token #${item.token}` : ''}
                    </Text>
                  ) : null}
                  {item.pickupName && item.dropoffName ? (
                    <Text style={styles.meta}>
                      {item.pickupName} ➔ {item.dropoffName}
                    </Text>
                  ) : null}
                  {isCollection && typeof item.feeEarned === 'number' ? (
                    <Text style={[styles.meta, { color: '#047857', fontWeight: '800' }]}>
                      Fee Earned: +₹{item.feeEarned} • Pocketed Cash: ₹{item.amount}
                    </Text>
                  ) : null}
                  {item.razorpayPaymentId ? (
                    <Text style={[styles.meta, { color: COLORS.shopBlue }]}>
                      Razorpay ID: {item.razorpayPaymentId}
                    </Text>
                  ) : null}
                  <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString('en-IN')}</Text>
                </View>
              );
            })
          )
        ) : (
          <>
            <View style={styles.svcRosterInfo}>
              <Wrench size={18} color="#0F766E" />
              <View style={{ flex: 1 }}>
                <Text style={styles.svcRosterTitle}>Scheduled Service Roster</Text>
                <Text style={styles.svcRosterSub}>
                  Open bookings & accepted appointments grouped by date.
                </Text>
              </View>
            </View>

            {/* 0. OPEN REQUESTS IN AREA (CLAIMABLE) */}
            {availableServices.length > 0 && (
              <View style={styles.openAreaBox}>
                <Text style={styles.openAreaHead}>
                  ● OPEN BOOKINGS IN YOUR AREA ({availableServices.length})
                </Text>
                {availableServices.map((srv) => {
                  const badge = getTradeBadge(srv.pickupName, srv.order?.items);
                  return (
                    <View key={srv.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View style={[styles.tradeBadge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.tradeTxt, { color: badge.text }]}>{badge.label}</Text>
                        </View>
                        <Text style={styles.fee}>+₹{srv.deliveryFee} Payout</Text>
                      </View>
                      <Text style={styles.title}>{srv.pickupName}</Text>
                      <Text style={styles.slotTxt}>
                        🕒 {formatCleanSlot(srv.order?.notes || srv.pickupAddress)}
                      </Text>
                      <Text style={styles.sub}>{formatCleanAddr(srv.dropoffAddress)}</Text>
                      <TouchableOpacity
                        disabled={claimingId === srv.id}
                        onPress={() => handleClaimService(srv.id)}
                        style={[styles.startBtn, { backgroundColor: '#0D9488' }]}
                      >
                        <Text style={styles.startText}>
                          {claimingId === srv.id ? 'Accepting...' : '✓ Accept Appointment'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}

            {scheduledServices.length === 0 && availableServices.length === 0 ? (
              <View style={styles.emptyCard}>
                <Calendar size={28} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>No Scheduled Service Appointments</Text>
                <Text style={styles.meta}>Accepted doorstep services appear here grouped by date.</Text>
              </View>
            ) : (
              <>
                {renderScheduledGroup("Today's Appointments", '#10B981', '#6EE7B7', groupedServices.today, true)}
                {renderScheduledGroup("Tomorrow's Appointments", '#3B82F6', '#93C5FD', groupedServices.tomorrow, false)}
                {renderScheduledGroup(
                  'Upcoming Future Dates',
                  '#94A3B8',
                  COLORS.border,
                  groupedServices.upcoming.length > 0
                    ? groupedServices.upcoming
                    : scheduledServices.filter(
                        (s) =>
                          !groupedServices.today.some((t) => t.id === s.id) &&
                          !groupedServices.tomorrow.some((t) => t.id === s.id)
                      ),
                  false
                )}
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* Mandatory Cancel Service Modal (Matches Website RiderOrders.tsx) */}
      <Modal
        visible={Boolean(serviceToCancel)}
        transparent
        animationType="fade"
        onRequestClose={() => setServiceToCancel(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={18} color="#DC2626" />
                <Text style={styles.title}>Cancel Service Appointment</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setServiceToCancel(null);
                  setCancelReason('');
                  setIsSlotExpired(false);
                }}
              >
                <X size={18} color={COLORS.slate} />
              </TouchableOpacity>
            </View>

            <View style={styles.warnNotice}>
              <Text style={styles.warnNoticeTxt}>
                Customer sees your explanation. If cancelled before the slot time, a replacement technician is automatically searched.
              </Text>
            </View>

            <Text style={styles.inputLbl}>REASON FOR CANCELLATION (MIN 5 CHARS) *</Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="e.g. Vehicle issue, unavoidable emergency..."
              multiline
              style={styles.reasonInput}
            />

            <TouchableOpacity
              onPress={() => setIsSlotExpired((v) => !v)}
              style={styles.chkExpiredRow}
            >
              <View style={[styles.chkBox, isSlotExpired && styles.chkBoxChecked]}>
                {isSlotExpired && <Text style={{ color: COLORS.white, fontSize: 11, fontWeight: '900' }}>✓</Text>}
              </View>
              <Text style={styles.chkTxt}>
                Slot time already passed / customer unreachable (triggers automated refund)
              </Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => {
                  setServiceToCancel(null);
                  setCancelReason('');
                  setIsSlotExpired(false);
                }}
                style={styles.keepBtn}
              >
                <Text style={styles.keepTxt}>Keep</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={submittingCancel || cancelReason.trim().length < 5}
                onPress={handleConfirmCancelService}
                style={[
                  styles.confirmCancelBtn,
                  (submittingCancel || cancelReason.trim().length < 5) && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.startText}>
                  {submittingCancel ? 'Cancelling...' : 'Confirm Cancel'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  headerSub: { fontSize: 11.5, color: COLORS.slate },
  refreshIconBtn: { padding: 8, backgroundColor: '#F1F5F9', borderRadius: 10 },
  tabsRow: { flexDirection: 'row', gap: 7 },
  tabPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  tabPillActive: { backgroundColor: COLORS.quickOrange },
  tabText: { fontSize: 11.5, fontWeight: '800', color: COLORS.slate },
  body: { padding: 14, gap: 10, paddingBottom: 30 },
  activeHighlight: {
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: '#FB923C',
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  inProgPill: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
  },
  inProgTxt: { fontSize: 10, fontWeight: '900', color: '#C2410C' },
  activeFee: { fontSize: 17, fontWeight: '900', color: '#059669' },
  tokenChip: {
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FDBA74',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tokenChipTxt: { fontSize: 10, fontWeight: '900', color: '#9A3412' },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 5,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.slate },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 5,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  title: { fontSize: 14, fontWeight: '900', color: COLORS.graphite },
  fee: { fontSize: 13.5, fontWeight: '900', color: COLORS.quickGreen },
  sub: { fontSize: 12, color: COLORS.graphite },
  meta: { fontSize: 11, color: COLORS.slate },
  codIcon: { padding: 8, borderRadius: 10 },
  svcRosterInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    padding: 12,
  },
  svcRosterTitle: { fontSize: 13.5, fontWeight: '900', color: '#134E4A' },
  svcRosterSub: { fontSize: 11, color: '#115E59' },
  openAreaBox: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1.5,
    borderColor: '#2DD4BF',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  openAreaHead: { fontSize: 11, fontWeight: '900', color: '#134E4A' },
  groupHeading: { fontSize: 11, fontWeight: '900', color: COLORS.slate, textTransform: 'uppercase' },
  tradeBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  tradeTxt: { fontSize: 10.5, fontWeight: '900' },
  slotTxt: { fontSize: 12, fontWeight: '800', color: '#0F766E' },
  custBox: { backgroundColor: '#F8FAFC', borderRadius: 10, padding: 9, gap: 6, marginTop: 2 },
  custLine: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  miniActions: { flexDirection: 'row', gap: 6 },
  miniCallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingVertical: 7,
    borderRadius: 8,
  },
  miniCallTxt: { fontSize: 11.5, fontWeight: '800', color: '#1D4ED8' },
  miniWaBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    paddingVertical: 7,
    borderRadius: 8,
  },
  miniWaTxt: { fontSize: 11.5, fontWeight: '800', color: '#047857' },
  miniMapBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 7,
    borderRadius: 8,
  },
  miniMapTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  startBtn: {
    marginTop: 6,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  startText: { color: COLORS.white, fontSize: 12.5, fontWeight: '900' },
  cancelSvcBtn: {
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  cancelSvcText: { color: COLORS.danger, fontSize: 12.5, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 18, gap: 10 },
  warnNotice: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 11,
    padding: 10,
  },
  warnNoticeTxt: { fontSize: 11.5, color: '#881337', fontWeight: '600' },
  inputLbl: { fontSize: 10.5, fontWeight: '900', color: COLORS.slate },
  reasonInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    minHeight: 75,
    fontSize: 12.5,
    textAlignVertical: 'top',
  },
  chkExpiredRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chkBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chkBoxChecked: { backgroundColor: '#DC2626', borderColor: '#DC2626' },
  chkTxt: { flex: 1, fontSize: 11.5, color: COLORS.graphite, fontWeight: '600' },
  keepBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  keepTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  confirmCancelBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
});
