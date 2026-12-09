export interface CustomerUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  avatar?: string | null;
}

const TOKEN_KEY = 'shopindia_customer_token';
const USER_KEY = 'shopindia_customer_user';

const RAW_API = import.meta.env.VITE_API_URL || 'http://localhost:5001';
export const API_BASE = RAW_API.replace(/\/api\/?$/, '').replace(/\/$/, '');

export const getCustomerToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const isCustomerAuthenticated = (): boolean => !!getCustomerToken();

export const requireCustomerAuth = (actionDescription = 'add products to cart, buy items, or book services'): boolean => {
  const token = getCustomerToken();
  if (!token) {
    const msg = `Please login to your account first to ${actionDescription}.`;
    sessionStorage.setItem('shopindia_auth_redirect', window.location.pathname);
    sessionStorage.setItem('shopindia_auth_prompt_message', msg);
    alert(msg);
    // Immediately redirect to login / profile authentication view
    const targetUrl = '/profile';
    if (window.location.pathname !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new Event('shopindia:navigate'));
    }
    return false;
  }
  return true;
};

export const getCustomerUser = (): CustomerUser | null => {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
};

export const CUSTOMER_CACHE_KEYS = [
  'shopindia_customer_addresses',
  'shopindia_customer_notifications',
  'shopindia_customer_wishlist',
  'shopindia_customer_recently_viewed',
  'shopindia_notifications',
  'shopindia_cart',
  'shopindia_active_address_id',
  'shopindia_recent_locations',
  'shopindia_user_location',
  'shopindia_user_coords',
];

export const clearCustomerDataCaches = () => {
  for (const key of CUSTOMER_CACHE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
};

export const setCustomerSession = (token: string, user: CustomerUser) => {
  clearCustomerDataCaches();
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
};

export const clearCustomerSession = () => {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  clearCustomerDataCaches();
};

// ─── Signup OTP Flow ──────────────────────────────────────────────────────────

/** Step 1: Send a 6-digit OTP to the email for signup verification */
export async function sendSignupOtp(name: string, email: string, password: string) {
  const res = await fetch(`${API_BASE}/api/customer/send-signup-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Step 2: Verify the OTP and create the account; returns { token, user } */
export async function verifySignupOtp(email: string, otp: string) {
  const res = await fetch(`${API_BASE}/api/customer/verify-signup-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ─── Legacy direct register (no OTP) ─────────────────────────────────────────
export async function registerCustomer(name: string, email: string, password: string) {
  const res = await fetch(`${API_BASE}/api/customer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ─── Login ────────────────────────────────────────────────────────────────────
export async function loginCustomer(email: string, password: string) {
  const res = await fetch(`${API_BASE}/api/customer/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function fetchCustomerOrders(email?: string) {
  const token = getCustomerToken();
  if (!token) throw new Error('Not authenticated');
  const q = email ? `?email=${encodeURIComponent(email)}` : '';
  const res = await fetch(`${API_BASE}/api/orders${q}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.orders || [];
}

// ─── Google Identity Services (GIS) Auth ──────────────────────────────────
export interface DecodedGoogleUser {
  email: string;
  name: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  sub: string;
}

export function decodeGoogleCredential(credential: string): DecodedGoogleUser | null {
  try {
    const base64Url = credential.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error('Failed to decode Google credential:', e);
    return null;
  }
}

export async function loginWithGoogle(credential: string) {
  const res = await fetch(`${API_BASE}/api/customer/google/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || `HTTP ${res.status}`);
    err.notFound = data.notFound;
    err.email = data.email;
    err.name = data.name;
    err.picture = data.picture;
    throw err;
  }
  return data;
}

export async function signupWithGoogle(credential: string, phone: string, name?: string) {
  const res = await fetch(`${API_BASE}/api/customer/google/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential, phone, name }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || `HTTP ${res.status}`);
    err.alreadyExists = data.alreadyExists;
    throw err;
  }
  return data;
}

// ─── Password Reset OTP Flow ──────────────────────────────────────────────────
export async function requestPasswordReset(email: string) {
  const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function verifyPasswordResetOtp(email: string, otp: string) {
  const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function resetPassword(email: string, otp: string, newPassword: string) {
  const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp, newPassword }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
