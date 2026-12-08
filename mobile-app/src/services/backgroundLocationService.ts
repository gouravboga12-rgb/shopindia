import * as TaskManager from 'expo-task-manager';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE, getStoredToken } from '../api/client';

export const BACKGROUND_LOCATION_TASK = 'SHOPINDIA_BACKGROUND_GPS';
const ACTIVE_TRACKING_ORDERS_KEY = 'shopindia_active_tracking_orders';

export interface ActiveTrackingJob {
  orderId: string;
  deliveryId?: string;
  stage?: string;
}

// Register background task at module top-level so Android can wake it reliably
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;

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
    const heading =
      typeof latest.coords.heading === 'number' && latest.coords.heading >= 0
        ? latest.coords.heading
        : 0;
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
    let servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesEnabled) {
      await Location.enableNetworkProviderAsync().catch(() => {});
      servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    }

    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) {
      return { foregroundGranted: false, backgroundGranted: false, servicesEnabled };
    }
    const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({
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
        timeInterval: 3000,
        distanceInterval: 5,
        deferredUpdatesInterval: 3000,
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
