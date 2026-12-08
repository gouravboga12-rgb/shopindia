import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Alert,
  Share,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Package, MapPin, Share2, XCircle, CheckCircle2, X } from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

const TRACK_STAGES = [
  'placed',
  'confirmed',
  'packed',
  'out_for_delivery',
  'delivered',
];

export const CustomerOrdersScreen: React.FC = () => {
  const { isAuthenticated, isGuest, logout } = useAuth();
  const { notifications } = useNotifications();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [trackingOrder, setTrackingOrder] = useState<any | null>(null);

  const fetchOrders = useCallback(async () => {
    if (!isAuthenticated || isGuest) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await api.get<any[]>('/api/orders');
      setOrders(Array.isArray(res) ? res : []);
    } catch {
      // keep existing
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAuthenticated, isGuest]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders, notifications.length]);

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
      .map((i: any) => `${i.name} × ${i.quantity} (₹${i.price})`)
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
          <Text style={styles.emptySub}>Track deliveries, OTPs, and order receipts.</Text>
          <TouchableOpacity onPress={logout} style={styles.loginBtn}>
            <Text style={styles.loginBtnText}>Go to Sign In</Text>
          </TouchableOpacity>
        </View>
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
            return (
              <View key={order.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.orderNum}>#{order.orderNumber}</Text>
                  <View
                    style={[
                      styles.statusPill,
                      status === 'delivered'
                        ? { backgroundColor: '#DCFCE7' }
                        : status === 'cancelled'
                        ? { backgroundColor: '#FEE2E2' }
                        : { backgroundColor: '#EFF6FF' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        status === 'delivered'
                          ? { color: COLORS.success }
                          : status === 'cancelled'
                          ? { color: COLORS.danger }
                          : { color: COLORS.shopBlue },
                      ]}
                    >
                      {status.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.dateText}>
                  {new Date(order.createdAt).toLocaleString()} • {String(order.type || 'shop').replace(/_/g, ' ')}
                </Text>

                {(order.items || []).map((it: any) => (
                  <Text key={it.id} style={styles.itemLine} numberOfLines={1}>
                    • {it.name} × {it.quantity} — ₹{Number(it.price * it.quantity).toLocaleString('en-IN')}
                  </Text>
                ))}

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
                    <TouchableOpacity
                      onPress={() => setTrackingOrder(order)}
                      style={styles.trackBtn}
                    >
                      <MapPin size={13} color={COLORS.navy} />
                      <Text style={styles.trackText}>Track</Text>
                    </TouchableOpacity>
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
        onRequestClose={() => setTrackingOrder(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalTop}>
              <Text style={styles.modalTitle}>Tracking #{trackingOrder?.orderNumber}</Text>
              <TouchableOpacity onPress={() => setTrackingOrder(null)}>
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>

            <View style={styles.stageList}>
              {TRACK_STAGES.map((st, idx) => {
                const curStatus = String(trackingOrder?.status || 'placed').toLowerCase();
                const curIdx = TRACK_STAGES.indexOf(curStatus);
                const done = curIdx >= idx || curStatus === 'delivered';
                return (
                  <View key={st} style={styles.stageRow}>
                    <CheckCircle2
                      size={18}
                      color={done ? COLORS.quickGreen : '#CBD5E1'}
                    />
                    <Text style={[styles.stageLabel, done && { color: COLORS.graphite, fontWeight: '800' }]}>
                      {st.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                  </View>
                );
              })}
            </View>

            {trackingOrder?.delivery?.deliveryOtp ? (
              <View style={styles.otpBanner}>
                <Text style={styles.otpText}>
                  Share OTP {trackingOrder.delivery.deliveryOtp} with Rider / Technician
                </Text>
              </View>
            ) : null}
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
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNum: { fontSize: 14.5, fontWeight: '900', color: COLORS.navy },
  statusPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '900' },
  dateText: { fontSize: 11, color: COLORS.slate, marginTop: 4, marginBottom: 8 },
  itemLine: { fontSize: 12.5, color: COLORS.graphite, marginBottom: 2 },
  otpBanner: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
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
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  modalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  stageList: { gap: 14 },
  stageRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stageLabel: { fontSize: 13, fontWeight: '600', color: COLORS.slate },
});
