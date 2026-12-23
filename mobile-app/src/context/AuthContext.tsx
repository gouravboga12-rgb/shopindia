import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as Speech from 'expo-speech';
import { API_BASE, api, getStoredToken, setStoredToken } from '../api/client';
import { PORTAL_META } from '../constants/theme';
import { stopBackgroundLocationTracking } from '../services/backgroundLocationService';
import type { AuthUser, PortalRole } from '../types';

const SESSION_META_KEY = 'shopindia_portal_session';

export type GoogleLoginResult =
  | { status: 'signed_in' }
  | { status: 'needs_signup'; email: string; name: string };

interface AuthContextValue {
  loading: boolean;
  isAuthenticated: boolean;
  isGuest: boolean;
  activePortal: PortalRole | null;
  user: AuthUser | null;
  login: (portal: PortalRole, email: string, password: string) => Promise<void>;
  sendCustomerSignupOtp: (payload: { name: string; email: string; password: string }) => Promise<{ devOtp?: string }>;
  verifyCustomerSignupOtp: (payload: { email: string; otp: string; phone?: string }) => Promise<void>;
  registerCustomer: (payload: { name: string; email: string; phone: string; password: string }) => Promise<void>;
  uploadRiderDoc: (
    file: { uri: string; name: string; type: string; base64?: string },
    docType: 'rc' | 'aadhaar' | 'dl' | 'pan' | 'photo'
  ) => Promise<string>;
  registerRider: (payload: {
    name: string;
    email: string;
    phone: string;
    password: string;
    partnerType?: 'delivery' | 'service' | 'both';
    vehicleType?: 'bike' | 'scooter' | 'cycle' | 'van' | 'none';
    vehicleNumber?: string;
    licenseNumber?: string;
    aadhaarNumber?: string;
    panNumber?: string;
    rcUrl: string;
    aadhaarUrl: string;
    licenseUrl?: string;
    panUrl?: string;
    photoUrl?: string;
    address?: string;
    skills?: string[];
    experienceYears?: number;
    serviceRadiusKm?: number;
    currentLat?: number;
    currentLng?: number;
    otp?: string;
    verificationToken?: string;
  }) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<GoogleLoginResult>;
  signupWithGoogle: (payload: { credential: string; phone: string; name?: string }) => Promise<void>;
  updateAuthUser: (patch: Partial<AuthUser>) => Promise<void>;
  needsLocationPrompt: boolean;
  dismissLocationPrompt: () => void;
  continueAsGuest: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [activePortal, setActivePortal] = useState<PortalRole | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [needsLocationPrompt, setNeedsLocationPrompt] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [token, rawSession] = await Promise.all([
          getStoredToken(),
          AsyncStorage.getItem(SESSION_META_KEY),
        ]);
        if (token && rawSession) {
          const parsed = JSON.parse(rawSession);
          if ((parsed?.portal === 'customer' || parsed?.portal === 'rider') && parsed?.user) {
            setActivePortal(parsed.portal);
            setUser(parsed.user);
          }
        }
      } catch {
        // Ignore corrupt session
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const persistSession = async (portal: PortalRole, token: string, nextUser: AuthUser) => {
    await setStoredToken(token);
    await AsyncStorage.setItem(SESSION_META_KEY, JSON.stringify({ portal, user: nextUser }));
    setActivePortal(portal);
    setUser(nextUser);
    setIsGuest(false);
    if (portal === 'customer') {
      setNeedsLocationPrompt(true);
    }
  };

  const login = useCallback(async (portal: PortalRole, email: string, password: string) => {
    const endpoint = PORTAL_META[portal].endpoint;
    const res = await api.post<any>(endpoint, {
      email: email.trim(),
      password,
    });

    if (!res?.token) {
      throw new Error('Authentication failed: missing token.');
    }

    const rawUser = res.user || {};
    const nextUser: AuthUser = {
      id: rawUser.id || rawUser.userId || '',
      name: rawUser.name || rawUser.businessName || email,
      email: rawUser.email || email,
      phone: rawUser.phone,
      avatar: rawUser.avatar || res.profile?.photoUrl || undefined,
      photoUrl: res.profile?.photoUrl || rawUser.avatar || undefined,
      role: rawUser.role || portal,
      vendorId: res.vendor?.id || rawUser.vendorId,
      riderProfileId: res.profile?.id || rawUser.riderProfileId,
      branchId: res.branchId || rawUser.branchId || res.profile?.branchId,
      businessName: res.vendor?.businessName,
      regionName: res.profile?.regionName,
    };

    await persistSession(portal, res.token, nextUser);
  }, []);

  const sendCustomerSignupOtp = useCallback(
    async (payload: { name: string; email: string; password: string }): Promise<{ devOtp?: string }> => {
      const res = await api.post<any>('/api/customer/send-signup-otp', payload);
      return { devOtp: res?.devOtp };
    },
    []
  );

  const verifyCustomerSignupOtp = useCallback(
    async (payload: { email: string; otp: string; phone?: string }) => {
      const res = await api.post<any>('/api/customer/verify-signup-otp', {
        email: payload.email,
        otp: payload.otp,
      });
      if (!res?.token || !res?.user) {
        throw new Error('OTP verification failed: missing session token');
      }
      await persistSession('customer', res.token, {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        phone: payload.phone?.trim() || res.user.phone,
        role: 'customer',
      });
      if (payload.phone?.trim()) {
        await api
          .put('/api/customer/profile', {
            name: res.user.name,
            phone: payload.phone.trim(),
          })
          .catch(() => {});
      }
    },
    []
  );

  const registerCustomer = useCallback(async (payload: { name: string; email: string; phone: string; password: string }) => {
    const res = await api.post<any>('/api/customer/register', payload);
    if (res?.token && res?.user) {
      await persistSession('customer', res.token, {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        phone: res.user.phone,
        role: 'customer',
      });
    }
  }, []);

  const loginWithGoogle = useCallback(async (credential: string): Promise<GoogleLoginResult> => {
    const res = await fetch(`${API_BASE}/api/customer/google/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 404 && data?.notFound) {
      return {
        status: 'needs_signup',
        email: data.email || '',
        name: data.name || '',
      };
    }

    if (!res.ok || !data?.token || !data?.user) {
      throw new Error(data?.error || 'Google sign-in failed');
    }

    await persistSession('customer', data.token, {
      id: data.user.id,
      name: data.user.name,
      email: data.user.email,
      phone: data.user.phone,
      role: 'customer',
    });
    return { status: 'signed_in' };
  }, []);

  const signupWithGoogle = useCallback(async (payload: { credential: string; phone: string; name?: string }) => {
    const res = await api.post<any>('/api/customer/google/signup', payload);
    if (!res?.token || !res?.user) {
      throw new Error('Google sign-up failed: missing session token');
    }
    await persistSession('customer', res.token, {
      id: res.user.id,
      name: res.user.name,
      email: res.user.email,
      phone: res.user.phone,
      role: 'customer',
    });
  }, []);

  const uploadRiderDoc = useCallback(
    async (
      file: { uri: string; name: string; type: string; base64?: string },
      docType: 'rc' | 'aadhaar' | 'dl' | 'pan' | 'photo'
    ): Promise<string> => {
      // 1. Prefer compressed JSON base64 upload (avoids Android OkHttp FormData content:// URI issues)
      if (file.base64) {
        try {
          const jsonRes = await api.post<any>('/api/rider/auth/upload-doc', {
            docType,
            imageBase64: file.base64,
            fileName: file.name || `${docType}_${Date.now()}.jpg`,
            mimeType: file.type || 'image/jpeg',
          });
          if (jsonRes?.url) {
            return jsonRes.url;
          }
        } catch (err: any) {
          if (!file.uri) throw err;
        }
      }

      // 2. Fallback: multipart FormData binary upload
      if (file.uri) {
        const form = new FormData();
        form.append('docType', docType);
        form.append('file', {
          uri: file.uri,
          name: file.name || `${docType}_${Date.now()}.jpg`,
          type: file.type || 'image/jpeg',
        } as any);

        const res = await fetch(
          `${API_BASE}/api/rider/auth/upload-doc?docType=${encodeURIComponent(docType)}`,
          {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: form,
          }
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.url) {
          return data.url;
        }
        throw new Error(data?.error || `Document upload failed (${res.status})`);
      }

      throw new Error('No file data available to upload.');
    },
    []
  );

  const registerRider = useCallback(
    async (payload: {
      name: string;
      email: string;
      phone: string;
      password: string;
      partnerType?: 'delivery' | 'service' | 'both';
      vehicleType?: 'bike' | 'scooter' | 'cycle' | 'van' | 'none';
      vehicleNumber?: string;
      licenseNumber?: string;
      aadhaarNumber?: string;
      panNumber?: string;
      rcUrl: string;
      aadhaarUrl: string;
      licenseUrl?: string;
      panUrl?: string;
      photoUrl?: string;
      address?: string;
      skills?: string[];
      experienceYears?: number;
      serviceRadiusKm?: number;
      currentLat?: number;
      currentLng?: number;
      otp?: string;
      verificationToken?: string;
    }) => {
      const res = await api.post<any>('/api/rider/auth/register', payload);
      if (!res?.token || !res?.user) {
        throw new Error('Rider registration failed: missing session token');
      }
      await persistSession('rider', res.token, {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        phone: res.user.phone,
        photoUrl: res.profile?.photoUrl || payload.photoUrl,
        role: 'rider',
        riderProfileId: res.profile?.id || res.user.riderProfileId,
      });
    },
    []
  );

  const updateAuthUser = useCallback(
    async (patch: Partial<AuthUser>) => {
      setUser((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...patch };
        if (activePortal) {
          AsyncStorage.setItem(
            SESSION_META_KEY,
            JSON.stringify({ portal: activePortal, user: next })
          ).catch(() => {});
        }
        return next;
      });
    },
    [activePortal]
  );

  const continueAsGuest = useCallback(() => {
    setActivePortal('customer');
    setUser(null);
    setIsGuest(true);
  }, []);

  const logout = useCallback(async () => {
    Speech.stop();
    Vibration.cancel();
    GoogleSignin.signOut().catch(() => {});
    await stopBackgroundLocationTracking().catch(() => {});
    try {
      const pushToken = await AsyncStorage.getItem('shopindia_expo_push_token');
      await api
        .post('/api/notifications/unregister-token', pushToken ? { expoPushToken: pushToken } : {})
        .catch(() => {});
      await AsyncStorage.removeItem('shopindia_expo_push_token');
    } catch {}
    await setStoredToken(null);
    await AsyncStorage.removeItem(SESSION_META_KEY);
    setActivePortal(null);
    setUser(null);
    setIsGuest(false);
    setNeedsLocationPrompt(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        isAuthenticated: Boolean(user && activePortal),
        isGuest,
        activePortal,
        user,
        login,
        sendCustomerSignupOtp,
        verifyCustomerSignupOtp,
        registerCustomer,
        uploadRiderDoc,
        registerRider,
        loginWithGoogle,
        signupWithGoogle,
        updateAuthUser,
        needsLocationPrompt,
        dismissLocationPrompt: () => setNeedsLocationPrompt(false),
        continueAsGuest,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
