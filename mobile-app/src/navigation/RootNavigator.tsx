import React, { useEffect } from 'react';
import { View, ActivityIndicator, Linking, StyleSheet } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  Home,
  LayoutGrid,
  ListOrdered,
  ShoppingCart,
  User,
  Wallet,
  Radio,
  PackageCheck,
  UserCheck,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useNotifications } from '../context/NotificationContext';
import { RiderProvider, useRider } from '../context/RiderContext';
import { IncomingRadarModal } from '../components/IncomingRadarModal';
import { PortalHubLoginScreen } from '../screens/auth/PortalHubLoginScreen';
import { CustomerHomeScreen } from '../screens/customer/CustomerHomeScreen';
import { CustomerCategoriesScreen } from '../screens/customer/CustomerCategoriesScreen';
import { CustomerOrdersScreen } from '../screens/customer/CustomerOrdersScreen';
import { CustomerCartScreen } from '../screens/customer/CustomerCartScreen';
import { CustomerAccountScreen } from '../screens/customer/CustomerAccountScreen';
import { RiderRadarScreen } from '../screens/rider/RiderRadarScreen';
import { RiderOrdersScreen } from '../screens/rider/RiderOrdersScreen';
import { RiderWalletScreen } from '../screens/rider/RiderWalletScreen';
import { RiderProfileScreen } from '../screens/rider/RiderProfileScreen';
import { COLORS } from '../constants/theme';

const Tab = createBottomTabNavigator();

const CustomerTabs = () => {
  const { itemCount } = useCart();
  const { unreadCount } = useNotifications();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.shopBlue,
        tabBarInactiveTintColor: COLORS.slate,
      }}
    >
      <Tab.Screen
        name="Home"
        component={CustomerHomeScreen}
        options={{ tabBarIcon: ({ color, size }) => <Home size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Category"
        component={CustomerCategoriesScreen}
        options={{ tabBarIcon: ({ color, size }) => <LayoutGrid size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Orders"
        component={CustomerOrdersScreen}
        options={{ tabBarIcon: ({ color, size }) => <ListOrdered size={size} color={color} /> }}
      />
      <Tab.Screen
        name="Cart"
        component={CustomerCartScreen}
        options={{
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
          tabBarIcon: ({ color, size }) => <ShoppingCart size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Account"
        component={CustomerAccountScreen}
        options={{
          tabBarBadge: unreadCount > 0 ? unreadCount : undefined,
          tabBarIcon: ({ color, size }) => <User size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
};

const RiderTabsInner = () => {
  const { activeDelivery } = useRider();
  const { unreadCount } = useNotifications();

  return (
    <>
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.quickOrange,
          tabBarInactiveTintColor: COLORS.slate,
        }}
      >
        <Tab.Screen
          name="Radar"
          component={RiderRadarScreen}
          options={{ tabBarIcon: ({ color, size }) => <Radio size={size} color={color} /> }}
        />
        <Tab.Screen
          name="Deliveries"
          component={RiderOrdersScreen}
          options={{
            tabBarBadge: activeDelivery ? 1 : undefined,
            tabBarIcon: ({ color, size }) => <PackageCheck size={size} color={color} />,
          }}
        />
        <Tab.Screen
          name="Wallet"
          component={RiderWalletScreen}
          options={{ tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} /> }}
        />
        <Tab.Screen
          name="Profile"
          component={RiderProfileScreen}
          options={{
            tabBarBadge: unreadCount > 0 ? unreadCount : undefined,
            tabBarIcon: ({ color, size }) => <UserCheck size={size} color={color} />,
          }}
        />
      </Tab.Navigator>
      <IncomingRadarModal />
    </>
  );
};

const RiderPortalShell = () => (
  <RiderProvider>
    <RiderTabsInner />
  </RiderProvider>
);

export const navigationRef = createNavigationContainerRef<any>();

function extractSharedProductId(url?: string | null): string | null {
  if (!url) return null;
  try {
    const productPathMatch = url.match(/\/(?:api\/share\/)?product\/([^/?#]+)/i);
    if (productPathMatch?.[1]) return decodeURIComponent(productPathMatch[1]);
    const schemeMatch = url.match(/^shopindia:\/\/product\/([^/?#]+)/i);
    if (schemeMatch?.[1]) return decodeURIComponent(schemeMatch[1]);
    const qMatch = url.match(/[?&](?:productId|id)=([^&#]+)/i);
    if (qMatch?.[1]) return decodeURIComponent(qMatch[1]);
  } catch {}
  return null;
}

export const RootNavigator: React.FC = () => {
  const { loading, isAuthenticated, isGuest, activePortal, continueAsGuest } = useAuth();
  const { setPendingProductId } = useCart();

  useEffect(() => {
    const handleIncomingUrl = (rawUrl?: string | null) => {
      const pid = extractSharedProductId(rawUrl);
      if (!pid) return;
      setPendingProductId(pid);
      if (!isAuthenticated && !isGuest) {
        continueAsGuest();
      } else if (activePortal !== 'rider' && navigationRef.isReady()) {
        navigationRef.navigate('Home');
      }
    };

    Linking.getInitialURL().then(handleIncomingUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (evt) => handleIncomingUrl(evt.url));
    return () => sub.remove();
  }, [isAuthenticated, isGuest, activePortal, continueAsGuest, setPendingProductId]);

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={COLORS.navy} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      {!isAuthenticated && !isGuest ? (
        <PortalHubLoginScreen />
      ) : activePortal === 'rider' ? (
        <RiderPortalShell />
      ) : (
        <CustomerTabs />
      )}
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
});
