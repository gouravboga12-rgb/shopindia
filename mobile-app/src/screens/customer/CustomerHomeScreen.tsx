import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Animated,
  AppState,
  LayoutAnimation,
  Platform,
  UIManager,
  Image,
  ActivityIndicator,
  RefreshControl,
  Modal,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import {
  MapPin,
  Search,
  Bell,
  Heart,
  ChevronDown,
  ShoppingCart,
  Zap,
  Wrench,
  Navigation,
  Check,
  X,
  ScanLine,
} from 'lucide-react-native';
import Svg, { Text as SvgText, Path } from 'react-native-svg';
import { api } from '../../api/client';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { EanScannerModal } from '../../components/EanScannerModal';
import { ServiceBookingModal, type ServiceBookingConfirmation } from '../../components/ServiceBookingModal';
import { ScrollViewportProvider, useScrollViewport } from '../../components/AnimatedEntranceCard';
import { VerticalShopView } from './VerticalShopView';
import { VerticalQuickView } from './VerticalQuickView';
import { VerticalServicesView } from './VerticalServicesView';
import type { Product } from '../../types';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const POPULAR_CITIES = [
  { name: 'Bengaluru, Karnataka', lat: 12.9716, lng: 77.5946, city: 'Bengaluru', pincode: '560001' },
  { name: 'Mumbai, Maharashtra', lat: 19.0760, lng: 72.8777, city: 'Mumbai', pincode: '400001' },
  { name: 'Delhi NCR, New Delhi', lat: 28.6139, lng: 77.2090, city: 'New Delhi', pincode: '110001' },
  { name: 'Hyderabad, Telangana', lat: 17.3850, lng: 78.4867, city: 'Hyderabad', pincode: '500001' },
  { name: 'Chennai, Tamil Nadu', lat: 13.0827, lng: 80.2707, city: 'Chennai', pincode: '600001' },
  { name: 'Pune, Maharashtra', lat: 18.5204, lng: 73.8567, city: 'Pune', pincode: '411001' },
  { name: 'Kolkata, West Bengal', lat: 22.5726, lng: 88.3639, city: 'Kolkata', pincode: '700001' },
  { name: 'Ahmedabad, Gujarat', lat: 23.0225, lng: 72.5714, city: 'Ahmedabad', pincode: '380001' },
  { name: 'Jaipur, Rajasthan', lat: 26.9124, lng: 75.7873, city: 'Jaipur', pincode: '302001' },
  { name: 'Kochi, Kerala', lat: 9.9312, lng: 76.2673, city: 'Kochi', pincode: '682001' },
];

