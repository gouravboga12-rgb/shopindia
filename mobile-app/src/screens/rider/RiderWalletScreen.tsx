import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { io } from 'socket.io-client';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  Banknote,
  Building,
  RefreshCw,
  Smartphone,
  Wallet,
} from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

const PAGE_SIZE = 5;
const DATE_FILTER_OPTIONS: Array<{ id: 'all' | 'today' | 'yesterday' | '7d' | '30d'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
];

export const RiderWalletScreen: React.FC = () => {
  const { user } = useAuth();
  const { profile, refreshData } = useRider();
  const { showInAppBanner } = useNotifications();
  const [wallet, setWallet] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [dateRange, setDateRange] = useState<'all' | 'today' | 'yesterday' | '7d' | '30d'>('all');
  const [payoutsList, setPayoutsList] = useState<any[]>([]);
  const [totalPayouts, setTotalPayouts] = useState(0);
  const [hasMorePayouts, setHasMorePayouts] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingFilter, setLoadingFilter] = useState(false);

  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [amount, setAmount] = useState('');
  const [upiId, setUpiId] = useState(profile?.upiId || '');
  const [bankAccountNumber, setBankAccountNumber] = useState(profile?.accountNumber || '');
  const [ifscCode, setIfscCode] = useState(profile?.ifsc || '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (profile?.upiId && !upiId) setUpiId(profile.upiId);
    if (profile?.accountNumber && !bankAccountNumber) setBankAccountNumber(profile.accountNumber);
    if (profile?.ifsc && !ifscCode) setIfscCode(profile.ifsc);
  }, [profile, upiId, bankAccountNumber, ifscCode]);

  const loadData = useCallback(
    async (
      nextRange: 'all' | 'today' | 'yesterday' | '7d' | '30d' = dateRange,
      append = false,
      currentLen = 0
    ) => {
      if (append) setLoadingMore(true);
      else setLoadingFilter(true);
      try {
        const offset = append ? currentLen : 0;
        const wRes = await api
          .get<any>(`/api/rider/wallet?range=${nextRange}&limit=${PAGE_SIZE}&offset=${offset}`)
          .catch(() => null);
        if (wRes) {
          setWallet(wRes);
          const incoming: any[] = Array.isArray(wRes.payouts) ? wRes.payouts : [];
          setTotalPayouts(Number(wRes.totalPayouts ?? incoming.length));
          setHasMorePayouts(Boolean(wRes.hasMore));
          if (append) {
            setPayoutsList((prev) => {
              const seen = new Set(prev.map((x) => x.id));
              return [...prev, ...incoming.filter((x) => !seen.has(x.id))];
            });
          } else {
            setPayoutsList(incoming);
          }
        }
        if (!append) await refreshData();
      } finally {
        setRefreshing(false);
        setLoadingMore(false);
        setLoadingFilter(false);
      }
    },
    [refreshData, dateRange]
  );

  useEffect(() => {
    loadData('all', false, 0);
  }, []);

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

  const effectiveBalance = Number(wallet?.walletBalance ?? profile?.walletBalance ?? 0);
  const pendingPayoutTotal = Number(wallet?.pendingPayoutTotal ?? 0);
  const withdrawableBalance =
    wallet?.withdrawableBalance != null
      ? Number(wallet.withdrawableBalance)
      : Math.max(0, effectiveBalance);
  const pocketCash = Number(profile?.codCashFloat ?? 0);
  const isNegative = effectiveBalance < 0;
  const payouts: any[] = payoutsList;

  const handleWithdraw = async () => {
    if (effectiveBalance <= 0) {
      Alert.alert(
        'Balance Offset Active',
        'Withdrawal is available only when your net wallet balance is positive.'
      );
      return;
    }
    if (withdrawableBalance <= 0 && pendingPayoutTotal > 0) {
      Alert.alert(
        'Withdrawal Already Pending',
        `Your ₹${pendingPayoutTotal.toLocaleString('en-IN')} withdrawal request is currently pending admin approval.`
      );
      return;
    }
    const val = parseFloat(amount);
    if (!val || val <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid payout amount.');
      return;
    }
    if (val > withdrawableBalance) {
      Alert.alert(
        'Insufficient Available Balance',
        pendingPayoutTotal > 0
          ? `₹${pendingPayoutTotal.toLocaleString('en-IN')} is pending approval. You can withdraw up to ₹${withdrawableBalance.toFixed(2)}.`
          : `Withdrawal exceeds your available balance of ₹${withdrawableBalance.toFixed(2)}.`
      );
      return;
    }
    if (method === 'upi' && !upiId.trim().includes('@')) {
      Alert.alert('Invalid UPI ID', 'Enter a valid UPI ID (e.g. mobile@upi).');
      return;
    }
    if (method === 'bank' && (!bankAccountNumber.trim() || !ifscCode.trim())) {
      Alert.alert('Bank Details Missing', 'Enter both Account Number and IFSC code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post<any>('/api/rider/wallet/payout-request', {
        amount: val,
        method,
        upiId: method === 'upi' ? upiId.trim() : undefined,
        bankAccountNumber: method === 'bank' ? bankAccountNumber.trim() : undefined,
        ifscCode: method === 'bank' ? ifscCode.trim().toUpperCase() : undefined,
      });
      setAmount('');
      showInAppBanner({
        title: 'Payout Request Submitted',
        body: res?.message || `₹${val} payout request sent for settlement.`,
      });
      loadData();
    } catch (err: any) {
      Alert.alert('Payout Error', err?.message || 'Unable to submit payout request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Wallet & Withdrawals</Text>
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
        {/* SECTION 1: UNIFIED NET WALLET BALANCE CARD (Matches Website RiderWallet.tsx) */}
        <View style={styles.card}>
          <View style={styles.rowGap}>
            <View style={[styles.iconBox, { backgroundColor: isNegative ? '#FFFBEB' : '#ECFDF5' }]}>
              <Wallet size={17} color={isNegative ? '#D97706' : '#059669'} />
            </View>
            <Text style={[styles.kicker, { color: isNegative ? '#B45309' : '#047857' }]}>
              {isNegative ? 'NET WALLET AUTO-OFFSET BALANCE' : 'TOTAL AVAILABLE EARNINGS'}
            </Text>
          </View>

          <Text style={[styles.bigBalance, isNegative && { color: '#D97706' }]}>
            {isNegative
              ? `-₹${Math.abs(Math.round(effectiveBalance)).toLocaleString('en-IN')}`
              : `₹${Math.round(effectiveBalance).toLocaleString('en-IN')}`}
          </Text>

          <Text style={styles.subNote}>
            {isNegative
              ? `You hold ₹${Math.round(pocketCash).toLocaleString('en-IN')} customer cash in pocket. Upcoming trip fees automatically recover this balance.`
              : 'Available balance can be withdrawn instantly to your bank account or UPI.'}
          </Text>

          {!isNegative && pendingPayoutTotal > 0 && (
            <View style={styles.negWarnBox}>
              <AlertCircle size={14} color="#B45309" />
              <Text style={styles.negWarnTxt}>
                ₹{pendingPayoutTotal.toLocaleString('en-IN')} pending approval • ₹{withdrawableBalance.toFixed(2)} available to withdraw
              </Text>
            </View>
          )}

          <View style={styles.tripsFooterCard}>
            <Text style={styles.tripsFooterLbl}>Lifetime Completed Trips</Text>
            <Text style={styles.tripsFooterVal}>
              {wallet?.totalDeliveries || profile?.totalDeliveries || 0} Deliveries
            </Text>
          </View>

          {(Number(wallet?.orderTripsCount || 0) > 0 || Number(wallet?.serviceTripsCount || 0) > 0) && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={[styles.tripsFooterCard, { flex: 1, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }]}>
                <Text style={[styles.tripsFooterLbl, { fontSize: 10.5 }]}>Delivery Orders</Text>
                <Text style={[styles.tripsFooterVal, { fontSize: 13 }]}>
                  ₹{Math.round(Number(wallet?.orderEarningsTotal || 0)).toLocaleString('en-IN')} ({Number(wallet?.orderTripsCount || 0)})
                </Text>
              </View>
              <View style={[styles.tripsFooterCard, { flex: 1, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }]}>
                <Text style={[styles.tripsFooterLbl, { fontSize: 10.5 }]}>Doorstep Services</Text>
                <Text style={[styles.tripsFooterVal, { fontSize: 13 }]}>
                  ₹{Math.round(Number(wallet?.serviceEarningsTotal || 0)).toLocaleString('en-IN')} ({Number(wallet?.serviceTripsCount || 0)})
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* SECTION 2: OFFLINE CASH KEPT IN POCKET (AUTO-OFFSET, NO REMITTANCE NEEDED) */}
        {pocketCash > 0 && (
          <View style={styles.pocketCard}>
            <View style={styles.pocketIcon}>
              <Banknote size={20} color={COLORS.white} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={styles.pocketTitle}>
                  Cash in Pocket: ₹{Math.round(pocketCash).toLocaleString('en-IN')}
                </Text>
                <View style={styles.pocketPill}>
                  <Text style={styles.pocketPillTxt}>Kept with Rider</Text>
                </View>
              </View>
              <Text style={styles.pocketSub}>
                All physical cash collected on Cash on Delivery stays with you. No cash submission or online remittance to admin is required.
              </Text>
            </View>
          </View>
        )}

        {/* SECTION 3: INSTANT BANK / UPI WITHDRAWAL FORM */}
        <View style={styles.card}>
          <View style={styles.rowGap}>
            <View style={[styles.iconBox, { backgroundColor: '#FFF7ED' }]}>
              <ArrowDownToLine size={17} color={COLORS.quickOrange} />
            </View>
            <Text style={styles.cardTitle}>Instant Earnings Withdrawal</Text>
          </View>

          {isNegative && (
            <View style={styles.negWarnBox}>
              <AlertTriangle size={15} color="#B45309" />
              <Text style={styles.negWarnTxt}>
                Your net balance is -₹{Math.abs(Math.round(effectiveBalance))}. Complete more delivery trips to earn fees and clear this offset.
              </Text>
            </View>
          )}

          {!isNegative && withdrawableBalance <= 0 && pendingPayoutTotal > 0 && (
            <View style={styles.negWarnBox}>
              <AlertCircle size={15} color="#B45309" />
              <Text style={styles.negWarnTxt}>
                Your ₹{pendingPayoutTotal.toLocaleString('en-IN')} withdrawal request is currently pending admin approval.
              </Text>
            </View>
          )}

          <Text style={styles.inputLbl}>Withdrawal Amount (₹)</Text>
          <TextInput
            editable={withdrawableBalance > 0}
            value={amount}
            onChangeText={setAmount}
            placeholder={withdrawableBalance > 0 ? `Up to ₹${withdrawableBalance.toFixed(2)}` : '0'}
            keyboardType="numeric"
            style={[styles.input, withdrawableBalance <= 0 && { opacity: 0.55 }]}
          />

          <Text style={styles.inputLbl}>Payout Method</Text>
          <View style={styles.modeRow}>
            <TouchableOpacity
              disabled={withdrawableBalance <= 0}
              onPress={() => setMethod('upi')}
              style={[styles.modePill, method === 'upi' && styles.modePillActive]}
            >
              <Smartphone size={14} color={method === 'upi' ? COLORS.quickOrange : COLORS.slate} />
              <Text style={[styles.modeText, method === 'upi' && { color: COLORS.quickOrange }]}>
                UPI Transfer
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={withdrawableBalance <= 0}
              onPress={() => setMethod('bank')}
              style={[styles.modePill, method === 'bank' && styles.modePillActive]}
            >
              <Building size={14} color={method === 'bank' ? COLORS.quickOrange : COLORS.slate} />
              <Text style={[styles.modeText, method === 'bank' && { color: COLORS.quickOrange }]}>
                Bank Account
              </Text>
            </TouchableOpacity>
          </View>

          {method === 'upi' ? (
            <>
              <Text style={styles.inputLbl}>UPI ID (VPA)</Text>
              <TextInput
                editable={withdrawableBalance > 0}
                value={upiId}
                onChangeText={setUpiId}
                placeholder="e.g. mobile@upi or name@okaxis"
                autoCapitalize="none"
                style={[styles.input, withdrawableBalance <= 0 && { opacity: 0.55 }]}
              />
            </>
          ) : (
            <>
              <Text style={styles.inputLbl}>Bank Account Number</Text>
              <TextInput
                editable={withdrawableBalance > 0}
                value={bankAccountNumber}
                onChangeText={setBankAccountNumber}
                placeholder="11-16 digit Account No"
                keyboardType="number-pad"
                style={[styles.input, withdrawableBalance <= 0 && { opacity: 0.55 }]}
              />
              <Text style={styles.inputLbl}>IFSC Code</Text>
              <TextInput
                editable={withdrawableBalance > 0}
                value={ifscCode}
                onChangeText={(t) => setIfscCode(t.toUpperCase())}
                placeholder="HDFC0001234"
                autoCapitalize="characters"
                style={[styles.input, withdrawableBalance <= 0 && { opacity: 0.55 }]}
              />
            </>
          )}

          <TouchableOpacity
            disabled={submitting || withdrawableBalance <= 0}
            onPress={handleWithdraw}
            style={[
              styles.primaryBtn,
              (submitting || withdrawableBalance <= 0) && { opacity: 0.55 },
            ]}
          >
            <Text style={styles.primaryBtnText}>
              {submitting
                ? 'Submitting...'
                : `Submit ${method === 'upi' ? 'UPI' : 'Bank'} Withdrawal Request`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* SECTION 4: WITHDRAWAL HISTORY WITH DAY-WISE FILTER & VIEW MORE */}
        <View style={styles.card}>
          <View style={styles.histHeaderRow}>
            <Text style={styles.histSectionHead}>WITHDRAWAL HISTORY</Text>
            {totalPayouts > 0 && (
              <Text style={styles.histCountTxt}>
                Showing {payouts.length} of {totalPayouts}
              </Text>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            {DATE_FILTER_OPTIONS.map((opt) => {
              const active = dateRange === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  onPress={() => {
                    setDateRange(opt.id);
                    loadData(opt.id, false, 0);
                  }}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipTxt, active && styles.filterChipTxtActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {loadingFilter && payouts.length === 0 ? (
            <View style={styles.emptyHist}>
              <ActivityIndicator size="small" color={COLORS.quickOrange} />
            </View>
          ) : payouts.length === 0 ? (
            <View style={styles.emptyHist}>
              <Text style={styles.histSub}>
                {dateRange === 'all'
                  ? 'No withdrawal requests made yet.'
                  : 'No withdrawals found for this period.'}
              </Text>
            </View>
          ) : (
            payouts.map((p: any) => {
              const st = String(p.status || 'pending').toLowerCase();
              const isDone = st === 'processed' || st === 'completed';
              const isRej = st === 'rejected';
              const isCodSettled = Boolean(
                p.isCodSettled ||
                  String(p.razorpayPayoutId || '').startsWith('COD-SETTLED-') ||
                  String(p.notes || '').includes('COD Cash Auto-Settlement')
              );
              return (
                <View key={p.id} style={styles.histBlock}>
                  <View style={styles.histRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.histTitle}>₹{Number(p.amount || 0).toLocaleString('en-IN')}</Text>
                      <Text style={styles.histSub}>
                        {p.bankAccountNumber?.startsWith('UPI:')
                          ? p.bankAccountNumber
                          : p.bankAccountNumber
                          ? p.bankAccountNumber
                          : 'UPI / Bank Transfer'}
                      </Text>
                      <Text style={styles.histDate}>
                        {new Date(p.createdAt).toLocaleString('en-IN', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        isDone && styles.statusPillDone,
                        isRej && styles.statusPillRej,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillTxt,
                          isDone && { color: '#047857' },
                          isRej && { color: '#BE123C' },
                        ]}
                      >
                        {isDone && isCodSettled ? 'COMPLETED • COD' : st.toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {isDone && isCodSettled ? (
                    <View style={[styles.negWarnBox, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                      <AlertCircle size={14} color="#059669" />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rejHead, { color: '#065F46' }]}>COVERED VIA COD CASH:</Text>
                        <Text style={[styles.negWarnTxt, { color: '#047857' }]}>
                          {String(p.notes || '')
                            .split('\n')
                            .filter((l: string) => l.includes('COD Cash Auto-Settlement'))
                            .slice(-1)[0]
                            ?.replace(/^\[Mode:\s*COD Cash Auto-Settlement\]\s*/i, '') ||
                            'Already settled from collected COD cash — ₹0 Bank/UPI transfer needed.'}
                        </Text>
                      </View>
                    </View>
                  ) : isRej && (p.rejectionReason || p.notes) ? (
                    String(p.rejectionReason || p.notes).toLowerCase().includes('auto-offset') ? (
                      <View style={styles.negWarnBox}>
                        <AlertCircle size={14} color="#B45309" />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.rejHead, { color: '#92400E' }]}>COD AUTO-OFFSET:</Text>
                          <Text style={styles.negWarnTxt}>{p.rejectionReason || p.notes}</Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.rejBox}>
                        <AlertCircle size={14} color="#DC2626" />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rejHead}>REJECTION REASON:</Text>
                          <Text style={styles.rejMsg}>{p.rejectionReason || p.notes}</Text>
                        </View>
                      </View>
                    )
                  ) : !isRej && p.notes && String(p.notes).includes('[COD Auto-Offset]') ? (
                    <View style={styles.negWarnBox}>
                      <AlertCircle size={14} color="#B45309" />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rejHead, { color: '#92400E' }]}>COD AUTO-OFFSET:</Text>
                        <Text style={styles.negWarnTxt}>
                          {String(p.notes)
                            .split('\n')
                            .filter((l: string) => l.includes('[COD Auto-Offset]'))
                            .slice(-1)[0]
                            .replace(/^\[COD Auto-Offset\]:\s*/i, '')}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}

          {hasMorePayouts ? (
            <TouchableOpacity
              disabled={loadingMore}
              onPress={() => loadData(dateRange, true, payouts.length)}
              style={styles.viewMoreBtn}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={COLORS.quickOrange} />
              ) : (
                <Text style={styles.viewMoreTxt}>
                  View More ({Math.max(0, totalPayouts - payouts.length)} remaining)
                </Text>
              )}
            </TouchableOpacity>
          ) : payouts.length > PAGE_SIZE ? (
            <TouchableOpacity
              onPress={() => loadData(dateRange, false, 0)}
              style={styles.viewMoreBtn}
            >
              <Text style={styles.viewMoreTxt}>Show Less</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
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
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  refreshBtn: { padding: 8, backgroundColor: '#F1F5F9', borderRadius: 10 },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBox: { padding: 8, borderRadius: 10 },
  kicker: { fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  bigBalance: { fontSize: 36, fontWeight: '900', color: COLORS.graphite },
  subNote: { fontSize: 12, color: COLORS.slate, lineHeight: 17 },
  tripsFooterCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tripsFooterLbl: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  tripsFooterVal: { fontSize: 14, fontWeight: '900', color: COLORS.graphite },
  pocketCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#FDBA74',
    borderRadius: 18,
    padding: 14,
  },
  pocketIcon: { padding: 10, borderRadius: 12, backgroundColor: COLORS.quickOrange },
  pocketTitle: { fontSize: 14.5, fontWeight: '900', color: '#7C2D12' },
  pocketPill: {
    backgroundColor: '#FDE68A',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  pocketPillTxt: { fontSize: 10, fontWeight: '800', color: '#92400E' },
  pocketSub: { fontSize: 11.5, color: '#78350F', marginTop: 3, lineHeight: 16 },
  cardTitle: { fontSize: 15.5, fontWeight: '900', color: COLORS.graphite },
  negWarnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 11,
    padding: 10,
  },
  negWarnTxt: { flex: 1, fontSize: 11.5, fontWeight: '700', color: '#92400E' },
  inputLbl: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite, marginTop: 2 },
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  modePillActive: { backgroundColor: '#FFF7ED', borderColor: '#FDBA74' },
  modeText: { fontSize: 12.5, fontWeight: '800', color: COLORS.slate },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.graphite,
  },
  primaryBtn: {
    marginTop: 4,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '900' },
  histSectionHead: { fontSize: 11, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.5 },
  emptyHist: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 20,
    alignItems: 'center',
  },
  histBlock: { borderTopWidth: 1, borderTopColor: '#F1F5F9', paddingTop: 10, gap: 6 },
  histRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  histTitle: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  histSub: { fontSize: 12, color: COLORS.slate },
  histDate: { fontSize: 10.5, color: '#94A3B8', marginTop: 1 },
  statusPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
  },
  statusPillDone: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' },
  statusPillRej: { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' },
  statusPillTxt: { fontSize: 10, fontWeight: '900', color: '#B45309' },
  rejBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 10,
    padding: 9,
  },
  rejHead: { fontSize: 10, fontWeight: '900', color: '#9F1239' },
  rejMsg: { fontSize: 11.5, fontWeight: '600', color: '#881337' },
  histHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  histCountTxt: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
  filterRow: { gap: 8, paddingVertical: 4 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  filterChipActive: {
    backgroundColor: '#FFF7ED',
    borderColor: COLORS.quickOrange,
  },
  filterChipTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  filterChipTxtActive: { color: '#C2410C' },
  viewMoreBtn: {
    marginTop: 4,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FED7AA',
    backgroundColor: '#FFF7ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewMoreTxt: { fontSize: 12.5, fontWeight: '800', color: '#C2410C' },
});
