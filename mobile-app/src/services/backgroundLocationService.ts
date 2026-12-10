import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { API_BASE, getStoredToken } from '../api/client';

export const BACKGROUND_LOCATION_TASK = 'SHOPINDIA_BACKGROUND_GPS';
const ACTIVE_TRACKING_ORDERS_KEY = 'shopindia_active_tracking_orders';

export interface ActiveTrackingJob {
  orderId: string;
  deliveryId?: string;
  stage?: string;
}

export function computeBearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return Math.round((toDeg(theta) + 360) % 360);
}

export function approxDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

let lastBgCoords: { lat: number; lon: number; heading: number } | null = null;
let lastBgPushAt = 0;

// Register background task at module top-level so Android can wake it reliably
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  // While the app is active in foreground, RiderContext streams via Socket.IO directly (no duplicate HTTP load)
  if (AppState.currentState === 'active') return;

  try {
    const { locations } = data as { locations?: Location.LocationObject[] };
    const latest = locations?.[locations.length - 1];
    if (!latest?.coords) return;

    const rawJobs = await AsyncStorage.getItem(ACTIVE_TRACKING_ORDERS_KEY);
    if (!rawJobs) return;

    const jobs: ActiveTrackingJob[] = JSON.parse(rawJobs);
    if (!Array.isArray(jobs) || jobs.length === 0) return;

    const token = await getStoredToken();
    if (!token) return;

    const lat = latest.coords.latitude;
    const lon = latest.coords.longitude;
    const now = Date.now();
    const movedMeters = lastBgCoords
      ? approxDistanceMeters(lastBgCoords.lat, lastBgCoords.lon, lat, lon)
      : Infinity;
    // Lightweight server guard: skip stationary micro-jitter under 6 seconds
    if (movedMeters < 4 && now - lastBgPushAt < 6000) return;
    lastBgPushAt = now;
    const rawHd = latest.coords.heading;
    let heading = lastBgCoords?.heading ?? 0;

    if (typeof rawHd === 'number' && !isNaN(rawHd) && rawHd >= 0) {
      heading = Math.round(rawHd);
    } else if (lastBgCoords && approxDistanceMeters(lastBgCoords.lat, lastBgCoords.lon, lat, lon) > 3) {
      heading = computeBearingDegrees(lastBgCoords.lat, lastBgCoords.lon, lat, lon);
    }
    lastBgCoords = { lat, lon, heading };

    const speedKmh =
      typeof latest.coords.speed === 'number' && latest.coords.speed > 0
        ? Math.round(latest.coords.speed * 3.6)
        : 0;

    await Promise.all(
      jobs.map((job) =>
        fetch(`${API_BASE}/api/orders/${job.orderId}/location`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            lat,
            lon,
            heading,
            speed: speedKmh,
            stage: job.stage,
          }),
        }).catch(() => {})
      )
    );
  } catch {
    // Never crash headless background task
  }
});

export async function requestRiderLocationPermissions(): Promise<{
  foregroundGranted: boolean;
  backgroundGranted: boolean;
  servicesEnabled: boolean;
}> {
  try {
    // 1. Request foreground permission first so Android permits location provider dialogs
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) {
      return { foregroundGranted: false, backgroundGranted: false, servicesEnabled: false };
    }

    // 2. Check GPS hardware switch and trigger Android "Turn on device location?" dialog if off
    let servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesEnabled) {
      await Location.enableNetworkProviderAsync().catch(() => {});
      servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    }

    // 3. Read current background permission state without silent auto-prompting
    const bg = await Location.getBackgroundPermissionsAsync().catch(() => ({
      granted: false,
    }));

    return {
      foregroundGranted: true,
      backgroundGranted: Boolean(bg?.granted),
      servicesEnabled,
    };
  } catch {
    return { foregroundGranted: false, backgroundGranted: false, servicesEnabled: false };
  }
}

export async function requestBackgroundLocationPermissionOnly(): Promise<boolean> {
  try {
    const bg = await Location.requestBackgroundPermissionsAsync();
    return Boolean(bg?.granted);
  } catch {
    return false;
  }
}

export async function startBackgroundLocationTracking(
  jobs: ActiveTrackingJob[]
): Promise<boolean> {
  try {
    if (!Array.isArray(jobs) || jobs.length === 0) {
      await stopBackgroundLocationTracking();
      return false;
    }

    await AsyncStorage.setItem(ACTIVE_TRACKING_ORDERS_KEY, JSON.stringify(jobs));

    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) return false;

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    ).catch(() => false);

    if (!alreadyStarted) {
      await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 5000,
        distanceInterval: 5,
        deferredUpdatesInterval: 5000,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'ShopIndia • Live Delivery Active',
          notificationBody: 'Sharing live GPS with customer & store while navigating',
          notificationColor: '#F97316',
        },
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundLocationTracking(): Promise<void> {
  try {
    lastBgCoords = null;
    await AsyncStorage.removeItem(ACTIVE_TRACKING_ORDERS_KEY);
    const started = await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK
    ).catch(() => false);
    if (started) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => {});
    }
  } catch {
    // Ignore stop errors
  }
}
