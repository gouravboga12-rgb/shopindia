import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { Product } from '../data/types';

const RAW_API = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API.replace(/\/api\/?$/, '').replace(/\/$/, '');
import { api } from '../lib/api';
import { getCustomerToken, requireCustomerAuth } from '../lib/customerAuth';
import { isProductOutOfStock, getAvailableStock } from '../lib/stock';
import { useSocketEvent } from '../lib/socket';

export type VerticalType = 'shop' | 'quick' | 'services';
export type PathType = 'home' | 'search' | 'detail' | 'cart' | 'orders' | 'profile' | 'dashboard' | 'notifications' | 'category' | 'wishlist' | 'about' | 'careers' | 'vendor-guide' | 'refund-policy' | 'terms' | 'privacy' | 'support';

export interface OrderItem {
  product: Product;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber?: string;
  date: string;
  createdAt?: string;
  items: OrderItem[];
  total: number;
  vertical: VerticalType;
  status: 'placed' | 'confirmed' | 'packing' | 'shipping' | 'delivered' | 'cancelled' | string;
  deliveryTimeEstimate?: string;
  location?: string;
  customer?: {
    name?: string;
    email?: string;
    phone?: string;
  };
  vendor?: {
    id?: string;
    businessName?: string;
    phone?: string;
    email?: string;
    street?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };
  deliveryAddress?: {
    street?: string;
    city?: string;
    state?: string;
    postalCode?: string;
  } | string;
}

export type NotificationType = 'order' | 'quick' | 'service' | 'promo' | 'alert';

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  actionText?: string;
  link?: string;
  icon: any;
  color: string;
  bg: string;
}

