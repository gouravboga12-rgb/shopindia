import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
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
  addToCart: (product: Product, qty?: number) => void;
  updateCartItemProduct: (productId: string, updatedProduct: Product) => void;
  updateQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  getItemQty: (productId: string) => number;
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
  const [items, setItems] = useState<CartItem[]>([]);
  const [activeVertical, setActiveVertical] = useState<VerticalType>('shop');
  const [selectedLocation, setSelectedLocationState] = useState<SelectedLocation>(DEFAULT_LOCATION);

  useEffect(() => {
    (async () => {
      try {
        const [rawCart, rawLoc] = await Promise.all([
          AsyncStorage.getItem(CART_STORAGE_KEY),
          AsyncStorage.getItem(LOCATION_STORAGE_KEY),
        ]);
        if (rawCart) {
          const parsed = JSON.parse(rawCart);
          if (Array.isArray(parsed)) setItems(parsed);
        }
        if (rawLoc) {
          const parsedLoc = JSON.parse(rawLoc);
          if (parsedLoc?.pincode) setSelectedLocationState(parsedLoc);
        }
      } catch {
        // Ignore storage read errors
      }
    })();
  }, []);

  const persistCart = useCallback((next: CartItem[]) => {
    AsyncStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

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
      const geo = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
      const first = geo?.[0];
      const city = first?.city || first?.subregion || first?.region || 'Current Location';
      const pincode =
        first?.postalCode && /^\d{6}$/.test(first.postalCode) ? first.postalCode : selectedLocation.pincode;
      const area = first?.district || first?.street || city;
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

  const addToCart = useCallback(
    (product: Product, qty = 1) => {
      setItems((prev) => {
        const existing = prev.find((it) => it.product.id === product.id);
        const next = existing
          ? prev.map((it) =>
              it.product.id === product.id ? { ...it, quantity: it.quantity + qty } : it
            )
          : [...prev, { product, quantity: qty }];
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const updateCartItemProduct = useCallback(
    (productId: string, updatedProduct: Product) => {
      setItems((prev) => {
        const next = prev.map((it) =>
          it.product.id === productId ? { ...it, product: updatedProduct } : it
        );
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const updateQty = useCallback(
    (productId: string, qty: number) => {
      setItems((prev) => {
        const next =
          qty <= 0
            ? prev.filter((it) => it.product.id !== productId)
            : prev.map((it) => (it.product.id === productId ? { ...it, quantity: qty } : it));
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const removeFromCart = useCallback(
    (productId: string) => {
      setItems((prev) => {
        const next = prev.filter((it) => it.product.id !== productId);
        persistCart(next);
        return next;
      });
    },
    [persistCart]
  );

  const clearCart = useCallback(() => {
    setItems([]);
    AsyncStorage.removeItem(CART_STORAGE_KEY).catch(() => {});
  }, []);

  const getItemQty = useCallback(
    (productId: string) => items.find((it) => it.product.id === productId)?.quantity || 0,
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
        addToCart,
        updateCartItemProduct,
        updateQty,
        removeFromCart,
        clearCart,
        getItemQty,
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

