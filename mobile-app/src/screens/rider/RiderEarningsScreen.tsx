import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Wallet, Bell, IndianRupee, LogOut } from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

export const RiderEarningsScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const { expoPushToken, sendTestPush, showInAppBanner } = useNotifications();

  const [wallet, setWallet] = useState<any>(null);
  const [codStatus, setCodStatus] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [amount, setAmount] = useState('');
  const [upiId, setUpiId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [wRes, cRes] = await Promise.all([
        api.get<any>('/api/rider/wallet').catch(() => null),
        api.get<any>('/api/rider/cod/status').catch(() => null),
      ]);
      if (wRes) setWallet(wRes);
      if (cRes) setCodStatus(cRes);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleWithdraw = async () => {
    const val = parseFloat(amount);
    if (!val || val <= 0 || !upiId.includes('@')) {
      Alert.alert('Invalid Request', 'Enter a valid withdrawal amount and UPI ID (e.g. mobile@upi).');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/api/rider/wallet/payout-request', {
        amount: val,
        method: 'upi',
        upiId: upiId.trim(),
      });
      setAmount('');
      showInAppBanner({
        title: 'Withdrawal Submitted',
        body: `₹${val} payout request sent for admin processing.`,
      });
      loadData();
    } catch (err: any) {
      Alert.alert('Withdrawal Error', err?.message || 'Unable to submit payout request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Earnings & COD Float</Text>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <LogOut size={15} color={COLORS.danger} />
          <Text style={styles.logoutText}>Switch</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
          />
        }
      >
        <View style={styles.balanceRow}>
          <View style={[styles.statCard, { backgroundColor: COLORS.navy }]}>
            <Wallet size={18} color="#93C5FD" />
            <Text style={styles.statLabelLight}>Wallet Balance</Text>
            <Text style={styles.statValLight}>
              ₹{Number(wallet?.walletBalance || 0).toLocaleString('en-IN')}
            </Text>
            <Text style={styles.statSubLight}>
              {wallet?.totalDeliveries || 0} completed jobs
            </Text>
          </View>

          <View style={styles.statCard}>
            <IndianRupee size={18} color={COLORS.quickOrange} />
            <Text style={styles.statLabel}>COD Cash Float</Text>
            <Text style={styles.statVal}>
              ₹{Number(codStatus?.floatAmount || 0).toLocaleString('en-IN')}
            </Text>
            <Text style={styles.statSub}>
              Limit ₹{Number(codStatus?.floatLimit || 5000).toLocaleString('en-IN')}
            </Text>
          </View>
        </View>

        {/* Withdraw to UPI */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Request UPI Withdrawal</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="Amount (₹)"
            keyboardType="numeric"
            style={styles.input}
          />
          <TextInput
            value={upiId}
            onChangeText={setUpiId}
            placeholder="UPI ID (e.g. 9876543210@ybl)"
            autoCapitalize="none"
            style={styles.input}
          />
          <TouchableOpacity
            disabled={submitting}
            onPress={handleWithdraw}
            style={[styles.primaryBtn, submitting && { opacity: 0.6 }]}
          >
            <Text style={styles.primaryBtnText}>
              {submitting ? 'Submitting...' : 'Request Payout'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Push Notifications Diagnostics */}
        <View style={styles.card}>
          <View style={styles.rowTitle}>
            <Bell size={16} color={COLORS.quickOrange} />
            <Text style={styles.cardTitle}>Radar & Push Alerts</Text>
          </View>
          <Text style={styles.pushMeta}>
            Partner: {user?.name || ''} • Push Token:{' '}
            {expoPushToken ? 'Registered ✓' : 'Emulator / Pending'}
          </Text>
          <TouchableOpacity
            onPress={() =>
              sendTestPush().catch((e) => Alert.alert('Push Info', e?.message || 'Test on physical phone.'))
            }
            style={[styles.primaryBtn, { backgroundColor: COLORS.quickOrange }]}
          >
            <Text style={styles.primaryBtnText}>Send External Test Push</Text>
          </TouchableOpacity>
        </View>

        {/* Recent Earnings */}
        {(wallet?.recentEarnings || []).length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Recent Completed Deliveries</Text>
            {wallet.recentEarnings.map((e: any) => (
              <View key={e.id} style={styles.histRow}>
                <Text style={styles.histTitle} numberOfLines={1}>
                  {e.pickupName || 'Order'} → {e.dropoffName || 'Customer'}
                </Text>
                <Text style={styles.histAmt}>+₹{Number(e.deliveryFee || 0)}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  logoutText: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  balanceRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  statLabelLight: { color: 'rgba(255,255,255,0.75)', fontSize: 11.5, fontWeight: '700' },
  statValLight: { color: COLORS.white, fontSize: 22, fontWeight: '900' },
  statSubLight: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  statLabel: { color: COLORS.slate, fontSize: 11.5, fontWeight: '700' },
  statVal: { color: COLORS.graphite, fontSize: 22, fontWeight: '900' },
  statSub: { color: COLORS.slate, fontSize: 11 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  primaryBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
  pushMeta: { fontSize: 12, color: COLORS.slate },
  histRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
  },
  histTitle: { fontSize: 12.5, color: COLORS.graphite, flex: 1, marginRight: 8 },
  histAmt: { fontSize: 13, fontWeight: '900', color: COLORS.quickGreen },
});
