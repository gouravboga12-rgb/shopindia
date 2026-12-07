import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE, api, getStoredToken, setStoredToken } from '../api/client';
import { PORTAL_META } from '../constants/theme';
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
  registerCustomer: (payload: { name: string; email: string; phone: string; password: string }) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<GoogleLoginResult>;
  signupWithGoogle: (payload: { credential: string; phone: string; name?: string }) => Promise<void>;
  continueAsGuest: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [activePortal, setActivePortal] = useState<PortalRole | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isGuest, setIsGuest] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [token, rawSession] = await Promise.all([
          getStoredToken(),
          AsyncStorage.getItem(SESSION_META_KEY),
        ]);
        if (token && rawSession) {
          const parsed = JSON.parse(rawSession);
          if (parsed?.portal && parsed?.user) {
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
      role: rawUser.role || portal,
      vendorId: res.vendor?.id || rawUser.vendorId,
      branchId: res.branchId || rawUser.branchId || res.profile?.branchId,
      businessName: res.vendor?.businessName,
      regionName: res.profile?.regionName,
    };

    await persistSession(portal, res.token, nextUser);
  }, []);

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

  const continueAsGuest = useCallback(() => {
    setActivePortal('customer');
    setUser(null);
    setIsGuest(true);
  }, []);

  const logout = useCallback(async () => {
    await setStoredToken(null);
    await AsyncStorage.removeItem(SESSION_META_KEY);
    setActivePortal(null);
    setUser(null);
    setIsGuest(false);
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
        registerCustomer,
        loginWithGoogle,
        signupWithGoogle,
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
