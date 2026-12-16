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
import { useFocusEffect, useNavigation } from '@react-navigation/native';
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
  X,
} from 'lucide-react-native';
import Svg, { Text as SvgText, Path } from 'react-native-svg';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { ScrollViewportProvider, useScrollViewport } from '../../components/AnimatedEntranceCard';
import { VerticalShopView } from './VerticalShopView';
import { VerticalQuickView } from './VerticalQuickView';
import { VerticalServicesView } from './VerticalServicesView';
import type { Product } from '../../types';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const CustomerHomeContent: React.FC = () => {
  const { notifyScroll } = useScrollViewport();
  const navigation = useNavigation<any>();
  const { isAuthenticated, isGuest } = useAuth();
  const {
    activeVertical,
    setActiveVertical,
    selectedLocation,
    setSelectedLocation,
    detectGpsLocation,
    resolveManualLocation,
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

  const [locModalOpen, setLocModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState(selectedLocation.pincode);
  const [cityInput, setCityInput] = useState(selectedLocation.city);
  const [detectingGps, setDetectingGps] = useState(false);
  const scrollY = useRef(new Animated.Value(0)).current;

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

  const searchedProducts = useMemo(() => {
    const clean = (s?: string | null) =>
      String(s || '')
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const qStripped = clean(searchQuery);
    if (!qStripped) return products;
    const tokens = qStripped.split(' ').filter(Boolean);
    return products.filter((p: any) => {
      const haystack = clean(
        [
          p.title,
          p.category,
          p.brand,
          p.brandName,
          p.description,
          ...(Array.isArray(p.tags) ? p.tags : []),
          p.vendor?.name,
        ]
          .filter(Boolean)
          .join(' ')
      );
      return haystack.includes(qStripped) || tokens.every((tok) => haystack.includes(tok));
    });
  }, [products, searchQuery]);

  const handleSaveManualLocation = async () => {
    const cleanPin = pinInput.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) return;
    setDetectingGps(true);
    try {
      const resolved = await resolveManualLocation(cleanPin, cityInput);
      setCityInput(resolved.city);
      setLocModalOpen(false);
    } finally {
      setDetectingGps(false);
    }
  };

  const handleDetectGps = async () => {
    setDetectingGps(true);
    const res = await detectGpsLocation();
    setDetectingGps(false);
    if (res) {
      setPinInput(res.pincode);
      setCityInput(res.city);
      setLocModalOpen(false);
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

  useEffect(() => {
    if (loading) return;
    if (!verticalAvailability[activeVertical]) {
      const fallback = (['quick', 'shop', 'services'] as const).find(
        (v) => verticalAvailability[v]
      );
      if (fallback && fallback !== activeVertical) {
        setActiveVertical(fallback);
      }
    }
  }, [loading, verticalAvailability, activeVertical, setActiveVertical]);

  const switchVertical = (v: 'shop' | 'quick' | 'services') => {
    if (!verticalAvailability[v]) return;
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
            const active = available && activeVertical === 'shop';
            return (
              <TouchableOpacity
                activeOpacity={available ? 0.85 : 1}
                disabled={!available}
                onPress={() => switchVertical('shop')}
                style={[
                  styles.modePill,
                  styles.modePillCenter,
                  !available
                    ? styles.modePillDisabled
                    : active
                      ? {
                          backgroundColor: '#0F2C59',
                          borderColor: '#3B82F6',
                          borderWidth: 1.5,
                          shadowColor: '#0F2C59',
                          shadowOpacity: 0.25,
                          shadowRadius: 6,
                          elevation: 3,
                        }
                      : {
                          backgroundColor: COLORS.white,
                          borderColor: '#E2E8F0',
                        },
                ]}
              >
                <View style={styles.modeColumnWrap}>
                  <View style={[styles.shopWordmarkWrap, !available && { opacity: 0.65 }]}>
                    <Svg width={90} height={available ? 32 : 24} viewBox="0 0 120 38">
                      <SvgText
                        x="60"
                        y="21"
                        textAnchor="middle"
                        fontSize="18.5"
                        fontWeight="900"
                        letterSpacing="-0.3"
                        fill={!available ? '#64748B' : active ? '#FFFFFF' : '#0F2C59'}
                      >
                        ShopIndia
                      </SvgText>
                      <Path
                        d="M34 26 C48 34, 72 34, 86 26 C72 31, 48 31, 34 26 Z"
                        fill={!available ? '#94A3B8' : active ? '#FBBF24' : '#EA580C'}
                      />
                      <Path
                        d="M32 28.5 Q34 25 37.5 26"
                        stroke={!available ? '#94A3B8' : active ? '#FBBF24' : '#EA580C'}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        fill="none"
                      />
                      <Path
                        d="M88 28.5 Q86 25 82.5 26"
                        stroke={!available ? '#94A3B8' : active ? '#FBBF24' : '#EA580C'}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </Svg>
                  </View>
                  {!available && (
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoonText}>Coming Soon</Text>
                    </View>
                  )}
                </View>
                {active && <View style={[styles.activeDeckBar, { backgroundColor: '#60A5FA' }]} />}
              </TouchableOpacity>
            );
          })()}

          {/* Card 2: Quick Delivery */}
          {(() => {
            const available = verticalAvailability.quick;
            const active = available && activeVertical === 'quick';
            return (
              <TouchableOpacity
                activeOpacity={available ? 0.85 : 1}
                disabled={!available}
                onPress={() => switchVertical('quick')}
                style={[
                  styles.modePill,
                  !available
                    ? [styles.modePillDisabled, styles.modePillCenter]
                    : active
                      ? {
                          backgroundColor: '#FF5500',
                          borderColor: '#FDBA74',
                          borderWidth: 1.5,
                          shadowColor: '#F97316',
                          shadowOpacity: 0.3,
                          shadowRadius: 6,
                          elevation: 3,
                        }
                      : {
                          backgroundColor: '#FFF7ED',
                          borderColor: '#FED7AA',
                        },
                ]}
              >
                {!available ? (
                  <View style={styles.modeColumnWrap}>
                    <View style={styles.disabledTopRow}>
                      <Zap size={13} color="#94A3B8" fill="#94A3B8" />
                      <Text style={styles.modeTitleDisabled} numberOfLines={1}>
                        Quick
                      </Text>
                    </View>
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoonText}>Coming Soon</Text>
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
            const active = available && activeVertical === 'services';
            return (
              <TouchableOpacity
                activeOpacity={available ? 0.85 : 1}
                disabled={!available}
                onPress={() => switchVertical('services')}
                style={[
                  styles.modePill,
                  !available
                    ? [styles.modePillDisabled, styles.modePillCenter]
                    : active
                      ? {
                          backgroundColor: '#0D9488',
                          borderColor: '#5EEAD4',
                          borderWidth: 1.5,
                          shadowColor: '#0D9488',
                          shadowOpacity: 0.3,
                          shadowRadius: 6,
                          elevation: 3,
                        }
                      : {
                          backgroundColor: '#F0FDFA',
                          borderColor: '#99F6E4',
                        },
                ]}
              >
                {!available ? (
                  <View style={styles.modeColumnWrap}>
                    <View style={styles.disabledTopRow}>
                      <Wrench size={13} color="#94A3B8" />
                      <Text style={styles.modeTitleDisabled} numberOfLines={1}>
                        Services
                      </Text>
                    </View>
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoonText}>Coming Soon</Text>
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
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{wishlistIds.length}</Text>
                </View>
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
                <View style={[styles.badge, { backgroundColor: COLORS.quickOrange }]}>
                  <Text style={styles.badgeText}>{itemCount}</Text>
                </View>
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
                ? 'Search groceries, food & medicines...'
                : activeVertical === 'services'
                ? 'Search AC repair, cleaning & vehicle care...'
                : 'Search ShopIndia products & brands...'
            }
            placeholderTextColor={COLORS.slate}
            style={styles.searchInput}
          />
          {searchQuery.trim().length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} style={{ padding: 2 }}>
              <X size={15} color={COLORS.slate} />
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
            listener: () => notifyScroll(),
          }
        )}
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
            onOpenService={setDetailProduct}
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
          />
        )}
      </Animated.ScrollView>

      <ProductDetailModal
        product={detailProduct}
        visible={Boolean(detailProduct)}
        qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
        isWishlisted={detailProduct ? wishlistIds.includes(detailProduct.id) : false}
        onToggleWishlist={handleToggleWishlist}
        onClose={() => setDetailProduct(null)}
        onAddToCart={(p) => addToCart(p, 1)}
        onUpdateQty={updateQty}
        onBuyNow={handleBuyNow}
      />

      <Modal visible={locModalOpen} transparent animationType="fade" onRequestClose={() => setLocModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Delivery Location</Text>
            <TouchableOpacity onPress={handleDetectGps} disabled={detectingGps} style={styles.gpsBtn}>
              {detectingGps ? (
                <ActivityIndicator color={COLORS.white} size="small" />
              ) : (
                <>
                  <Navigation size={15} color={COLORS.white} />
                  <Text style={styles.gpsBtnText}>Use Current GPS Location</Text>
                </>
              )}
            </TouchableOpacity>
            <Text style={styles.modalLabel}>City / Locality</Text>
            <TextInput value={cityInput} onChangeText={setCityInput} placeholder="Hyderabad" style={styles.modalInput} />
            <Text style={styles.modalLabel}>6-Digit Pincode</Text>
            <TextInput
              value={pinInput}
              onChangeText={setPinInput}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="500060"
              style={styles.modalInput}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setLocModalOpen(false)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveManualLocation} style={styles.modalSave}>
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
