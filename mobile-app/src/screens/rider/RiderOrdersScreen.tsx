import React, { useState, useEffect, useCallback } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PackageCheck, Banknote, Calendar } from 'lucide-react-native';
import { api } from '../../api/client';
import { useRider } from '../../context/RiderContext';
import { COLORS } from '../../constants/theme';

type OrdersSubTab = 'trips' | 'cod_history' | 'scheduled_services';

export const RiderOrdersScreen: React.FC = () => {
  const { startServiceJob } = useRider();
  const [subTab, setSubTab] = useState<OrdersSubTab>('trips');
  const [trips, setTrips] = useState<any[]>([]);
  const [codHistory, setCodHistory] = useState<any[]>([]);
  const [scheduledServices, setScheduledServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [hRes, codRes, schRes] = await Promise.all([
        api.get<any>('/api/rider/orders/history').catch(() => ({ deliveries: [] })),
        api.get<any>('/api/rider/cod/history').catch(() => ({ history: [] })),
        api.get<any>('/api/rider/orders/scheduled-services').catch(() => ({ services: [] })),
      ]);
      setTrips(hRes?.deliveries || hRes?.orders || (Array.isArray(hRes) ? hRes : []));
      setCodHistory(codRes?.remittances || codRes?.history || []);
      setScheduledServices(schRes?.services || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCancelService = (deliveryId: string) => {
    Alert.alert('Cancel Appointment?', 'Release this scheduled service back to nearby technicians?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Release Job',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.post(`/api/rider/orders/${deliveryId}/cancel-service`, {});
            loadAll();
          } catch (err: any) {
            Alert.alert('Notice', err?.message || 'Unable to cancel scheduled appointment.');
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Deliveries & Roster</Text>
        <View style={styles.tabsRow}>
          <TouchableOpacity
            onPress={() => setSubTab('trips')}
            style={[styles.tabPill, subTab === 'trips' && styles.tabPillActive]}
          >
            <PackageCheck size={13} color={subTab === 'trips' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'trips' && { color: COLORS.white }]}>Trips</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('cod_history')}
            style={[styles.tabPill, subTab === 'cod_history' && styles.tabPillActive]}
          >
            <Banknote size={13} color={subTab === 'cod_history' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'cod_history' && { color: COLORS.white }]}>COD</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setSubTab('scheduled_services')}
            style={[styles.tabPill, subTab === 'scheduled_services' && styles.tabPillActive]}
          >
            <Calendar size={13} color={subTab === 'scheduled_services' ? COLORS.white : COLORS.slate} />
            <Text style={[styles.tabText, subTab === 'scheduled_services' && { color: COLORS.white }]}>
              Services ({scheduledServices.length})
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
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.quickOrange} style={{ marginTop: 40 }} />
        ) : subTab === 'trips' ? (
          trips.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No Completed Trips Yet</Text>
            </View>
          ) : (
            trips.map((t: any) => (
              <View key={t.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>#{t.order?.orderNumber || t.id.slice(-6)}</Text>
                  <Text style={styles.fee}>+₹{Number(t.deliveryFee || 0)}</Text>
                </View>
                <Text style={styles.sub}>
                  {t.pickupName || 'Store'} → {t.dropoffAddress || 'Customer'}
                </Text>
                <Text style={styles.meta}>
                  {String(t.status || '').toUpperCase()} • {new Date(t.createdAt).toLocaleDateString()}
                </Text>
              </View>
            ))
          )
        ) : subTab === 'cod_history' ? (
          codHistory.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No COD Remittances Recorded</Text>
            </View>
          ) : (
            codHistory.map((c: any) => (
              <View key={c.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>₹{Number(c.amount || 0).toLocaleString('en-IN')}</Text>
                  <Text style={styles.status}>{String(c.status || 'pending').toUpperCase()}</Text>
                </View>
                <Text style={styles.sub}>Mode: {c.clearanceMode || 'razorpay'}</Text>
                <Text style={styles.meta}>{new Date(c.createdAt).toLocaleString()}</Text>
              </View>
            ))
          )
        ) : scheduledServices.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No Upcoming Service Appointments</Text>
          </View>
        ) : (
          scheduledServices.map((s: any) => (
            <View key={s.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.title}>#{s.order?.orderNumber}</Text>
                <Text style={styles.fee}>₹{Number(s.deliveryFee || 0)}</Text>
              </View>
              <Text style={styles.sub}>{s.dropoffAddress || s.order?.deliveryLine1}</Text>
              <Text style={styles.meta}>{s.order?.notes || 'Scheduled Visit'}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity
                  onPress={() => handleCancelService(s.id)}
                  style={styles.cancelSvcBtn}
                >
                  <Text style={styles.cancelSvcText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => startServiceJob(s.id)}
                  style={[styles.startBtn, { flex: 1, marginTop: 0 }]}
                >
                  <Text style={styles.startText}>Start Travel Now</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>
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
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite, marginBottom: 10 },
  tabsRow: { flexDirection: 'row', gap: 8 },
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
  tabText: { fontSize: 12, fontWeight: '800', color: COLORS.slate },
  body: { padding: 14, gap: 10, paddingBottom: 28 },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.slate },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  fee: { fontSize: 14, fontWeight: '900', color: COLORS.quickGreen },
  status: { fontSize: 11, fontWeight: '900', color: COLORS.shopBlue },
  sub: { fontSize: 12.5, color: COLORS.graphite },
  meta: { fontSize: 11, color: COLORS.slate },
  startBtn: {
    marginTop: 8,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  startText: { color: COLORS.white, fontSize: 12.5, fontWeight: '900' },
  cancelSvcBtn: {
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    justifyContent: 'center',
  },
  cancelSvcText: { color: COLORS.danger, fontSize: 12.5, fontWeight: '800' },
});
