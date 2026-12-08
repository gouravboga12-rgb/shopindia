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
import { Wallet, IndianRupee } from 'lucide-react-native';
import { api } from '../../api/client';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

export const RiderWalletScreen: React.FC = () => {
  const { showInAppBanner } = useNotifications();
  const [wallet, setWallet] = useState<any>(null);
  const [codStatus, setCodStatus] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [amount, setAmount] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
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
    if (!val || val <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid payout amount.');
      return;
    }
    if (method === 'upi' && !upiId.includes('@')) {
      Alert.alert('Invalid UPI ID', 'Enter a valid UPI ID (e.g. mobile@upi).');
      return;
    }
    if (method === 'bank' && (!bankAccountNumber.trim() || !ifscCode.trim())) {
      Alert.alert('Bank Details Missing', 'Enter both Account Number and IFSC code.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/api/rider/wallet/payout-request', {
        amount: val,
        method,
        upiId: method === 'upi' ? upiId.trim() : undefined,
        bankAccountNumber: method === 'bank' ? bankAccountNumber.trim() : undefined,
        ifscCode: method === 'bank' ? ifscCode.trim().toUpperCase() : undefined,
      });
      setAmount('');
      showInAppBanner({
        title: 'Payout Request Submitted',
        body: `₹${val} payout sent to Admin approval.`,
      });
      loadData();
    } catch (err: any) {
      Alert.alert('Payout Error', err?.message || 'Unable to submit payout request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestHubHandover = async () => {
    try {
      await api.post('/api/rider/cod/request-physical-handover', {});
      showInAppBanner({
        title: 'Hub Cash Handover Requested',
        body: 'Visit your branch office to clear COD cash float.',
      });
      loadData();
    } catch (err: any) {
      Alert.alert('COD Notice', err?.message || 'Unable to request hub handover.');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Wallet & COD Settlement</Text>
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
            <Text style={styles.statSubLight}>{wallet?.totalDeliveries || 0} completed trips</Text>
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

        {Number(codStatus?.floatAmount || 0) > 0 && (
          <TouchableOpacity onPress={handleRequestHubHandover} style={styles.hubBtn}>
            <Text style={styles.hubBtnText}>Submit Cash Float to Regional Hub</Text>
          </TouchableOpacity>
        )}

        {/* Withdraw Form */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Request Earnings Payout</Text>
          <View style={styles.modeRow}>
            <TouchableOpacity
              onPress={() => setMethod('upi')}
              style={[styles.modePill, method === 'upi' && styles.modePillActive]}
            >
              <Text style={[styles.modeText, method === 'upi' && { color: COLORS.white }]}>UPI</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setMethod('bank')}
              style={[styles.modePill, method === 'bank' && styles.modePillActive]}
            >
              <Text style={[styles.modeText, method === 'bank' && { color: COLORS.white }]}>
                Bank Transfer
              </Text>
            </TouchableOpacity>
          </View>

          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="Withdrawal Amount (₹)"
            keyboardType="numeric"
            style={styles.input}
          />

          {method === 'upi' ? (
            <TextInput
              value={upiId}
              onChangeText={setUpiId}
              placeholder="UPI ID (e.g. 9876543210@ybl)"
              autoCapitalize="none"
              style={styles.input}
            />
          ) : (
            <>
              <TextInput
                value={bankAccountNumber}
                onChangeText={setBankAccountNumber}
                placeholder="Bank Account Number"
                keyboardType="number-pad"
                style={styles.input}
              />
              <TextInput
                value={ifscCode}
                onChangeText={setIfscCode}
                placeholder="IFSC Code"
                autoCapitalize="characters"
                style={styles.input}
              />
            </>
          )}

          <TouchableOpacity
            disabled={submitting}
            onPress={handleWithdraw}
            style={[styles.primaryBtn, submitting && { opacity: 0.6 }]}
          >
            <Text style={styles.primaryBtnText}>
              {submitting ? 'Submitting...' : 'Submit Payout Request'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Payout History */}
        {(wallet?.payouts || []).length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Payout History</Text>
            {wallet.payouts.map((p: any) => (
              <View key={p.id} style={styles.histRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.histTitle}>₹{Number(p.amount || 0).toLocaleString('en-IN')}</Text>
                  <Text style={styles.histSub}>{p.bankAccountNumber || 'UPI'}</Text>
                </View>
                <Text style={styles.histStatus}>{String(p.status || 'pending').toUpperCase()}</Text>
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
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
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
  hubBtn: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  hubBtnText: { fontSize: 13, fontWeight: '800', color: COLORS.quickOrange },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  modePillActive: { backgroundColor: COLORS.navy },
  modeText: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  primaryBtn: { backgroundColor: COLORS.navy, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  primaryBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
  },
  histTitle: { fontSize: 14, fontWeight: '900', color: COLORS.graphite },
  histSub: { fontSize: 11.5, color: COLORS.slate },
  histStatus: { fontSize: 11, fontWeight: '900', color: COLORS.shopBlue },
});
