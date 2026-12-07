import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Platform, View, Text, TouchableOpacity, Animated, StyleSheet } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { io, type Socket } from 'socket.io-client';
import { Bell, X } from 'lucide-react-native';
import { API_BASE, api } from '../api/client';
import { useAuth } from './AuthContext';
import { COLORS } from '../constants/theme';
import type { InAppNotification } from '../types';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

interface NotificationContextValue {
  expoPushToken: string | null;
  notifications: InAppNotification[];
  unreadCount: number;
  showInAppBanner: (n: Omit<InAppNotification, 'id' | 'timestamp'>) => void;
  markAllRead: () => void;
  sendTestPush: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, activePortal, user } = useAuth();
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [banner, setBanner] = useState<InAppNotification | null>(null);
  const slideAnim = useRef(new Animated.Value(-120)).current;
  const socketRef = useRef<Socket | null>(null);

  const showInAppBanner = useCallback((n: Omit<InAppNotification, 'id' | 'timestamp'>) => {
    const item: InAppNotification = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      read: false,
      ...n,
    };
    setNotifications((prev) => [item, ...prev].slice(0, 50));
    setBanner(item);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

    Animated.spring(slideAnim, {
      toValue: 0,
      useNativeDriver: true,
    }).start();

    setTimeout(() => {
      Animated.timing(slideAnim, {
        toValue: -120,
        duration: 240,
        useNativeDriver: true,
      }).start(() => setBanner(null));
    }, 4500);
  }, [slideAnim]);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  // Configure Android Notification Channels & Register Expo Push Token
  useEffect(() => {
    if (!isAuthenticated || !user) return;

    (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('orders', {
            name: 'Order & Booking Updates',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#0F2C59',
          });
          await Notifications.setNotificationChannelAsync('rider_radar', {
            name: 'Rider & Technician Radar Alerts',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 400, 200, 400],
            lightColor: '#F97316',
          });
        }

        if (!Device.isDevice) return;

        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== 'granted') return;

        const projectId = Constants.expoConfig?.extra?.eas?.projectId;
        const tokenData = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined
        );
        if (tokenData?.data) {
          setExpoPushToken(tokenData.data);
          await api.post('/api/notifications/register-token', {
            expoPushToken: tokenData.data,
          }).catch(() => {});
        }
      } catch (err) {
        console.warn('[Notifications] Setup skipped:', err);
      }
    })();
  }, [isAuthenticated, user]);

  // Real-time Socket.IO listener for In-App + Local Push Notifications
  useEffect(() => {
    if (!isAuthenticated || !user || !activePortal) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      return;
    }

    const socket = io(API_BASE, { transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('connect', () => {
      if (activePortal === 'customer') socket.emit('join:customer', user.id);
      if (activePortal === 'vendor' && user.vendorId) socket.emit('join:vendor', user.vendorId);
      if (activePortal === 'rider') socket.emit('join:rider', user.id);
      if (activePortal === 'regional_admin') socket.emit('join:regional', user.branchId || '');
    });

    socket.on('order:status_changed', (payload: any) => {
      const title = `Order Update: ${String(payload.status || '').replace(/_/g, ' ').toUpperCase()}`;
      const body = payload.orderNumber
        ? `Order #${payload.orderNumber} is now ${payload.status}.`
        : 'Your order status has been updated.';
      showInAppBanner({ title, body, type: 'order', data: payload });
    });

    socket.on('order:created', (order: any) => {
      showInAppBanner({
        title: `New Order #${order.orderNumber || ''}`,
        body: `Amount ₹${Number(order.total || 0).toLocaleString('en-IN')}`,
        type: 'new_order',
        data: order,
      });
    });

    socket.on('radar:new_dispatch', (dispatch: any) => {
      showInAppBanner({
        title: dispatch.type === 'hvac_service' ? 'New Service Job Nearby' : 'New Delivery Dispatch',
        body: `Order #${dispatch.orderNumber || ''} • ₹${Number(dispatch.total || 0).toLocaleString('en-IN')}`,
        type: 'radar',
        data: dispatch,
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [isAuthenticated, activePortal, user, showInAppBanner]);

  const sendTestPush = useCallback(async () => {
    await api.post('/api/notifications/test-push', {});
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        expoPushToken,
        notifications,
        unreadCount,
        showInAppBanner,
        markAllRead,
        sendTestPush,
      }}
    >
      {children}
      {banner && (
        <Animated.View style={[styles.banner, { transform: [{ translateY: slideAnim }] }]}>
          <View style={styles.bannerIcon}>
            <Bell size={18} color={COLORS.white} />
          </View>
          <View style={styles.bannerTextWrap}>
            <Text style={styles.bannerTitle} numberOfLines={1}>{banner.title}</Text>
            <Text style={styles.bannerBody} numberOfLines={2}>{banner.body}</Text>
          </View>
          <TouchableOpacity onPress={() => setBanner(null)} style={styles.bannerClose}>
            <X size={16} color={COLORS.white} />
          </TouchableOpacity>
        </Animated.View>
      )}
    </NotificationContext.Provider>
  );
};

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 42,
    left: 14,
    right: 14,
    backgroundColor: COLORS.navy,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    zIndex: 9999,
  },
  bannerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTextWrap: {
    flex: 1,
  },
  bannerTitle: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
  bannerBody: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11,
    marginTop: 2,
  },
  bannerClose: {
    padding: 4,
  },
});
