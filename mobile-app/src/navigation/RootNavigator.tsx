import React from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  Home,
  LayoutGrid,
  ListOrdered,
  ShoppingCart,
  User,
  Wallet,
  Radio,
  Truck,
} from 'lucide-react-native';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useNotifications } from '../context/NotificationContext';
import { PortalHubLoginScreen } from '../screens/auth/PortalHubLoginScreen';
import { CustomerHomeScreen } from '../screens/customer/CustomerHomeScreen';
import { CustomerCategoriesScreen } from '../screens/customer/CustomerCategoriesScreen';
import { CustomerOrdersScreen } from '../screens/customer/CustomerOrdersScreen';
import { CustomerCartScreen } from '../screens/customer/CustomerCartScreen';
import { CustomerAccountScreen } from '../screens/customer/CustomerAccountScreen';
import { RiderRadarScreen } from '../screens/rider/RiderRadarScreen';
import { RiderActiveJobScreen } from '../screens/rider/RiderActiveJobScreen';
import { RiderEarningsScreen } from '../screens/rider/RiderEarningsScreen';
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

const RiderTabs = () => (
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
      name="Active"
      component={RiderActiveJobScreen}
      options={{ tabBarIcon: ({ color, size }) => <Truck size={size} color={color} /> }}
    />
    <Tab.Screen
      name="Earnings"
      component={RiderEarningsScreen}
      options={{ tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} /> }}
    />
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
      ) : activePortal === 'rider' ? (
        <RiderTabs />
      ) : (
        <CustomerTabs />
      )}
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
});