const CustomerHomeContent: React.FC = () => {
  const { notifyScroll } = useScrollViewport();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { isAuthenticated, isGuest, needsLocationPrompt, dismissLocationPrompt } = useAuth();
  const {
    activeVertical,
    setActiveVertical,
    selectedLocation,
    setSelectedLocation,
    detectGpsLocation,
    resolveManualLocation,
    applyAddressLocation,
    addToCart,
    updateQty,
    getItemQty,
    itemCount,
    pendingProductId,
    setPendingProductId,
  } = useCart();
  const { unreadCount } = useNotifications();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [banners, setBanners] = useState<any[]>([]);
  const [dealsConfig, setDealsConfig] = useState<any>(null);
  const [spotlight, setSpotlight] = useState<any>(null);
  const [shopFreeConfig, setShopFreeConfig] = useState<{ enabled: boolean; threshold: number }>({
    enabled: false,
    threshold: 0,
  });
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailVariantId, setDetailVariantId] = useState<string | null>(null);
  const [eanModalOpen, setEanModalOpen] = useState(false);
  const [bookingService, setBookingService] = useState<Product | null>(null);

  const [locModalOpen, setLocModalOpen] = useState(false);
  const [locQuery, setLocQuery] = useState('');
  const [locResults, setLocResults] = useState<any[]>([]);
  const [locSearching, setLocSearching] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [detectingGps, setDetectingGps] = useState(false);
  const [promptDetectingGps, setPromptDetectingGps] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const cartBadgeScale = useRef(new Animated.Value(1)).current;
  const wishBadgeScale = useRef(new Animated.Value(1)).current;
  const prevItemCountRef = useRef(itemCount);
  const prevWishCountRef = useRef(wishlistIds.length);
  const verticalAnim = useRef(new Animated.Value(1)).current;

  // Snappy Cart badge bounce whenever items are added/updated
  useEffect(() => {
    if (itemCount > prevItemCountRef.current) {
      cartBadgeScale.setValue(0.85);
      Animated.sequence([
        Animated.timing(cartBadgeScale, {
          toValue: 1.38,
          duration: 110,
          useNativeDriver: true,
        }),
        Animated.spring(cartBadgeScale, {
          toValue: 1,
          tension: 120,
          friction: 7,
          useNativeDriver: true,
        }),
      ]).start();
    }
    prevItemCountRef.current = itemCount;
  }, [itemCount, cartBadgeScale]);

  // Subtle Wishlist badge pop
  useEffect(() => {
    if (wishlistIds.length > prevWishCountRef.current) {
      wishBadgeScale.setValue(0.85);
      Animated.sequence([
        Animated.timing(wishBadgeScale, {
          toValue: 1.35,
          duration: 110,
          useNativeDriver: true,
        }),
        Animated.spring(wishBadgeScale, {
          toValue: 1,
          tension: 120,
          friction: 7,
          useNativeDriver: true,
        }),
      ]).start();
    }
    prevWishCountRef.current = wishlistIds.length;
  }, [wishlistIds.length, wishBadgeScale]);

  // Smooth fade + upward slide whenever switching between ShopIndia / Quick / Services
  useEffect(() => {
    verticalAnim.setValue(0);
    Animated.timing(verticalAnim, {
      toValue: 1,
      duration: 420,
      useNativeDriver: true,
    }).start();
  }, [activeVertical, verticalAnim]);

  // Allow Cart's "Change Location" button to open the Home location modal directly
  useEffect(() => {
    if (route.params?.openLocationModal) {
      setLocModalOpen(true);
      navigation.setParams({ openLocationModal: undefined });
    }
  }, [route.params?.openLocationModal, navigation]);

  useEffect(() => {
    if (!locModalOpen || !isAuthenticated || isGuest) return;
    api
      .get<{ addresses?: any[] }>('/api/customer/addresses')
      .then((res) => setSavedAddresses(Array.isArray(res?.addresses) ? res.addresses : []))
      .catch(() => {});
  }, [locModalOpen, isAuthenticated, isGuest]);

  useEffect(() => {
    if (!locModalOpen) {
      setLocResults([]);
      setLocError(null);
      return;
    }
    const q = locQuery.trim();
    if (q.length < 2) {
      setLocResults([]);
      setLocSearching(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLocSearching(true);
      setLocError(null);
      try {
        const res = await api.get<{ results?: any[] }>(
          `/api/tracking/search-address?q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        if (!cancelled) {
          setLocResults(Array.isArray(res?.results) ? res.results : []);
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') setLocResults([]);
      } finally {
        if (!cancelled) setLocSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [locQuery, locModalOpen]);

  const fetchStorefront = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedLocation.lat) qs.set('lat', String(selectedLocation.lat));
      if (selectedLocation.lng) qs.set('lng', String(selectedLocation.lng));
      if (selectedLocation.city) qs.set('city', selectedLocation.city);
      if (selectedLocation.pincode) qs.set('pincode', selectedLocation.pincode);

      const [prodsRes, catsRes, brandsRes, bannersRes, dealsRes, spotRes, pricingRes] = await Promise.all([
        api.get<Product[]>(`/api/products?${qs.toString()}`),
        api.get<any[]>('/api/categories'),
        api.get<{ brands?: any[] }>('/api/brands').catch(() => ({ brands: [] })),
        api.get<{ banners?: any[] }>('/api/banners').catch(() => ({ banners: [] })),
        api.get<{ deals?: any }>('/api/banners/deals-of-the-day').catch(() => ({ deals: null })),
        api.get<any>('/api/banners/spotlight').catch(() => null),
        api.get<any>('/api/orders/pricing-config').catch(() => null),
      ]);

      setProducts(Array.isArray(prodsRes) ? prodsRes : []);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
      setBrands(Array.isArray(brandsRes?.brands) ? brandsRes.brands : []);
      setBanners(Array.isArray(bannersRes?.banners) ? bannersRes.banners : []);
      if (dealsRes?.deals) setDealsConfig(dealsRes.deals);
      if (spotRes?.spotlight) setSpotlight(spotRes.spotlight);
      if (pricingRes?.settings) {
        setShopFreeConfig({
          enabled: String(pricingRes.settings.shiprocket_free_delivery_enabled) === 'true',
          threshold: parseFloat(pricingRes.settings.shiprocket_free_threshold) || 0,
        });
      }

      if (isAuthenticated && !isGuest) {
        const wRes = await api.get<any>('/api/customer/wishlist').catch(() => null);
        const list = Array.isArray(wRes?.wishlist) ? wRes.wishlist : Array.isArray(wRes) ? wRes : [];
        setWishlistIds(list.map((it: any) => it.productId || it.product?.id || it.id).filter(Boolean));
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedLocation, isAuthenticated, isGuest]);

  useEffect(() => {
    fetchStorefront();
  }, [fetchStorefront]);

  // Refresh live storefront when returning to Home tab or resuming app
  useFocusEffect(
    useCallback(() => {
      fetchStorefront();
    }, [fetchStorefront])
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchStorefront();
    });
    return () => sub.remove();
  }, [fetchStorefront]);

  // Open exact shared product when launched via deep link (shopindia://product/:id)
  useEffect(() => {
    if (!pendingProductId) return;
    let active = true;
    const pid = pendingProductId;
    setPendingProductId(null);

    const existing = products.find((p) => p.id === pid);
    if (existing) {
      if (existing.vertical && existing.vertical !== activeVertical) {
        setActiveVertical(existing.vertical);
      }
      setDetailProduct(existing);
      return;
    }

    api
      .get<Product>(`/api/products/${encodeURIComponent(pid)}`)
      .then((prod) => {
        if (!active || !prod?.id) return;
        if (prod.vertical && prod.vertical !== activeVertical) {
          setActiveVertical(prod.vertical);
        }
        setDetailProduct(prod);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [pendingProductId, products, activeVertical, setActiveVertical, setPendingProductId]);

  const handleToggleWishlist = async (productId: string) => {
    const exists = wishlistIds.includes(productId);
    setWishlistIds((prev) =>
      exists ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
    if (!isAuthenticated || isGuest) return;
    try {
      if (exists) {
        await api.delete(`/api/customer/wishlist/${productId}`);
      } else {
        await api.post('/api/customer/wishlist', { productId });
      }
    } catch {
      // ignore offline toggle error
    }
  };

  const debouncedSearchQuery = useDebouncedValue(searchQuery, 150);

  const searchedProducts = useMemo(() => {
    const clean = (s?: string | null) =>
      String(s || '')
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const qStripped = clean(debouncedSearchQuery);
    if (!qStripped) return products;
    const tokens = qStripped.split(' ').filter(Boolean);
    return products.filter((p: any) => {
      const variantEans = Array.isArray(p.variants)
        ? p.variants.map((v: any) => v.ean).filter(Boolean)
        : [];
      const haystack = clean(
        [
          p.title,
          p.category,
          p.brand,
          p.brandName,
          p.ean,
          ...variantEans,
          p.description,
          ...(Array.isArray(p.tags) ? p.tags : []),
          p.vendor?.name,
        ]
          .filter(Boolean)
          .join(' ')
      );
      return haystack.includes(qStripped) || tokens.every((tok) => haystack.includes(tok));
    });
  }, [products, debouncedSearchQuery]);

  const handleSelectLocSuggestion = (geo: any) => {
    applyAddressLocation({
      area: geo.area || geo.colony || geo.neighborhood || geo.road || geo.city,
      city: geo.city || geo.district,
      pincode: geo.pincode,
      latitude: geo.latitude,
      longitude: geo.longitude,
    });
    setLocQuery('');
    setLocResults([]);
    setLocError(null);
    setLocModalOpen(false);
  };

  const handleSelectSavedAddr = async (addr: any) => {
    applyAddressLocation({
      area: addr.line2 || addr.line1 || addr.city,
      city: addr.city,
      pincode: addr.pincode,
      latitude: addr.latitude,
      longitude: addr.longitude,
    });
    setLocModalOpen(false);
    if (isAuthenticated && !isGuest) {
      api.put(`/api/customer/addresses/${addr.id}/default`, {}).catch(() => {});
    }
  };

  const handleSaveManualLocation = async () => {
    const clean = locQuery.trim();
    if (clean.length < 2) return;
    if (locResults.length > 0) {
      handleSelectLocSuggestion(locResults[0]);
      return;
    }
    setLocSearching(true);
    setLocError(null);
    try {
      const resolved = await resolveManualLocation(clean);
      if (resolved) {
        setLocQuery('');
        setLocResults([]);
        setLocModalOpen(false);
      } else {
        setLocError('No matching area found. Please pick a suggestion or use GPS.');
      }
    } finally {
      setLocSearching(false);
    }
  };

  const handleDetectGps = async () => {
    setDetectingGps(true);
    setLocError(null);
    const res = await detectGpsLocation();
    setDetectingGps(false);
    if (res) {
      setLocQuery('');
      setLocResults([]);
      setLocModalOpen(false);
    } else {
      setLocError('Could not detect GPS location. Try searching your area below.');
    }
  };

  const handleBuyNow = (p: Product) => {
    if (p.isOutOfStock || (typeof p.stock === 'number' && p.stock <= 0)) {
      addToCart(p, 1);
      return;
    }
    if (getItemQty(p.id) === 0) addToCart(p, 1);
    setDetailProduct(null);
    navigation.navigate('Cart');
  };

  const handleConfirmServiceBooking = (service: Product, slotData: ServiceBookingConfirmation) => {
    const slotLabel =
      slotData.mode === 'instant'
        ? 'Instant Match (15–30 Min ETA)'
        : `${slotData.date} • ${slotData.time}`;
    const nextSpecs: Record<string, string> = {
      ...(service.specs || {}),
      'Booking Mode': slotData.mode,
      'Scheduled Slot': slotLabel,
    };
    if (slotData.selectedAddressId) nextSpecs['Selected Address ID'] = slotData.selectedAddressId;
    if (slotData.addressDetails) nextSpecs['Service Address'] = slotData.addressDetails;
    if (slotData.contactPhone) nextSpecs['Contact Phone'] = slotData.contactPhone;
    if (slotData.whatsappPhone) nextSpecs['WhatsApp Number'] = slotData.whatsappPhone;
    if (slotData.notes) nextSpecs['Special Notes'] = slotData.notes;

    const preparedService: Product = {
      ...service,
      deliveryTime: slotLabel,
      specs: nextSpecs,
    };
    addToCart(preparedService, 1);
    setBookingService(null);
    setDetailProduct(null);
    navigation.navigate('Cart');
  };

  const headerBorderElevation = scrollY.interpolate({
    inputRange: [0, 40],
    outputRange: [0, 4],
    extrapolate: 'clamp',
  });

  const verticalAvailability = useMemo(() => {
    if (loading) {
      return { shop: true, quick: true, services: true };
    }
    const shop = products.some((p: any) => !p.vertical || p.vertical === 'shop');
    const quick = products.some((p: any) => p.vertical === 'quick');
    const services = products.some(
      (p: any) => p.vertical === 'services' && p.isServiceAvailable !== false
    );
    return { shop, quick, services };
  }, [products, loading]);

  const switchVertical = (v: 'shop' | 'quick' | 'services') => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setActiveVertical(v);
    setSelectedCategory('ALL');
    setSearchQuery('');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Top Header Matching Website MobileApp.tsx (3-Card Deck + Location/Icons + Blue Search Pill) */}
      <Animated.View style={[styles.headerShell, { elevation: headerBorderElevation }]}>
        {/* Row 1: 3-Card Multi-Vertical Switcher Deck */}
        <View style={styles.modeDeck}>
          {/* Card 1: ShopIndia Logo */}
          {(() => {
            const available = verticalAvailability.shop;
            const active = activeVertical === 'shop';
            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => switchVertical('shop')}
                style={[
                  styles.modePill,
                  styles.modePillCenter,
                  active
                    ? {
                        backgroundColor: '#000000',
                        borderColor: '#27272A',
                        borderWidth: 1.5,
                        shadowColor: '#000000',
                        shadowOpacity: 0.25,
                        shadowRadius: 6,
                        elevation: 3,
                      }
                    : !available
                      ? styles.modePillDisabled
                      : {
                          backgroundColor: COLORS.white,
                          borderColor: '#E2E8F0',
                        },
                ]}
              >
                <View style={styles.modeColumnWrap}>
                  <View style={[styles.shopWordmarkWrap, !available && !active && { opacity: 0.65 }]}>
                    <Svg width={90} height={available ? 32 : 24} viewBox="0 0 120 38">
                      <SvgText
                        x="60"
                        y="21"
                        textAnchor="middle"
                        fontSize="18.5"
                        fontWeight="900"
                        letterSpacing="-0.3"
                        fill={active ? '#FFFFFF' : !available ? '#64748B' : '#000000'}
                      >
                        ShopIndia
                      </SvgText>
                      <Path
                        d="M34 26 C48 34, 72 34, 86 26 C72 31, 48 31, 34 26 Z"
                        fill={active ? '#FBBF24' : !available ? '#94A3B8' : '#EA580C'}
                      />
                      <Path
                        d="M32 28.5 Q34 25 37.5 26"
                        stroke={active ? '#FBBF24' : !available ? '#94A3B8' : '#EA580C'}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        fill="none"
                      />
                      <Path
                        d="M88 28.5 Q86 25 82.5 26"
                        stroke={active ? '#FBBF24' : !available ? '#94A3B8' : '#EA580C'}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </Svg>
                  </View>
                  {!available && (
                    <View
                      style={[
                        styles.comingSoonBadge,
                        active && { backgroundColor: 'rgba(255,255,255,0.22)' },
                      ]}
                    >
                      <Text style={[styles.comingSoonText, active && { color: COLORS.white }]}>
                        Coming Soon
                      </Text>
                    </View>
                  )}
                </View>
                {active && <View style={[styles.activeDeckBar, { backgroundColor: 'rgba(255,255,255,0.85)' }]} />}
              </TouchableOpacity>
            );
          })()}

          {/* Card 2: Quick Delivery */}
          {(() => {
            const available = verticalAvailability.quick;
            const active = activeVertical === 'quick';
            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => switchVertical('quick')}
                style={[
                  styles.modePill,
                  !available && styles.modePillCenter,
                  active
                    ? {
                        backgroundColor: '#FF5500',
                        borderColor: '#FDBA74',
                        borderWidth: 1.5,
                        shadowColor: '#F97316',
                        shadowOpacity: 0.3,
                        shadowRadius: 6,
                        elevation: 3,
                      }
                    : !available
                      ? styles.modePillDisabled
                      : {
                          backgroundColor: '#FFF7ED',
                          borderColor: '#FED7AA',
                        },
                ]}
              >
                {!available ? (
                  <View style={styles.modeColumnWrap}>
                    <View style={styles.disabledTopRow}>
                      <Zap
                        size={13}
                        color={active ? COLORS.white : '#94A3B8'}
                        fill={active ? COLORS.white : '#94A3B8'}
                      />
                      <Text
                        style={[styles.modeTitleDisabled, active && { color: COLORS.white }]}
                        numberOfLines={1}
                      >
                        Quick
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.comingSoonBadge,
                        active && { backgroundColor: 'rgba(255,255,255,0.25)' },
                      ]}
                    >
                      <Text style={[styles.comingSoonText, active && { color: COLORS.white }]}>
                        Coming Soon
                      </Text>
                    </View>
                  </View>
                ) : (
                  <>
                    <View
                      style={[
                        styles.modeIconWrap,
                        { backgroundColor: active ? COLORS.white : '#F97316' },
                      ]}
                    >
                      <Zap
                        size={12}
                        color={active ? '#EA580C' : COLORS.white}
                        fill={active ? '#EA580C' : COLORS.white}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.modeTitle, active && { color: COLORS.white }]}
                        numberOfLines={1}
                      >
                        Quick
                      </Text>
                      <Text
                        style={[
                          styles.modeSub,
                          { color: active ? '#FEF3C7' : '#C2410C' },
                        ]}
                        numberOfLines={1}
                      >
                        15-30 MIN
                      </Text>
                    </View>
                    {active && <View style={styles.activeDeckBar} />}
                  </>
                )}
              </TouchableOpacity>
            );
          })()}

          {/* Card 3: Services Repairs */}
          {(() => {
            const available = verticalAvailability.services;
            const active = activeVertical === 'services';
            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => switchVertical('services')}
                style={[
                  styles.modePill,
                  !available && styles.modePillCenter,
                  active
                    ? {
                        backgroundColor: '#0D9488',
                        borderColor: '#5EEAD4',
                        borderWidth: 1.5,
                        shadowColor: '#0D9488',
                        shadowOpacity: 0.3,
                        shadowRadius: 6,
                        elevation: 3,
                      }
                    : !available
                      ? styles.modePillDisabled
                      : {
                          backgroundColor: '#F0FDFA',
                          borderColor: '#99F6E4',
                        },
                ]}
              >
                {!available ? (
                  <View style={styles.modeColumnWrap}>
                    <View style={styles.disabledTopRow}>
                      <Wrench size={13} color={active ? COLORS.white : '#94A3B8'} />
                      <Text
                        style={[styles.modeTitleDisabled, active && { color: COLORS.white }]}
                        numberOfLines={1}
                      >
                        Services
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.comingSoonBadge,
                        active && { backgroundColor: 'rgba(255,255,255,0.25)' },
                      ]}
                    >
                      <Text style={[styles.comingSoonText, active && { color: COLORS.white }]}>
                        Coming Soon
                      </Text>
                    </View>
                  </View>
                ) : (
                  <>
                    <View
                      style={[
                        styles.modeIconWrap,
                        { backgroundColor: active ? COLORS.white : '#0D9488' },
                      ]}
                    >
                      <Wrench size={12} color={active ? '#0D9488' : COLORS.white} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[styles.modeTitle, active && { color: COLORS.white }]}
                        numberOfLines={1}
                      >
                        Services
                      </Text>
                      <Text
                        style={[
                          styles.modeSub,
                          { color: active ? '#CCFBF1' : '#0F766E' },
                        ]}
                        numberOfLines={1}
                      >
                        REPAIRS
                      </Text>
                    </View>
                    {active && <View style={styles.activeDeckBar} />}
                  </>
                )}
              </TouchableOpacity>
            );
          })()}
        </View>

        {/* Row 2: Location Dropdown + Wishlist / Alerts / Cart Icons */}
        <View style={styles.topUtilityRow}>
          <TouchableOpacity onPress={() => setLocModalOpen(true)} style={styles.locBtn}>
            <MapPin size={14} color={COLORS.graphite} />
            <Text style={styles.locText} numberOfLines={1}>
              {selectedLocation.label}
            </Text>
            <ChevronDown size={13} color={COLORS.graphite} />
          </TouchableOpacity>

          <View style={styles.topIcons}>
            <TouchableOpacity
              onPress={() => navigation.navigate('Account', { initialSection: 'wishlist' })}
              style={styles.utilityIconBtn}
            >
              <Heart size={18} color="#EF4444" fill="#FEF2F2" />
              {wishlistIds.length > 0 && (
                <Animated.View style={[styles.badge, { transform: [{ scale: wishBadgeScale }] }]}>
                  <Text style={styles.badgeText}>{wishlistIds.length}</Text>
                </Animated.View>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate('Account', { initialSection: 'notifications' })}
              style={styles.utilityIconBtn}
            >
              <Bell size={18} color={COLORS.graphite} />
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation.navigate('Cart')} style={styles.utilityIconBtn}>
              <ShoppingCart size={18} color={COLORS.graphite} />
              {itemCount > 0 && (
                <Animated.View
                  style={[
                    styles.badge,
                    { backgroundColor: COLORS.quickOrange, transform: [{ scale: cartBadgeScale }] },
                  ]}
                >
                  <Text style={styles.badgeText}>{itemCount}</Text>
                </Animated.View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Row 3: Website Blue-Bordered Pill Search Bar */}
        <View style={styles.searchWrap}>
          <Search size={16} color={COLORS.shopBlue} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={
              activeVertical === 'quick'
                ? 'Search groceries, food, medicines or EAN...'
                : activeVertical === 'services'
                ? 'Search AC repair, cleaning & vehicle care...'
                : 'Search ShopIndia products, brands or EAN...'
            }
            placeholderTextColor={COLORS.slate}
            style={styles.searchInput}
          />
          {searchQuery.trim().length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={{ padding: 2 }}>
              <X size={15} color={COLORS.slate} />
            </TouchableOpacity>
          )}
          {activeVertical !== 'services' && (
            <TouchableOpacity
              onPress={() => setEanModalOpen(true)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: COLORS.graphite,
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 99,
              }}
            >
              <ScanLine size={12} color={COLORS.white} />
              <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.white }}>EAN</Text>
            </TouchableOpacity>
          )}
        </View>
      </Animated.View>

      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          {
            useNativeDriver: false,
            listener: (e: any) => {
              const offsetY = e?.nativeEvent?.contentOffset?.y ?? 0;
              const viewportH = e?.nativeEvent?.layoutMeasurement?.height;
              notifyScroll(offsetY, viewportH);
            },
          }
        )}
        onScrollEndDrag={(e: any) => {
          notifyScroll(e?.nativeEvent?.contentOffset?.y ?? 0, e?.nativeEvent?.layoutMeasurement?.height);
        }}
        onMomentumScrollEnd={(e: any) => {
          notifyScroll(e?.nativeEvent?.contentOffset?.y ?? 0, e?.nativeEvent?.layoutMeasurement?.height);
        }}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchStorefront();
            }}
          />
        }
        contentContainerStyle={styles.scrollBody}
      >
        <Animated.View
          style={{
            opacity: verticalAnim.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }),
            transform: [
              {
                translateY: verticalAnim.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }),
              },
            ],
          }}
        >
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.navy} style={{ marginTop: 40 }} />
        ) : activeVertical === 'quick' ? (
          <VerticalQuickView
            products={searchedProducts}
            locationLabel={selectedLocation.label}
            onExploreShop={() => switchVertical('shop')}
            onOpenProduct={setDetailProduct}
            onAddToCart={(p) => addToCart(p, 1)}
            onUpdateQty={updateQty}
            onBuyNow={handleBuyNow}
            getItemQty={getItemQty}
            wishlistIds={wishlistIds}
            onToggleWishlist={handleToggleWishlist}
          />
        ) : activeVertical === 'services' ? (
          <VerticalServicesView
            products={searchedProducts}
            categories={categories}
            city={selectedLocation.city}
            pincode={selectedLocation.pincode}
            lat={selectedLocation.lat}
            lng={selectedLocation.lng}
            locality={selectedLocation.label}
            onOpenService={setDetailProduct}
            onBookService={setBookingService}
          />
        ) : (
          <VerticalShopView
            products={searchedProducts}
            categories={categories}
            brands={brands}
            banners={banners}
            dealsConfig={dealsConfig}
            spotlight={spotlight}
            shopFreeConfig={shopFreeConfig}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onBrowseAllCategories={() => navigation.navigate('Category')}
            onSearchBrand={(b) => setSearchQuery(b)}
            onOpenProduct={setDetailProduct}
            onAddToCart={(p) => addToCart(p, 1)}
            onUpdateQty={updateQty}
            onBuyNow={handleBuyNow}
            getItemQty={getItemQty}
            wishlistIds={wishlistIds}
            onToggleWishlist={handleToggleWishlist}
            scrollY={scrollY}
          />
        )}
        </Animated.View>
      </Animated.ScrollView>

      <ProductDetailModal
        product={detailProduct}
        visible={Boolean(detailProduct)}
        initialVariantId={detailVariantId}
        qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
        isWishlisted={detailProduct ? wishlistIds.includes(detailProduct.id) : false}
        onToggleWishlist={handleToggleWishlist}
        onClose={() => {
          setDetailProduct(null);
          setDetailVariantId(null);
        }}
        onAddToCart={(p) => addToCart(p, 1)}
        onUpdateQty={updateQty}
        onBuyNow={handleBuyNow}
      />

      <EanScannerModal
        visible={eanModalOpen}
        products={products}
        onClose={() => setEanModalOpen(false)}
        onProductFound={(foundProd, matchedVarId) => {
          if (foundProd.vertical && foundProd.vertical !== activeVertical) {
            setActiveVertical(foundProd.vertical);
          }
          setDetailVariantId(matchedVarId || null);
          setDetailProduct(foundProd);
        }}
        onFallbackSearch={(code) => {
          setSearchQuery(code);
        }}
      />

      <ServiceBookingModal
        visible={Boolean(bookingService)}
        service={bookingService}
        onClose={() => setBookingService(null)}
        onConfirm={handleConfirmServiceBooking}
      />

      {/* Post-Login Location Confirmation Prompt */}
      <Modal
        visible={Boolean(needsLocationPrompt && isAuthenticated && !isGuest && !locModalOpen)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPromptError(null);
          dismissLocationPrompt();
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: '#EFF6FF',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MapPin size={20} color={COLORS.shopBlue} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { marginBottom: 2 }]}>Confirm Your Delivery Location</Text>
                <Text style={{ fontSize: 11.5, color: COLORS.slate, lineHeight: 16 }}>
                  Update to your current GPS location or keep your saved area so we show accurate local stores &amp; services.
                </Text>
              </View>
            </View>

            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: COLORS.border,
                borderRadius: 12,
                padding: 12,
                marginBottom: 12,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '900', color: COLORS.slate, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                Current Saved Location
              </Text>
              <Text style={{ fontSize: 14, fontWeight: '900', color: COLORS.graphite, marginTop: 3 }}>
                {selectedLocation.label}
              </Text>
              <Text style={{ fontSize: 11.5, color: COLORS.slate, marginTop: 1 }}>
                {selectedLocation.city}
              </Text>
            </View>

            {promptError ? (
              <Text style={{ fontSize: 11.5, color: COLORS.danger, fontWeight: '700', marginBottom: 10 }}>
                {promptError}
              </Text>
            ) : null}

            <TouchableOpacity
              disabled={promptDetectingGps}
              onPress={async () => {
                setPromptDetectingGps(true);
                setPromptError(null);
                try {
                  const loc = await detectGpsLocation();
                  if (loc) {
                    dismissLocationPrompt();
                  } else {
                    setPromptError('Could not detect GPS location. Enable Location Services or choose an area manually.');
                  }
                } catch {
                  setPromptError('Could not detect GPS location. Try choosing your location manually.');
                } finally {
                  setPromptDetectingGps(false);
                }
              }}
              style={{
                backgroundColor: COLORS.shopBlue,
                borderRadius: 12,
                paddingVertical: 13,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginBottom: 8,
                opacity: promptDetectingGps ? 0.7 : 1,
              }}
            >
              {promptDetectingGps ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <>
                  <Navigation size={15} color={COLORS.white} />
                  <Text style={{ color: COLORS.white, fontSize: 13, fontWeight: '900' }}>
                    Update to Current GPS Location
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setPromptError(null);
                dismissLocationPrompt();
              }}
              style={{
                backgroundColor: '#F1F5F9',
                borderRadius: 12,
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 8,
              }}
            >
              <Text style={{ color: COLORS.navy, fontSize: 12.5, fontWeight: '800' }}>
                Keep Current Location
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setPromptError(null);
                dismissLocationPrompt();
                setLocModalOpen(true);
              }}
              style={{
                paddingVertical: 8,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: COLORS.shopBlue, fontSize: 12, fontWeight: '800' }}>
                Choose / Search Another Location
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={locModalOpen} transparent animationType="fade" onRequestClose={() => setLocModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MapPin size={18} color={COLORS.shopBlue} />
                <View>
                  <Text style={[styles.modalTitle, { marginBottom: 0 }]}>Choose Your Location</Text>
                  <Text style={{ fontSize: 11, color: COLORS.slate }}>
                    Delivering orders &amp; services to your doorstep
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setLocModalOpen(false)} style={{ padding: 4 }}>
                <X size={18} color={COLORS.slate} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {isAuthenticated && !isGuest && savedAddresses.length > 0 && (
                <View style={{ marginBottom: 12 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '900', color: COLORS.slate, textTransform: 'uppercase', marginBottom: 6 }}>
                    Your Saved Addresses ({savedAddresses.length})
                  </Text>
                  {savedAddresses.slice(0, 4).map((addr) => {
                    const active = selectedLocation.pincode === addr.pincode && selectedLocation.city === addr.city;
                    return (
                      <TouchableOpacity
                        key={addr.id}
                        onPress={() => handleSelectSavedAddr(addr)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: active ? COLORS.shopBlue : COLORS.border,
                          backgroundColor: active ? '#EFF6FF' : COLORS.white,
                          marginBottom: 6,
                        }}
                      >
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '900', color: COLORS.graphite }}>
                              {addr.label || 'Saved Address'}
                            </Text>
                            {addr.isDefault && (
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: COLORS.quickGreen, backgroundColor: '#DCFCE7', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 }}>
                                Default
                              </Text>
                            )}
                          </View>
                          <Text style={{ fontSize: 11, color: COLORS.slate, marginTop: 1 }} numberOfLines={1}>
                            {addr.line1}, {addr.city} - {addr.pincode}
                          </Text>
                        </View>
                        {active ? (
                          <Check size={15} color={COLORS.shopBlue} />
                        ) : (
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.shopBlue }}>Deliver</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <TouchableOpacity onPress={handleDetectGps} disabled={detectingGps} style={styles.gpsBtn}>
                {detectingGps ? (
                  <ActivityIndicator color={COLORS.white} size="small" />
                ) : (
                  <>
                    <Navigation size={15} color={COLORS.white} />
                    <Text style={styles.gpsBtnText}>Detect My Live GPS Location</Text>
                  </>
                )}
              </TouchableOpacity>

              <Text style={styles.modalLabel}>Search Area, Colony, City or Pincode</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: COLORS.shopBlue, borderRadius: 12, paddingHorizontal: 10, backgroundColor: '#F8FAFC' }}>
                {locSearching ? (
                  <ActivityIndicator size="small" color={COLORS.shopBlue} />
                ) : (
                  <Search size={15} color={COLORS.slate} />
                )}
                <TextInput
                  value={locQuery}
                  onChangeText={(t) => {
                    setLocQuery(t);
                    setLocError(null);
                  }}
                  placeholder="e.g. Madhapur, Khammam, 500081..."
                  onSubmitEditing={handleSaveManualLocation}
                  returnKeyType="search"
                  style={{ flex: 1, paddingVertical: 10, fontSize: 13.5, color: COLORS.graphite }}
                />
                {locQuery.length > 0 && (
                  <TouchableOpacity onPress={() => { setLocQuery(''); setLocResults([]); }}>
                    <X size={15} color={COLORS.slate} />
                  </TouchableOpacity>
                )}
              </View>

              {locError ? (
                <Text style={{ fontSize: 11.5, color: COLORS.danger, fontWeight: '700', marginTop: 6 }}>
                  {locError}
                </Text>
              ) : null}

              {locResults.length > 0 && (
                <View style={{ marginTop: 6, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.white }}>
                  {locResults.map((geo, idx) => (
                    <TouchableOpacity
                      key={`${geo.latitude}-${geo.longitude}-${idx}`}
                      onPress={() => handleSelectLocSuggestion(geo)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        borderBottomWidth: idx < locResults.length - 1 ? 1 : 0,
                        borderBottomColor: '#F1F5F9',
                      }}
                    >
                      <MapPin size={14} color={COLORS.shopBlue} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.graphite }} numberOfLines={1}>
                          {geo.area || geo.colony || geo.neighborhood || geo.road || geo.city}
                        </Text>
                        <Text style={{ fontSize: 11, color: COLORS.slate }} numberOfLines={1}>
                          {[geo.city, geo.state, geo.pincode].filter(Boolean).join(', ')}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Text style={[styles.modalLabel, { marginTop: 14 }]}>Popular Cities</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {POPULAR_CITIES.map((c) => (
                  <TouchableOpacity
                    key={c.name}
                    onPress={() => {
                      setSelectedLocation({
                        label: `${c.city} • ${c.pincode}`,
                        city: c.city,
                        pincode: c.pincode,
                        lat: c.lat,
                        lng: c.lng,
                      });
                      setLocQuery('');
                      setLocResults([]);
                      setLocModalOpen(false);
                    }}
                    style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.graphite }}>{c.city}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setLocModalOpen(false)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={!locQuery.trim() || locSearching}
                onPress={handleSaveManualLocation}
                style={[styles.modalSave, (!locQuery.trim() || locSearching) && { opacity: 0.5 }]}
              >
                <Text style={styles.modalSaveText}>Apply Location</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export const CustomerHomeScreen: React.FC = () => (
  <ScrollViewportProvider>
    <CustomerHomeContent />
  </ScrollViewportProvider>
);

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  headerShell: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 9,
  },
  modeDeck: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    backgroundColor: '#F1F5F9',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  modePillCenter: {
    justifyContent: 'center',
  },
  modePillDisabled: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
  },
  modeColumnWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  disabledTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modeTitleDisabled: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#94A3B8',
  },
  comingSoonBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 99,
  },
  comingSoonText: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  shopWordmarkWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeIconWrap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTitle: { fontSize: 11.5, fontWeight: '900', color: COLORS.graphite },
  modeSub: { fontSize: 8.5, color: COLORS.slate, fontWeight: '800', textTransform: 'uppercase' },
  activeDeckBar: {
    position: 'absolute',
    bottom: 2,
    alignSelf: 'center',
    left: '30%',
    right: '30%',
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.8)',
  },
  topUtilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  locBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1, paddingRight: 8 },
  locText: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  topIcons: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  utilityIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  badgeText: { color: COLORS.white, fontSize: 9, fontWeight: '900' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 2,
    borderColor: '#2874F0',
  },
  searchInput: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.graphite, padding: 0 },
  scrollBody: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 26 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.graphite, marginBottom: 12 },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.shopBlue,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  gpsBtnText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  modalLabel: { fontSize: 12, fontWeight: '700', color: COLORS.graphite, marginTop: 8, marginBottom: 4 },
  modalInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: '#F8FAFC',
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 18 },
  modalCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  modalCancelText: { fontWeight: '700', color: COLORS.slate },
  modalSave: { flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: COLORS.navy, alignItems: 'center' },
  modalSaveText: { fontWeight: '800', color: COLORS.white },
});
