import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  RefreshControl,
  Modal,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  MapPin,
  Search,
  Bell,
  ShoppingCart,
  Zap,
  Wrench,
  ShoppingBag,
  Navigation,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { VerticalShopView } from './VerticalShopView';
import { VerticalQuickView } from './VerticalQuickView';
import { VerticalServicesView } from './VerticalServicesView';
import type { Product, VerticalType } from '../../types';

const STORE_MODES: Array<{
  id: VerticalType;
  label: string;
  sub: string;
  accent: string;
  icon: React.ComponentType<any>;
}> = [
  { id: 'shop', label: 'ShopIndia', sub: 'National', accent: COLORS.navy, icon: ShoppingBag },
  { id: 'quick', label: 'Quick', sub: '10 mins', accent: COLORS.quickOrange, icon: Zap },
  { id: 'services', label: 'Services', sub: 'Home & Auto', accent: COLORS.quickGreen, icon: Wrench },
];

export const CustomerHomeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { isAuthenticated, isGuest } = useAuth();
  const {
    activeVertical,
    setActiveVertical,
    selectedLocation,
    setSelectedLocation,
    detectGpsLocation,
    addToCart,
    updateQty,
    getItemQty,
    itemCount,
  } = useCart();
  const { unreadCount } = useNotifications();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [spotlight, setSpotlight] = useState<any>(null);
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

  const fetchStorefront = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedLocation.lat) qs.set('lat', String(selectedLocation.lat));
      if (selectedLocation.lng) qs.set('lng', String(selectedLocation.lng));
      if (selectedLocation.city) qs.set('city', selectedLocation.city);
      if (selectedLocation.pincode) qs.set('pincode', selectedLocation.pincode);

      const [prodsRes, catsRes, spotRes] = await Promise.all([
        api.get<Product[]>(`/api/products?${qs.toString()}`),
        api.get<any[]>('/api/categories'),
        api.get<any>('/api/banners/spotlight').catch(() => null),
      ]);

      setProducts(Array.isArray(prodsRes) ? prodsRes : []);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
      if (spotRes?.spotlight) setSpotlight(spotRes.spotlight);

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
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p: any) =>
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.brand || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q)
    );
  }, [products, searchQuery]);

  const handleSaveManualLocation = () => {
    const cleanPin = pinInput.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) return;
    const cleanCity = cityInput.trim() || 'India';
    setSelectedLocation({
      label: `${cleanCity} • ${cleanPin}`,
      city: cleanCity,
      pincode: cleanPin,
    });
    setLocModalOpen(false);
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
    if (getItemQty(p.id) === 0) addToCart(p, 1);
    setDetailProduct(null);
    navigation.navigate('Cart');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Sticky Top Header */}
      <View style={styles.topHeader}>
        <View style={styles.brandRow}>
          <View style={styles.logoChip}>
            <Image
              source={require('../../../assets/icon.png')}
              style={styles.logoImg}
              resizeMode="contain"
            />
          </View>
          <TouchableOpacity onPress={() => setLocModalOpen(true)} style={styles.locBtn}>
            <MapPin size={14} color={COLORS.shopBlue} />
            <View>
              <Text style={styles.locTiny}>DELIVERING TO</Text>
              <Text style={styles.locText} numberOfLines={1}>
                {selectedLocation.label}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.topIcons}>
          <TouchableOpacity onPress={() => navigation.navigate('Account')} style={styles.iconPill}>
            <Bell size={18} color={COLORS.navy} />
            {unreadCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Cart')} style={styles.iconPill}>
            <ShoppingCart size={18} color={COLORS.navy} />
            {itemCount > 0 && (
              <View style={[styles.badge, { backgroundColor: COLORS.quickOrange }]}>
                <Text style={styles.badgeText}>{itemCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 3 Separate Storefront Mode Tabs */}
      <View style={styles.modeRow}>
        {STORE_MODES.map((m) => {
          const Icon = m.icon;
          const active = activeVertical === m.id;
          return (
            <TouchableOpacity
              key={m.id}
              activeOpacity={0.85}
              onPress={() => {
                setActiveVertical(m.id);
                setSelectedCategory('ALL');
                setSearchQuery('');
              }}
              style={[
                styles.modePill,
                active && { backgroundColor: m.accent, borderColor: m.accent },
              ]}
            >
              <Icon size={14} color={active ? COLORS.white : m.accent} />
              <View>
                <Text style={[styles.modeTitle, active && { color: COLORS.white }]}>
                  {m.label}
                </Text>
                <Text style={[styles.modeSub, active && { color: 'rgba(255,255,255,0.85)' }]}>
                  {m.sub}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Search Bar */}
      <View style={styles.searchWrap}>
        <Search size={16} color={COLORS.slate} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={`Search inside ${activeVertical === 'quick' ? 'Quick 10-Min' : activeVertical === 'services' ? 'Glacons Services' : 'ShopIndia'}...`}
          placeholderTextColor={COLORS.slate}
          style={styles.searchInput}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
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
            onOpenProduct={setDetailProduct}
            onAddToCart={(p) => addToCart(p, 1)}
            onUpdateQty={updateQty}
            getItemQty={getItemQty}
            wishlistIds={wishlistIds}
            onToggleWishlist={handleToggleWishlist}
          />
        ) : activeVertical === 'services' ? (
          <VerticalServicesView
            products={searchedProducts}
            city={selectedLocation.city}
            pincode={selectedLocation.pincode}
            onOpenService={setDetailProduct}
          />
        ) : (
          <VerticalShopView
            products={searchedProducts}
            categories={categories}
            spotlight={spotlight}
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
      </ScrollView>

      <ProductDetailModal
        product={detailProduct}
        visible={Boolean(detailProduct)}
        qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  logoChip: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: { width: 32, height: 32 },
  locBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  locTiny: { fontSize: 9, fontWeight: '800', color: COLORS.slate },
  locText: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  topIcons: { flexDirection: 'row', gap: 8 },
  iconPill: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: COLORS.white, fontSize: 9.5, fontWeight: '900' },
  modeRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 },
  modePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeTitle: { fontSize: 12, fontWeight: '800', color: COLORS.graphite },
  modeSub: { fontSize: 9.5, color: COLORS.slate, fontWeight: '600' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginVertical: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: COLORS.graphite, padding: 0 },
  scrollBody: { paddingHorizontal: 14, paddingBottom: 26 },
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
