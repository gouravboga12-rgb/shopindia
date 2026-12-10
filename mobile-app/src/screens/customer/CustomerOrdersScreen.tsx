import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Alert,
  Share,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { io } from 'socket.io-client';
import {
  Package,
  MapPin,
  Share2,
  XCircle,
  CheckCircle2,
  X,
  Phone,
  Bike,
} from 'lucide-react-native';
import { API_BASE, api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { LiveTrackingMap } from '../../components/LiveTrackingMap';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { callPhoneNumber } from '../../utils/phone';
import { COLORS } from '../../constants/theme';

const TRACK_STAGES = [
  'placed',
  'confirmed',
  'packed',
  'out_for_delivery',
  'delivered',
];

export const CustomerOrdersScreen: React.FC = () => {
  const { user, isAuthenticated, isGuest, logout } = useAuth();
  const { notifications } = useNotifications();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [trackingOrder, setTrackingOrder] = useState<any | null>(null);
  const [trackData, setTrackData] = useState<any | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [liveStage, setLiveStage] = useState<string>('placed');
  const [mapTouching, setMapTouching] = useState(false);
  const [riderCoords, setRiderCoords] = useState<{
    lat: number;
    lng: number;
    bearing: number;
    speed: number;
  } | null>(null);

  const fetchOrders = useCallback(async () => {
    if (!isAuthenticated || isGuest || !user?.email) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await api.get<any>('/api/orders');
      const list = Array.isArray(res) ? res : Array.isArray(res?.orders) ? res.orders : [];
      setOrders(list);
    } catch {
      // keep existing
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAuthenticated, isGuest, user?.email]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders, notifications.length]);

  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [fetchOrders])
  );

  const loadTrackingSnapshot = useCallback(async (orderId: string) => {
    try {
      const json = await api.get<any>(`/api/tracking/order/${orderId}`);
      setTrackData(json);
      if (json?.status) setLiveStage(json.status);
      if (json?.currentLocation?.lat && json?.currentLocation?.lng) {
        setRiderCoords({
          lat: json.currentLocation.lat,
          lng: json.currentLocation.lng,
          bearing: json.currentLocation.bearing || 0,
          speed: json.currentLocation.speed || 0,
        });
      }
    } catch {
      // Traditional / non-quick order fallback
    }
  }, []);

  // Connect to Socket.IO room order_<orderId> + delivery:<deliveryId> + 5s REST fallback
  useEffect(() => {
    if (!trackingOrder?.id) {
      setTrackData(null);
      setRiderCoords(null);
      setMapTouching(false);
      return;
    }

    setTrackLoading(true);
    setLiveStage(trackingOrder.delivery?.status || trackingOrder.status || 'placed');
    loadTrackingSnapshot(trackingOrder.id).finally(() => setTrackLoading(false));

    const socket = io(API_BASE, { transports: ['websocket'] });
    socket.on('connect', () => {
      socket.emit('join_order', { orderId: trackingOrder.id });
      if (trackingOrder.delivery?.id) {
        socket.emit('join_delivery', { deliveryId: trackingOrder.delivery.id });
      }
    });

    const handleCoords = (p: any) => {
      if (!p || p.lat === undefined) return;
      setRiderCoords({
        lat: Number(p.lat),
        lng: Number(p.lng ?? p.lon ?? 0),
        bearing: Number(p.bearing ?? p.heading ?? 0),
        speed: Number(p.speed || 0),
      });
      if (p.stage) setLiveStage(p.stage);
    };

    const handleStage = (p: any) => {
      if (p?.stage) setLiveStage(p.stage);
    };

    socket.on('captain_location_changed', handleCoords);
    socket.on('delivery:location_update', handleCoords);
    socket.on('delivery:stage_changed', handleStage);

    const pollTimer = setInterval(() => {
      if (!socket.connected) {
        loadTrackingSnapshot(trackingOrder.id);
      }
    }, 15000);

    return () => {
      clearInterval(pollTimer);
      socket.off('captain_location_changed', handleCoords);
      socket.off('delivery:location_update', handleCoords);
      socket.off('delivery:stage_changed', handleStage);
      socket.emit('leave_order', { orderId: trackingOrder.id });
      if (trackingOrder.delivery?.id) {
        socket.emit('leave_delivery', { deliveryId: trackingOrder.delivery.id });
      }
      socket.disconnect();
    };
  }, [trackingOrder?.id, trackingOrder?.delivery?.id, loadTrackingSnapshot]);

  const handleCancelOrder = (orderId: string) => {
    Alert.alert('Cancel Order?', 'Are you sure you want to cancel this order?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.post(`/api/orders/${orderId}/cancel`, {});
            fetchOrders();
          } catch (err: any) {
            Alert.alert('Cannot Cancel', err?.message || 'Unable to cancel order.');
          }
        },
      },
    ]);
  };

  const handleShareReceipt = async (order: any) => {
    const itemsText = (order.items || [])
      .map((i: any) => `${i.title || i.product?.title || i.name || 'Item'} × ${i.quantity} (₹${i.price})`)
      .join('\n');
    await Share.share({
      message: `ShopIndia Order Receipt\nOrder #${order.orderNumber}\nStatus: ${order.status}\nTotal: ₹${order.total}\n\nItems:\n${itemsText}`,
    });
  };

  if (isGuest || !isAuthenticated) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Your Orders</Text>
        </View>
        <View style={styles.emptyBox}>
          <Package size={44} color={COLORS.slate} />
          <Text style={styles.emptyTitle}>Sign In to View Orders</Text>
          <Text style={styles.emptySub}>Track live deliveries, OTPs, and order receipts.</Text>
          <TouchableOpacity onPress={logout} style={styles.loginBtn}>
            <Text style={styles.loginBtnText}>Go to Sign In</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const normalizedStage = String(liveStage || 'placed').toLowerCase();
  const canShowLiveMap =
    Boolean(trackData) &&
    ['picked_up', 'out_for_delivery', 'arrived_customer', 'arrived', 'delivered'].includes(
      normalizedStage
    );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Orders & Live Tracking</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchOrders();
            }}
          />
        }
      >
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.navy} style={{ marginTop: 40 }} />
        ) : orders.length === 0 ? (
          <View style={styles.emptyBox}>
            <Package size={40} color={COLORS.slate} />
            <Text style={styles.emptyTitle}>No Orders Yet</Text>
            <Text style={styles.emptySub}>Your placed orders will appear here live.</Text>
          </View>
        ) : (
          orders.map((order) => {
            const status = String(order.status || 'placed').toLowerCase();
            const canCancel = status === 'placed' || status === 'confirmed' || status === 'pending';
            const otp = order.delivery?.deliveryOtp;
            const isPaid = String(order.paymentStatus || '').toLowerCase() === 'paid';
            const payLabel = isPaid
              ? `PAID • ${String(order.paymentMethod || 'RAZORPAY').toUpperCase()}`
              : String(order.paymentMethod || 'COD').toUpperCase();
            const firstImg =
              order.items?.[0]?.product?.image ||
              order.items?.[0]?.product?.images?.[0]?.url ||
              order.items?.[0]?.image;
            return (
              <View key={order.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.orderNum} numberOfLines={1}>
                    #{order.orderNumber}
                  </Text>
                  <View style={styles.badgesWrap}>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: isPaid ? '#ECFDF5' : '#FEF3C7' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          { color: isPaid ? COLORS.quickGreen : '#92400E' },
                        ]}
                      >
                        {payLabel}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        status === 'delivered'
                          ? { backgroundColor: '#DCFCE7' }
                          : status === 'cancelled' || status === 'refunded'
                          ? { backgroundColor: '#FEE2E2' }
                          : { backgroundColor: '#EFF6FF' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          status === 'delivered'
                            ? { color: COLORS.success }
                            : status === 'cancelled' || status === 'refunded'
                            ? { color: COLORS.danger }
                            : { color: COLORS.shopBlue },
                        ]}
                      >
                        {status.replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </View>

                <Text style={styles.dateText}>
                  {new Date(order.createdAt).toLocaleString()} •{' '}
                  {String(order.type || 'shop').replace(/_/g, ' ')}
                </Text>

                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  {firstImg ? (
                    <Image
                      source={{ uri: resolveImageUrl(firstImg) }}
                      style={styles.orderThumb}
                      resizeMode="cover"
                    />
                  ) : null}
                  <View style={{ flex: 1 }}>
                    {(order.items || []).map((it: any, idx: number) => (
                      <Text key={it.id || it.product?.id || `item-${idx}`} style={styles.itemLine} numberOfLines={1}>
                        • {it.title || it.product?.title || it.name || 'Item'} × {it.quantity} — ₹
                        {Number((it.price || 0) * (it.quantity || 1)).toLocaleString('en-IN')}
                      </Text>
                    ))}
                    {order.courierName ? (
                      <Text style={styles.courierText} numberOfLines={1}>
                        Courier: {order.courierName}
                        {order.estimatedDeliveryDays ? ` • ETA ${order.estimatedDeliveryDays}` : ''}
                      </Text>
                    ) : null}
                  </View>
                </View>

                {otp && status !== 'delivered' && status !== 'cancelled' && (
                  <View style={styles.otpBanner}>
                    <Text style={styles.otpText}>Delivery / Service Verification OTP: {otp}</Text>
                  </View>
                )}

                <View style={styles.cardBottom}>
                  <Text style={styles.totalText}>
                    Total: ₹{Number(order.total || 0).toLocaleString('en-IN')}
                  </Text>
                  <View style={styles.actionRow}>
                    {status !== 'cancelled' && status !== 'refunded' && (
                      <TouchableOpacity
                        onPress={() => setTrackingOrder(order)}
                        style={styles.trackBtn}
                      >
                        <MapPin size={13} color={COLORS.navy} />
                        <Text style={styles.trackText}>
                          {status === 'delivered' ? 'View Details' : 'Track Live'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={() => handleShareReceipt(order)}
                      style={styles.shareBtn}
                    >
                      <Share2 size={13} color={COLORS.slate} />
                    </TouchableOpacity>
                    {canCancel && (
                      <TouchableOpacity
                        onPress={() => handleCancelOrder(order.id)}
                        style={styles.cancelBtn}
                      >
                        <XCircle size={13} color={COLORS.danger} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Live Tracking Modal */}
      <Modal
        visible={Boolean(trackingOrder)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setMapTouching(false);
          setTrackingOrder(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalTop}>
              <Text style={styles.modalTitle}>Live Tracking #{trackingOrder?.orderNumber}</Text>
              <TouchableOpacity
                onPress={() => {
                  setMapTouching(false);
                  setTrackingOrder(null);
                }}
              >
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} scrollEnabled={!mapTouching}>
              {trackLoading ? (
                <ActivityIndicator size="large" color={COLORS.navy} style={{ marginVertical: 30 }} />
              ) : canShowLiveMap ? (
                <LiveTrackingMap
                  pickup={trackData.pickup}
                  dropoff={trackData.dropoff}
                  rider={{
                    lat: riderCoords?.lat,
                    lng: riderCoords?.lng,
                    bearing: riderCoords?.bearing,
                    speed: riderCoords?.speed,
                    name: trackData.rider?.name,
                  }}
                  currentStage={normalizedStage}
                  viewerRole="customer"
                  height={270}
                  onInteractionChange={setMapTouching}
                />
              ) : (
                <View style={styles.awaitCard}>
                  <View style={styles.awaitIcon}>
                    <Bike size={24} color={COLORS.quickOrange} />
                  </View>
                  <Text style={styles.awaitTitle}>
                    {normalizedStage === 'assigned' || normalizedStage === 'arrived_pickup'
                      ? 'Partner Assigned — Heading to Store'
                      : 'Awaiting Captain Dispatch'}
                  </Text>
                  <Text style={styles.awaitSub}>
                    Live rotating bike tracking opens automatically once your partner picks up your order.
                  </Text>
                </View>
              )}

              {trackData?.rider && (
                <View style={styles.riderStrip}>
                  {(trackData.rider.photoUrl || trackData.rider.avatar || trackData.rider.profilePhoto) ? (
                    <Image
                      source={{
                        uri: resolveImageUrl(
                          trackData.rider.photoUrl || trackData.rider.avatar || trackData.rider.profilePhoto
                        ),
                      }}
                      style={styles.riderAvatarImg}
                    />
                  ) : (
                    <View style={styles.riderAvatarFallback}>
                      <Text style={styles.riderAvatarInitial}>
                        {String(trackData.rider.name || 'C').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={styles.riderLabel}>Assigned Captain</Text>
                    <Text style={styles.riderName}>{trackData.rider.name}</Text>
                    {trackData.rider.vehicleNumber ? (
                      <Text style={styles.riderVehicle}>{trackData.rider.vehicleNumber}</Text>
                    ) : null}
                  </View>
                  {trackData.rider.phone ? (
                    <TouchableOpacity
                      onPress={() => callPhoneNumber(trackData.rider.phone, trackData.rider.name || 'Captain')}
                      style={styles.callRiderBtn}
                    >
                      <Phone size={15} color={COLORS.white} />
                      <Text style={styles.callRiderText}>Call</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}

              <View style={styles.stageList}>
                {TRACK_STAGES.map((st, idx) => {
                  const orderSt = String(trackingOrder?.status || normalizedStage).toLowerCase();
                  const curIdx = TRACK_STAGES.indexOf(orderSt);
                  const done =
                    curIdx >= idx ||
                    orderSt === 'delivered' ||
                    (st === 'out_for_delivery' &&
                      ['picked_up', 'out_for_delivery', 'arrived_customer', 'delivered'].includes(
                        normalizedStage
                      ));
                  return (
                    <View key={st} style={styles.stageRow}>
                      <CheckCircle2 size={17} color={done ? COLORS.quickGreen : '#CBD5E1'} />
                      <Text
                        style={[
                          styles.stageLabel,
                          done && { color: COLORS.graphite, fontWeight: '800' },
                        ]}
                      >
                        {st.replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                  );
                })}
              </View>

              {(trackData?.deliveryOtp || trackingOrder?.delivery?.deliveryOtp) && (
                <View style={[styles.otpBanner, { marginTop: 14 }]}>
                  <Text style={styles.otpText}>
                    Share OTP {trackData?.deliveryOtp || trackingOrder.delivery.deliveryOtp} with
                    Captain on arrival
                  </Text>
                </View>
              )}
            </ScrollView>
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
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.graphite, marginTop: 12 },
  emptySub: { fontSize: 12.5, color: COLORS.slate, textAlign: 'center', marginTop: 4 },
  loginBtn: {
    marginTop: 16,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
  },
  loginBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTop: { gap: 6 },
  orderNum: { fontSize: 13.5, fontWeight: '900', color: COLORS.navy },
  badgesWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3.5, borderRadius: 8 },
  statusText: { fontSize: 9.5, fontWeight: '900' },
  dateText: { fontSize: 11, color: COLORS.slate, marginTop: 4, marginBottom: 8 },
  orderThumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: '#F8FAFC' },
  courierText: { fontSize: 11, fontWeight: '700', color: COLORS.shopBlue, marginTop: 3 },
  itemLine: { fontSize: 12.5, color: COLORS.graphite, marginBottom: 2 },
  otpBanner: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 9,
    marginTop: 8,
  },
  otpText: { fontSize: 12, fontWeight: '800', color: COLORS.quickOrange },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginTop: 10,
    paddingTop: 10,
  },
  totalText: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  actionRow: { flexDirection: 'row', gap: 8 },
  trackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  trackText: { fontSize: 11.5, fontWeight: '800', color: COLORS.navy },
  shareBtn: { padding: 7, backgroundColor: '#F1F5F9', borderRadius: 8 },
  cancelBtn: { padding: 7, backgroundColor: '#FEF2F2', borderRadius: 8 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 28,
    maxHeight: '88%',
  },
  modalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  awaitCard: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
    alignItems: 'center',
    gap: 6,
  },
  awaitIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FFEDD5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  awaitTitle: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  awaitSub: { fontSize: 12, color: COLORS.slate, textAlign: 'center' },
  riderStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  riderAvatarImg: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E2E8F0',
  },
  riderAvatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderAvatarInitial: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
  },
  riderLabel: { fontSize: 10, fontWeight: '800', color: COLORS.slate, textTransform: 'uppercase' },
  riderName: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  riderVehicle: { fontSize: 11.5, color: COLORS.slate, marginTop: 1 },
  callRiderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  callRiderText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  stageList: { gap: 11, marginTop: 14 },
  stageRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  stageLabel: { fontSize: 12.5, fontWeight: '600', color: COLORS.slate },
});
