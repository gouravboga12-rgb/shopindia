import { api } from '../../lib/api';

export interface VendorPushState {
  supported: boolean;
  configured: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  activeDeviceCount: number;
  endpoint: string | null;
  isIosSafariNeedsHomeScreen: boolean;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosSafariWithoutPwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true;
  return isIos && !isStandalone;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function getSwRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

export async function getExistingSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function uploadSubscription(sub: PushSubscription): Promise<{ activeDeviceCount: number }> {
  const json = sub.toJSON();
  const endpoint = json.endpoint || sub.endpoint;
  const p256dh = json.keys?.p256dh || arrayBufferToBase64(sub.getKey('p256dh'));
  const auth = json.keys?.auth || arrayBufferToBase64(sub.getKey('auth'));

  const res = await api.post<{ success: boolean; activeDeviceCount: number }>(
    '/api/vendor/push/subscribe',
    {
      endpoint,
      keys: { p256dh, auth },
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    }
  );
  return { activeDeviceCount: res?.activeDeviceCount ?? 0 };
}

export async function fetchVendorPushState(): Promise<VendorPushState> {
  const supported = isWebPushSupported();
  const iosTip = isIosSafariWithoutPwa();
  const permission = getNotificationPermission();

  try {
    const [statusRes, sub] = await Promise.all([
      api.get<{ configured: boolean; activeDeviceCount: number }>('/api/vendor/push/status'),
      supported ? getExistingSubscription() : Promise.resolve(null),
    ]);
    return {
      supported,
      configured: Boolean(statusRes?.configured),
      permission,
      subscribed: Boolean(sub && permission === 'granted'),
      activeDeviceCount: statusRes?.activeDeviceCount ?? 0,
      endpoint: sub?.endpoint ?? null,
      isIosSafariNeedsHomeScreen: iosTip,
    };
  } catch {
    return {
      supported,
      configured: false,
      permission,
      subscribed: false,
      activeDeviceCount: 0,
      endpoint: null,
      isIosSafariNeedsHomeScreen: iosTip,
    };
  }
}

export async function enableVendorPush(): Promise<{
  success: boolean;
  permission: NotificationPermission | 'unsupported';
  activeDeviceCount: number;
  message: string;
}> {
  if (!isWebPushSupported()) {
    return {
      success: false,
      permission: 'unsupported',
      activeDeviceCount: 0,
      message: isIosSafariWithoutPwa()
        ? 'On iPhone, tap Share → Add to Home Screen first to enable push alerts.'
        : 'This browser does not support Web Push notifications.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      success: false,
      permission,
      activeDeviceCount: 0,
      message: 'Notifications are blocked. Please allow notifications in your browser site settings.',
    };
  }

  const keyRes = await api.get<{ configured: boolean; publicKey: string | null }>(
    '/api/vendor/push/vapid-public-key'
  );
  if (!keyRes?.configured || !keyRes.publicKey) {
    return {
      success: false,
      permission,
      activeDeviceCount: 0,
      message: 'Web Push is not configured on the server yet.',
    };
  }

  const reg = await getSwRegistration();
  await navigator.serviceWorker.ready;

  const expectedKey = urlBase64ToUint8Array(keyRes.publicKey);
  let sub = await reg.pushManager.getSubscription();

  // Re-subscribe if server VAPID public key rotated
  if (sub && sub.options?.applicationServerKey) {
    const currentKey = new Uint8Array(sub.options.applicationServerKey);
    if (!arraysEqual(currentKey, expectedKey)) {
      try {
        await sub.unsubscribe();
      } catch {}
      sub = null;
    }
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey as BufferSource,
    });
  }

  const { activeDeviceCount } = await uploadSubscription(sub);
  return {
    success: true,
    permission,
    activeDeviceCount,
    message: 'Push order alerts enabled on this device.',
  };
}

/**
 * Silently ensures an already-permitted device is linked to the currently logged-in vendor.
 * Does NOT trigger a browser permission prompt.
 */
export async function syncExistingVendorPush(): Promise<{
  synced: boolean;
  activeDeviceCount?: number;
}> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return { synced: false };
  }
  try {
    const keyRes = await api.get<{ configured: boolean; publicKey: string | null }>(
      '/api/vendor/push/vapid-public-key'
    );
    if (!keyRes?.configured || !keyRes.publicKey) return { synced: false };

    const reg = await getSwRegistration();
    await navigator.serviceWorker.ready;

    const expectedKey = urlBase64ToUint8Array(keyRes.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey) {
      const currentKey = new Uint8Array(sub.options.applicationServerKey);
      if (!arraysEqual(currentKey, expectedKey)) {
        try {
          await sub.unsubscribe();
        } catch {}
        sub = null;
      }
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey as BufferSource,
      });
    }

    const { activeDeviceCount } = await uploadSubscription(sub);
    return { synced: true, activeDeviceCount };
  } catch {
    return { synced: false };
  }
}

export async function disableVendorPush(options?: {
  keepBrowserPermission?: boolean;
}): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const sub = await getExistingSubscription();
    const endpoint = sub?.endpoint;
    if (endpoint) {
      try {
        await Promise.race([
          api.delete(`/api/vendor/push/unsubscribe?endpoint=${encodeURIComponent(endpoint)}`),
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
      } catch {}
    }
    if (sub && !options?.keepBrowserPermission) {
      await sub.unsubscribe().catch(() => {});
    }
  } catch {}
}

export async function sendTestVendorPush(): Promise<{
  success: boolean;
  sent: number;
  failed: number;
  removedStale: number;
}> {
  return api.post('/api/vendor/push/test', {});
}

/**
 * Self-contained 3-note chime via Web Audio API (no external CDN dependency).
 */
export function playOrderAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { freq: 784, start: 0, duration: 0.14 },     // G5
      { freq: 988, start: 0.15, duration: 0.14 },  // B5
      { freq: 1175, start: 0.3, duration: 0.28 },  // D6
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.22, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {}
}
