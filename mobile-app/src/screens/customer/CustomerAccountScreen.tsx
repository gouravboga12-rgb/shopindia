import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  Modal,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Bell, LogOut, MapPin, Plus, Headphones, Check } from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

export const CustomerAccountScreen: React.FC = () => {
  const { user, isAuthenticated, isGuest, logout } = useAuth();
  const { expoPushToken, notifications, unreadCount, markAllRead, sendTestPush, showInAppBanner } =
    useNotifications();

  const [serverNotifs, setServerNotifs] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Add address modal
  const [addrModal, setAddrModal] = useState(false);
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('Hyderabad');
  const [stateName, setStateName] = useState('Telangana');
  const [pincode, setPincode] = useState('500060');

  // Support ticket form
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  const loadAccount = useCallback(async () => {
    if (!isAuthenticated || isGuest) {
      setRefreshing(false);
      return;
    }
    try {
      const [notifRes, addrRes] = await Promise.all([
        api.get<any>('/api/customer/notifications').catch(() => ({ notifications: [] })),
        api.get<any>('/api/customer/addresses').catch(() => ({ addresses: [] })),
      ]);
      setServerNotifs(notifRes?.notifications || []);
      setAddresses(addrRes?.addresses || []);
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, isGuest]);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  const handleMarkAllRead = async () => {
    markAllRead();
    if (isAuthenticated && !isGuest) {
      await api.post('/api/customer/notifications/read-all', {}).catch(() => {});
      loadAccount();
    }
  };

  const handleSaveAddress = async () => {
    if (!line1.trim() || pincode.trim().length !== 6) {
      Alert.alert('Invalid Address', 'Please enter house/street address and a 6-digit pincode.');
      return;
    }
    try {
      await api.post('/api/customer/addresses', {
        label,
        fullName: user?.name || 'Customer',
        mobile: user?.phone || '9999999999',
        line1: line1.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
      });
      setAddrModal(false);
      setLine1('');
      loadAccount();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save address.');
    }
  };

  const handleSendTicket = async () => {
    if (!subject.trim() || !message.trim()) {
      Alert.alert('Required', 'Please enter both issue subject and details.');
      return;
    }
    setSendingTicket(true);
    try {
      await api.post('/api/support/tickets', {
        subject: subject.trim(),
        message: message.trim(),
        name: user?.name,
        email: user?.email,
        phone: user?.phone,
      });
      setSubject('');
      setMessage('');
      showInAppBanner({
        title: 'Support Ticket Created',
        body: 'Our support specialist has received your message.',
      });
    } catch (err: any) {
      Alert.alert('Support Error', err?.message || 'Could not submit ticket.');
    } finally {
      setSendingTicket(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.name}>{isGuest ? 'Guest Shopper' : user?.name || 'Customer'}</Text>
          <Text style={styles.sub}>
            {isGuest ? 'Sign in for full orders & notifications' : `${user?.email || ''} ${user?.phone ? `• ${user.phone}` : ''}`}
          </Text>
        </View>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <LogOut size={15} color={COLORS.danger} />
          <Text style={styles.logoutText}>{isGuest ? 'Sign In' : 'Switch / Logout'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadAccount();
            }}
          />
        }
      >
        {/* Notifications & Push Diagnostics */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={styles.rowTitle}>
              <Bell size={16} color={COLORS.navy} />
              <Text style={styles.cardTitle}>Notifications & Push Alerts ({unreadCount})</Text>
            </View>
            <TouchableOpacity onPress={handleMarkAllRead}>
              <Text style={styles.linkText}>Mark read</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.pushStatus}>
            External Push: {expoPushToken ? 'Registered ✓' : isGuest ? 'Sign in required' : 'Emulator / Pending'}
          </Text>

          {!isGuest && (
            <View style={styles.btnRow}>
              <TouchableOpacity
                onPress={() =>
                  showInAppBanner({
                    title: 'ShopIndia Live Alert',
                    body: 'In-app notification banner verified!',
                  })
                }
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Test In-App Alert</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  sendTestPush().catch((e) => Alert.alert('Push Notice', e?.message || 'Register on a physical device to receive external push.'))
                }
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>Send External Push</Text>
              </TouchableOpacity>
            </View>
          )}

          {[...notifications, ...serverNotifs].slice(0, 6).map((n, idx) => (
            <View key={n.id || `n-${idx}`} style={styles.notifRow}>
              <Text style={styles.notifTitle}>{n.title || 'Update'}</Text>
              <Text style={styles.notifBody}>{n.body || n.message || ''}</Text>
            </View>
          ))}
        </View>

        {/* Saved Addresses */}
        {!isGuest && (
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.rowTitle}>
                <MapPin size={16} color={COLORS.shopBlue} />
                <Text style={styles.cardTitle}>Saved Addresses ({addresses.length})</Text>
              </View>
              <TouchableOpacity onPress={() => setAddrModal(true)} style={styles.addSmall}>
                <Plus size={14} color={COLORS.navy} />
                <Text style={styles.linkText}>Add</Text>
              </TouchableOpacity>
            </View>
            {addresses.map((a) => (
              <View key={a.id} style={styles.addrItem}>
                <View style={styles.rowTitle}>
                  <Text style={styles.addrLabel}>{a.label || 'Home'}</Text>
                  {a.isDefault && <Check size={13} color={COLORS.quickGreen} />}
                </View>
                <Text style={styles.addrText}>
                  {a.line1}, {a.city} - {a.pincode}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Support Center */}
        <View style={styles.card}>
          <View style={styles.rowTitle}>
            <Headphones size={16} color={COLORS.quickGreen} />
            <Text style={styles.cardTitle}>Customer Support</Text>
          </View>
          <TextInput
            value={subject}
            onChangeText={setSubject}
            placeholder="Issue Subject (e.g. Order status, refund)"
            style={styles.input}
          />
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Describe your issue..."
            multiline
            numberOfLines={3}
            style={[styles.input, { height: 78, textAlignVertical: 'top' }]}
          />
          <TouchableOpacity
            disabled={sendingTicket}
            onPress={handleSendTicket}
            style={[styles.primaryBtn, { marginTop: 10 }, sendingTicket && { opacity: 0.6 }]}
          >
            <Text style={styles.primaryBtnText}>
              {sendingTicket ? 'Submitting...' : 'Submit Support Ticket'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Add Address Modal */}
      <Modal visible={addrModal} transparent animationType="fade" onRequestClose={() => setAddrModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Delivery Address</Text>
            <TextInput value={label} onChangeText={setLabel} placeholder="Label (Home / Work)" style={styles.input} />
            <TextInput value={line1} onChangeText={setLine1} placeholder="House / Street / Area" style={styles.input} />
            <TextInput value={city} onChangeText={setCity} placeholder="City" style={styles.input} />
            <TextInput value={stateName} onChangeText={setStateName} placeholder="State" style={styles.input} />
            <TextInput
              value={pincode}
              onChangeText={setPincode}
              placeholder="6-digit Pincode"
              keyboardType="number-pad"
              maxLength={6}
              style={styles.input}
            />
            <View style={[styles.btnRow, { marginTop: 14 }]}>
              <TouchableOpacity onPress={() => setAddrModal(false)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveAddress} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Save Address</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  name: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  sub: { fontSize: 11.5, color: COLORS.slate, marginTop: 2 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  logoutText: { fontSize: 11.5, fontWeight: '800', color: COLORS.danger },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  linkText: { fontSize: 12, fontWeight: '800', color: COLORS.shopBlue },
  addSmall: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  pushStatus: { fontSize: 12, color: COLORS.slate, marginBottom: 10 },
  btnRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  primaryBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.navy, fontSize: 12.5, fontWeight: '800' },
  notifRow: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    marginTop: 8,
  },
  notifTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  notifBody: { fontSize: 11.5, color: COLORS.slate, marginTop: 2 },
  addrItem: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    marginTop: 8,
  },
  addrLabel: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  addrText: { fontSize: 12, color: COLORS.slate, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    marginTop: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 18 },
  modalTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite, marginBottom: 6 },
});
