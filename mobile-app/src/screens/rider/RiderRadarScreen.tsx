import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  ActivityIndicator,
  RefreshControl,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Location from 'expo-location';
import { Radio, MapPin, Store, LogOut, CheckCircle2, Clock } from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

export const RiderRadarScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, logout } = useAuth();
  const { notifications, showInAppBanner } = useNotifications();

  const [isOnline, setIsOnline] = useState(true);
  const [isApproved, setIsApproved] = useState<boolean>(true);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadRadar = useCallback(async () => {
    try {
      const [profRes, feedRes] = await Promise.all([
        api.get<any>('/api/rider/profile').catch(() => null),
        api.get<any>('/api/rider/broadcast-feed').catch(() => ({ deliveries: [] })),
      ]);
      if (profRes?.profile) {
        setIsOnline(profRes.profile.isOnline !== false);
        setIsApproved(profRes.profile.isApproved !== false);
      }
      setDeliveries(Array.isArray(feedRes?.deliveries) ? feedRes.deliveries : []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRadar();
  }, [loadRadar, notifications.length]);

  const handleToggleOnline = async (nextVal: boolean) => {
    setIsOnline(nextVal);
    try {
      let coords: { currentLat?: number; currentLng?: number } = {};
      if (nextVal) {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.granted) {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
          if (pos?.coords) {
            coords = { currentLat: pos.coords.latitude, currentLng: pos.coords.longitude };
          }
        }
      }
      await api.patch('/api/rider/profile/status', { isOnline: nextVal, ...coords });
      loadRadar();
    } catch (err: any) {
      Alert.alert('Status Error', err?.message || 'Could not update online status.');
    }
  };

  const handleAccept = async (deliveryId: string) => {
    setActingId(deliveryId);
    try {
      await api.post(`/api/rider/orders/${deliveryId}/accept`, {});
      showInAppBanner({
        title: 'Job Accepted!',
        body: 'Head to the Active tab to navigate and complete delivery.',
        type: 'radar',
      });
      navigation.navigate('Active');
    } catch (err: any) {
      Alert.alert('Could Not Accept', err?.message || 'Job may already be claimed.');
      loadRadar();
    } finally {
      setActingId(null);
    }
  };

  const handleDecline = async (deliveryId: string) => {
    setActingId(deliveryId);
    try {
      await api.post(`/api/rider/orders/${deliveryId}/decline`, {});
      setDeliveries((prev) => prev.filter((d) => d.id !== deliveryId));
    } catch {
      // ignore
    } finally {
      setActingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.riderName}>{user?.name || 'Rider Partner'}</Text>
          <View style={styles.statusMeta}>
            {isApproved ? (
              <View style={styles.approvedPill}>
                <CheckCircle2 size={11} color={COLORS.success} />
                <Text style={styles.approvedText}>KYC Verified</Text>
              </View>
            ) : (
              <View style={styles.pendingPill}>
                <Clock size={11} color={COLORS.warning} />
                <Text style={styles.pendingText}>Pending Approval</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.topRight}>
          <View style={styles.onlineSwitch}>
            <Text style={[styles.onlineLabel, { color: isOnline ? COLORS.quickGreen : COLORS.slate }]}>
              {isOnline ? 'ONLINE' : 'OFFLINE'}
            </Text>
            <Switch
              value={isOnline}
              onValueChange={handleToggleOnline}
              trackColor={{ false: '#CBD5E1', true: '#BBF7D0' }}
              thumbColor={isOnline ? COLORS.quickGreen : '#64748B'}
            />
          </View>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
            <LogOut size={15} color={COLORS.danger} />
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
              loadRadar();
            }}
          />
        }
      >
        <View style={styles.radarBanner}>
          <Radio size={20} color={COLORS.white} />
          <View style={{ flex: 1 }}>
            <Text style={styles.radarTitle}>Live Dispatch Radar</Text>
            <Text style={styles.radarSub}>
              {isOnline
                ? 'Listening for Quick 10-Min & Doorstep Service orders nearby'
                : 'Go ONLINE above to start receiving nearby jobs'}
            </Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.quickOrange} style={{ marginTop: 40 }} />
        ) : !isOnline ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>You are Currently Offline</Text>
            <Text style={styles.emptySub}>Toggle the switch above to ONLINE to see dispatches.</Text>
          </View>
        ) : deliveries.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No Active Broadcasts Right Now</Text>
            <Text style={styles.emptySub}>Pull down to refresh or keep the app open for live radar alerts.</Text>
          </View>
        ) : (
          deliveries.map((d) => {
            const ord = d.order || {};
            const vendor = ord.vendor || {};
            return (
              <View key={d.id} style={styles.jobCard}>
                <View style={styles.jobTop}>
                  <Text style={styles.orderNum}>Order #{ord.orderNumber || d.id.slice(-6)}</Text>
                  <View style={styles.feeBadge}>
                    <Text style={styles.feeText}>
                      Payout ₹{Number(d.deliveryFee || 50)} • Order ₹{Number(ord.total || 0)}
                    </Text>
                  </View>
                </View>

                <View style={styles.locRow}>
                  <Store size={14} color={COLORS.quickOrange} />
                  <Text style={styles.locText} numberOfLines={2}>
                    Pickup: {vendor.businessName || d.pickupName || 'Store'} ({vendor.city || ''})
                  </Text>
                </View>

                <View style={styles.locRow}>
                  <MapPin size={14} color={COLORS.shopBlue} />
                  <Text style={styles.locText} numberOfLines={2}>
                    Drop: {d.dropoffAddress || ord.deliveryLine1 || 'Customer Doorstep'}
                  </Text>
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    disabled={actingId === d.id}
                    onPress={() => handleDecline(d.id)}
                    style={styles.declineBtn}
                  >
                    <Text style={styles.declineText}>Decline</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={actingId === d.id}
                    onPress={() => handleAccept(d.id)}
                    style={styles.acceptBtn}
                  >
                    <Text style={styles.acceptText}>
                      {actingId === d.id ? 'Accepting...' : 'Accept Job'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  riderName: { fontSize: 15.5, fontWeight: '900', color: COLORS.graphite },
  statusMeta: { flexDirection: 'row', marginTop: 3 },
  approvedPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  approvedText: { fontSize: 11, fontWeight: '700', color: COLORS.success },
  pendingPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pendingText: { fontSize: 11, fontWeight: '700', color: COLORS.warning },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  onlineSwitch: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  onlineLabel: { fontSize: 10.5, fontWeight: '900' },
  logoutBtn: {
    padding: 8,
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
  },
  body: { padding: 14, gap: 12, paddingBottom: 28 },
  radarBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 16,
    padding: 14,
  },
  radarTitle: { color: COLORS.white, fontSize: 15, fontWeight: '900' },
  radarSub: { color: 'rgba(255,255,255,0.9)', fontSize: 11.5, marginTop: 2 },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.graphite },
  emptySub: { fontSize: 12, color: COLORS.slate, textAlign: 'center', marginTop: 5 },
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
  feeBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  feeText: { fontSize: 11, fontWeight: '800', color: COLORS.quickGreen },
  locRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  locText: { fontSize: 12.5, color: COLORS.slate, flex: 1 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  declineBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  declineText: { fontSize: 13, fontWeight: '800', color: COLORS.slate },
  acceptBtn: {
    flex: 2,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  acceptText: { fontSize: 13.5, fontWeight: '900', color: COLORS.white },
});