interface AppContextType {
  currentVertical: VerticalType;
  setCurrentVertical: (vertical: VerticalType) => void;
  currentPath: PathType;
  navigateTo: (path: PathType, productId?: string) => void;
  goBack: () => void;
  history: PathType[];
  selectedProductId: string | null;
  setSelectedProductId: (id: string | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  location: string;
  userCoords: { lat: number | null; lng: number | null; city?: string; pincode?: string };
  setLocation: (loc: string, coords?: { lat?: number | null; lng?: number | null; city?: string; pincode?: string }) => void;
  verticalAvailability: { shop: boolean; quick: boolean; services: boolean };
  cart: OrderItem[];
  addToCart: (product: Product) => boolean;
  updateCartItemProduct: (product: Product) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  getCartTotal: () => number;
  orders: Order[];
  placeOrder: (payload: { addressId: string; paymentMethodId: string; items: any[]; total: number; vertical?: VerticalType; paymentMethod?: string; notes?: string; bookingMode?: string; deliveryPincode?: string; deliveryName?: string; deliveryPhone?: string; deliveryAddress?: { line1?: string; line2?: string; city?: string; state?: string; pincode?: string }; couponCode?: string; prescriptionUrl?: string; prescriptionPatient?: string; prescriptionAge?: string; prescriptionNotes?: string; latitude?: number; longitude?: number; razorpayPayment?: { orderId: string; paymentId: string; signature: string } }) => Promise<any>;
  cancelOrder: (orderId: string) => Promise<void>;
  updateOrderStatus: (orderId: string, status: string) => Promise<void>;
  notifications: Notification[];
  addNotification: (n: Omit<Notification, 'id' | 'read' | 'timestamp'>) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  deleteNotification: (id: string) => void;
  clearAllNotifications: () => void;
  lastAddedProduct: { product: Product; timestamp: number } | null;
  clearLastAddedProduct: () => void;
  requireAuth: (actionDescription?: string) => boolean;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Resolve route and vertical from clean path (and auto-clean legacy hashes)
  const initialRoute = React.useMemo(() => {
    if (window.location.hash.startsWith('#/')) {
      const clean = window.location.hash.slice(1);
      window.history.replaceState(null, '', clean);
    }
    const searchParams = new URLSearchParams(window.location.search);
    const prodMatch = window.location.pathname.match(/^\/product\/([^/?#]+)/i);
    const urlProductId = prodMatch?.[1] ? decodeURIComponent(prodMatch[1]) : (searchParams.get('productId') || searchParams.get('id'));
    const p = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
    if (p.startsWith('/detail') || p.startsWith('/product/') || urlProductId) return { path: 'detail' as PathType, vertical: 'shop' as VerticalType, productId: urlProductId };
    if (p === '/dashboard' || p === '/account') return { path: 'dashboard' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/profile' || p === '/login' || p === '/signin') return { path: 'profile' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/orders') return { path: 'orders' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/cart') return { path: 'cart' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/search') return { path: 'search' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/category' || p === '/categories') return { path: 'category' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/notifications') return { path: 'notifications' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/about' || p === '/about-us') return { path: 'about' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/careers' || p === '/career' || p === '/riders' || p === '/technicians') return { path: 'careers' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/sell' || p === '/register-vendor' || p === '/vendor-guide') return { path: 'vendor-guide' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/refund-policy' || p === '/refunds' || p === '/cancellation-and-returns') return { path: 'refund-policy' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/terms' || p === '/terms-and-conditions' || p === '/terms-of-use') return { path: 'terms' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/privacy' || p === '/privacy-policy') return { path: 'privacy' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/support' || p === '/contact' || p === '/help' || p === '/customer-support') return { path: 'support' as PathType, vertical: 'shop' as VerticalType };
    if (p === '/quick') return { path: 'home' as PathType, vertical: 'quick' as VerticalType };
    if (p === '/services' || p === '/glacons') return { path: 'home' as PathType, vertical: 'services' as VerticalType };
    return { path: 'home' as PathType, vertical: 'shop' as VerticalType };
  }, []);

  // Navigation states
  const [currentPath, setCurrentPath] = useState<PathType>(initialRoute.path);
  const [history, setHistory] = useState<PathType[]>([initialRoute.path]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialRoute.productId || null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Business vertical
  const [currentVertical, setCurrentVerticalState] = useState<VerticalType>(initialRoute.vertical);

  // Location & GPS Coordinates
  const [location, setLocationState] = useState<string>(() => {
    return localStorage.getItem('shopindia_user_location') || 'Bengaluru, Karnataka';
  });

  const [userCoords, setUserCoords] = useState<{ lat: number | null; lng: number | null; city?: string; pincode?: string }>(() => {
    try {
      const stored = localStorage.getItem('shopindia_user_coords');
      return stored ? JSON.parse(stored) : { lat: 12.9716, lng: 77.5946, city: 'Bengaluru', pincode: '560001' };
    } catch {
      return { lat: 12.9716, lng: 77.5946, city: 'Bengaluru', pincode: '560001' };
    }
  });

  const setLocation = (loc: string, coords?: { lat?: number | null; lng?: number | null; city?: string; pincode?: string }) => {
    setLocationState(loc);
    localStorage.setItem('shopindia_user_location', loc);
    if (coords) {
      setUserCoords(prev => {
        const next = {
          lat: coords.lat !== undefined ? coords.lat : prev.lat,
          lng: coords.lng !== undefined ? coords.lng : prev.lng,
          city: coords.city !== undefined ? coords.city : prev.city,
          pincode: coords.pincode !== undefined ? coords.pincode : prev.pincode,
        };
        localStorage.setItem('shopindia_user_coords', JSON.stringify(next));
        return next;
      });
    }
  };

  // Listen for active address & location updates across app
  useEffect(() => {
    const handleLocationSync = () => {
      const loc = localStorage.getItem('shopindia_user_location');
      if (loc) setLocationState(loc);
      try {
        const storedCoords = localStorage.getItem('shopindia_user_coords');
        if (storedCoords) setUserCoords(JSON.parse(storedCoords));
      } catch {}
    };

    window.addEventListener('shopindia:location_updated', handleLocationSync);
    return () => window.removeEventListener('shopindia:location_updated', handleLocationSync);
  }, []);

  const [verticalAvailability, setVerticalAvailability] = useState<{ shop: boolean; quick: boolean; services: boolean }>({
    shop: true,
    quick: true,
    services: true,
  });

  useEffect(() => {
    let cancelled = false;
    const rawBase = import.meta.env.VITE_API_URL || '';
    const base = rawBase.replace(/\/api\/?$/, '').replace(/\/$/, '');
    const params = new URLSearchParams();
    if (userCoords?.lat != null) params.set('lat', String(userCoords.lat));
    if (userCoords?.lng != null) params.set('lng', String(userCoords.lng));
    if (userCoords?.city) params.set('city', userCoords.city);
    if (userCoords?.pincode) params.set('pincode', userCoords.pincode);
    const qs = params.toString() ? `?${params.toString()}` : '';

    fetch(`${base}/api/products/vertical-availability${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const next = {
          shop: data.shop !== false,
          quick: Boolean(data.quick),
          services: Boolean(data.services),
        };
        setVerticalAvailability(next);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [userCoords?.lat, userCoords?.lng, userCoords?.city, userCoords?.pincode]);

  // Cart (persisted only for authenticated customers)
  const [cart, setCart] = useState<OrderItem[]>(() => {
    if (!getCustomerToken()) return [];
    try {
      const saved = localStorage.getItem('shopindia_cart');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (!getCustomerToken()) return;
    try {
      localStorage.setItem('shopindia_cart', JSON.stringify(cart));
    } catch (e) {
      console.error('Failed to save cart to localStorage', e);
    }
  }, [cart]);
  const [lastAddedProduct, setLastAddedProduct] = useState<{ product: Product; timestamp: number } | null>(null);

  const clearLastAddedProduct = useCallback(() => {
    setLastAddedProduct(null);
  }, []);

  // Orders
  const [orders, setOrders] = useState<Order[]>([]);

  // Notifications (scoped strictly to authenticated customers)
  const [notifications, setNotifications] = useState<Notification[]>(() => {
    if (!getCustomerToken()) return [];
    try {
      const saved = localStorage.getItem('shopindia_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!getCustomerToken()) return;
    try {
      localStorage.setItem('shopindia_notifications', JSON.stringify(notifications));
    } catch (e) {
      console.error('Failed to save notifications to localStorage', e);
    }
  }, [notifications]);

  const addNotification = (n: Omit<Notification, 'id' | 'read' | 'timestamp'>) => {
    const newNotif: Notification = {
      ...n,
      id: Math.random().toString(36).substring(7),
      read: false,
      timestamp: 'Just now'
    };
    setNotifications(prev => {
      const updated = [newNotif, ...prev];
      try {
        localStorage.setItem('shopindia_notifications', JSON.stringify(updated));
      } catch { }
      return updated;
    });
  };

  const markAsRead = async (id: string) => {
    setNotifications(prev => {
      const updated = prev.map(n => n.id === id ? { ...n, read: true } : n);
      try {
        localStorage.setItem('shopindia_notifications', JSON.stringify(updated));
      } catch { }
      return updated;
    });
    try {
      await api.patch(`/api/customer/notifications/${id}/read`, {});
    } catch { }
  };

  const markAllAsRead = async () => {
    setNotifications(prev => {
      const updated = prev.map(n => ({ ...n, read: true }));
      try {
        localStorage.setItem('shopindia_notifications', JSON.stringify(updated));
      } catch { }
      return updated;
    });
    try {
      await api.post('/api/customer/notifications/read-all', {});
    } catch { }
  };

  const deleteNotification = async (id: string) => {
    setNotifications(prev => {
      const updated = prev.filter(n => n.id !== id);
      try {
        localStorage.setItem('shopindia_notifications', JSON.stringify(updated));
      } catch { }
      return updated;
    });
    try {
      await api.delete(`/api/customer/notifications/${id}`);
    } catch { }
  };

  const clearAllNotifications = async () => {
    setNotifications([]);
    try {
      localStorage.removeItem('shopindia_notifications');
    } catch { }
    try {
      await api.delete('/api/customer/notifications/clear-all');
    } catch { }
  };

  // Fetch initial data from API
  useEffect(() => {
    const fetchAppData = async () => {
      const token = getCustomerToken();
      if (!token) return;
      try {
        const [cartRes, ordersRes, notifsRes] = await Promise.allSettled([
          api.get<{ items: any[] }>('/api/customer/cart').catch(() => null),
          api.get<{ orders: Order[] }>('/api/orders').catch(() => null),
          api.get<any>('/api/customer/notifications').catch(() => null)
        ]);

        if (cartRes.status === 'fulfilled' && Array.isArray(cartRes.value?.items) && cartRes.value.items.length > 0) {
          setCart(prev => {
            if (prev.length === 0) return cartRes.value!.items;
            const merged = [...prev];
            for (const sItem of cartRes.value!.items) {
              if (!merged.some(m => m.product?.id === sItem.product?.id)) {
                merged.push(sItem);
              }
            }
            return merged;
          });
        }
        if (ordersRes.status === 'fulfilled' && ordersRes.value?.orders) setOrders(ordersRes.value.orders);
        if (notifsRes.status === 'fulfilled' && notifsRes.value?.notifications && Array.isArray(notifsRes.value.notifications) && notifsRes.value.notifications.length > 0) {
          setNotifications(prev => {
            const serverNotifs = notifsRes.value.notifications.map((sn: any) => {
              const isQuick = sn.type === 'quick' || sn.category === 'quick';
              const isService = sn.type === 'service' || sn.category === 'service';
              const isPromo = sn.type === 'promo' || sn.category === 'promotion' || sn.category === 'coupon';
              const isAlert = sn.category === 'alert' || sn.category === 'system';

              let actionText: string | undefined = undefined;
              if (sn.link) {
                actionText = 'Open Link';
              } else if (isQuick || sn.type === 'order') {
                actionText = 'View Order';
              } else if (isService) {
                actionText = 'View Booking';
              } else {
                actionText = 'View Details';
              }

              return {
                id: sn.id || Math.random().toString(),
                type: (isQuick ? 'quick' : isService ? 'service' : isPromo ? 'promo' : isAlert ? 'alert' : 'order') as NotificationType,
                title: sn.title,
                message: sn.message,
                read: sn.isRead || false,
                timestamp: sn.createdAt ? new Date(sn.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recently',
                actionText,
                link: sn.link || undefined,
                icon: isQuick ? 'Zap' : isService ? 'Wrench' : isAlert ? 'Bell' : 'Package',
                color: isQuick ? 'text-[#E5B500]' : isService ? 'text-amber-600' : isAlert ? 'text-purple-600' : 'text-blue-600',
                bg: isQuick ? 'bg-amber-50' : isService ? 'bg-orange-50' : isAlert ? 'bg-purple-50' : 'bg-blue-50'
              };
            });
            const ids = new Set(prev.map(p => p.id));
            const fresh = serverNotifs.filter((s: any) => !ids.has(s.id));
            const combined = [...fresh, ...prev];
            try {
              localStorage.setItem('shopindia_notifications', JSON.stringify(combined));
            } catch { }
            return combined;
          });
        }
      } catch (err) {
        console.error('Failed to fetch App data', err);
      }
    };
    fetchAppData();

    const handleLocationChange = () => {
      if (window.location.hash.startsWith('#/')) {
        const clean = window.location.hash.slice(1);
        window.history.replaceState(null, '', clean);
      }
      const searchParams = new URLSearchParams(window.location.search);
      const prodMatch = window.location.pathname.match(/^\/product\/([^/?#]+)/i);
      const urlProductId = prodMatch?.[1] ? decodeURIComponent(prodMatch[1]) : (searchParams.get('productId') || searchParams.get('id'));
      const p = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
      if (p.startsWith('/detail') || p.startsWith('/product/') || urlProductId) {
        if (urlProductId) setSelectedProductId(urlProductId);
        setCurrentPath('detail');
      } else if (p === '/dashboard' || p === '/account') setCurrentPath('dashboard');
      else if (p === '/profile' || p === '/login' || p === '/signin') setCurrentPath('profile');
      else if (p === '/orders') setCurrentPath('orders');
      else if (p === '/cart') setCurrentPath('cart');
      else if (p === '/search') setCurrentPath('search');
      else if (p === '/category' || p === '/categories') setCurrentPath('category');
      else if (p === '/notifications') setCurrentPath('notifications');
      else if (p === '/about' || p === '/about-us') setCurrentPath('about');
      else if (p === '/careers' || p === '/career' || p === '/riders' || p === '/technicians') setCurrentPath('careers');
      else if (p === '/sell' || p === '/register-vendor' || p === '/vendor-guide') setCurrentPath('vendor-guide');
      else if (p === '/refund-policy' || p === '/refunds' || p === '/cancellation-and-returns') setCurrentPath('refund-policy');
      else if (p === '/terms' || p === '/terms-and-conditions' || p === '/terms-of-use') setCurrentPath('terms');
      else if (p === '/privacy' || p === '/privacy-policy') setCurrentPath('privacy');
      else if (p === '/support' || p === '/contact' || p === '/help' || p === '/customer-support') setCurrentPath('support');
      else if (p === '/quick') {
        setCurrentPath('home');
        setCurrentVerticalState('quick');
      } else if (p === '/services' || p === '/glacons') {
        setCurrentPath('home');
        setCurrentVerticalState('services');
      } else if (p === '/shop' || p === '/') {
        setCurrentPath('home');
        setCurrentVerticalState('shop');
      }
    };

    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('shopindia:navigate', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('shopindia:navigate', handleLocationChange);
    };
  }, []);

  // Real-time synchronization when order status changes or a new order is confirmed
  // (Zero background polling)
  useSocketEvent('order:status_changed', (payload: any) => {
    if (payload?.orderId) {
      setOrders(prev => prev.map(o => (o.id === payload.orderId || (o as any)._id === payload.orderId) ? { ...o, status: payload.status } : o));
    }
  });

  useSocketEvent('order:created', () => {
    const token = getCustomerToken();
    if (token) {
      api.get<{ orders: Order[] }>('/api/orders').then(res => {
        if (res?.orders) setOrders(res.orders);
      }).catch(() => { });
    }
  });

  // Custom Navigation function
  const navigateTo = (path: PathType, productId?: string) => {
    if (productId) {
      setSelectedProductId(productId);
    }
    setHistory(prev => [...prev, path]);
    setCurrentPath(path);

    // Scroll window and document to the top immediately
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    const activePid = productId || selectedProductId;
    const targetUrl = path === 'detail'
      ? (activePid ? `/product/${encodeURIComponent(activePid)}` : '/detail')
      : path === 'home'
      ? (currentVertical === 'shop' ? '/' : `/${currentVertical}`)
      : `/${path}`;

    if (window.location.pathname !== targetUrl && `${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new Event('shopindia:navigate'));
    }
  };

  const goBack = () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    const resolveHomeUrl = (v: VerticalType) => {
      if (v === 'quick') return '/quick';
      if (v === 'services') return '/services';
      return '/';
    };

    if (history.length > 1) {
      const newHistory = [...history];
      newHistory.pop(); // Remove current path (e.g. 'detail')
      let prevPath = newHistory[newHistory.length - 1];

      // If previous path was 'detail' (e.g. hopped between related products), pop until reaching referring screen
      while (prevPath === 'detail' && newHistory.length > 1) {
        newHistory.pop();
        prevPath = newHistory[newHistory.length - 1];
      }

      // Safety guard: if previous path was 'dashboard' or 'profile' or empty, return safely to current panel's home
      if (prevPath === 'dashboard' || prevPath === 'profile' || !prevPath) {
        prevPath = 'home';
      }

      setHistory(newHistory);
      setCurrentPath(prevPath);
      const targetUrl = prevPath === 'home' ? resolveHomeUrl(currentVertical) : `/${prevPath}`;
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new Event('shopindia:navigate'));
    } else {
      setHistory(['home']);
      setCurrentPath('home');
      const targetUrl = resolveHomeUrl(currentVertical);
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new Event('shopindia:navigate'));
    }
  };

  const setCurrentVertical = (vertical: VerticalType) => {
    setCurrentVerticalState(vertical);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    // When changing verticals on mobile/desktop, go back to home to display the correct feed
    setCurrentPath('home');
    const targetUrl = vertical === 'shop' ? '/' : `/${vertical}`;
    window.history.pushState(null, '', targetUrl);
    window.dispatchEvent(new Event('shopindia:navigate'));
  };

  const getCartItemKey = (p: Product) =>
    p.variantId ? `${p.id}::${p.variantId}` : p.id;

  // Cart operations
  const addToCart = (product: Product): boolean => {
    if (!requireCustomerAuth('add products to your cart, buy items, or book services')) {
      return false;
    }
    if (isProductOutOfStock(product)) {
      alert('This product is currently out of stock.');
      return false;
    }
    const targetKey = getCartItemKey(product);
    const maxStock = getAvailableStock(product);
    const existingItem = cart.find(item => getCartItemKey(item.product) === targetKey);
    const currentQty = existingItem ? existingItem.quantity : 0;
    if (maxStock !== null && currentQty + 1 > maxStock) {
      alert(`Only ${maxStock} unit${maxStock === 1 ? '' : 's'} available in stock.`);
      return false;
    }
    setLastAddedProduct({ product, timestamp: Date.now() });
    setCart(prevCart => {
      const existing = prevCart.find(item => getCartItemKey(item.product) === targetKey);
      if (existing) {
        return prevCart.map(item =>
          getCartItemKey(item.product) === targetKey ? { ...item, product, quantity: item.quantity + 1 } : item
        );
      }
      return [...prevCart, { product, quantity: 1 }];
    });
    return true;
  };

  const updateCartItemProduct = (product: Product) => {
    const targetKey = getCartItemKey(product);
    setCart(prevCart =>
      prevCart.map(item =>
        getCartItemKey(item.product) === targetKey ? { ...item, product } : item
      )
    );
  };

  const removeFromCart = (productIdOrKey: string) => {
    setCart(prevCart =>
      prevCart.filter(item => getCartItemKey(item.product) !== productIdOrKey && item.product.id !== productIdOrKey)
    );
  };

  const updateQuantity = (productIdOrKey: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productIdOrKey);
      return;
    }
    const currentItem = cart.find(
      item => getCartItemKey(item.product) === productIdOrKey || item.product.id === productIdOrKey
    );
    const maxStock = getAvailableStock(currentItem?.product);
    let nextQuantity = quantity;
    if (maxStock !== null && quantity > maxStock) {
      if (maxStock <= 0) {
        alert('This product is currently out of stock.');
        return;
      }
      alert(`Only ${maxStock} unit${maxStock === 1 ? '' : 's'} available in stock.`);
      nextQuantity = maxStock;
    }
    setCart(prevCart =>
      prevCart.map(item =>
        (getCartItemKey(item.product) === productIdOrKey || item.product.id === productIdOrKey)
          ? { ...item, quantity: nextQuantity }
          : item
      )
    );
  };

  const clearCart = () => {
    setCart([]);
  };

  const getCartTotal = () => {
    return cart.reduce((total, item) => total + item.product.price * item.quantity, 0);
  };

  // Order placement (persists to the backend API)
  const placeOrder = async (payload: { addressId: string; paymentMethodId: string; items: any[]; total: number; vertical?: VerticalType; paymentMethod?: string; notes?: string; bookingMode?: string; deliveryPincode?: string; deliveryName?: string; deliveryPhone?: string; deliveryAddress?: { line1?: string; line2?: string; city?: string; state?: string; pincode?: string }; couponCode?: string; prescriptionUrl?: string; prescriptionPatient?: string; prescriptionAge?: string; prescriptionNotes?: string; latitude?: number; longitude?: number; razorpayPayment?: { orderId: string; paymentId: string; signature: string } }) => {
    try {
      const created = await api.post<any>('/api/orders', {
        ...payload,
        paymentMethod: payload.paymentMethod || (payload.paymentMethodId === 'COD' ? 'cod' : 'razorpay'),
        vertical: payload.vertical || currentVertical
      });
      // Fetch orders again to get the new order
      const res = await api.get<{ orders: Order[] }>('/api/orders');
      if (res.orders) setOrders(res.orders);

      // Add a live notification for the placed order
      const isQuick = currentVertical === 'quick';
      const isService = currentVertical === 'services';

      addNotification({
        type: isQuick ? 'quick' : isService ? 'service' : 'order',
        title: isQuick ? 'Arriving in 10 mins! ⚡' : isService ? 'Service Booked 🛠️' : 'Order Placed! 🎉',
        message: isQuick
          ? 'Your 10 Min delivery order has been placed and is being packed.'
          : isService
            ? 'Your service appointment has been successfully booked.'
            : 'Your order has been placed! Expected delivery in 2-4 business days via express courier.',
        actionText: 'Track Order',
        icon: isQuick ? 'Zap' : isService ? 'Wrench' : 'Package',
        color: isQuick ? 'text-[#E5B500]' : isService ? 'text-amber-600' : 'text-blue-600',
        bg: isQuick ? 'bg-[#FFDF00]/20' : isService ? 'bg-amber-50' : 'bg-blue-50'
      });

      clearCart();
      navigateTo('orders');
      return created;
    } catch (err) {
      console.error('Failed to place order', err);
      throw err;
    }
  };

  const cancelOrder = async (orderId: string) => {
    try {
      const token = getCustomerToken();
      const res = await fetch(`${API_BASE}/api/orders/${orderId}/cancel`, {
        method: 'POST',
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) throw new Error('Cancel failed');

      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: 'cancelled' } : o));
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  const updateOrderStatus = async (orderId: string, status: string) => {
    try {
      const token = getCustomerToken();
      const res = await fetch(`${API_BASE}/api/orders/${orderId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status })
      });
      if (!res.ok) throw new Error('Update failed');

      setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: status as any } : o));
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  return (
    <AppContext.Provider
      value={{
        currentVertical,
        setCurrentVertical,
        currentPath,
        navigateTo,
        goBack,
        history,
        selectedProductId,
        setSelectedProductId,
        searchQuery,
        setSearchQuery,
        location,
        userCoords,
        setLocation,
        verticalAvailability,
        cart,
        addToCart,
        updateCartItemProduct,
        removeFromCart,
        updateQuantity,
        clearCart,
        getCartTotal,
        orders,
        placeOrder,
        cancelOrder,
        updateOrderStatus,
        notifications,
        addNotification,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        clearAllNotifications,
        lastAddedProduct,
        clearLastAddedProduct,
        requireAuth: requireCustomerAuth
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};

