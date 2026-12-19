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
  ChevronLeft,
  ChevronRight,
  Store,
  Receipt,
} from 'lucide-react-native';
import { API_BASE, api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { LiveTrackingMap } from '../../components/LiveTrackingMap';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { SafeImage } from '../../components/SafeImage';
import { callPhoneNumber } from '../../utils/phone';
import { COLORS } from '../../constants/theme';
import type { Product } from '../../types';

const TERMINAL_ORDER_STATUSES = ['delivered', 'completed', 'cancelled', 'refunded'];

function isOrderTerminal(status?: string | null): boolean {
  return TERMINAL_ORDER_STATUSES.includes(String(status || '').toLowerCase().trim());
}

const TRACK_STAGES = [
  'placed',
  'confirmed',
  'packed',
  'out_for_delivery',
  'delivered',
];

export const CustomerOrdersScreen: React.FC = () => {
  const { user, isAuthenticated, isGuest, logout } = useAuth();
  const { addToCart, updateQty, getItemQty } = useCart();
  const { notifications } = useNotifications();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [loadingProductId, setLoadingProductId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedOrder(null);
    setTrackingOrder(null);
    setOrders([]);
  }, [user?.id]);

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
  const trackSocketRef = React.useRef<any>(null);
  const joinedDeliveryIdRef = React.useRef<string | null>(null);

  const fetchOrders = useCallback(async () => {
    if (!isAuthenticated || isGuest || !user?.email) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await api.get<any>('/api/orders');
      const list = Array.isArray(res) ? res : Array.isArray(res?.orders) ? res.orders : [];
      const sorted = [...list].sort(
        (a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime()
      );
      setOrders(sorted);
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
      if (
        json?.deliveryId &&
        trackSocketRef.current?.connected &&
        joinedDeliveryIdRef.current !== json.deliveryId
      ) {
        joinedDeliveryIdRef.current = json.deliveryId;
        trackSocketRef.current.emit('join_delivery', { deliveryId: json.deliveryId });
      }
      if (json?.isDelivered || isOrderTerminal(json?.status)) {
        setRiderCoords(null);
      } else if (json?.currentLocation?.lat && json?.currentLocation?.lng) {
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

  // Connect to Socket.IO room order_<orderId> + delivery:<deliveryId> ONLY while active (stops on delivered/completed/cancelled)
  useEffect(() => {
    if (!trackingOrder?.id) {
      setTrackData(null);
      setRiderCoords(null);
      setMapTouching(false);
      joinedDeliveryIdRef.current = null;
      return;
    }

    const initialStage = trackingOrder.delivery?.status || trackingOrder.status || 'placed';
    setLiveStage(initialStage);

    // If order is already delivered/completed/cancelled, do not open socket or polling
    if (isOrderTerminal(trackingOrder.status) || isOrderTerminal(initialStage)) {
      setTrackLoading(true);
      setRiderCoords(null);
      loadTrackingSnapshot(trackingOrder.id).finally(() => setTrackLoading(false));
      return;
    }

    let cancelled = false;
    setTrackLoading(true);
    loadTrackingSnapshot(trackingOrder.id).finally(() => {
      if (!cancelled) setTrackLoading(false);
    });

    const socket = io(API_BASE, { transports: ['websocket'] });
    trackSocketRef.current = socket;
    const stopTrackingChannel = () => {
      try {
        socket.emit('leave_order', { orderId: trackingOrder.id });
        const dId = joinedDeliveryIdRef.current || trackingOrder.delivery?.id;
        if (dId) {
          socket.emit('leave_delivery', { deliveryId: dId });
        }
        joinedDeliveryIdRef.current = null;
        if (trackSocketRef.current === socket) {
          trackSocketRef.current = null;
        }
        socket.disconnect();
      } catch {
        // ignore disconnect errors
      }
    };

    socket.on('connect', () => {
      socket.emit('join_order', { orderId: trackingOrder.id });
      const dId = joinedDeliveryIdRef.current || trackingOrder.delivery?.id;
      if (dId) {
        joinedDeliveryIdRef.current = dId;
        socket.emit('join_delivery', { deliveryId: dId });
      }
    });

    const handleCoords = (p: any) => {
      if (!p || p.lat === undefined) return;
      if (isOrderTerminal(p.stage)) {
        setLiveStage(p.stage);
        setRiderCoords(null);
        stopTrackingChannel();
        fetchOrders();
        return;
      }
      setRiderCoords({
        lat: Number(p.lat),
        lng: Number(p.lng ?? p.lon ?? 0),
        bearing: Number(p.bearing ?? p.heading ?? 0),
        speed: Number(p.speed || 0),
      });
      if (p.stage) setLiveStage(p.stage);
    };

    const handleStage = (p: any) => {
      if (!p?.stage) return;
      setLiveStage(p.stage);
      if (isOrderTerminal(p.stage)) {
        setRiderCoords(null);
        clearInterval(pollTimer);
        stopTrackingChannel();
        fetchOrders();
      } else {
        loadTrackingSnapshot(trackingOrder.id);
      }
    };

    const handleOrderStatusChanged = (p: any) => {
      if (p?.orderId && p.orderId !== trackingOrder.id) return;
      const nextSt = p?.status;
      if (nextSt) setLiveStage(nextSt);
      if (isOrderTerminal(nextSt)) {
        setRiderCoords(null);
        clearInterval(pollTimer);
        stopTrackingChannel();
        fetchOrders();
      } else {
        loadTrackingSnapshot(trackingOrder.id);
      }
    };

    socket.on('captain_location_changed', handleCoords);
    socket.on('delivery:location_update', handleCoords);
    socket.on('delivery:stage_changed', handleStage);
    socket.on('order:status_changed', handleOrderStatusChanged);

    // Light 20s fallback sync ONLY while the Live Tracking modal is open & active
    const pollTimer = setInterval(() => {
      loadTrackingSnapshot(trackingOrder.id);
    }, 20000);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
      socket.off('captain_location_changed', handleCoords);
      socket.off('delivery:location_update', handleCoords);
      socket.off('delivery:stage_changed', handleStage);
      socket.off('order:status_changed', handleOrderStatusChanged);
      stopTrackingChannel();
    };
  }, [trackingOrder?.id, trackingOrder?.status, trackingOrder?.delivery?.id, trackingOrder?.delivery?.status, loadTrackingSnapshot, fetchOrders]);

  const handleOpenOrderedProduct = async (item: any) => {
    const pid = item?.product?.id || item?.productId;
    if (!pid) return;
    setLoadingProductId(pid);
    try {
      const prod = await api.get<Product>(`/api/products/${encodeURIComponent(pid)}`);
      if (prod?.id) {
        setSelectedOrder(null);
        setDetailProduct(prod);
        return;
      }
    } catch {
      // Fallback to item snapshot if product lookup fails
    } finally {
      setLoadingProductId(null);
    }
    if (item?.product?.id) {
      setSelectedOrder(null);
      setDetailProduct({
        id: item.product.id,
        title: item.title || item.product.title || 'Product',
        price: Number(item.price || item.product.price || 0),
        originalPrice: Number(item.price || item.product.price || 0),
        image: item.product.image || item.image || '',
        vertical: 'shop',
        category: item.product.category || '',
      } as Product);
    }
  };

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
  const isTrackingTerminal =
    isOrderTerminal(normalizedStage) || isOrderTerminal(trackingOrder?.status);
  const canShowLiveMap =
    !isTrackingTerminal &&
    Boolean(trackData) &&
    (Boolean(trackData?.rider) ||
      ['assigned', 'arrived_pickup', 'picked_up', 'in_transit', 'out_for_delivery', 'arrived_customer', 'arrived'].includes(
        normalizedStage
      ));

  if (selectedOrder) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.detailPageHeader}>
          <TouchableOpacity
            onPress={() => setSelectedOrder(null)}
            style={styles.detailBackBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ChevronLeft size={20} color={COLORS.graphite} />
            <Text style={styles.detailBackTxt}>Orders</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.modalTitle} numberOfLines={1}>
              Order #{selectedOrder.orderNumber}
            </Text>
            {selectedOrder.createdAt && (
              <Text style={{ fontSize: 11, color: COLORS.slate, marginTop: 1 }}>
                Placed {new Date(selectedOrder.createdAt).toLocaleString()}
              </Text>
            )}
          </View>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        >
          <View style={styles.badgesWrap}>
            <View
              style={[
                styles.statusPill,
                isOrderTerminal(selectedOrder.status)
                  ? String(selectedOrder.status).toLowerCase() === 'delivered'
                    ? { backgroundColor: '#DCFCE7' }
                    : { backgroundColor: '#FEE2E2' }
                  : { backgroundColor: '#EFF6FF' },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  String(selectedOrder.status).toLowerCase() === 'delivered'
                    ? { color: COLORS.success }
                    : isOrderTerminal(selectedOrder.status)
                    ? { color: COLORS.danger }
                    : { color: COLORS.shopBlue },
                ]}
              >
                {String(selectedOrder.status || 'placed').replace(/_/g, ' ').toUpperCase()}
              </Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: '#F1F5F9' }]}>
              <Text style={[styles.statusText, { color: COLORS.graphite }]}>
                {String(selectedOrder.paymentStatus || '').toLowerCase() === 'paid' ? 'PAID' : 'COD'} •{' '}
                {String(selectedOrder.paymentMethod || 'COD').toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={styles.detailBox}>
            <Text style={styles.detailBoxTitle}>Ordered Items ({(selectedOrder.items || []).length})</Text>
            {(selectedOrder.items || []).map((it: any, idx: number) => {
              const img =
                it.product?.image || it.product?.images?.[0]?.url || it.image || '';
              const pid = it.product?.id || it.productId;
              return (
                <TouchableOpacity
                  key={it.id || pid || `od-${idx}`}
                  activeOpacity={0.75}
                  onPress={() => handleOpenOrderedProduct(it)}
                  style={styles.detailItemRow}
                >
                  <SafeImage
                    uri={img}
                    fallbackType={selectedOrder.vertical === 'services' ? 'service' : selectedOrder.vertical === 'quick' ? 'quick' : 'shop'}
                    style={styles.detailItemImg}
                    resizeMode="cover"
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailItemTitle} numberOfLines={2}>
                      {it.title || it.product?.title || it.name || 'Item'}
                    </Text>
                    <Text style={styles.detailItemSub}>
                      Qty {it.quantity} × ₹{Number(it.price || 0).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.detailItemPrice}>
                      ₹{Number((it.price || 0) * (it.quantity || 1)).toLocaleString('en-IN')}
                    </Text>
                    {loadingProductId === pid ? (
                      <ActivityIndicator size="small" color={COLORS.navy} />
                    ) : pid ? (
                      <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.shopBlue }}>
                        View Item ›
                      </Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {selectedOrder.vendor?.businessName && (
            <View style={styles.detailBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Store size={14} color={COLORS.navy} />
                <Text style={styles.detailBoxTitle}>Seller / Service Store</Text>
              </View>
              <Text style={styles.detailMetaTxt}>
                {selectedOrder.vendor.businessName}
                {selectedOrder.vendor.city ? ` • ${selectedOrder.vendor.city}` : ''}
              </Text>
            </View>
          )}

          {selectedOrder.deliveryAddress && (
            <View style={styles.detailBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MapPin size={14} color={COLORS.quickGreen} />
                <Text style={styles.detailBoxTitle}>Delivery Address</Text>
              </View>
              <Text style={styles.detailMetaTxt}>
                {[
                  selectedOrder.deliveryAddress.street,
                  selectedOrder.deliveryAddress.city,
                  selectedOrder.deliveryAddress.state,
                  selectedOrder.deliveryAddress.postalCode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
            </View>
          )}

          <View style={styles.detailBox}>
            <Text style={styles.detailBoxTitle}>Payment Summary</Text>
            <View style={styles.sumRow}>
              <Text style={styles.sumLbl}>Items Subtotal</Text>
              <Text style={styles.sumVal}>₹{Number(selectedOrder.subtotal ?? selectedOrder.total ?? 0).toLocaleString('en-IN')}</Text>
            </View>
            {Number(selectedOrder.deliveryFee ?? selectedOrder.shippingFee ?? 0) > 0 && (
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Shipping / Delivery Fee</Text>
                <Text style={styles.sumVal}>₹{Number(selectedOrder.deliveryFee ?? selectedOrder.shippingFee).toLocaleString('en-IN')}</Text>
              </View>
            )}
            {Number(selectedOrder.platformFee || 0) > 0 && (
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Platform Fee</Text>
                <Text style={styles.sumVal}>₹{Number(selectedOrder.platformFee).toLocaleString('en-IN')}</Text>
              </View>
            )}
            {Number(selectedOrder.discount || 0) > 0 && (
              <View style={styles.sumRow}>
                <Text style={[styles.sumLbl, { color: COLORS.quickGreen }]}>Discount</Text>
                <Text style={[styles.sumVal, { color: COLORS.quickGreen }]}>-₹{Number(selectedOrder.discount).toLocaleString('en-IN')}</Text>
              </View>
            )}
            <View style={[styles.sumRow, { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 6, marginTop: 2 }]}>
              <Text style={[styles.sumLbl, { fontWeight: '900', color: COLORS.graphite }]}>Order Total</Text>
              <Text style={[styles.sumVal, { fontWeight: '900', fontSize: 15, color: COLORS.navy }]}>
                ₹{Number(selectedOrder.total || 0).toLocaleString('en-IN')}
              </Text>
            </View>
          </View>

          {selectedOrder.delivery?.deliveryOtp && !isOrderTerminal(selectedOrder.status) && (
            <View style={styles.otpBanner}>
              <Text style={styles.otpText}>
                Delivery Verification OTP: {selectedOrder.delivery.deliveryOtp}
              </Text>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              onPress={() => handleShareReceipt(selectedOrder)}
              style={[styles.detailsModalBtn, { backgroundColor: '#F1F5F9', flex: 1 }]}
            >
              <Share2 size={14} color={COLORS.graphite} />
              <Text style={[styles.detailsModalBtnTxt, { color: COLORS.graphite }]}>Share Receipt</Text>
            </TouchableOpacity>
            {!isOrderTerminal(selectedOrder.status) && (
              <TouchableOpacity
                onPress={() => {
                  const ord = selectedOrder;
                  setSelectedOrder(null);
                  setTrackingOrder(ord);
                }}
                style={[styles.detailsModalBtn, { backgroundColor: COLORS.navy, flex: 1 }]}
              >
                <MapPin size={14} color={COLORS.white} />
                <Text style={[styles.detailsModalBtnTxt, { color: COLORS.white }]}>Track Live</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>

        <ProductDetailModal
          product={detailProduct}
          visible={Boolean(detailProduct)}
          qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
          onClose={() => setDetailProduct(null)}
          onAddToCart={(p) => addToCart(p, 1)}
          onUpdateQty={updateQty}
          onBuyNow={(p) => {
            if (getItemQty(p.id) === 0) addToCart(p, 1);
            setDetailProduct(null);
          }}
        />
      </SafeAreaView>
    );
  }

  if (trackingOrder) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.detailPageHeader}>
          <TouchableOpacity
            onPress={() => {
              setMapTouching(false);
              setTrackingOrder(null);
            }}
            style={styles.detailBackBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ChevronLeft size={20} color={COLORS.graphite} />
            <Text style={styles.detailBackTxt}>Orders</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.modalTitle} numberOfLines={1}>
              Live Tracking #{trackingOrder.orderNumber}
            </Text>
            <Text style={{ fontSize: 11, color: COLORS.slate, marginTop: 1 }}>
              {isTrackingTerminal
                ? 'Order Completed'
                : String(normalizedStage || 'placed').replace(/_/g, ' ').toUpperCase()}
            </Text>
          </View>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          scrollEnabled={!mapTouching}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        >
          {trackLoading ? (
            <ActivityIndicator size="large" color={COLORS.navy} style={{ marginVertical: 30 }} />
          ) : isTrackingTerminal ? (
            <View style={styles.deliveredCard}>
              <CheckCircle2 size={32} color={COLORS.quickGreen} />
              <Text style={styles.deliveredTitle}>
                {normalizedStage === 'cancelled' || normalizedStage === 'refunded'
                  ? 'Order Cancelled'
                  : 'Delivered Successfully! 🎉'}
              </Text>
              <Text style={styles.deliveredSub}>
                {normalizedStage === 'cancelled' || normalizedStage === 'refunded'
                  ? 'Live GPS tracking has stopped for this order.'
                  : 'Order verified & completed. Live GPS tracking has stopped.'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const ord = trackingOrder;
                  setMapTouching(false);
                  setTrackingOrder(null);
                  if (ord) setSelectedOrder(ord);
                }}
                style={styles.viewDetailsFromTrackBtn}
              >
                <Text style={styles.viewDetailsFromTrackTxt}>View Full Order Details</Text>
              </TouchableOpacity>
            </View>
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
              height={340}
              onInteractionChange={setMapTouching}
            />
          ) : (
            <View style={styles.awaitCard}>
              <View style={styles.awaitIcon}>
                <Bike size={24} color={COLORS.quickOrange} />
              </View>
              <Text style={styles.awaitTitle}>
                {normalizedStage === 'assigned' || normalizedStage === 'arrived_pickup'
                  ? trackingOrder?.type === 'hvac_service'
                    ? 'Technician Assigned — Heading to Your Location'
                    : 'Partner Assigned — Heading to Store'
                  : trackingOrder?.type === 'hvac_service'
                    ? 'Assigning Certified Technician'
                    : 'Awaiting Captain Dispatch'}
              </Text>
              <Text style={styles.awaitSub}>
                Live rotating bike tracking opens automatically once your partner picks up your order.
              </Text>
            </View>
          )}

          {trackData?.rider && !isTrackingTerminal && (
            <View style={styles.riderStrip}>
              {(trackData.rider.photoUrl || trackData.rider.avatar || trackData.rider.profilePhoto) ? (
                <SafeImage
                  uri={
                    trackData.rider.photoUrl ||
                    trackData.rider.avatar ||
                    trackData.rider.profilePhoto
                  }
                  style={styles.riderAvatarImg}
                  resizeMode="cover"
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
              const stageProgressMap: Record<string, number> = {
                placed: 0,
                confirmed: 1,
                assigned: 1,
                arrived_pickup: 1,
                packed: 2,
                ready_to_ship: 2,
                picked_up: 3,
                in_transit: 3,
                shipped: 3,
                out_for_delivery: 3,
                arrived_customer: 3,
                arrived: 3,
                delivered: 4,
                completed: 4,
              };
              const orderSt = String(trackingOrder?.status || 'placed').toLowerCase();
              const curIdx = Math.max(
                stageProgressMap[normalizedStage] ?? 0,
                stageProgressMap[orderSt] ?? 0
              );
              const done = curIdx >= idx;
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

          {(trackData?.deliveryOtp || trackingOrder?.delivery?.deliveryOtp) && !isTrackingTerminal && (
            <View style={[styles.otpBanner, { marginTop: 14 }]}>
              <Text style={styles.otpText}>
                Share OTP {trackData?.deliveryOtp || trackingOrder.delivery.deliveryOtp} with
                Captain on arrival
              </Text>
            </View>
          )}

          <TouchableOpacity
            onPress={() => {
              const ord = trackingOrder;
              setMapTouching(false);
              setTrackingOrder(null);
              if (ord) setSelectedOrder(ord);
            }}
            style={[styles.detailsModalBtn, { backgroundColor: '#F1F5F9', marginTop: 16 }]}
          >
            <Receipt size={14} color={COLORS.graphite} />
            <Text style={[styles.detailsModalBtnTxt, { color: COLORS.graphite }]}>View Full Order Details</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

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

                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setSelectedOrder(order)}
                  style={styles.itemsTouchWrap}
                >
                  {firstImg ? (
                    <SafeImage
                      uri={firstImg}
                      fallbackType={order.vertical === 'services' ? 'service' : order.vertical === 'quick' ? 'quick' : 'shop'}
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
                    <Text style={styles.tapDetailsHint}>Tap items to view full Order Details →</Text>
                  </View>
                  <ChevronRight size={16} color={COLORS.slate} />
                </TouchableOpacity>

                {otp && !isOrderTerminal(status) && (
                  <View style={styles.otpBanner}>
                    <Text style={styles.otpText}>Delivery / Service Verification OTP: {otp}</Text>
                  </View>
                )}

                <View style={styles.cardBottom}>
                  <Text style={styles.totalText}>
                    Total: ₹{Number(order.total || 0).toLocaleString('en-IN')}
                  </Text>
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      onPress={() => setSelectedOrder(order)}
                      style={styles.detailsBtn}
                    >
                      <Receipt size={13} color={COLORS.graphite} />
                      <Text style={styles.detailsText}>Order Details</Text>
                    </TouchableOpacity>
                    {!isOrderTerminal(status) && (
                      <TouchableOpacity
                        onPress={() => setTrackingOrder(order)}
                        style={styles.trackBtn}
                      >
                        <MapPin size={13} color={COLORS.navy} />
                        <Text style={styles.trackText}>Track Live</Text>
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

      <ProductDetailModal
        product={detailProduct}
        visible={Boolean(detailProduct)}
        qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
        onClose={() => setDetailProduct(null)}
        onAddToCart={(p) => addToCart(p, 1)}
        onUpdateQty={updateQty}
        onBuyNow={(p) => {
          if (getItemQty(p.id) === 0) addToCart(p, 1);
          setDetailProduct(null);
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  detailPageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: 8,
  },
  detailBackTxt: { fontSize: 13.5, fontWeight: '700', color: COLORS.graphite },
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
  itemsTouchWrap: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tapDetailsHint: { fontSize: 10.5, fontWeight: '800', color: COLORS.shopBlue, marginTop: 4 },
  detailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  detailsText: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  deliveredCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  deliveredTitle: { fontSize: 16, fontWeight: '900', color: '#065F46', textAlign: 'center' },
  deliveredSub: { fontSize: 12, color: '#047857', textAlign: 'center' },
  viewDetailsFromTrackBtn: {
    marginTop: 6,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  viewDetailsFromTrackTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  detailBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  detailBoxTitle: { fontSize: 12.5, fontWeight: '900', color: COLORS.graphite },
  detailMetaTxt: { fontSize: 12.5, color: COLORS.slate, lineHeight: 18 },
  detailItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  detailItemImg: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#F1F5F9' },
  detailItemTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  detailItemSub: { fontSize: 11, color: COLORS.slate, marginTop: 2 },
  detailItemPrice: { fontSize: 13, fontWeight: '900', color: COLORS.navy },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLbl: { fontSize: 12, color: COLORS.slate, fontWeight: '600' },
  sumVal: { fontSize: 12.5, color: COLORS.graphite, fontWeight: '800' },
  detailsModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  detailsModalBtnTxt: { fontSize: 12.5, fontWeight: '800' },
});
