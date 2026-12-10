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
import { io } from 'socket.io-client';
import { Wallet, IndianRupee, CreditCard, RefreshCw, AlertTriangle } from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import {
  RazorpayCheckoutModal,
  type RazorpaySuccessPayload,
} from '../../components/RazorpayCheckoutModal';
import { COLORS } from '../../constants/theme';

export const RiderWalletScreen: React.FC = () => {
  const { user } = useAuth();
  const { profile, refreshData } = useRider();
  const { showInAppBanner } = useNotifications();
  const [wallet, setWallet] = useState<any>(null);
  const [codStatus, setCodStatus] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [amount, setAmount] = useState('');
  const [upiId, setUpiId] = useState(profile?.upiId || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(profile?.accountNumber || '');
  const [ifscCode, setIfscCode] = useState(profile?.ifsc || '');
  const [submitting, setSubmitting] = useState(false);
  const [remittingOnline, setRemittingOnline] = useState(false);

  const [rzpSession, setRzpSession] = useState<{
    visible: boolean;
    keyId: string;
    orderId: string;
    amount: number;
    currency: string;
    rider: { name?: string; email?: string; phone?: string };
  } | null>(null);

  useEffect(() => {
    if (profile?.upiId && !upiId) setUpiId(profile.upiId);
    if (profile?.accountNumber && !bankAccountNumber) setBankAccountNumber(profile.accountNumber);
    if (profile?.ifsc && !ifscCode) setIfscCode(profile.ifsc);
  }, [profile, upiId, bankAccountNumber, ifscCode]);

  const loadData = useCallback(async () => {
    try {
      const [wRes, cRes] = await Promise.all([
        api.get<any>('/api/rider/wallet').catch(() => null),
        api.get<any>('/api/rider/cod/status').catch(() => null),
      ]);
      if (wRes) setWallet(wRes);
      if (cRes) setCodStatus(cRes);
      await refreshData();
    } finally {
      setRefreshing(false);
    }
  }, [refreshData]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
          riderProfileId: user.riderProfileId || profile?.id,
          token,
        });
      });
      socket.on('wallet:updated', () => loadData());
      socket.on('payout:updated', () => loadData());
    })();

    return () => {
      cancelled = true;
      socket?.disconnect();
    };
  }, [user?.id, user?.riderProfileId, profile?.id, loadData]);

  const effectiveBalance = Number(
    wallet?.walletBalance ?? profile?.walletBalance ?? 0
  );
  const floatAmount = Number(codStatus?.floatAmount ?? profile?.codCashFloat ?? 0);
  const floatLimit = Number(codStatus?.floatLimit ?? 5000);
  const isNegative = effectiveBalance < 0;

  const handleWithdraw = async () => {
    if (effectiveBalance <= 0) {
      Alert.alert(
        'Balance Offset Active',
        'Withdrawal is available only when your net wallet balance is positive.'
      );
      return;
    }
    const val = parseFloat(amount);
    if (!val || val <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid payout amount.');
      return;
    }
    if (val > effectiveBalance) {
      Alert.alert(
        'Insufficient Balance',
        `Withdrawal exceeds your available balance of ₹${Math.floor(effectiveBalance)}.`
      );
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
        body: `₹${val} payout sent for settlement.`,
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

  const handleStartOnlineCodRemittance = async () => {
    setRemittingOnline(true);
    try {
      const res = await api.post<any>('/api/rider/cod/create-razorpay-order', {});
      setRzpSession({
        visible: true,
        keyId: res.keyId,
        orderId: res.orderId,
        amount: res.amount,
        currency: res.currency || 'INR',
        rider: res.rider || {},
      });
    } catch (err: any) {
      Alert.alert('Remittance Error', err?.message || 'Unable to initialize COD Razorpay.');
    } finally {
      setRemittingOnline(false);
    }
  };

  const handleVerifyCodRazorpay = async (payload: RazorpaySuccessPayload) => {
    setRemittingOnline(true);
    try {
      await api.post('/api/rider/cod/verify-razorpay-remittance', {
        razorpayOrderId: payload.razorpay_order_id,
        razorpayPaymentId: payload.razorpay_payment_id,
        razorpaySignature: payload.razorpay_signature,
      });
      showInAppBanner({
        title: 'COD Float Cleared!',
        body: 'Razorpay remittance verified and ledger updated.',
      });
      loadData();
    } catch (err: any) {
      Alert.alert('Verification Failed', err?.message || 'Unable to verify COD remittance.');
    } finally {
      setRemittingOnline(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Wallet & COD Settlement</Text>
        <TouchableOpacity
          onPress={() => {
            setRefreshing(true);
            loadData();
          }}
          style={styles.refreshBtn}
        >
          <RefreshCw size={15} color={COLORS.navy} />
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
        {isNegative && (
          <View style={styles.offsetBanner}>
            <AlertTriangle size={16} color="#B45309" />
            <Text style={styles.offsetTxt}>
              Net wallet offset active (holding ₹{floatAmount.toLocaleString('en-IN')} cash in
              hand). Upcoming fees automatically offset this balance.
            </Text>
          </View>
        )}

        <View style={styles.balanceRow}>
          <View style={[styles.statCard, { backgroundColor: COLORS.navy }]}>
            <Wallet size={18} color="#93C5FD" />
            <Text style={styles.statLabelLight}>Net Wallet Balance</Text>
            <Text style={[styles.statValLight, isNegative && { color: '#FDE047' }]}>
              {isNegative
                ? `-₹${Math.abs(Math.round(effectiveBalance)).toLocaleString('en-IN')}`
                : `₹${Math.round(effectiveBalance).toLocaleString('en-IN')}`}
            </Text>
            <Text style={styles.statSubLight}>
              {wallet?.totalDeliveries || profile?.totalDeliveries || 0} completed trips
            </Text>
          </View>

          <View style={styles.statCard}>
            <IndianRupee size={18} color={COLORS.quickOrange} />
            <Text style={styles.statLabel}>COD Cash Float</Text>
            <Text style={styles.statVal}>₹{floatAmount.toLocaleString('en-IN')}</Text>
            <Text style={styles.statSub}>Limit ₹{floatLimit.toLocaleString('en-IN')}</Text>
          </View>
        </View>

        {floatAmount > 0 && (
          <View style={styles.codActionWrap}>
            <TouchableOpacity
              disabled={remittingOnline}
              onPress={handleStartOnlineCodRemittance}
              style={styles.remitRzpBtn}
            >
              <CreditCard size={15} color={COLORS.white} />
              <Text style={styles.remitRzpTxt}>
                {remittingOnline
                  ? 'Opening Razorpay...'
                  : `Clear ₹${floatAmount.toLocaleString('en-IN')} COD Online via Razorpay`}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleRequestHubHandover} style={styles.hubBtn}>
              <Text style={styles.hubBtnText}>Or Request Hub Cash Handover</Text>
            </TouchableOpacity>
          </View>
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
            disabled={submitting || effectiveBalance <= 0}
            onPress={handleWithdraw}
            style={[
              styles.primaryBtn,
              (submitting || effectiveBalance <= 0) && { opacity: 0.55 },
            ]}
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
                  <Text style={styles.histTitle}>
                    ₹{Number(p.amount || 0).toLocaleString('en-IN')}
                  </Text>
                  <Text style={styles.histSub}>{p.bankAccountNumber || p.notes || 'UPI'}</Text>
                </View>
                <Text style={styles.histStatus}>{String(p.status || 'pending').toUpperCase()}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {rzpSession && (
        <RazorpayCheckoutModal
          visible={rzpSession.visible}
          keyId={rzpSession.keyId}
          razorpayOrderId={rzpSession.orderId}
          amount={rzpSession.amount}
          currency={rzpSession.currency}
          description="ShopIndia Rider COD Cash Remittance"
          themeColor={COLORS.quickOrange}
          prefill={{
            name: rzpSession.rider.name || user?.name,
            email: rzpSession.rider.email || user?.email,
            contact: rzpSession.rider.phone || user?.phone,
          }}
          onSuccess={(payload) => {
            setRzpSession(null);
            handleVerifyCodRazorpay(payload);
          }}
          onDismiss={() => setRzpSession(null)}
          onError={(msg) => {
            setRzpSession(null);
            Alert.alert('Remittance Cancelled', msg || 'COD Razorpay remittance cancelled.');
          }}
        />
      )}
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
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  refreshBtn: { padding: 7, backgroundColor: '#F1F5F9', borderRadius: 10 },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  offsetBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 11,
  },
  offsetTxt: { flex: 1, fontSize: 12, fontWeight: '700', color: '#92400E' },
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
  codActionWrap: { gap: 8 },
  remitRzpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 13,
  },
  remitRzpTxt: { fontSize: 13, fontWeight: '900', color: COLORS.white },
  hubBtn: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  hubBtnText: { fontSize: 12.5, fontWeight: '800', color: COLORS.quickOrange },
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
    marginTop: 4,
  },
  histTitle: { fontSize: 13.5, fontWeight: '900', color: COLORS.graphite },
  histSub: { fontSize: 11, color: COLORS.slate },
  histStatus: { fontSize: 10.5, fontWeight: '900', color: COLORS.shopBlue },
});
