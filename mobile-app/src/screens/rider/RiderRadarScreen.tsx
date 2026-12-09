import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  RefreshControl,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Radar,
  Navigation,
  LogOut,
  CheckCircle2,
  Clock,
  Store,
  MapPin,
  AlertTriangle,
  Calendar,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { ActiveDeliveryView } from './ActiveDeliveryView';
import { COLORS } from '../../constants/theme';

export const RiderRadarScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const {
    profile,
    isOnline,
    locationGranted,
    activeDelivery,
    scheduledDelivery,
    broadcasts,
    requestLocationPrompt,
    toggleOnline,
    syncGpsLocation,
    refreshData,
    acceptOrder,
    declineOrder,
    startServiceJob,
  } = useRider();

  const [refreshing, setRefreshing] = useState(false);
  const [syncingGps, setSyncingGps] = useState(false);
  const [mapTouching, setMapTouching] = useState(false);

  const handleSyncGps = async () => {
    setSyncingGps(true);
    const res = await syncGpsLocation();
    setSyncingGps(false);
    if (res.success) {
      Alert.alert('GPS Synchronized', 'Your live rider coordinates are synced.');
    } else {
      Alert.alert('GPS Error', res.error || 'Enable location services on your phone.');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Sticky RiderHeader Clone */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.riderName}>{user?.name || 'Rider Partner'}</Text>
          <View style={styles.metaRow}>
            {profile?.isApproved !== false ? (
              <View style={styles.badgeOk}>
                <CheckCircle2 size={11} color={COLORS.success} />
                <Text style={styles.badgeOkText}>Verified Partner</Text>
              </View>
            ) : (
              <View style={styles.badgePending}>
                <Clock size={11} color={COLORS.warning} />
                <Text style={styles.badgePendingText}>KYC Pending</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity onPress={handleSyncGps} style={styles.gpsIconBtn}>
            <Navigation size={15} color={syncingGps ? COLORS.quickOrange : COLORS.navy} />
          </TouchableOpacity>
          <View style={styles.switchWrap}>
            <Text style={[styles.onlineTxt, { color: isOnline ? COLORS.quickGreen : COLORS.slate }]}>
              {isOnline ? 'ON' : 'OFF'}
            </Text>
            <Switch
              value={isOnline}
              onValueChange={toggleOnline}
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
        scrollEnabled={!mapTouching || !activeDelivery}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await refreshData();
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

        {/* Quick KPI Row */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>WALLET</Text>
            <Text style={styles.kpiVal}>₹{Number(profile?.walletBalance || 0).toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TRIPS</Text>
            <Text style={styles.kpiVal}>{profile?.totalDeliveries || 0}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>RADIUS</Text>
            <Text style={styles.kpiVal}>{profile?.serviceRadiusKm || 25} km</Text>
          </View>
        </View>

        {/* Imminent Scheduled Service Card */}
        {!activeDelivery && scheduledDelivery && (
          <View style={styles.schedCard}>
            <View style={styles.rowGap}>
              <Calendar size={16} color={COLORS.quickGreen} />
              <Text style={styles.schedTitle}>
                Scheduled Service #{scheduledDelivery.order?.orderNumber}
              </Text>
            </View>
            <Text style={styles.schedAddr}>
              {scheduledDelivery.dropoffAddress || scheduledDelivery.order?.deliveryLine1}
            </Text>
            <TouchableOpacity
              onPress={() => startServiceJob(scheduledDelivery.id)}
              style={styles.startSvcBtn}
            >
              <Text style={styles.startSvcText}>Start Travel Now</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Active Delivery View OR Live Broadcast Radar */}
        {activeDelivery ? (
          <ActiveDeliveryView onMapInteractionChange={setMapTouching} />
        ) : (
          <>
            <View style={styles.radarBanner}>
              <Radar size={20} color={COLORS.white} />
              <View style={{ flex: 1 }}>
                <Text style={styles.radarTitle}>Live Radar Dispatch Feed</Text>
                <Text style={styles.radarSub}>
                  {isOnline
                    ? 'Listening for Quick 10-Min & Doorstep Service jobs nearby'
                    : 'Toggle ON above to receive dispatches'}
                </Text>
              </View>
            </View>

            {!isOnline ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>You are Offline</Text>
                <Text style={styles.emptySub}>Turn the switch ON in the header to go online.</Text>
              </View>
            ) : broadcasts.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Scanning Nearby Stores...</Text>
                <Text style={styles.emptySub}>
                  Incoming orders automatically pop up with a 66s ring & accept button.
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
                        {d.dropoffAddress || ord.deliveryLine1 || 'Customer Doorstep'}
                      </Text>
                    </View>
                    <View style={styles.btnRow}>
                      <TouchableOpacity onPress={() => declineOrder(d.id)} style={styles.declineBtn}>
                        <Text style={styles.declineText}>Decline</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => acceptOrder(d.id)} style={styles.acceptBtn}>
                        <Text style={styles.acceptText}>Accept Job</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  riderName: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  metaRow: { flexDirection: 'row', marginTop: 2 },
  badgeOk: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgeOkText: { fontSize: 11, fontWeight: '700', color: COLORS.success },
  badgePending: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badgePendingText: { fontSize: 11, fontWeight: '700', color: COLORS.warning },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gpsIconBtn: { padding: 8, borderRadius: 10, backgroundColor: '#F1F5F9' },
  switchWrap: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  onlineTxt: { fontSize: 10, fontWeight: '900' },
  logoutBtn: { padding: 8, borderRadius: 10, backgroundColor: '#FEF2F2' },
  body: { padding: 14, gap: 10, paddingBottom: 28 },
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
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiLabel: { fontSize: 9.5, fontWeight: '900', color: COLORS.slate },
  kpiVal: { fontSize: 16, fontWeight: '900', color: COLORS.graphite, marginTop: 2 },
  schedCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  schedTitle: { fontSize: 14, fontWeight: '900', color: '#065F46' },
  schedAddr: { fontSize: 12, color: '#047857' },
  startSvcBtn: {
    marginTop: 4,
    backgroundColor: COLORS.quickGreen,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  startSvcText: { color: COLORS.white, fontWeight: '900', fontSize: 13 },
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
  emptySub: { fontSize: 12, color: COLORS.slate, textAlign: 'center', marginTop: 4 },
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
});
