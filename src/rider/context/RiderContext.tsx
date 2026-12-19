import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { detectCurrentLocationWithMapbox } from '../../lib/mapbox';
import { useSocketEvent } from '../../lib/socket';

export interface RiderProfileData {
  id: string;
  userId?: string;
  partnerType?: 'delivery' | 'service' | 'both' | string;
  skills?: string[];
  experienceYears?: number;
  vehicleType: string;
  vehicleNumber?: string;
  licenseNumber?: string;
  licenseUrl?: string;
  aadhaarNumber?: string;
  aadhaarUrl?: string;
  panNumber?: string;
  panUrl?: string;
  rcUrl?: string;
  photoUrl?: string | null;
  upiId?: string;
  accountHolder?: string;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  isOnline: boolean;
  isApproved: boolean;
  serviceRadiusKm: number;
  walletBalance: number;
  totalDeliveries: number;
  rating: number;
  address?: string;
  currentLat?: number;
  currentLng?: number;
  codCashFloat?: number;
  codFloatLimit?: number;
}

export interface DeliveryItem {
  id: string;
  name: string;
  quantity: number;
  price: number;
}

export interface ActiveDeliveryData {
  id: string;
  orderId: string;
  status: 'assigned' | 'arrived_pickup' | 'picked_up' | 'arrived_customer' | 'delivered';
  deliveryFee: number;
  distanceKm: number;
  pickupName: string;
  pickupAddress: string;
  pickupPhone?: string;
  pickupLat?: number;
  pickupLng?: number;
  dropoffName: string;
  dropoffAddress: string;
  dropoffPhone?: string;
  dropoffLat?: number;
  dropoffLng?: number;
  riderLat?: number;
  riderLng?: number;
  riderBearing?: number;
  vendorHandoverAt?: string | null;
  order?: {
    orderNumber: string;
    total: number;
    type?: string;
    notes?: string;
    paymentStatus?: string;
    paymentMethod?: string;
    items?: DeliveryItem[];
    vendor?: { businessName: string; phone?: string; street?: string; city?: string };
  };
}

export interface BroadcastDelivery {
  id: string;
  orderId: string;
  deliveryFee: number;
  distanceKm: number;
  pickupName: string;
  pickupAddress: string;
  dropoffName: string;
  dropoffAddress: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  order?: {
    orderNumber: string;
    total: number;
    type: string;
    notes?: string;
    items?: DeliveryItem[];
    vendor?: { businessName: string; phone?: string; street?: string; city?: string };
  };
}

interface RiderContextType {
  profile: RiderProfileData | null;
  isOnline: boolean;
  toggleOnline: () => Promise<void>;
  updateRadius: (radiusKm: number) => Promise<void>;
  updatePartnerProfile: (data: Partial<RiderProfileData> & { name?: string; phone?: string; avatar?: string | null }) => Promise<boolean | string>;
  uploadRiderDoc: (file: File, docType: string) => Promise<{ success: boolean; url?: string; error?: string }>;
  activeDelivery: ActiveDeliveryData | null;
  incomingBroadcast: BroadcastDelivery | null;
  acceptOrder: (deliveryId: string) => Promise<{ success: boolean; isScheduled?: boolean; isInstant?: boolean; isClaimedByOther?: boolean; error?: string; delivery?: any }>;
  declineOrder: (deliveryId: string) => void;
  advanceStage: (nextStage: 'arrived_pickup' | 'picked_up' | 'arrived_customer') => Promise<void>;
  startServiceJob: (deliveryId: string) => Promise<{ success: boolean; error?: string }>;
  verifyServiceOtp: (deliveryId: string, otp: string) => Promise<{ success: boolean; error?: string }>;
  completeDelivery: (otp: string, photoProofUrl?: string, paymentCollectedVia?: 'cash' | 'razorpay') => Promise<{ success: boolean; error?: string }>;
  refreshData: () => Promise<void>;
  updateGpsLocation: () => Promise<{ success: boolean; address?: string; error?: string }>;
  playChime: () => void;
}

const RiderContext = createContext<RiderContextType | undefined>(undefined);

// Web Audio API Dispatch Chime Synthesizer
function playDispatchChime() {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now); // D5
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5
    gain1.gain.setValueAtTime(0.3, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(880, now + 0.2); // A5
    osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.4); // D6
    gain2.gain.setValueAtTime(0.35, now + 0.2);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.2);
    osc2.stop(now + 0.6);
  } catch (e) {
    console.warn('Audio chime playback failed:', e);
  }
}

