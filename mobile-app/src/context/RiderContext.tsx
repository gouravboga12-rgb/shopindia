import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, Linking } from 'react-native';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { io, type Socket } from 'socket.io-client';
import { API_BASE, api } from '../api/client';
import { useAuth } from './AuthContext';
import {
  requestRiderLocationPermissions,
  startBackgroundLocationTracking,
  stopBackgroundLocationTracking,
} from '../services/backgroundLocationService';

interface RiderContextValue {
  profile: any | null;
  isOnline: boolean;
  locationGranted: boolean;
  backgroundLocationGranted: boolean;
  currentCoords: { lat: number; lng: number; heading: number; speed: number } | null;
  activeDelivery: any | null;
  scheduledDelivery: any | null;
  broadcasts: any[];
  incomingBroadcast: any | null;
  loading: boolean;
  requestLocationPrompt: () => Promise<boolean>;
  toggleOnline: () => Promise<void>;
  syncGpsLocation: () => Promise<{ success: boolean; error?: string }>;
  refreshData: () => Promise<void>;
  acceptOrder: (deliveryId: string) => Promise<{ success: boolean; isScheduledFuture?: boolean }>;
  declineOrder: (deliveryId: string) => Promise<void>;
  advanceStage: (deliveryId: string, stage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => Promise<void>;
  completeDelivery: (deliveryId: string, otp?: string, paymentCollectedVia?: 'cash' | 'upi_qr' | 'online') => Promise<void>;
  startServiceJob: (deliveryId: string) => Promise<void>;
  verifyServiceOtp: (deliveryId: string, otp: string) => Promise<void>;
  ensureBackgroundTrackingForNavigation: () => Promise<void>;
}

const RiderContext = createContext<RiderContextValue | null>(null);

export const RiderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activePortal, user } = useAuth();
  const [profile, setProfile] = useState<any | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [locationGranted, setLocationGranted] = useState(false);
  const [backgroundLocationGranted, setBackgroundLocationGranted] = useState(false);
  const [activeDelivery, setActiveDelivery] = useState<any | null>(null);
  const [scheduledDelivery, setScheduledDelivery] = useState<any | null>(null);
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [incomingBroadcast, setIncomingBroadcast] = useState<any | null>(null);
  const [declinedIds, setDeclinedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number; heading: number; speed: number } | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const lastCoordsRef = useRef<{ lat: number; lng: number; heading: number; speed: number } | null>(null);

  const syncGpsLocation = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    try {
      const fg = await Location.requestForegroundPermissionsAsync();
      if (!fg.granted) {
        setLocationGranted(false);
        return { success: false, error: 'Location permission denied.' };
      }
      setLocationGranted(true);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { latitude, longitude } = pos.coords;
      const coordsObj = {
        lat: latitude,
        lng: longitude,
        heading: pos.coords.heading && pos.coords.heading >= 0 ? pos.coords.heading : 0,
        speed: pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0,
      };
      lastCoordsRef.current = coordsObj;
      setCurrentCoords(coordsObj);
      await api.patch('/api/rider/profile/status', {
        currentLat: latitude,
        currentLng: longitude,
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to get GPS coordinates.' };
    }
  }, []);

  const requestLocationPrompt = useCallback(async () => {
    const perms = await requestRiderLocationPermissions();
    setLocationGranted(perms.foregroundGranted);
    setBackgroundLocationGranted(perms.backgroundGranted);

    if (!perms.servicesEnabled) {
      Alert.alert(
        'Turn On Phone GPS',
        'Your device Location (GPS) is turned off. Turn it on so live tracking works during deliveries.',
        [
          { text: 'Later', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
      return false;
    }

    if (perms.foregroundGranted) {
      await syncGpsLocation();
    } else {
      Alert.alert(
        'Location Permission Required',
        'Please allow Location access (choose "Allow all the time" for background Google Maps tracking).',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
    }
    return perms.foregroundGranted;
  }, [syncGpsLocation]);

  // Immediately ask Rider to turn on Location on portal open
  useEffect(() => {
    if (activePortal !== 'rider') return;
    requestLocationPrompt();
  }, [activePortal, requestLocationPrompt]);

  const refreshData = useCallback(async () => {
    if (activePortal !== 'rider') return;
    try {
      const [profRes, activeRes, feedRes] = await Promise.all([
        api.get<any>('/api/rider/profile').catch(() => null),
        api.get<any>('/api/rider/active-job').catch(() => null),
        api.get<any>('/api/rider/broadcast-feed').catch(() => ({ deliveries: [] })),
      ]);

      if (profRes?.profile) {
        setProfile(profRes.profile);
        setIsOnline(profRes.profile.isOnline !== false);
      }

      const nextActive = activeRes?.activeJob || activeRes?.activeDelivery || null;
      setActiveDelivery(nextActive);
      setScheduledDelivery(activeRes?.scheduledDelivery || null);

      const list = Array.isArray(feedRes?.deliveries) ? feedRes.deliveries : [];
      setBroadcasts(list);

      // Show incoming radar modal if online, no active job blocking, and unclaimed un-declined dispatch exists
      const candidate = list.find((d: any) => !declinedIds.includes(d.id)) || null;
      if (candidate && !nextActive && (profRes?.profile?.isOnline ?? isOnline)) {
        setIncomingBroadcast((prev: any) => (prev?.id === candidate.id ? prev : candidate));
      } else if (!candidate) {
        setIncomingBroadcast(null);
      }
    } finally {
      setLoading(false);
    }
  }, [activePortal, declinedIds, isOnline]);

  useEffect(() => {
    if (activePortal !== 'rider') return;
    refreshData();
    const timer = setInterval(refreshData, 10000);
    return () => clearInterval(timer);
  }, [activePortal, refreshData]);

  // Socket.IO connection for live dispatches + GPS broadcast
  useEffect(() => {
    if (activePortal !== 'rider' || !user) return;
    const socket = io(API_BASE, { transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_panel', {
        role: 'rider',
        userId: user.id,
        riderProfileId: user.riderProfileId || profile?.id,
      });
    });

    socket.on('radar:new_dispatch', () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      refreshData();
    });

    socket.on('radar:order_claimed', (data: { deliveryId: string; claimedByRiderProfileId: string }) => {
      if (data?.deliveryId) {
        setBroadcasts((prev) => prev.filter((b) => b.id !== data.deliveryId));
        setIncomingBroadcast((prev: any) =>
          prev?.id === data.deliveryId && data.claimedByRiderProfileId !== (profile?.id || user.riderProfileId)
            ? null
            : prev
        );
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [activePortal, user, profile?.id, refreshData]);

  // Foreground GPS watch + 5s REST + Socket streaming & Android Background Tracking lifecycle
  useEffect(() => {
    if (activePortal !== 'rider') return;
    const orderId = activeDelivery?.orderId || activeDelivery?.order?.id;
    const deliveryId = activeDelivery?.id;
    const activeStatuses = ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'];

    if (!deliveryId || !orderId || !activeStatuses.includes(activeDelivery?.status)) {
      stopBackgroundLocationTracking();
      return;
    }

    startBackgroundLocationTracking([
      { orderId, deliveryId, stage: activeDelivery.status },
    ]);

    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;

    const pushCoord = (lat: number, lon: number, heading: number, speed: number) => {
      const nextCoord = { lat, lng: lon, heading, speed };
      lastCoordsRef.current = nextCoord;
      setCurrentCoords(nextCoord);
      socketRef.current?.emit('rider:location_ping', {
        deliveryId,
        orderId,
        lat,
        lng: lon,
        lon,
        bearing: heading,
        heading,
        speed,
        stage: activeDelivery.status,
      });
      api
        .post(`/api/orders/${orderId}/location`, {
          lat,
          lon,
          heading,
          speed,
          stage: activeDelivery.status,
        })
        .catch(() => {});
    };

    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;

        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 3000,
            distanceInterval: 5,
          },
          (pos) => {
            if (cancelled) return;
            const hd =
              typeof pos.coords.heading === 'number' && pos.coords.heading >= 0
                ? pos.coords.heading
                : 0;
            const spd =
              typeof pos.coords.speed === 'number' && pos.coords.speed > 0
                ? Math.round(pos.coords.speed * 3.6)
                : 0;
            pushCoord(pos.coords.latitude, pos.coords.longitude, hd, spd);
          }
        );
      } catch {
        // Fallback handled by interval
      }
    })();

    // 5s reliable interval push even if stationary
    const heartbeat = setInterval(async () => {
      try {
        if (lastCoordsRef.current) {
          const { lat, lng, heading, speed } = lastCoordsRef.current;
          pushCoord(lat, lng, heading, speed);
          return;
        }
        const pos = await Location.getLastKnownPositionAsync();
        if (pos?.coords) {
          pushCoord(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.heading && pos.coords.heading >= 0 ? pos.coords.heading : 0,
            pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0
          );
        }
      } catch {
        // ignore
      }
    }, 5000);

    return () => {
      cancelled = true;
      sub?.remove();
      clearInterval(heartbeat);
    };
  }, [activePortal, activeDelivery?.id, activeDelivery?.orderId, activeDelivery?.order?.id, activeDelivery?.status]);

  const ensureBackgroundTrackingForNavigation = useCallback(async () => {
    const orderId = activeDelivery?.orderId || activeDelivery?.order?.id;
    if (!orderId || !activeDelivery?.id) return;
    if (!locationGranted) {
      await requestLocationPrompt();
    }
    await startBackgroundLocationTracking([
      { orderId, deliveryId: activeDelivery.id, stage: activeDelivery.status },
    ]);
  }, [activeDelivery, locationGranted, requestLocationPrompt]);

  const toggleOnline = useCallback(async () => {
    const nextVal = !isOnline;
    setIsOnline(nextVal);
    try {
      let coords: any = {};
      if (nextVal) {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.granted) {
          setLocationGranted(true);
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
          if (pos?.coords) {
            coords = { currentLat: pos.coords.latitude, currentLng: pos.coords.longitude };
          }
        }
      }
      await api.patch('/api/rider/profile/status', { isOnline: nextVal, ...coords });
      await refreshData();
    } catch (err: any) {
      setIsOnline(!nextVal);
      Alert.alert('Status Error', err?.message || 'Unable to change online status.');
    }
  }, [isOnline, refreshData]);

  const acceptOrder = useCallback(
    async (deliveryId: string) => {
      const res = await api.post<any>(`/api/rider/orders/${deliveryId}/accept`, {});
      setIncomingBroadcast(null);
      await refreshData();
      return {
        success: true,
        isScheduledFuture: Boolean(res?.isScheduledFuture),
      };
    },
    [refreshData]
  );

  const declineOrder = useCallback(async (deliveryId: string) => {
    setDeclinedIds((prev) => [...prev, deliveryId]);
    setIncomingBroadcast(null);
    await api.post(`/api/rider/orders/${deliveryId}/decline`, {}).catch(() => {});
  }, []);

  const advanceStage = useCallback(
    async (deliveryId: string, stage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => {
      await api.patch(`/api/rider/orders/${deliveryId}/stage`, { stage });
      await refreshData();
    },
    [refreshData]
  );

  const completeDelivery = useCallback(
    async (deliveryId: string, otp?: string, paymentCollectedVia?: 'cash' | 'upi_qr' | 'online') => {
      await api.post(`/api/rider/orders/${deliveryId}/complete`, {
        otp: otp?.trim() || undefined,
        paymentCollectedVia,
      });
      await stopBackgroundLocationTracking();
      await refreshData();
    },
    [refreshData]
  );

  const startServiceJob = useCallback(
    async (deliveryId: string) => {
      await api.post(`/api/rider/orders/${deliveryId}/start-service`, {});
      await refreshData();
    },
    [refreshData]
  );

  const verifyServiceOtp = useCallback(
    async (deliveryId: string, otp: string) => {
      await api.post(`/api/rider/orders/${deliveryId}/verify-service-otp`, { otp });
      await refreshData();
    },
    [refreshData]
  );

  return (
    <RiderContext.Provider
      value={{
        profile,
        isOnline,
        locationGranted,
        backgroundLocationGranted,
        currentCoords,
        activeDelivery,
        scheduledDelivery,
        broadcasts,
        incomingBroadcast,
        loading,
        requestLocationPrompt,
        toggleOnline,
        syncGpsLocation,
        refreshData,
        acceptOrder,
        declineOrder,
        advanceStage,
        completeDelivery,
        startServiceJob,
        verifyServiceOtp,
        ensureBackgroundTrackingForNavigation,
      }}
    >
      {children}
    </RiderContext.Provider>
  );
};

export function useRider() {
  const ctx = useContext(RiderContext);
  if (!ctx) throw new Error('useRider must be used inside RiderProvider');
  return ctx;
}
