import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Home,
  LayoutGrid,
  ListOrdered,
  ShoppingCart,
  User,
  Bell,
  LogOut,
  Package,
  Wallet,
  Radio,
  Store,
  Truck,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { PortalHubLoginScreen } from '../screens/auth/PortalHubLoginScreen';
import { COLORS, PORTAL_META } from '../constants/theme';
import type { PortalRole } from '../types';

const Tab = createBottomTabNavigator();

const PortalPlaceholderScreen: React.FC<{
  portal: PortalRole;
  screenName: string;
}> = ({ portal, screenName }) => {
  const { user, isGuest, logout } = useAuth();
  const { unreadCount, sendTestPush, showInAppBanner, expoPushToken } = useNotifications();
  const meta = PORTAL_META[portal];

  return (
    <SafeAreaView style={styles.screenSafe}>
      <View style={styles.topBar}>
        <View>
          <Text style={styles.topPortal}>{meta.title}</Text>
          <Text style={styles.topUser}>
            {isGuest ? 'Guest Shopper' : `${user?.name || 'User'} (${user?.email || ''})`}
          </Text>
        </View>
        <View style={styles.topActions}>
          <TouchableOpacity
            onPress={() =>
              showInAppBanner({
                title: `${meta.title} Alert`,
                body: `Live in-app notification active (${unreadCount} unread).`,
              })
            }
            style={styles.iconBtn}
          >
            <Bell size={18} color={COLORS.navy} />
          </TouchableOpacity>
          <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
            <LogOut size={15} color={COLORS.danger} />
            <Text style={styles.logoutText}>Switch</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.centerBox}>
        <View style={[styles.pill, { backgroundColor: meta.bgTint }]}>
          <Text style={[styles.pillText, { color: meta.accent }]}>{screenName}</Text>
        </View>
        <Text style={styles.readyTitle}>{screenName} Ready</Text>
        <Text style={styles.readySub}>
          Authenticated to {meta.title}. Push Token:{' '}
          {expoPushToken ? 'Registered' : isGuest ? 'Guest Mode' : 'Emulator / Pending'}
        </Text>

        {!isGuest && (
          <TouchableOpacity
            onPress={() => sendTestPush().catch(() => {})}
            style={[styles.testPushBtn, { backgroundColor: meta.accent }]}
          >
            <Text style={styles.testPushText}>Send External Test Push</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
};

const CustomerTabs = () => (
  <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: COLORS.shopBlue }}>
    <Tab.Screen
      name="Home"
      options={{ tabBarIcon: ({ color, size }) => <Home size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="customer" screenName="Storefront (Shop / Quick / Services)" />}
    </Tab.Screen>
    <Tab.Screen
      name="Category"
      options={{ tabBarIcon: ({ color, size }) => <LayoutGrid size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="customer" screenName="Categories" />}
    </Tab.Screen>
    <Tab.Screen
      name="Orders"
      options={{ tabBarIcon: ({ color, size }) => <ListOrdered size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="customer" screenName="Orders & Tracking" />}
    </Tab.Screen>
    <Tab.Screen
      name="Cart"
      options={{ tabBarIcon: ({ color, size }) => <ShoppingCart size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="customer" screenName="Shopping Cart & Checkout" />}
    </Tab.Screen>
    <Tab.Screen
      name="Account"
      options={{ tabBarIcon: ({ color, size }) => <User size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="customer" screenName="Account & Support" />}
    </Tab.Screen>
  </Tab.Navigator>
);

const VendorTabs = () => (
  <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: COLORS.quickGreen }}>
    <Tab.Screen
      name="Overview"
      options={{ tabBarIcon: ({ color, size }) => <Home size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="vendor" screenName="Vendor Overview" />}
    </Tab.Screen>
    <Tab.Screen
      name="Products"
      options={{ tabBarIcon: ({ color, size }) => <Package size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="vendor" screenName="Products & Stock" />}
    </Tab.Screen>
    <Tab.Screen
      name="Orders"
      options={{ tabBarIcon: ({ color, size }) => <ListOrdered size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="vendor" screenName="Orders Fulfillment" />}
    </Tab.Screen>
    <Tab.Screen
      name="Wallet"
      options={{ tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="vendor" screenName="Wallet & Payouts" />}
    </Tab.Screen>
  </Tab.Navigator>
);

const RiderTabs = () => (
  <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: COLORS.quickOrange }}>
    <Tab.Screen
      name="Radar"
      options={{ tabBarIcon: ({ color, size }) => <Radio size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="rider" screenName="Live Radar" />}
    </Tab.Screen>
    <Tab.Screen
      name="Orders"
      options={{ tabBarIcon: ({ color, size }) => <Truck size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="rider" screenName="Active Jobs & Roster" />}
    </Tab.Screen>
    <Tab.Screen
      name="Earnings"
      options={{ tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="rider" screenName="Earnings & COD Float" />}
    </Tab.Screen>
  </Tab.Navigator>
);

const RegionalAdminTabs = () => (
  <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: '#7C3AED' }}>
    <Tab.Screen
      name="Dashboard"
      options={{ tabBarIcon: ({ color, size }) => <Home size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="regional_admin" screenName="Regional Dashboard" />}
    </Tab.Screen>
    <Tab.Screen
      name="Vendors"
      options={{ tabBarIcon: ({ color, size }) => <Store size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="regional_admin" screenName="Local Vendors" />}
    </Tab.Screen>
    <Tab.Screen
      name="Orders"
      options={{ tabBarIcon: ({ color, size }) => <ListOrdered size={size} color={color} /> }}
    >
      {() => <PortalPlaceholderScreen portal="regional_admin" screenName="Branch Orders" />}
    </Tab.Screen>
  </Tab.Navigator>
);

export const RootNavigator: React.FC = () => {
  const { loading, isAuthenticated, isGuest, activePortal } = useAuth();

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={COLORS.navy} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      {!isAuthenticated && !isGuest ? (
        <PortalHubLoginScreen />
      ) : activePortal === 'vendor' ? (
        <VendorTabs />
      ) : activePortal === 'rider' ? (
        <RiderTabs />
      ) : activePortal === 'regional_admin' ? (
        <RegionalAdminTabs />
      ) : (
        <CustomerTabs />
      )}
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
  screenSafe: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topPortal: { fontSize: 15, fontWeight: '800', color: COLORS.graphite },
  topUser: { fontSize: 11.5, color: COLORS.slate, marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FEF2F2',
  },
  logoutText: { fontSize: 12, fontWeight: '700', color: COLORS.danger },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  pill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99, marginBottom: 10 },
  pillText: { fontSize: 12, fontWeight: '800' },
  readyTitle: { fontSize: 18, fontWeight: '800', color: COLORS.graphite, textAlign: 'center' },
  readySub: { fontSize: 12.5, color: COLORS.slate, textAlign: 'center', marginTop: 6 },
  testPushBtn: {
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
  },
  testPushText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
});
