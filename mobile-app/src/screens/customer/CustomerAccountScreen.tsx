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
  Image,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import {
  Bell,
  LogOut,
  MapPin,
  Plus,
  Headphones,
  Check,
  Heart,
  UserCheck,
  Trash2,
  LayoutDashboard,
  Lock,
  Camera,
  Package,
  ChevronRight,
  Eye,
  EyeOff,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { useCart } from '../../context/CartContext';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { isValidPhone } from '../../utils/phone';
import { COLORS } from '../../constants/theme';

type AccountSection = 'profile' | 'overview' | 'wishlist' | 'addresses' | 'notifications' | 'support';

export const CustomerAccountScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user, isAuthenticated, isGuest, logout, updateAuthUser } = useAuth();
  const {
    notifications,
    serverNotifications,
    unreadCount,
    markAllRead,
    refreshNotifications,
    showInAppBanner,
  } = useNotifications();
  const { addToCart, clearCart } = useCart();

  const handleSignOut = () => {
    clearCart();
    logout();
  };

  const [section, setSection] = useState<AccountSection>(
    route.params?.initialSection || 'profile'
  );
  const [serverNotifs, setServerNotifs] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [wishlist, setWishlist] = useState<any[]>([]);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [ordersCount, setOrdersCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Profile form
  const [profName, setProfName] = useState(user?.name || '');
  const [profPhone, setProfPhone] = useState(user?.phone || '');
  const [profAvatar, setProfAvatar] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Add address modal
  const [addrModal, setAddrModal] = useState(false);
  const [label, setLabel] = useState('Home');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('Hyderabad');
  const [stateName, setStateName] = useState('Telangana');
  const [pincode, setPincode] = useState('500060');

  // Support ticket
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  useEffect(() => {
    if (route.params?.initialSection) {
      setSection(route.params.initialSection);
    }
  }, [route.params?.initialSection]);

  const loadAccount = useCallback(async () => {
    if (!isAuthenticated || isGuest) {
      setServerNotifs([]);
      setAddresses([]);
      setWishlist([]);
      setRecentOrders([]);
      setOrdersCount(0);
      setRefreshing(false);
      return;
    }
    try {
      const [profRes, notifRes, addrRes, wishRes, ordersRes] = await Promise.all([
        api.get<any>('/api/customer/profile').catch(() => null),
        api.get<any>('/api/customer/notifications').catch(() => ({ notifications: [] })),
        api.get<any>('/api/customer/addresses').catch(() => ({ addresses: [] })),
        api.get<any>('/api/customer/wishlist').catch(() => ({ wishlist: [] })),
        api.get<any[]>('/api/orders').catch(() => []),
      ]);

      if (profRes?.user) {
        if (profRes.user.name) setProfName(profRes.user.name);
        if (profRes.user.phone !== undefined) setProfPhone(profRes.user.phone || '');
        if (profRes.user.avatar) setProfAvatar(profRes.user.avatar);
      }

      setServerNotifs(notifRes?.notifications || []);
      setAddresses(addrRes?.addresses || []);
      const wList = Array.isArray(wishRes?.wishlist)
        ? wishRes.wishlist
        : Array.isArray(wishRes)
        ? wishRes
        : [];
      setWishlist(wList);

      const ordList = Array.isArray(ordersRes)
        ? ordersRes
        : Array.isArray((ordersRes as any)?.orders)
        ? (ordersRes as any).orders
        : [];
      setOrdersCount(ordList.length);
      setRecentOrders(ordList.slice(0, 3));
    } finally {
      setRefreshing(false);
    }
  }, [isAuthenticated, isGuest]);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  const handlePickAvatar = async () => {
    if (isGuest || !isAuthenticated) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Allow gallery access to update your profile photo.');
      return;
    }
    const pick = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.55,
      base64: true,
    });
    if (pick.canceled || !pick.assets?.[0]?.base64) return;
    const asset = pick.assets[0];
    const dataUri = `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`;
    setProfAvatar(dataUri);
    try {
      await api.put('/api/customer/profile', { avatar: dataUri });
      showInAppBanner({ title: 'Avatar Updated', body: 'Your profile photo has been saved.' });
    } catch (err: any) {
      Alert.alert('Upload Error', err?.message || 'Could not update profile photo.');
    }
  };

  const handleMarkAllRead = async () => {
    markAllRead();
    if (isAuthenticated && !isGuest) {
      await api.post('/api/customer/notifications/read-all', {}).catch(() => {});
      await refreshNotifications();
      loadAccount();
    }
  };

  const handleDeleteAddress = (addrId: string) => {
    Alert.alert('Delete Address?', 'Remove this saved delivery address?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setAddresses((prev) => prev.filter((a) => a.id !== addrId));
          await api.delete(`/api/customer/addresses/${addrId}`).catch(() => {});
        },
      },
    ]);
  };

  const handleSaveAddress = async () => {
    if (!line1.trim() || pincode.trim().length !== 6) {
      Alert.alert('Invalid Address', 'Please enter house/street address and a 6-digit pincode.');
      return;
    }
    try {
      await api.post('/api/customer/addresses', {
        label,
        fullName: profName || user?.name || 'Customer',
        mobile: profPhone || user?.phone || '9999999999',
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

  const handleRemoveWishlist = async (productId: string) => {
    setWishlist((prev) =>
      prev.filter((it) => (it.productId || it.product?.id || it.id) !== productId)
    );
    await api.delete(`/api/customer/wishlist/${productId}`).catch(() => {});
  };

  const handleSaveProfile = async () => {
    if (!profName.trim()) {
      Alert.alert('Required', 'Full name cannot be empty.');
      return;
    }
    if (profPhone.trim() && !isValidPhone(profPhone.trim())) {
      Alert.alert('Invalid Phone Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setSavingProfile(true);
    try {
      await api.put('/api/customer/profile', {
        name: profName.trim(),
        phone: profPhone.trim(),
      });
      await updateAuthUser({
        name: profName.trim(),
        phone: profPhone.trim(),
      });
      showInAppBanner({ title: 'Profile Updated', body: 'Your personal details have been saved.' });
      loadAccount();
    } catch (err: any) {
      Alert.alert('Profile Error', err?.message || 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword || newPassword.length < 6) {
      Alert.alert('Invalid Password', 'Enter current password and a new password (min 6 chars).');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Mismatch', 'New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await api.post('/api/customer/profile/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showInAppBanner({ title: 'Password Updated', body: 'Your password was changed cleanly.' });
    } catch (err: any) {
      Alert.alert('Password Error', err?.message || 'Current password incorrect.');
    } finally {
      setSavingPassword(false);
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
        name: profName || user?.name,
        email: user?.email,
        phone: profPhone || user?.phone,
      });
      setSubject('');
      setMessage('');
      showInAppBanner({
        title: 'Support Ticket Created',
        body: 'Our support team received your inquiry.',
      });
    } catch (err: any) {
      Alert.alert('Support Error', err?.message || 'Could not submit ticket.');
    } finally {
      setSendingTicket(false);
    }
  };

  const MENU_TABS: Array<{ id: AccountSection; label: string; icon: React.ComponentType<any> }> = [
    { id: 'profile', label: 'Profile', icon: UserCheck },
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'wishlist', label: `Wishlist (${wishlist.length})`, icon: Heart },
    { id: 'addresses', label: `Addresses (${addresses.length})`, icon: MapPin },
    { id: 'notifications', label: `Alerts (${unreadCount})`, icon: Bell },
    { id: 'support', label: 'Support', icon: Headphones },
  ];

  const effectiveServerNotifs = serverNotifs.length > 0 ? serverNotifs : serverNotifications;
  const allAlerts = [...notifications, ...effectiveServerNotifs];
  const displayName = isGuest ? 'Guest Shopper' : profName || user?.name || 'Customer';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Profile Identity Top Header matching Website DashboardSidebar + ProfileSettings */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={handlePickAvatar} style={styles.avatarWrap}>
          {profAvatar ? (
            <Image source={{ uri: profAvatar }} style={styles.avatarImg} />
          ) : (
            <Text style={styles.avatarInitial}>
              {displayName.charAt(0).toUpperCase()}
            </Text>
          )}
          {!isGuest && (
            <View style={styles.camBadge}>
              <Camera size={10} color={COLORS.white} />
            </View>
          )}
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {isGuest
              ? 'Sign in for full orders & profile settings'
              : `${user?.email || ''}${profPhone ? ` • ${profPhone}` : ''}`}
          </Text>
        </View>

        <TouchableOpacity onPress={handleSignOut} style={styles.logoutBtn}>
          <LogOut size={14} color={COLORS.danger} />
          <Text style={styles.logoutText}>{isGuest ? 'Sign In' : 'Logout'}</Text>
        </TouchableOpacity>
      </View>

      {/* Website Dashboard Menu Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.menuBar}
        contentContainerStyle={styles.menuRow}
      >
        {MENU_TABS.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => setSection(t.id)}
              style={[styles.menuPill, active && styles.menuPillActive]}
            >
              <Icon size={14} color={active ? COLORS.white : COLORS.navy} />
              <Text style={[styles.menuText, active && { color: COLORS.white }]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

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
        {/* PROFILE TAB (Default) */}
        {section === 'profile' && (
          isGuest || !isAuthenticated ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Sign In to Manage Profile</Text>
              <Text style={styles.emptyMini}>
                Access your saved addresses, wishlist, password security, and orders.
              </Text>
              <TouchableOpacity onPress={logout} style={[styles.primaryBtn, { marginTop: 12 }]}>
                <Text style={styles.primaryBtnText}>Sign In / Create Account</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.statsRow}>
                <TouchableOpacity onPress={() => navigation.navigate('Orders')} style={styles.statCard}>
                  <Text style={styles.statNum}>{ordersCount}</Text>
                  <Text style={styles.statLbl}>Orders</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSection('wishlist')} style={styles.statCard}>
                  <Text style={styles.statNum}>{wishlist.length}</Text>
                  <Text style={styles.statLbl}>Wishlist</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSection('addresses')} style={styles.statCard}>
                  <Text style={styles.statNum}>{addresses.length}</Text>
                  <Text style={styles.statLbl}>Addresses</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <View style={styles.rowTitle}>
                  <UserCheck size={16} color={COLORS.shopBlue} />
                  <Text style={styles.cardTitle}>Personal Information</Text>
                </View>

                <Text style={styles.fieldLabel}>Full Name</Text>
                <TextInput
                  value={profName}
                  onChangeText={setProfName}
                  placeholder="Full Name"
                  style={styles.input}
                />

                <Text style={styles.fieldLabel}>Email Address</Text>
                <TextInput
                  value={user?.email || ''}
                  editable={false}
                  style={[styles.input, { color: COLORS.slate, backgroundColor: '#F1F5F9' }]}
                />

                <Text style={styles.fieldLabel}>Mobile Number</Text>
                <TextInput
                  value={profPhone}
                  onChangeText={setProfPhone}
                  placeholder="10-digit mobile number"
                  keyboardType="phone-pad"
                  style={styles.input}
                />

                <TouchableOpacity
                  disabled={savingProfile}
                  onPress={handleSaveProfile}
                  style={[styles.primaryBtn, { marginTop: 14 }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.rowTitle}>
                    <Lock size={16} color={COLORS.navy} />
                    <Text style={styles.cardTitle}>Change Password & Security</Text>
                  </View>
                  <TouchableOpacity onPress={() => setShowPass((v) => !v)}>
                    {showPass ? (
                      <EyeOff size={16} color={COLORS.slate} />
                    ) : (
                      <Eye size={16} color={COLORS.slate} />
                    )}
                  </TouchableOpacity>
                </View>

                <TextInput
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  placeholder="Current Password"
                  secureTextEntry={!showPass}
                  style={styles.input}
                />
                <TextInput
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="New Password (min 6 characters)"
                  secureTextEntry={!showPass}
                  style={styles.input}
                />
                <TextInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Confirm New Password"
                  secureTextEntry={!showPass}
                  style={styles.input}
                />

                <TouchableOpacity
                  disabled={savingPassword}
                  onPress={handleChangePassword}
                  style={[styles.secondaryBtn, { marginTop: 12 }]}
                >
                  <Text style={styles.secondaryBtnText}>
                    {savingPassword ? 'Updating...' : 'Update Password'}
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity onPress={handleSignOut} style={styles.signOutCardBtn}>
                <LogOut size={16} color={COLORS.danger} />
                <Text style={styles.signOutCardText}>Logout / Switch Portal</Text>
              </TouchableOpacity>
            </>
          )
        )}

        {/* OVERVIEW TAB matching Website Overview.tsx */}
        {section === 'overview' && (
          <>
            <View style={styles.welcomeBanner}>
              <Text style={styles.welcomeTitle}>
                Welcome back, {displayName.split(' ')[0]}!
              </Text>
              <Text style={styles.welcomeSub}>
                Manage your orders, track deliveries, and discover curated products.
              </Text>
            </View>

            <View style={styles.statsRow}>
              <TouchableOpacity onPress={() => navigation.navigate('Orders')} style={styles.statCard}>
                <Text style={styles.statNum}>{ordersCount}</Text>
                <Text style={styles.statLbl}>Orders</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSection('wishlist')} style={styles.statCard}>
                <Text style={styles.statNum}>{wishlist.length}</Text>
                <Text style={styles.statLbl}>Wishlist</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSection('addresses')} style={styles.statCard}>
                <Text style={styles.statNum}>{addresses.length}</Text>
                <Text style={styles.statLbl}>Addresses</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.rowTitle}>
                  <Package size={16} color={COLORS.shopBlue} />
                  <Text style={styles.cardTitle}>Recent Orders</Text>
                </View>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Orders')}
                  style={styles.linkRow}
                >
                  <Text style={styles.linkText}>View all</Text>
                  <ChevronRight size={13} color={COLORS.shopBlue} />
                </TouchableOpacity>
              </View>
              {recentOrders.length === 0 ? (
                <Text style={styles.emptyMini}>
                  No orders placed yet. Head to ShopIndia to start shopping.
                </Text>
              ) : (
                recentOrders.map((o) => (
                  <TouchableOpacity
                    key={o.id}
                    onPress={() => navigation.navigate('Orders')}
                    style={styles.miniOrderRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.notifTitle} numberOfLines={1}>
                        #{o.orderNumber} • ₹{Number(o.total || 0).toLocaleString('en-IN')}
                      </Text>
                      <Text style={styles.notifBody}>
                        {String(o.status || 'placed').replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                    <ChevronRight size={15} color={COLORS.slate} />
                  </TouchableOpacity>
                ))
              )}
            </View>

            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.rowTitle}>
                  <Bell size={16} color={COLORS.navy} />
                  <Text style={styles.cardTitle}>Recent Alerts ({unreadCount})</Text>
                </View>
                <TouchableOpacity onPress={() => setSection('notifications')} style={styles.linkRow}>
                  <Text style={styles.linkText}>View all</Text>
                  <ChevronRight size={13} color={COLORS.shopBlue} />
                </TouchableOpacity>
              </View>
              {allAlerts.length === 0 ? (
                <Text style={styles.emptyMini}>No notifications yet.</Text>
              ) : (
                allAlerts.slice(0, 3).map((n, idx) => (
                  <View key={n.id || `ov-n-${idx}`} style={styles.notifRow}>
                    <Text style={styles.notifTitle}>{n.title || 'Update'}</Text>
                    <Text style={styles.notifBody} numberOfLines={1}>
                      {n.body || n.message || ''}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}

        {/* WISHLIST TAB */}
        {section === 'wishlist' && !isGuest && (
          <View style={styles.card}>
            <View style={styles.rowTitle}>
              <Heart size={16} color={COLORS.danger} />
              <Text style={styles.cardTitle}>Saved Wishlist ({wishlist.length})</Text>
            </View>
            {wishlist.length === 0 ? (
              <Text style={styles.emptyMini}>Tap the heart icon on products to save them here.</Text>
            ) : (
              wishlist.map((w: any) => {
                const prod = w.product || w;
                const pid = w.productId || prod.id;
                return (
                  <View key={pid} style={styles.wishRow}>
                    <Image
                      source={{ uri: resolveImageUrl(prod.images?.[0]?.url || prod.image) }}
                      style={styles.wishImg}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.wishTitle} numberOfLines={1}>
                        {prod.name || prod.title}
                      </Text>
                      <Text style={styles.wishPrice}>
                        ₹{Number(prod.price || 0).toLocaleString('en-IN')}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        addToCart({
                          id: pid,
                          title: prod.name || prod.title,
                          price: prod.price,
                          originalPrice: prod.mrp || prod.price,
                          image: prod.images?.[0]?.url || prod.image || '',
                          vertical: 'shop',
                          rating: 4.5,
                          ratingCount: 0,
                        })
                      }
                      style={styles.moveCartBtn}
                    >
                      <Text style={styles.moveCartText}>+ Cart</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleRemoveWishlist(pid)}>
                      <Trash2 size={15} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* ADDRESSES TAB */}
        {section === 'addresses' && !isGuest && (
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
            {addresses.length === 0 ? (
              <Text style={styles.emptyMini}>No saved delivery addresses yet.</Text>
            ) : (
              addresses.map((a) => (
                <View key={a.id} style={styles.addrItemRow}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.rowTitle}>
                      <Text style={styles.addrLabel}>{a.label || 'Home'}</Text>
                      {a.isDefault && <Check size={13} color={COLORS.quickGreen} />}
                    </View>
                    <Text style={styles.addrText}>
                      {a.line1}, {a.city} - {a.pincode}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => handleDeleteAddress(a.id)} style={{ padding: 6 }}>
                    <Trash2 size={15} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}

        {/* ALERTS TAB (Clean Notifications List — No Dev Push Buttons) */}
        {section === 'notifications' && (
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <View style={styles.rowTitle}>
                <Bell size={16} color={COLORS.navy} />
                <Text style={styles.cardTitle}>Alerts & Order Updates ({unreadCount})</Text>
              </View>
              {allAlerts.length > 0 && (
                <TouchableOpacity onPress={handleMarkAllRead}>
                  <Text style={styles.linkText}>Mark all read</Text>
                </TouchableOpacity>
              )}
            </View>
            {allAlerts.length === 0 ? (
              <Text style={styles.emptyMini}>You have no notifications yet.</Text>
            ) : (
              allAlerts.slice(0, 20).map((n, idx) => (
                <View key={n.id || `n-${idx}`} style={styles.notifRow}>
                  <Text style={styles.notifTitle}>{n.title || 'Update'}</Text>
                  <Text style={styles.notifBody}>{n.body || n.message || ''}</Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* SUPPORT TAB */}
        {section === 'support' && (
          <View style={styles.card}>
            <View style={styles.rowTitle}>
              <Headphones size={16} color={COLORS.quickGreen} />
              <Text style={styles.cardTitle}>Support Center</Text>
            </View>
            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="Issue Subject"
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
        )}
      </ScrollView>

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
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: '100%', height: '100%', borderRadius: 23 },
  avatarInitial: { fontSize: 18, fontWeight: '900', color: COLORS.shopBlue },
  camBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.shopBlue,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  name: { fontSize: 15.5, fontWeight: '900', color: COLORS.graphite },
  sub: { fontSize: 11, color: COLORS.slate, marginTop: 2 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  logoutText: { fontSize: 11.5, fontWeight: '800', color: COLORS.danger },
  menuBar: { flexGrow: 0, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  menuRow: { paddingHorizontal: 12, paddingVertical: 10, gap: 8, alignItems: 'center' },
  menuPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 38,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
  },
  menuPillActive: { backgroundColor: COLORS.navy },
  menuText: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, lineHeight: 16, includeFontPadding: false },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  welcomeBanner: {
    backgroundColor: COLORS.navy,
    borderRadius: 18,
    padding: 18,
  },
  welcomeTitle: { fontSize: 18, fontWeight: '900', color: COLORS.white },
  welcomeSub: { fontSize: 12, color: '#BFDBFE', marginTop: 4 },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statNum: { fontSize: 20, fontWeight: '900', color: COLORS.navy },
  statLbl: { fontSize: 11, fontWeight: '700', color: COLORS.slate, marginTop: 2 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  linkText: { fontSize: 12, fontWeight: '800', color: COLORS.shopBlue },
  addSmall: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  fieldLabel: { fontSize: 11.5, fontWeight: '800', color: COLORS.slate, marginTop: 10 },
  btnRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  primaryBtn: { flex: 1, backgroundColor: COLORS.navy, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  primaryBtnText: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
  secondaryBtn: { flex: 1, borderWidth: 1, borderColor: COLORS.navy, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  secondaryBtnText: { color: COLORS.navy, fontSize: 12.5, fontWeight: '800' },
  signOutCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 12,
  },
  signOutCardText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  miniOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  notifRow: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8, marginTop: 8 },
  notifTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  notifBody: { fontSize: 11.5, color: COLORS.slate, marginTop: 2 },
  emptyMini: { fontSize: 12, color: COLORS.slate, marginTop: 8 },
  wishRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 10,
  },
  wishImg: { width: 44, height: 44, borderRadius: 8, backgroundColor: '#F8FAFC' },
  wishTitle: { fontSize: 13, fontWeight: '700', color: COLORS.graphite },
  wishPrice: { fontSize: 12.5, fontWeight: '900', color: COLORS.navy },
  moveCartBtn: { backgroundColor: '#EFF6FF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  moveCartText: { fontSize: 11.5, fontWeight: '800', color: COLORS.shopBlue },
  addrItem: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8, marginTop: 8 },
  addrItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
    marginTop: 6,
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 18 },
  modalTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite, marginBottom: 6 },
});
