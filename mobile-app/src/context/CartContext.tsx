import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import { api } from '../api/client';
import { useAuth } from './AuthContext';
import type { CartItem, Product, VerticalType } from '../types';

const CART_STORAGE_KEY = 'shopindia_cart_v1';
const LOCATION_STORAGE_KEY = 'shopindia_location_v1';

export interface SelectedLocation {
  label: string;
  city: string;
  pincode: string;
  lat?: number;
  lng?: number;
}

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  activeVertical: VerticalType;
  setActiveVertical: (v: VerticalType) => void;
  selectedLocation: SelectedLocation;
  setSelectedLocation: (loc: SelectedLocation) => void;
  detectGpsLocation: () => Promise<SelectedLocation | null>;
  resolveManualLocation: (pincode: string, cityHint?: string) => Promise<SelectedLocation>;
  addToCart: (product: Product, qty?: number) => void;
  updateCartItemProduct: (productId: string, updatedProduct: Product) => void;
  updateQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  getItemQty: (productId: string) => number;
  pendingProductId: string | null;
  setPendingProductId: (id: string | null) => void;
}

const DEFAULT_LOCATION: SelectedLocation = {
  label: 'Hyderabad • 500060',
  city: 'Hyderabad',
  pincode: '500060',
  lat: 17.3732,
  lng: 78.5385,
};