export const RiderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, isAuthenticated } = useAuth();
  const [profile, setProfile] = useState<RiderProfileData | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [activeDelivery, setActiveDelivery] = useState<ActiveDeliveryData | null>(null);
  const [incomingBroadcast, setIncomingBroadcast] = useState<BroadcastDelivery | null>(null);
  const MODAL_SNOOZE_MS = 25000;
  const snoozedUntilRef = useRef<Record<string, number>>({});
  const snoozeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (snoozeTimerRef.current) clearTimeout(snoozeTimerRef.current);
    };
  }, []);

  const authHeaders = useCallback(() => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }), [token]);

  // Fetch rider profile and active job
  const refreshData = useCallback(async () => {
    if (!token || !isAuthenticated) return;
    try {
      const [resProfile, resActive] = await Promise.all([
        fetch('/api/rider/profile', { headers: authHeaders() }),
        fetch('/api/rider/orders/active-job', { headers: authHeaders() }),
      ]);

      if (resProfile.ok) {
        const data = await resProfile.json();
        setProfile(
          data.profile
            ? { ...data.profile, photoUrl: data.profile.photoUrl ?? data.user?.avatar ?? null }
            : null
        );
        setIsOnline(Boolean(data.profile?.isOnline));
      }

      if (resActive.ok) {
        const activeData = await resActive.json();
        const activeJob = activeData.activeDelivery || activeData.activeJob || null;
        setActiveDelivery(activeJob);
        if (activeJob) {
          setIncomingBroadcast(null); // Clear broadcast alert if already on a job
        }
      }
    } catch (err) {
      console.error('Error refreshing rider data:', err);
    }
  }, [token, isAuthenticated, authHeaders]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Direct upload of Rider Documents to AWS S3
  const uploadRiderDoc = async (file: File, docType: string): Promise<{ success: boolean; url?: string; error?: string }> => {
    if (!token) return { success: false, error: 'Unauthorized' };
    try {
      const formData = new FormData();
      formData.append('document', file);
      formData.append('docType', docType);

      const res = await fetch('/api/rider/profile/upload-doc', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to upload document to AWS S3');
      if (json.profile) {
        setProfile((prev) => (prev ? { ...prev, ...json.profile } : json.profile));
      }
      return { success: true, url: json.url };
    } catch (err: unknown) {
      console.error('Doc upload error:', err);
      return { success: false, error: err instanceof Error ? err.message : 'Upload failed' };
    }
  };

  // Toggle Online / Offline status
  const toggleOnline = async () => {
    if (!token) return;
    try {
      const nextState = !isOnline;
      const res = await fetch('/api/rider/profile/status', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ isOnline: nextState }),
      });
      if (res.ok) {
        setIsOnline(nextState);
        setProfile((prev) => prev ? { ...prev, isOnline: nextState } : null);
        if (!nextState) {
          setIncomingBroadcast(null);
        }
      }
    } catch (err) {
      console.error('Failed to toggle rider status:', err);
    }
  };

  // Update working radius
  const updateRadius = async (radiusKm: number) => {
    if (!token) return;
    try {
      const res = await fetch('/api/rider/profile', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ serviceRadiusKm: radiusKm }),
      });
      if (res.ok) {
        setProfile((prev) => prev ? { ...prev, serviceRadiusKm: radiusKm } : null);
      }
    } catch (err) {
      console.error('Failed to update radius:', err);
    }
  };

  const updatePartnerProfile = async (
    updateData: Partial<RiderProfileData> & { name?: string; phone?: string; avatar?: string | null }
  ): Promise<boolean | string> => {
    if (!token) return 'Unauthorized — please sign in again.';
    try {
      const res = await fetch('/api/rider/profile', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(updateData),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setProfile((prev) => prev ? { ...prev, ...(json.profile || updateData) } : null);
        await refreshData();
        return true;
      }
      return json?.error || json?.message || `Update failed (${res.status}).`;
    } catch (err) {
      console.error('Failed to update partner profile:', err);
      return err instanceof Error ? err.message : 'Network error updating profile.';
    }
  };

  // Manual GPS update using Mapbox Reverse Geocoding (no auto-polling)
  const updateGpsLocation = async (): Promise<{ success: boolean; address?: string; error?: string }> => {
    if (!token) return { success: false, error: 'Unauthorized' };
    try {
      const geocoded = await detectCurrentLocationWithMapbox();
      const res = await fetch('/api/rider/profile', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          currentLat: geocoded.latitude,
          currentLng: geocoded.longitude,
          address: geocoded.fullAddress,
        }),
      });
      if (res.ok) {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                currentLat: geocoded.latitude,
                currentLng: geocoded.longitude,
                address: geocoded.fullAddress,
              }
            : null
        );
        return { success: true, address: geocoded.fullAddress };
      }
      return { success: false, error: 'Failed to update location on server' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Location detection failed';
      return { success: false, error: msg };
    }
  };

  // Broadcast feed fetcher
  const pollBroadcasts = useCallback(async () => {
    if (!isOnline || activeDelivery || !token) return;
    try {
      const res = await fetch('/api/rider/orders/broadcast-feed', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        const list: BroadcastDelivery[] = data.deliveries || [];
        const now = Date.now();
        const liveIds = new Set(list.map((d) => d.id));
        for (const id of Object.keys(snoozedUntilRef.current)) {
          if (!liveIds.has(id) || snoozedUntilRef.current[id] <= now) {
            delete snoozedUntilRef.current[id];
          }
        }

        const candidate = list.find((d) => (snoozedUntilRef.current[d.id] || 0) <= now);

        if (candidate) {
          if (snoozeTimerRef.current) {
            clearTimeout(snoozeTimerRef.current);
            snoozeTimerRef.current = null;
          }
          setIncomingBroadcast((prev) => {
            if (prev?.id !== candidate.id) {
              playDispatchChime();
              return candidate;
            }
            return prev; // Maintain stable reference to prevent countdown timer resets
          });
        } else {
          setIncomingBroadcast(null);
          if (list.length > 0) {
            const earliestDelay = Math.min(
              ...list.map((d) => Math.max(150, (snoozedUntilRef.current[d.id] || 0) - now + 150))
            );
            if (snoozeTimerRef.current) clearTimeout(snoozeTimerRef.current);
            snoozeTimerRef.current = setTimeout(() => {
              snoozeTimerRef.current = null;
              pollBroadcasts();
            }, earliestDelay);
          }
        }
      }
    } catch (err) {
      console.error('Broadcast feed fetch error:', err);
    }
  }, [isOnline, activeDelivery, token, authHeaders]);

  useEffect(() => {
    pollBroadcasts();
  }, [pollBroadcasts]);

  // Dynamic idle GPS sync while online so moving partners automatically update their service/delivery center
  const lastIdleSyncRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  useEffect(() => {
    if (!isOnline || activeDelivery || !token || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const distMeters = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const R = 6371000;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLng = ((lng2 - lng1) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLng / 2) *
          Math.sin(dLng / 2);
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const now = Date.now();
        const prev = lastIdleSyncRef.current;
        const needsInitial = profile?.currentLat == null || profile?.currentLng == null;
        if (prev && !needsInitial) {
          const moved = distMeters(prev.lat, prev.lng, lat, lng);
          if (moved < 300 || now - prev.ts < 45000) return;
        }
        lastIdleSyncRef.current = { lat, lng, ts: now };

        try {
          const res = await fetch('/api/rider/profile/status', {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify({ currentLat: lat, currentLng: lng }),
          });
          if (res.ok) {
            setProfile((p) => (p ? { ...p, currentLat: lat, currentLng: lng } : null));
            pollBroadcasts();
          }
        } catch {
          // non-blocking
        }
      },
      () => {},
      { enableHighAccuracy: false, maximumAge: 30000, timeout: 15000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isOnline, activeDelivery, token, profile?.currentLat, profile?.currentLng, authHeaders, pollBroadcasts]);

  // Real-time WebSocket triggers (0ms latency, zero background polling)
  useSocketEvent('radar:new_dispatch', (data?: { deliveryId?: string }) => {
    if (data?.deliveryId) {
      delete snoozedUntilRef.current[data.deliveryId];
    }
    pollBroadcasts();
  });

  useSocketEvent('order:status_changed', () => {
    pollBroadcasts();
    refreshData();
  });

  useSocketEvent('delivery:handover_confirmed', () => {
    refreshData();
  });

  useSocketEvent('wallet:updated', () => {
    refreshData();
  });

  useSocketEvent('payout:updated', () => {
    refreshData();
  });

  // Real-time: another rider claimed this delivery
  useSocketEvent('radar:order_claimed', (data: { deliveryId: string; claimedByRiderProfileId: string }) => {
    if (data.deliveryId) {
      delete snoozedUntilRef.current[data.deliveryId];
    }
    // If this rider is currently viewing this broadcast in IncomingRadarModal,
    // IncomingRadarModal handles displaying the "Missed Order" overlay for 3s before closing.
    // If not viewing it, poll for any other broadcasts immediately.
    if (!incomingBroadcast || incomingBroadcast.id !== data.deliveryId) {
      pollBroadcasts();
    }
  });

  // Atomic claim
  const acceptOrder = async (deliveryId: string) => {
    if (!token) return { success: false, isClaimedByOther: false, error: 'Unauthorized' };
    try {
      const res = await fetch(`/api/rider/orders/${deliveryId}/accept`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        delete snoozedUntilRef.current[deliveryId];
        const isService = data.delivery?.order?.type === 'hvac_service';
        const notes = (data.delivery?.order?.notes || data.delivery?.pickupAddress || '').toLowerCase();
        const isInstant = notes.includes('instant');
        const isScheduledService = isService && !isInstant;

        // If scheduled service, do NOT overwrite activeDelivery so advance appointments don't hijack ongoing deliveries
        if (!isScheduledService) {
          setActiveDelivery(data.delivery);
          setTimeout(() => refreshData(), 300);
        } else {
          // Refresh background counts without clearing ongoing live delivery
          setTimeout(() => refreshData(), 300);
        }
        setIncomingBroadcast(null);
        return { success: true, isScheduled: isScheduledService, isInstant, delivery: data.delivery };
      } else {
        const isClaimedByOther =
          res.status === 409 || data.code === 'ALREADY_ASSIGNED' || res.status === 404;
        if (isClaimedByOther) {
          delete snoozedUntilRef.current[deliveryId];
        }
        return {
          success: false,
          isClaimedByOther,
          error: data.message || data.error || 'Already claimed by another partner.',
        };
      }
    } catch (err) {
      return { success: false, isClaimedByOther: false, error: 'Network error claiming order.' };
    }
  };

  // Snooze dispatch alert temporarily (keeps unclaimed order available until claimed)
  const declineOrder = (deliveryId: string) => {
    snoozedUntilRef.current[deliveryId] = Date.now() + MODAL_SNOOZE_MS;
    setIncomingBroadcast((prev) => (prev?.id === deliveryId ? null : prev));
    pollBroadcasts();
  };

  // Start service explicitly from Scheduled Services tab or 1-2 hr reminder
  const startServiceJob = async (deliveryId: string) => {
    if (!token) return { success: false, error: 'Unauthorized' };
    try {
      const res = await fetch(`/api/rider/orders/${deliveryId}/start-service`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActiveDelivery(data.delivery);
        return { success: true };
      }
      return { success: false, error: data.error || 'Failed to start service.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Advance delivery turn-by-turn stage
  const advanceStage = async (nextStage: 'arrived_pickup' | 'picked_up' | 'in_transit' | 'arrived_customer') => {
    if (!token || !activeDelivery) return;
    try {
      const res = await fetch(`/api/rider/orders/${activeDelivery.id}/stage`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ stage: nextStage }),
      });
      if (res.ok) {
        const data = await res.json();
        setActiveDelivery(data.delivery);
      }
    } catch (err) {
      console.error('Error advancing delivery stage:', err);
    }
  };

  // Verify service OTP before technician starts work at doorstep
  const verifyServiceOtp = async (deliveryId: string, otp: string) => {
    if (!token) return { success: false, error: 'Unauthorized' };
    try {
      const res = await fetch(`/api/rider/orders/${deliveryId}/verify-service-otp`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ otp }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true };
      }
      return { success: false, error: data.error || 'Invalid Customer Service PIN.' };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // Complete delivery via OTP
  const completeDelivery = async (otp: string, photoProofUrl?: string, paymentCollectedVia?: 'cash' | 'razorpay') => {
    if (!token || !activeDelivery) return { success: false, error: 'No active delivery.' };
    try {
      const res = await fetch(`/api/rider/orders/${activeDelivery.id}/complete`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ otp, proofPhotoUrl: photoProofUrl, paymentCollectedVia }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setActiveDelivery(null);
        await refreshData();
        return { success: true };
      } else {
        return { success: false, error: data.error || 'Invalid OTP code.' };
      }
    } catch (err) {
      return { success: false, error: 'Failed to verify completion.' };
    }
  };

  return (
    <RiderContext.Provider
      value={{
        profile,
        isOnline,
        toggleOnline,
        updateRadius,
        updatePartnerProfile,
        uploadRiderDoc,
        activeDelivery,
        incomingBroadcast,
        acceptOrder,
        declineOrder,
        advanceStage,
        startServiceJob,
        verifyServiceOtp,
        completeDelivery,
        refreshData,
        updateGpsLocation,
        playChime: playDispatchChime,
      }}
    >
      {children}
    </RiderContext.Provider>
  );
};

export const useRider = () => {
  const ctx = useContext(RiderContext);
  if (!ctx) throw new Error('useRider must be used within RiderProvider');
  return ctx;
};
