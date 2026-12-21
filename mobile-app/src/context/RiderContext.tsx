import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import { io, type Socket } from 'socket.io-client';
import { API_BASE, api, getStoredToken } from '../api/client';
import { useAuth } from './AuthContext';
import {
  approxDistanceMeters,
  computeBearingDegrees,
  requestBackgroundLocationPermissionOnly,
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
  totalScheduledCount: number;
  broadcasts: any[];
  alertBroadcasts: any[];
  incomingBroadcast: any | null;
  missedOrderReason: string | null;
  loading: boolean;
  requestLocationPrompt: (silentIfBlocked?: boolean) => Promise<boolean>;
  toggleOnline: () => Promise<void>;
  syncGpsLocation: () => Promise<{ success: boolean; address?: string; error?: string; lat?: number; lng?: number }>;
  refreshData: () => Promise<void>;
  acceptOrder: (deliveryId: string) => Promise<{
    success: boolean;
    isScheduled?: boolean;
    isInstant?: boolean;
    isClaimedByOther?: boolean;
    error?: string;
    delivery?: any;
  }>;
  declineOrder: (deliveryId: string) => Promise<void>;
  dismissBroadcastLocally: (deliveryId: string, clearActive?: boolean) => Promise<void>;
  clearMissedOrder: (deliveryId?: string) => Promise<void>;
  advanceStage: (deliveryId: string, stage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => Promise<void>;
  completeDelivery: (
    deliveryId: string,
    otp?: string,
    paymentCollectedVia?: 'cash' | 'upi_qr' | 'online' | 'razorpay'
  ) => Promise<{ success: boolean; error?: string }>;
  startServiceJob: (deliveryId: string) => Promise<{ success: boolean; error?: string }>;
  verifyServiceOtp: (deliveryId: string, otp: string) => Promise<{ success: boolean; error?: string; serviceStartedAt?: string }>;
  ensureBackgroundTrackingForNavigation: () => Promise<void>;
}

const LEGACY_DECLINED_STORAGE_KEY = 'shopindia_rider_declined_ids_v1';
const MODAL_SNOOZE_MS = 25000;
const SELF_CANCEL_SNOOZE_MS = 90000;

export function isScheduledServiceBroadcast(b: any): boolean {
  if (!b || b?.order?.type !== 'hvac_service') return false;
  const txt = `${b?.pickupName || ''} ${b?.order?.notes || ''} ${b?.pickupAddress || ''}`.toLowerCase();
  return !txt.includes('instant');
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
  const [totalScheduledCount, setTotalScheduledCount] = useState(0);
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const broadcastsRef = useRef<any[]>([]);
  broadcastsRef.current = broadcasts;
  const [incomingBroadcast, setIncomingBroadcast] = useState<any | null>(null);
  const [missedOrderReason, setMissedOrderReason] = useState<string | null>(null);
  // Temporary per-delivery popup snooze timestamps (unclaimed orders always remain visible on Radar)
  const snoozedUntilRef = useRef<Record<string, number>>({});
  const selfCancelUntilRef = useRef<Record<string, number>>({});
  const [snoozeTick, setSnoozeTick] = useState(0);

  useEffect(() => {
    // Clear legacy permanent block list so previously dismissed unclaimed orders return immediately
    AsyncStorage.removeItem(LEGACY_DECLINED_STORAGE_KEY).catch(() => {});
  }, []);
  const incomingIdRef = useRef<string | null>(null);
  incomingIdRef.current = incomingBroadcast?.id || null;
  const missedReasonRef = useRef<string | null>(null);
  missedReasonRef.current = missedOrderReason;
  const [loading, setLoading] = useState(true);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number; heading: number; speed: number } | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const lastCoordsRef = useRef<{ lat: number; lng: number; heading: number; speed: number } | null>(null);
  const promptInFlightRef = useRef(false);
  const bgPromptedRef = useRef(false);
  const servicesEnabledRef = useRef(true);
  const statusToggleLockUntilRef = useRef<number>(0);
  const refreshDataRef = useRef<(() => Promise<void>) | null>(null);
  const prevProfileCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const syncGpsLocation = useCallback(async (): Promise<{
    success: boolean;
    address?: string;
    error?: string;
    lat?: number;
    lng?: number;
  }> => {
    try {
      const fg = await Location.requestForegroundPermissionsAsync();
      if (!fg.granted) {
        setLocationGranted(false);
        return { success: false, error: 'Location permission denied.' };
      }
      const services = await Location.hasServicesEnabledAsync().catch(() => true);
      servicesEnabledRef.current = services;
      if (!services) {
        setLocationGranted(false);
        return { success: false, error: 'Phone GPS is turned off.' };
      }
      setLocationGranted(true);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { latitude, longitude } = pos.coords;
      const rawHd = pos.coords.heading;
      let heading = lastCoordsRef.current?.heading ?? 0;
      if (typeof rawHd === 'number' && !isNaN(rawHd) && rawHd >= 0) {
        heading = Math.round(rawHd);
      } else if (
        lastCoordsRef.current &&
        approxDistanceMeters(lastCoordsRef.current.lat, lastCoordsRef.current.lng, latitude, longitude) > 3
      ) {
        heading = computeBearingDegrees(
          lastCoordsRef.current.lat,
          lastCoordsRef.current.lng,
          latitude,
          longitude
        );
      }
      const coordsObj = {
        lat: latitude,
        lng: longitude,
        heading,
        speed: pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0,
      };
      lastCoordsRef.current = coordsObj;
      setCurrentCoords(coordsObj);

      let formattedAddr = '';
      try {
        const rev = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (rev && rev[0]) {
          const r = rev[0];
          formattedAddr = [r.name, r.street, r.district || r.subregion, r.city, r.region, r.postalCode]
            .filter(Boolean)
            .join(', ');
        }
      } catch {}

      await Promise.all([
        api.patch('/api/rider/profile/status', {
          currentLat: latitude,
          currentLng: longitude,
        }),
        formattedAddr
          ? api.patch('/api/rider/profile', {
              currentLat: latitude,
              currentLng: longitude,
              address: formattedAddr,
            }).catch(() => {})
          : Promise.resolve(),
      ]);
      if (formattedAddr) {
        setProfile((prev: any) =>
          prev
            ? { ...prev, currentLat: latitude, currentLng: longitude, address: formattedAddr }
            : prev
        );
      } else {
        setProfile((prev: any) =>
          prev ? { ...prev, currentLat: latitude, currentLng: longitude } : prev
        );
      }
      // If rider moved significantly (e.g. switched cities), clear stale broadcasts immediately
      const prevC = prevProfileCoordsRef.current;
      const movedMeters = prevC
        ? approxDistanceMeters(prevC.lat, prevC.lng, latitude, longitude)
        : Infinity;
      prevProfileCoordsRef.current = { lat: latitude, lng: longitude };
      if (movedMeters > 1000) {
        snoozedUntilRef.current = {};
        setBroadcasts([]);
        setIncomingBroadcast(null);
      }
      // One-shot immediate refresh so new city orders replace old city orders right away (zero extra polling)
      await refreshDataRef.current?.();
      return { success: true, address: formattedAddr || undefined, lat: latitude, lng: longitude };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to get GPS coordinates.' };
    }
  }, []);

  const requestLocationPrompt = useCallback(
    async (silentIfBlocked = false): Promise<boolean> => {
      if (promptInFlightRef.current) return false;
      promptInFlightRef.current = true;
      try {
        const perms = await requestRiderLocationPermissions();
        servicesEnabledRef.current = perms.servicesEnabled;
        setLocationGranted(perms.foregroundGranted && perms.servicesEnabled);
        setBackgroundLocationGranted(perms.backgroundGranted);

        if (!perms.foregroundGranted) {
          if (!silentIfBlocked) {
            Alert.alert(
              'Location Permission Required',
              'Please allow Location access so stores and customers receive live bike tracking.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
              ]
            );
          }
          return false;
        }

        if (!perms.servicesEnabled) {
          if (!silentIfBlocked) {
            Alert.alert(
              'Turn On Phone GPS',
              'Your device Location (GPS) is turned off. Turn it on so live delivery tracking works.',
              [
                { text: 'Retry', onPress: () => void requestLocationPrompt(false) },
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
              ]
            );
          }
          return false;
        }

        await syncGpsLocation();

        if (!perms.backgroundGranted && !bgPromptedRef.current && !silentIfBlocked) {
          bgPromptedRef.current = true;
          Alert.alert(
            'Background Location Disclosure',
            'ShopIndia Rider collects location data to enable live customer order & service tracking and nearby job dispatch even when the app is closed or not in use.\n\nChoose "Allow all the time" on the next screen so tracking keeps working while using Google Maps or when your screen is locked.',
            [
              { text: 'Not Now', style: 'cancel' },
              {
                text: 'Allow Always',
                onPress: async () => {
                  const granted = await requestBackgroundLocationPermissionOnly();
                  setBackgroundLocationGranted(granted);
                },
              },
            ]
          );
        }

        return true;
      } finally {
        promptInFlightRef.current = false;
      }
    },
    [syncGpsLocation]
  );

  // Immediately ask Rider to turn on Location on portal open & re-check when returning from Settings
  useEffect(() => {
    if (activePortal !== 'rider') return;
    requestLocationPrompt(false);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && (!locationGranted || !servicesEnabledRef.current)) {
        requestLocationPrompt(true);
      }
    });
    return () => sub.remove();
  }, [activePortal, locationGranted, requestLocationPrompt]);

  const refreshData = useCallback(async () => {
    if (activePortal !== 'rider') return;
    try {
      const [profRes, activeRes, feedRes, schedRes] = await Promise.all([
        api.get<any>('/api/rider/profile').catch(() => null),
        api.get<any>('/api/rider/active-job').catch(() => null),
        api.get<any>('/api/rider/broadcast-feed').catch(() => ({ deliveries: [] })),
        api.get<any>('/api/rider/orders/scheduled-services').catch(() => null),
      ]);

      if (profRes?.profile) {
        setProfile(profRes.profile);
        const pLat = Number(profRes.profile.currentLat);
        const pLng = Number(profRes.profile.currentLng);
        if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
          prevProfileCoordsRef.current = { lat: pLat, lng: pLng };
        }
        if (Date.now() > statusToggleLockUntilRef.current) {
          setIsOnline(profRes.profile.isOnline !== false);
        }
      }

      const nextActive = activeRes?.activeJob || activeRes?.activeDelivery || null;
      setActiveDelivery(nextActive);
      setScheduledDelivery(activeRes?.scheduledDelivery || null);
      if (schedRes?.success) {
        setTotalScheduledCount(Number(schedRes.totalCount ?? (schedRes.services || []).length));
      }

      const list = Array.isArray(feedRes?.deliveries) ? feedRes.deliveries : [];
      const now = Date.now();
      const liveIds = new Set(list.map((d: any) => d?.id).filter(Boolean));
      // Prune stale or expired snooze entries
      for (const id of Object.keys(snoozedUntilRef.current)) {
        if (!liveIds.has(id) || snoozedUntilRef.current[id] <= now) {
          delete snoozedUntilRef.current[id];
        }
      }
      setBroadcasts(list);

      // Show incoming radar modal if online: show all un-snoozed broadcasts when idle, or reservable Scheduled Services if already on a delivery
      const unSnoozed = list.filter((d: any) => (snoozedUntilRef.current[d.id] || 0) <= now);
      const modalEligible = nextActive ? unSnoozed.filter(isScheduledServiceBroadcast) : unSnoozed;
      const candidate = modalEligible[0] || null;
      if (candidate && (profRes?.profile?.isOnline ?? isOnline)) {
        setIncomingBroadcast((prev: any) => {
          if (prev && modalEligible.some((x: any) => x.id === prev.id)) {
            return modalEligible.find((x: any) => x.id === prev.id) || candidate;
          }
          if (prev?.id !== candidate.id) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
            return candidate;
          }
          return prev;
        });
      } else if (!candidate && !missedReasonRef.current) {
        setIncomingBroadcast(null);
      }
    } finally {
      setLoading(false);
    }
  }, [activePortal, isOnline]);

  refreshDataRef.current = refreshData;

  // Automatically re-surface unclaimed snoozed broadcasts once their 25s snooze expires
  useEffect(() => {
    if (activePortal !== 'rider' || !isOnline || incomingBroadcast || missedOrderReason) {
      return;
    }
    const eligibleList = activeDelivery ? broadcasts.filter(isScheduledServiceBroadcast) : broadcasts;
    if (eligibleList.length === 0) return;

    const now = Date.now();
    let earliestRemaining = Infinity;
    for (const d of eligibleList) {
      const until = snoozedUntilRef.current[d.id] || 0;
      const rem = until - now;
      if (rem <= 0) {
        earliestRemaining = 100;
        break;
      }
      if (rem < earliestRemaining) {
        earliestRemaining = rem;
      }
    }
    if (!Number.isFinite(earliestRemaining)) return;

    const timer = setTimeout(() => {
      setSnoozeTick((t) => t + 1);
      refreshData();
    }, Math.max(150, earliestRemaining + 150));

    return () => clearTimeout(timer);
  }, [activePortal, isOnline, activeDelivery, incomingBroadcast, missedOrderReason, broadcasts, snoozeTick, refreshData]);

  useEffect(() => {
    if (activePortal !== 'rider') return;
    refreshData();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        refreshData();
      }
    }, 45000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshData();
      }
    });
    const recvSub = Notifications.addNotificationReceivedListener((notification) => {
      const data: any = notification?.request?.content?.data || {};
      if (data?.type === 'radar_dispatch') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        refreshData();
      }
    });
    const respSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data: any = response?.notification?.request?.content?.data || {};
      if (data?.type === 'radar_dispatch') {
        refreshData();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      recvSub.remove();
      respSub.remove();
    };
  }, [activePortal, refreshData]);

  // Socket.IO connection for live dispatches + GPS broadcast
  useEffect(() => {
    if (activePortal !== 'rider' || !user) return;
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
          role: 'rider',
          userId: user.id,
          riderProfileId: user.riderProfileId || profile?.id,
          token,
        });
      });

      socket.on('radar:new_dispatch', (payload: any) => {
        const dispatchId = payload?.deliveryId;
        if (dispatchId && (selfCancelUntilRef.current[dispatchId] || 0) <= Date.now()) {
          delete snoozedUntilRef.current[dispatchId];
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        refreshData();
      });

      socket.on('delivery:handover_confirmed', () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        refreshData();
      });

      socket.on('order:status_changed', () => {
        refreshData();
      });

      socket.on('wallet:updated', () => {
        refreshData();
      });

      socket.on('payout:updated', () => {
        refreshData();
      });

      socket.on('radar:order_claimed', (data: { deliveryId: string; claimedByRiderProfileId: string }) => {
        if (data?.deliveryId) {
          delete snoozedUntilRef.current[data.deliveryId];
          setBroadcasts((prev) => prev.filter((b) => b.id !== data.deliveryId));
          if (
            incomingIdRef.current === data.deliveryId &&
            data.claimedByRiderProfileId !== (profile?.id || user.riderProfileId)
          ) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
            setMissedOrderReason('Another nearby partner accepted this opportunity first.');
          }
        }
      });
    })();

    return () => {
      cancelled = true;
      socket?.disconnect();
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

    if (!locationGranted) {
      return;
    }

    startBackgroundLocationTracking([
      { orderId, deliveryId, stage: activeDelivery.status },
    ]);

    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;

    const pushCoord = (lat: number, lon: number, rawHd: number | null | undefined, rawSpd: number | null | undefined) => {
      let heading = lastCoordsRef.current?.heading ?? 0;
      if (typeof rawHd === 'number' && !isNaN(rawHd) && rawHd >= 0) {
        heading = Math.round(rawHd);
      } else if (
        lastCoordsRef.current &&
        approxDistanceMeters(lastCoordsRef.current.lat, lastCoordsRef.current.lng, lat, lon) > 3
      ) {
        heading = computeBearingDegrees(
          lastCoordsRef.current.lat,
          lastCoordsRef.current.lng,
          lat,
          lon
        );
      }
      const speed = typeof rawSpd === 'number' && rawSpd > 0 ? Math.round(rawSpd * 3.6) : 0;

      const nextCoord = { lat, lng: lon, heading, speed };
      lastCoordsRef.current = nextCoord;
      setCurrentCoords(nextCoord);
      if (socketRef.current?.connected) {
        socketRef.current.emit('rider:location_ping', {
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
      } else {
        api
          .post(`/api/orders/${orderId}/location`, {
            lat,
            lon,
            heading,
            speed,
            stage: activeDelivery.status,
          })
          .catch(() => {});
      }
    };

    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;

        // Immediate initial GPS fix push when active delivery begins
        const initialPos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        }).catch(() => null);
        if (initialPos?.coords && !cancelled) {
          pushCoord(
            initialPos.coords.latitude,
            initialPos.coords.longitude,
            initialPos.coords.heading,
            initialPos.coords.speed
          );
        }

        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 5000,
            distanceInterval: 4,
          },
          (pos) => {
            if (cancelled) return;
            pushCoord(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.heading,
              pos.coords.speed
            );
          }
        );
      } catch {
        // Fallback handled by interval
      }
    })();

    // 15s lightweight foreground keep-alive (background GPS handled by TaskManager service)
    const heartbeat = setInterval(async () => {
      if (AppState.currentState !== 'active') return;
      try {
        if (lastCoordsRef.current) {
          const { lat, lng, heading, speed } = lastCoordsRef.current;
          if (socketRef.current?.connected) {
            socketRef.current.emit('rider:location_ping', {
              deliveryId,
              orderId,
              lat,
              lng,
              lon: lng,
              bearing: heading,
              heading,
              speed,
              stage: activeDelivery.status,
            });
          } else {
            api
              .post(`/api/orders/${orderId}/location`, {
                lat,
                lon: lng,
                heading,
                speed,
                stage: activeDelivery.status,
              })
              .catch(() => {});
          }
          return;
        }
        const pos = await Location.getLastKnownPositionAsync();
        if (pos?.coords) {
          pushCoord(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.heading,
            pos.coords.speed
          );
        }
      } catch {
        // ignore
      }
    }, 15000);

    return () => {
      cancelled = true;
      sub?.remove();
      clearInterval(heartbeat);
    };
  }, [
    activePortal,
    locationGranted,
    activeDelivery?.id,
    activeDelivery?.orderId,
    activeDelivery?.order?.id,
    activeDelivery?.status,
  ]);

  // Dynamic idle GPS watcher: when partner is online & waiting for orders,
  // auto-sync currentLat/currentLng to PostgreSQL whenever they move >= 300m.
  const lastIdleSyncRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  useEffect(() => {
    if (activePortal !== 'rider' || !isOnline || activeDelivery || !locationGranted) {
      return;
    }

    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;

    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;

        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 60000,
            distanceInterval: 300,
          },
          async (pos) => {
            if (cancelled) return;
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

            const now = Date.now();
            const prev = lastIdleSyncRef.current;
            const needsInitial = profile?.currentLat == null || profile?.currentLng == null;
            if (prev && !needsInitial) {
              const movedM = approxDistanceMeters(prev.lat, prev.lng, lat, lng);
              if (movedM < 300 || now - prev.ts < 45000) return;
            }
            lastIdleSyncRef.current = { lat, lng, ts: now };

            const nextCoord = {
              lat,
              lng,
              heading: lastCoordsRef.current?.heading ?? 0,
              speed: pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0,
            };
            lastCoordsRef.current = nextCoord;
            setCurrentCoords(nextCoord);

            let formattedAddr = '';
            try {
              const rev = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
              if (rev && rev[0]) {
                const r = rev[0];
                formattedAddr = [r.name, r.street, r.district || r.subregion, r.city, r.region, r.postalCode]
                  .filter(Boolean)
                  .join(', ');
              }
            } catch {}

            try {
              await api.patch('/api/rider/profile/status', {
                currentLat: lat,
                currentLng: lng,
                ...(formattedAddr ? { address: formattedAddr } : {}),
              });
              if (!cancelled) {
                setProfile((p: any) =>
                  p
                    ? {
                        ...p,
                        currentLat: lat,
                        currentLng: lng,
                        ...(formattedAddr ? { address: formattedAddr } : {}),
                      }
                    : p
                );
                refreshData();
              }
            } catch {
              // non-blocking
            }
          }
        );
      } catch {
        // non-blocking
      }
    })();

    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [activePortal, isOnline, activeDelivery, locationGranted, profile?.currentLat, profile?.currentLng, refreshData]);

  const ensureBackgroundTrackingForNavigation = useCallback(async () => {
    const orderId = activeDelivery?.orderId || activeDelivery?.order?.id;
    if (!orderId || !activeDelivery?.id) return;
    if (!locationGranted) {
      await requestLocationPrompt();
    }
    const bgPerm = await Location.getBackgroundPermissionsAsync().catch(() => ({ granted: false }));
    if (!bgPerm.granted) {
      const agreed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          'Background Location Disclosure',
          'ShopIndia Rider collects location data to enable live customer order & service tracking even when the app is closed or not in use. Allow "All the time" location access so live tracking continues while you navigate.',
          [
            { text: 'Not Now', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue', onPress: () => resolve(true) },
          ],
          { cancelable: false }
        );
      });
      if (agreed) {
        const requested = await requestBackgroundLocationPermissionOnly();
        setBackgroundLocationGranted(requested);
        if (!requested) {
          Alert.alert(
            'Allow Background GPS for Navigation',
            'Select "Allow all the time" in Location settings so customer live tracking keeps moving while you navigate in Google Maps.',
            [
              { text: 'Continue Anyway', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ]
          );
        }
      }
    } else {
      setBackgroundLocationGranted(true);
    }
    await startBackgroundLocationTracking([
      { orderId, deliveryId: activeDelivery.id, stage: activeDelivery.status },
    ]);
  }, [activeDelivery, locationGranted, requestLocationPrompt]);

  const toggleOnline = useCallback(async () => {
    const nextVal = !isOnline;
    statusToggleLockUntilRef.current = Date.now() + 5000;
    setIsOnline(nextVal);
    try {
      const coords: Record<string, number> = {};
      if (lastCoordsRef.current) {
        coords.currentLat = lastCoordsRef.current.lat;
        coords.currentLng = lastCoordsRef.current.lng;
      } else if (profile?.currentLat != null && profile?.currentLng != null) {
        coords.currentLat = profile.currentLat;
        coords.currentLng = profile.currentLng;
      } else if (nextVal) {
        const lastPos = await Location.getLastKnownPositionAsync().catch(() => null);
        if (lastPos?.coords) {
          coords.currentLat = lastPos.coords.latitude;
          coords.currentLng = lastPos.coords.longitude;
        }
      }

      await api.patch('/api/rider/profile/status', { isOnline: nextVal, ...coords });
      statusToggleLockUntilRef.current = Date.now() + 1500;
      refreshData().catch(() => {});

      // Acquire fresh GPS fix asynchronously in background without blocking Go Online UI
      if (nextVal) {
        Location.getForegroundPermissionsAsync()
          .then((perm) => {
            if (perm.granted) {
              setLocationGranted(true);
              syncGpsLocation().catch(() => {});
            } else {
              Location.requestForegroundPermissionsAsync()
                .then((reqPerm) => {
                  if (reqPerm.granted) {
                    setLocationGranted(true);
                    syncGpsLocation().catch(() => {});
                  }
                })
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
    } catch (err: any) {
      statusToggleLockUntilRef.current = 0;
      setIsOnline(!nextVal);
      Alert.alert('Status Error', err?.message || 'Unable to change online status.');
    }
  }, [isOnline, profile?.currentLat, profile?.currentLng, refreshData, syncGpsLocation]);

  const acceptOrder = useCallback(
    async (deliveryId: string) => {
      try {
        const res = await api.post<any>(`/api/rider/orders/${deliveryId}/accept`, {});
        delete snoozedUntilRef.current[deliveryId];
        const isService = res?.delivery?.order?.type === 'hvac_service';
        const notes = String(
          res?.delivery?.order?.notes || res?.delivery?.pickupAddress || ''
        ).toLowerCase();
        const isInstant = Boolean(res?.isInstant ?? notes.includes('instant'));
        const isScheduled = Boolean(res?.isScheduledFuture ?? (isService && !isInstant));

        setBroadcasts((prev) => prev.filter((b) => b.id !== deliveryId));
        if (!isScheduled) {
          if (res?.delivery) setActiveDelivery(res.delivery);
          setIncomingBroadcast(null);
        }
        await refreshData();
        return {
          success: true,
          isScheduled,
          isInstant,
          delivery: res?.delivery,
        };
      } catch (err: any) {
        const msg = err?.message || 'Another nearby partner accepted this opportunity first.';
        const isClaimedByOther =
          err?.status === 409 || err?.code === 'ALREADY_ASSIGNED' || err?.status === 404;

        if (isClaimedByOther) {
          delete snoozedUntilRef.current[deliveryId];
          const matchedCard = broadcastsRef.current.find((b) => b.id === deliveryId);
          setBroadcasts((prev) => prev.filter((b) => b.id !== deliveryId));
          if (matchedCard) {
            setIncomingBroadcast((cur: any) => cur || matchedCard);
          }
          setMissedOrderReason(msg);
          return { success: false, isClaimedByOther: true, error: msg };
        }

        // Validation error (e.g. active delivery/slot conflict) or network failure: keep unclaimed order visible
        return { success: false, isClaimedByOther: false, error: msg };
      }
    },
    [refreshData]
  );

  const advanceToNextUnsnoozedModal = useCallback((excludeId: string) => {
    const now = Date.now();
    const nextCandidate = broadcastsRef.current.find(
      (b) =>
        b.id !== excludeId &&
        (snoozedUntilRef.current[b.id] || 0) <= now &&
        (!activeDelivery || isScheduledServiceBroadcast(b))
    );
    setIncomingBroadcast((cur: any) => {
      if (!cur || cur.id === excludeId) {
        return nextCandidate || null;
      }
      return cur;
    });
  }, [activeDelivery]);

  const dismissBroadcastLocally = useCallback(
    async (deliveryId: string, clearActive = false) => {
      if (clearActive) {
        await stopBackgroundLocationTracking().catch(() => {});
        setActiveDelivery((cur: any) => (cur?.id === deliveryId ? null : cur));
      }
      const now = Date.now();
      snoozedUntilRef.current[deliveryId] = now + SELF_CANCEL_SNOOZE_MS;
      selfCancelUntilRef.current[deliveryId] = now + SELF_CANCEL_SNOOZE_MS;
      setMissedOrderReason(null);
      advanceToNextUnsnoozedModal(deliveryId);
      setSnoozeTick((t) => t + 1);
    },
    [advanceToNextUnsnoozedModal]
  );

  const declineOrder = useCallback(
    async (deliveryId: string) => {
      // Snooze full-screen modal & voice alert briefly while keeping unclaimed order on Radar until claimed
      snoozedUntilRef.current[deliveryId] = Date.now() + MODAL_SNOOZE_MS;
      setMissedOrderReason(null);
      advanceToNextUnsnoozedModal(deliveryId);
      setSnoozeTick((t) => t + 1);
      await api.post(`/api/rider/orders/${deliveryId}/decline`, {}).catch(() => {});
    },
    [advanceToNextUnsnoozedModal]
  );

  const clearMissedOrder = useCallback(
    async (deliveryId?: string) => {
      setMissedOrderReason(null);
      if (deliveryId) {
        delete snoozedUntilRef.current[deliveryId];
        setBroadcasts((prev) => prev.filter((b) => b.id !== deliveryId));
        advanceToNextUnsnoozedModal(deliveryId);
      } else {
        setIncomingBroadcast(null);
      }
    },
    [advanceToNextUnsnoozedModal]
  );

  const advanceStage = useCallback(
    async (deliveryId: string, stage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => {
      const res = await api.patch<any>(`/api/rider/orders/${deliveryId}/stage`, { stage });
      if (res?.delivery) {
        setActiveDelivery(res.delivery);
        const orderId = res.delivery?.orderId || res.delivery?.order?.id;
        if (orderId && lastCoordsRef.current) {
          const { lat, lng, heading, speed } = lastCoordsRef.current;
          if (socketRef.current?.connected) {
            socketRef.current.emit('rider:location_ping', {
              deliveryId,
              orderId,
              lat,
              lng,
              lon: lng,
              bearing: heading,
              heading,
              speed,
              stage,
            });
          }
        }
      }
      await refreshData();
    },
    [refreshData]
  );

  const completeDelivery = useCallback(
    async (
      deliveryId: string,
      otp?: string,
      paymentCollectedVia?: 'cash' | 'upi_qr' | 'online' | 'razorpay'
    ) => {
      try {
        await api.post(`/api/rider/orders/${deliveryId}/complete`, {
          otp: otp?.trim() || undefined,
          paymentCollectedVia,
        });
        await stopBackgroundLocationTracking().catch(() => {});
        await refreshData();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Incorrect OTP code. Please verify with the customer.' };
      }
    },
    [refreshData]
  );

  const startServiceJob = useCallback(
    async (deliveryId: string) => {
      try {
        const res = await api.post<any>(`/api/rider/orders/${deliveryId}/start-service`, {});
        if (res?.delivery) setActiveDelivery(res.delivery);
        await refreshData();
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to start service job.' };
      }
    },
    [refreshData]
  );

  const verifyServiceOtp = useCallback(
    async (deliveryId: string, otp: string) => {
      try {
        const res = await api.post<any>(`/api/rider/orders/${deliveryId}/verify-service-otp`, { otp });
        await refreshData();
        return { success: true, serviceStartedAt: res?.serviceStartedAt };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Incorrect Customer Service PIN.' };
      }
    },
    [refreshData]
  );

  const alertBroadcasts = React.useMemo(() => {
    const now = Date.now();
    return broadcasts.filter((b) => (snoozedUntilRef.current[b.id] || 0) <= now);
  }, [broadcasts, snoozeTick, incomingBroadcast]);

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
        totalScheduledCount,
        broadcasts,
        alertBroadcasts,
        incomingBroadcast,
        missedOrderReason,
        loading,
        requestLocationPrompt,
        toggleOnline,
        syncGpsLocation,
        refreshData,
        acceptOrder,
        declineOrder,
        dismissBroadcastLocally,
        clearMissedOrder,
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
