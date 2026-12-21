import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState, Platform, View, Text, TouchableOpacity, Animated, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { io, type Socket } from 'socket.io-client';
import { Bell, X } from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../api/client';
import { useAuth } from './AuthContext';
import { COLORS } from '../constants/theme';
import type { InAppNotification } from '../types';

const EXPO_PUSH_STORAGE_KEY = 'shopindia_expo_push_token';

// Tracks active signed-in identity so foreground notifications from other/logged-out accounts are suppressed
const activeSessionGuard: { userId: string | null; portal: string | null; modalAnnouncing: boolean } = {
  userId: null,
  portal: null,
  modalAnnouncing: false,
};

export function setRiderRadarModalAnnouncing(active: boolean) {
  activeSessionGuard.modalAnnouncing = active;
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data: any = notification?.request?.content?.data || {};
    if (!activeSessionGuard.userId) {
      return { shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    if (data?.targetUserId && data.targetUserId !== activeSessionGuard.userId) {
      return { shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    if (data?.targetPortal && activeSessionGuard.portal && data.targetPortal !== activeSessionGuard.portal) {
      return { shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    // Suppress duplicate OS sound/banner ONLY when IncomingRadarModal is actively speaking/vibrating
    if (
      AppState.currentState === 'active' &&
      data?.type === 'radar_dispatch' &&
      !data?.localSocketEcho &&
      activeSessionGuard.modalAnnouncing
    ) {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: true,
      };
    }
    return {
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    };
  },
});

interface NotificationContextValue {
  expoPushToken: string | null;
  pushStatus: 'unknown' | 'ready' | 'denied' | 'missing_fcm';
  notifications: InAppNotification[];
  serverNotifications: any[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  showInAppBanner: (n: Omit<InAppNotification, 'id' | 'timestamp'>, options?: { playSound?: boolean }) => void;
  markAllRead: () => void;
  deleteNotification: (id: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
  sendTestPush: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isGuest, activePortal, user } = useAuth();
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<'unknown' | 'ready' | 'denied' | 'missing_fcm'>('unknown');
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [serverNotifications, setServerNotifications] = useState<any[]>([]);
  const [serverUnreadCount, setServerUnreadCount] = useState<number>(0);
  const [banner, setBanner] = useState<InAppNotification | null>(null);
  const slideAnim = useRef(new Animated.Value(-120)).current;
  const socketRef = useRef<Socket | null>(null);
  const lastSoundRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  const playSystemAlertSound = useCallback(
    (title: string, body: string, type?: string, data?: any) => {
      if (!activeSessionGuard.userId) return;
      const sig = `${title}|${body}`;
      const now = Date.now();
      if (lastSoundRef.current.key === sig && now - lastSoundRef.current.ts < 4500) {
        return;
      }
      lastSoundRef.current = { key: sig, ts: now };

      const channelId =
        activeSessionGuard.portal === 'rider' || type === 'radar'
          ? 'rider_radar_call_v4'
          : 'orders_v3';

      Notifications.scheduleNotificationAsync({
        content: {
          title: title || 'ShopIndia Alert',
          body: body || '',
          sound: 'default',
          data: {
            ...(data || {}),
            targetUserId: activeSessionGuard.userId,
            targetPortal: activeSessionGuard.portal,
            localSocketEcho: true,
          },
        },
        trigger: Platform.OS === 'android' ? { channelId } : null,
      }).catch(() => {});
    },
    []
  );

  const showInAppBanner = useCallback(
    (
      n: Omit<InAppNotification, 'id' | 'timestamp'>,
      options?: { playSound?: boolean }
    ) => {
      const item: InAppNotification = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        read: false,
        ...n,
      };
      setNotifications((prev) => [item, ...prev].slice(0, 50));
      setBanner(item);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});

      if (options?.playSound) {
        playSystemAlertSound(n.title, n.body, n.type, n.data);
      }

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
    },
    [slideAnim, playSystemAlertSound]
  );

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated || isGuest || !user?.id || !activePortal) {
      setServerNotifications([]);
      setServerUnreadCount(0);
      return;
    }
    try {
      if (activePortal === 'rider') {
        const res = await api.get<any>('/api/rider/notifications');
        setServerNotifications(Array.isArray(res?.notifications) ? res.notifications : []);
        setServerUnreadCount(Number(res?.unreadCount || 0));
      } else {
        const res = await api.get<any>('/api/customer/notifications');
        setServerNotifications(Array.isArray(res?.notifications) ? res.notifications : []);
        setServerUnreadCount(Number(res?.unread || 0));
      }
    } catch {
      // Ignore transient network failures
    }
  }, [isAuthenticated, isGuest, user?.id, activePortal]);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setServerUnreadCount(0);
    setServerNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (isAuthenticated && !isGuest && user?.id) {
      if (activePortal === 'rider') {
        api.put('/api/rider/notifications/read-all', {}).catch(() => {});
      } else {
        api.post('/api/customer/notifications/read-all', {}).catch(() => {});
      }
    }
  }, [isAuthenticated, isGuest, user?.id, activePortal]);

  const deleteNotification = useCallback(
    async (id: string) => {
      if (!id) return;
      const inLocal = notifications.find((n) => n.id === id);
      const inServer = serverNotifications.find((n) => n.id === id);
      if (inServer && !inServer.isRead) {
        setServerUnreadCount((c) => Math.max(0, c - 1));
      }
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      setServerNotifications((prev) => prev.filter((n) => n.id !== id));

      if (inServer && isAuthenticated && !isGuest && user?.id) {
        if (activePortal === 'rider') {
          await api.delete(`/api/rider/notifications/${id}`).catch(() => {});
        } else {
          await api.delete(`/api/customer/notifications/${id}`).catch(() => {});
        }
      } else if (!inLocal && isAuthenticated && !isGuest && user?.id) {
        if (activePortal === 'rider') {
          await api.delete(`/api/rider/notifications/${id}`).catch(() => {});
        } else {
          await api.delete(`/api/customer/notifications/${id}`).catch(() => {});
        }
      }
    },
    [notifications, serverNotifications, isAuthenticated, isGuest, user?.id, activePortal]
  );

  const clearAllNotifications = useCallback(async () => {
    setNotifications([]);
    setServerNotifications([]);
    setServerUnreadCount(0);
    Notifications.dismissAllNotificationsAsync().catch(() => {});
    if (isAuthenticated && !isGuest && user?.id) {
      if (activePortal === 'rider') {
        await api.delete('/api/rider/notifications/clear-all').catch(() => {});
      } else {
        await api.delete('/api/customer/notifications/clear-all').catch(() => {});
      }
    }
  }, [isAuthenticated, isGuest, user?.id, activePortal]);

  // Keep session guard synced and wipe local alerts immediately on logout / account switch
  useEffect(() => {
    if (!isAuthenticated || isGuest || !user?.id || !activePortal) {
      activeSessionGuard.userId = null;
      activeSessionGuard.portal = null;
      setNotifications([]);
      setServerNotifications([]);
      setServerUnreadCount(0);
      setBanner(null);
      setExpoPushToken(null);
      Notifications.dismissAllNotificationsAsync().catch(() => {});
      return;
    }
    activeSessionGuard.userId = user.id;
    activeSessionGuard.portal = activePortal;
    setNotifications([]);
    setBanner(null);
    refreshNotifications();
  }, [isAuthenticated, isGuest, user?.id, activePortal, refreshNotifications]);

  // Always initialize audible Android Notification Channels on app boot (even before login)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    (async () => {
      try {
        await Promise.all([
          Notifications.deleteNotificationChannelAsync('orders').catch(() => {}),
          Notifications.deleteNotificationChannelAsync('orders_v2').catch(() => {}),
          Notifications.deleteNotificationChannelAsync('rider_radar').catch(() => {}),
          Notifications.deleteNotificationChannelAsync('rider_radar_v2').catch(() => {}),
          Notifications.deleteNotificationChannelAsync('rider_radar_call_v3').catch(() => {}),
        ]);
        await Notifications.setNotificationChannelAsync('orders_v3', {
          name: 'Order & Booking Updates',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          enableVibrate: true,
          vibrationPattern: [0, 250, 200, 250],
          lightColor: '#0F2C59',
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          audioAttributes: {
            usage: Notifications.AndroidAudioUsage.NOTIFICATION,
            contentType: Notifications.AndroidAudioContentType.SONIFICATION,
            flags: {
              enforceAudibility: true,
              requestHardwareAudioVideoSynchronization: false,
            },
          },
        });
        await Notifications.setNotificationChannelAsync('rider_radar_call_v4', {
          name: 'Incoming Ride & Service Call Alerts',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          enableVibrate: true,
          vibrationPattern: [0, 900, 350, 900, 350, 900, 350, 900],
          lightColor: '#F97316',
          bypassDnd: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          audioAttributes: {
            usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE,
            contentType: Notifications.AndroidAudioContentType.SONIFICATION,
            flags: {
              enforceAudibility: true,
              requestHardwareAudioVideoSynchronization: false,
            },
          },
        });
      } catch (err) {
        console.warn('[Notifications] Channel init warning:', err);
      }
    })();
  }, []);

  // Configure Notification Categories & Register Expo Push Token for current authenticated user only
  useEffect(() => {
    if (!isAuthenticated || isGuest || !user?.id || !activePortal) return;

    (async () => {
      try {
        await Notifications.setNotificationCategoryAsync('incoming_ride', [
          {
            identifier: 'VIEW_RIDE',
            buttonTitle: 'Accept / View Ride',
            options: { opensAppToForeground: true },
          },
        ]).catch(() => {});

        if (!Device.isDevice) return;

        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== 'granted') {
          setPushStatus('denied');
          return;
        }

        const projectId = Constants.expoConfig?.extra?.eas?.projectId;
        const tokenData = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined
        );
        if (tokenData?.data) {
          setExpoPushToken(tokenData.data);
          setPushStatus('ready');
          await AsyncStorage.setItem(EXPO_PUSH_STORAGE_KEY, tokenData.data).catch(() => {});
          await api.post('/api/notifications/register-token', {
            expoPushToken: tokenData.data,
          }).catch(() => {});
        }
      } catch (err) {
        console.warn('[Notifications] Setup skipped:', err);
        setPushStatus('missing_fcm');
      }
    })();
  }, [isAuthenticated, isGuest, user?.id, activePortal]);

  // Real-time authenticated Socket.IO listener for In-App + Live Refresh
  useEffect(() => {
    if (!isAuthenticated || isGuest || !user?.id || !activePortal) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      return;
    }

    let cancelled = false;
    let socket: Socket | null = null;

    (async () => {
      const token = await getStoredToken();
      if (cancelled) return;

      socket = io(API_BASE, {
        transports: ['websocket'],
        auth: token ? { token } : undefined,
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        socket?.emit('join_panel', {
          role: activePortal,
          userId: user.id,
          riderProfileId: user.riderProfileId,
          token,
        });
      });

      socket.on('order:status_changed', (payload: any) => {
        if (activePortal === 'customer' && payload.customerId && payload.customerId !== user.id) {
          return;
        }
        if (
          activePortal === 'rider' &&
          payload.riderProfileId &&
          user.riderProfileId &&
          payload.riderProfileId !== user.riderProfileId
        ) {
          return;
        }
        const title =
          activePortal === 'rider' && payload.riderTitle
            ? payload.riderTitle
            : payload.title || `Order Update: ${String(payload.status || '').replace(/_/g, ' ').toUpperCase()}`;
        const body =
          activePortal === 'rider' && payload.riderBody
            ? payload.riderBody
            : payload.body ||
              (payload.orderNumber
                ? `Order #${payload.orderNumber} is now ${String(payload.status || '').replace(/_/g, ' ')}.`
                : 'Order status has been updated.');
        showInAppBanner({ title, body, type: 'order', data: payload }, { playSound: true });
        refreshNotifications();
      });

      socket.on('user:notification', (payload: any) => {
        if (payload?.targetUserId && payload.targetUserId !== user.id) return;
        showInAppBanner(
          {
            title: payload?.title || 'ShopIndia Alert',
            body: payload?.body || payload?.message || '',
            type: (payload?.category as any) || 'order',
            data: payload,
          },
          { playSound: true }
        );
        refreshNotifications();
      });

      socket.on('payout:updated', (payout: any) => {
        if (activePortal !== 'rider') return;
        const amt = Number(payout?.amount || 0).toLocaleString('en-IN');
        showInAppBanner(
          {
            title: `Payout ${String(payout?.status || 'updated').toUpperCase()}`,
            body: `Payout of ₹${amt} updated.`,
            type: 'order',
            data: payout,
          },
          { playSound: true }
        );
        refreshNotifications();
      });

      socket.on('order:created', (order: any) => {
        showInAppBanner(
          {
            title: `New Order #${order.orderNumber || ''}`,
            body: `Amount ₹${Number(order.total || 0).toLocaleString('en-IN')}`,
            type: 'new_order',
            data: order,
          },
          { playSound: true }
        );
      });

      socket.on('radar:new_dispatch', (dispatch: any) => {
        if (activePortal !== 'rider') return;
        showInAppBanner(
          {
            title: dispatch.type === 'hvac_service' ? 'New Service Job Nearby' : 'New Delivery Dispatch',
            body: `Order #${dispatch.orderNumber || ''} • ₹${Number(dispatch.total || 0).toLocaleString('en-IN')}`,
            type: 'radar',
            data: dispatch,
          },
          { playSound: true }
        );
      });
    })();

    return () => {
      cancelled = true;
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, isGuest, activePortal, user?.id, user?.riderProfileId, showInAppBanner, refreshNotifications]);

  const sendTestPush = useCallback(async () => {
    await api.post('/api/notifications/test-push', {});
  }, []);

  const unreadCount = Math.max(
    notifications.filter((n) => !n.read).length,
    serverUnreadCount
  );

  return (
    <NotificationContext.Provider
      value={{
        expoPushToken,
        pushStatus,
        notifications,
        serverNotifications,
        unreadCount,
        refreshNotifications,
        showInAppBanner,
        markAllRead,
        deleteNotification,
        clearAllNotifications,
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