const CartContext = createContext<CartContextValue | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const cartStorageKey = `${CART_STORAGE_KEY}_${user?.id || 'guest'}`;
  const [items, setItems] = useState<CartItem[]>([]);
  const [activeVertical, setActiveVertical] = useState<VerticalType>('shop');
  const [selectedLocation, setSelectedLocationState] = useState<SelectedLocation>(DEFAULT_LOCATION);
  const [pendingProductId, setPendingProductId] = useState<string | null>(null);

  useEffect(() => {
    setItems([]);
    (async () => {
      try {
        const [rawCart, rawLoc] = await Promise.all([
          AsyncStorage.getItem(cartStorageKey),
          AsyncStorage.getItem(LOCATION_STORAGE_KEY),
        ]);
        if (rawCart) {
          const parsed = JSON.parse(rawCart);
          if (Array.isArray(parsed)) setItems(parsed);
        }
        if (rawLoc) {
          const parsedLoc = JSON.parse(rawLoc);
          if (parsedLoc?.pincode) setSelectedLocationState(parsedLoc);
        } else {
          // On first launch with no saved location, auto-detect GPS if permission already granted
          Location.getForegroundPermissionsAsync()
            .then((perm) => {
              if (perm.granted) {
                detectGpsLocation().catch(() => {});
              }
            })
            .catch(() => {});
        }
      } catch {
        // Ignore storage read errors
      }
    })();
  }, [cartStorageKey]);

  const persistCart = useCallback(
    (next: CartItem[]) => {
      AsyncStorage.setItem(cartStorageKey, JSON.stringify(next)).catch(() => {});
    },
    [cartStorageKey]
  );

  const setSelectedLocation = useCallback((loc: SelectedLocation) => {
    setSelectedLocationState(loc);
    AsyncStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc)).catch(() => {});
  }, []);

  const detectGpsLocation = useCallback(async (): Promise<SelectedLocation | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return null;

      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = pos.coords;

      // Primary: Authoritative ShopIndia backend reverse-geocode (accurate city, area, pincode)
      const rev = await api
        .get<any>(`/api/tracking/reverse-geocode?lat=${latitude}&lng=${longitude}`)
        .catch(() => null);

      let resolvedCity = rev?.city || rev?.district || '';
      let resolvedArea = rev?.area || rev?.colony || '';
      let resolvedPin = rev?.pincode && /^\d{6}$/.test(String(rev.pincode).trim())
        ? String(rev.pincode).trim()
        : '';

      if (!resolvedCity || !resolvedPin) {
        const geo = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
        const first = geo?.[0];
        if (!resolvedCity) {
          resolvedCity = first?.city || first?.subregion || first?.region || 'Hyderabad';
        }
        if (!resolvedArea) {
          resolvedArea = first?.district || first?.street || resolvedCity;
        }
        if (!resolvedPin) {
          resolvedPin =
            first?.postalCode && /^\d{6}$/.test(first.postalCode)
              ? first.postalCode
              : selectedLocation.pincode;
        }
      }

      const city = String(resolvedCity || 'Hyderabad').trim();
      const area = String(resolvedArea || city).trim();
      const pincode = String(resolvedPin || selectedLocation.pincode || '500060').trim();

      const next: SelectedLocation = {
        label: `${area} • ${pincode}`,
        city,
        pincode,
        lat: latitude,
        lng: longitude,
      };
      setSelectedLocation(next);
      return next;
    } catch {
      return null;
    }
  }, [selectedLocation.pincode, setSelectedLocation]);

  const resolveManualLocation = useCallback(
    async (rawPincode: string, cityHint?: string): Promise<SelectedLocation> => {
      const cleanPin = rawPincode.replace(/\D/g, '').slice(0, 6);
      let city = (cityHint || '').trim();
      let area = city;
      let lat: number | undefined = selectedLocation.lat;
      let lng: number | undefined = selectedLocation.lng;

      try {
        const postalRes = await fetch(`https://api.postalpincode.in/pincode/${cleanPin}`);
        const postalJson = await postalRes.json().catch(() => null);
        const po = Array.isArray(postalJson) ? postalJson[0]?.PostOffice?.[0] : null;
        if (po) {
          const districtOrCity = po.District || po.Division || po.Block || '';
          const poName = po.Name || '';
          if (!city || city.toLowerCase() === area.toLowerCase()) {
            city = districtOrCity || city;
          }
          area = cityHint?.trim() || poName || districtOrCity || cleanPin;
        }
      } catch {
        // fallback below
      }

      try {
        const nomRes = await fetch(
          `https://nominatim.openstreetmap.org/search?postalcode=${cleanPin}&country=India&format=json&limit=1`,
          { headers: { 'User-Agent': 'ShopIndia-MobileApp/1.0' } }
        );
        const nomJson = await nomRes.json().catch(() => null);
        if (Array.isArray(nomJson) && nomJson[0]?.lat && nomJson[0]?.lon) {
          lat = parseFloat(nomJson[0].lat);
          lng = parseFloat(nomJson[0].lon);
        }
      } catch {
        // retain prior coords
      }

      const finalCity = city || 'Hyderabad';
      const finalArea = area || finalCity;
      const next: SelectedLocation = {
        label: `${finalArea} • ${cleanPin}`,
        city: finalCity,
        pincode: cleanPin,
        lat,
        lng,
      };
      setSelectedLocation(next);
      return next;
    },
    [selectedLocation.lat, selectedLocation.lng, setSelectedLocation]
  );

  const getCartKey = (p: Product) => (p.variantId ? `${p.id}::${p.variantId}` : p.id);

  const addToCart = useCallback(
    (product: Product, qty = 1) => {
      if (product.isOutOfStock || (typeof product.stock === 'number' && product.stock <= 0)) {
        Alert.alert('Out of Stock', `${product.title} is currently out of stock.`);
        return;
      }
      const key = getCartKey(product);
      setItems((prev) => {
        const existing = prev.find((it) => getCartKey(it.product) === key);
        const maxStock = typeof product.stock === 'number' && product.stock > 0 ? product.stock : null;
        const desiredQty = (existing ? existing.quantity : 0) + qty;
        if (maxStock !== null && desiredQty > maxStock) {
          Alert.alert('Stock Limit Reached', `Only ${maxStock} unit(s) available in stock.`);
          return prev;
        }
        const next = existing
          ? prev.map((it) =>
              getCartKey(it.product) === key ? { ...it, product, quantity: desiredQty } : it
            )
          : [...prev, { product, quantity: qty }];
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const updateCartItemProduct = useCallback(
    (productIdOrKey: string, updatedProduct: Product) => {
      setItems((prev) => {
        const next = prev.map((it) =>
          getCartKey(it.product) === productIdOrKey || it.product.id === productIdOrKey
            ? { ...it, product: updatedProduct }
            : it
        );
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const updateQty = useCallback(
    (productIdOrKey: string, qty: number) => {
      setItems((prev) => {
        const existing = prev.find(
          (it) => getCartKey(it.product) === productIdOrKey || it.product.id === productIdOrKey
        );
        const maxStock =
          existing && typeof existing.product?.stock === 'number' && existing.product.stock > 0
            ? existing.product.stock
            : null;
        if (maxStock !== null && qty > maxStock) {
          Alert.alert('Stock Limit Reached', `Only ${maxStock} unit(s) available in stock.`);
          return prev;
        }
        const next =
          qty <= 0
            ? prev.filter((it) => getCartKey(it.product) !== productIdOrKey && it.product.id !== productIdOrKey)
            : prev.map((it) =>
                getCartKey(it.product) === productIdOrKey || it.product.id === productIdOrKey
                  ? { ...it, quantity: qty }
                  : it
              );
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const removeFromCart = useCallback(
    (productIdOrKey: string) => {
      setItems((prev) => {
        const next = prev.filter(
          (it) => getCartKey(it.product) !== productIdOrKey && it.product.id !== productIdOrKey
        );
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const clearCart = useCallback(() => {
    setItems([]);
    AsyncStorage.removeItem(cartStorageKey).catch(() => {});
  }, [cartStorageKey]);

  const getItemQty = useCallback(
    (productIdOrKey: string) =>
      items.find((it) => getCartKey(it.product) === productIdOrKey || it.product.id === productIdOrKey)?.quantity || 0,
    [items]
  );

  const itemCount = useMemo(
    () => items.reduce((sum, it) => sum + it.quantity, 0),
    [items]
  );
  const subtotal = useMemo(
    () => items.reduce((sum, it) => sum + (Number(it.product.price) || 0) * it.quantity, 0),
    [items]
  );

  return (
    <CartContext.Provider
      value={{
        items,
        itemCount,
        subtotal,
        activeVertical,
        setActiveVertical,
        selectedLocation,
        setSelectedLocation,
        detectGpsLocation,
        resolveManualLocation,
        addToCart,
        updateCartItemProduct,
        updateQty,
        removeFromCart,
        clearCart,
        getItemQty,
        pendingProductId,
        setPendingProductId,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}

