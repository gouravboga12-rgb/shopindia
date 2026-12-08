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
  Star,
  Zap,
  Wrench,
  ShoppingBag,
  Navigation,
  Sparkles,
  Plus,
  Minus,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal, resolveImageUrl } from '../../components/ProductDetailModal';
import type { Product, VerticalType } from '../../types';

const STORE_MODES: Array<{
  id: VerticalType;
  label: string;
  sub: string;
  accent: string;
  bg: string;
  icon: React.ComponentType<any>;
}> = [
  {
    id: 'shop',
    label: 'ShopIndia',
    sub: 'National',
    accent: COLORS.navy,
    bg: '#EFF6FF',
    icon: ShoppingBag,
  },
  {
    id: 'quick',
    label: 'Quick',
    sub: '10 mins',
    accent: COLORS.quickOrange,
    bg: '#FFF7ED',
    icon: Zap,
  },
  {
    id: 'services',
    label: 'Services',
    sub: 'Home & AC',
    accent: COLORS.quickGreen,
    bg: '#ECFDF5',
    icon: Wrench,
  },
];

export const CustomerHomeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  // Location modal state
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
    } catch {
      // Retain existing list if offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedLocation]);

  useEffect(() => {
    fetchStorefront();
  }, [fetchStorefront]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchStorefront();
  };

  const visibleCategories = useMemo(() => {
    return categories.filter((c) => {
      const v = String(c.vertical || 'shop').toLowerCase();
      if (activeVertical === 'shop') return v === 'shop' || v === 'traditional' || !v;
      if (activeVertical === 'quick') return v.includes('quick');
      return v.includes('service');
    });
  }, [categories, activeVertical]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (p.vertical !== activeVertical) return false;
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory && p.categoryId !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, activeVertical, selectedCategory, searchQuery]);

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
      {/* Top Navbar Clone */}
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

      {/* 3 Store Switcher Pills */}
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
          placeholder={`Search ${activeVertical === 'quick' ? '10-min groceries & food' : activeVertical === 'services' ? 'AC, electrician, plumbing' : 'products, brands, electronics'}...`}
          placeholderTextColor={COLORS.slate}
          style={styles.searchInput}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={styles.scrollBody}
      >
        {/* Spotlight Promo Banner */}
        {spotlight?.isActive !== false && activeVertical === 'shop' && (
          <View style={styles.spotlightCard}>
            <View style={styles.spotlightLeft}>
              <View style={styles.spotlightBadge}>
                <Sparkles size={11} color="#FDE047" />
                <Text style={styles.spotlightBadgeText}>
                  {spotlight?.badge || 'FEATURED DEAL'}
                </Text>
              </View>
              <Text style={styles.spotlightTitle}>
                {spotlight?.title || 'ShopIndia Mega Deals'}
              </Text>
              <Text style={styles.spotlightSub} numberOfLines={2}>
                {spotlight?.subtitle || 'Fast delivery, verified brands & instant offers.'}
              </Text>
            </View>
            {spotlight?.image ? (
              <Image
                source={{ uri: resolveImageUrl(spotlight.image) }}
                style={styles.spotlightImg}
                resizeMode="cover"
              />
            ) : null}
          </View>
        )}

        {/* Horizontal Category Chips */}
        {visibleCategories.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catStrip}
          >
            <TouchableOpacity
              onPress={() => setSelectedCategory('ALL')}
              style={[styles.catChip, selectedCategory === 'ALL' && styles.catChipActive]}
            >
              <Text
                style={[styles.catChipText, selectedCategory === 'ALL' && styles.catChipTextActive]}
              >
                All
              </Text>
            </TouchableOpacity>
            {visibleCategories.map((cat) => {
              const active = selectedCategory === cat.name || selectedCategory === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  onPress={() => setSelectedCategory(active ? 'ALL' : cat.name)}
                  style={[styles.catChip, active && styles.catChipActive]}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                    {cat.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* Section Heading */}
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>
            {activeVertical === 'quick'
              ? 'QUICK 10-MIN NEAR YOU'
              : activeVertical === 'services'
              ? 'BOOK DOORSTEP SERVICES'
              : 'JUST FOR YOU'}
          </Text>
          <Text style={styles.sectionCount}>{filteredProducts.length} items</Text>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.navy} style={{ marginTop: 40 }} />
        ) : filteredProducts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No items match this filter</Text>
            <Text style={styles.emptySub}>
              Try switching vertical tabs above or updating your delivery pincode.
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {filteredProducts.map((p) => {
              const qty = getItemQty(p.id);
              const discount =
                p.originalPrice > p.price
                  ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
                  : 0;
              return (
                <TouchableOpacity
                  key={p.id}
                  activeOpacity={0.9}
                  onPress={() => setDetailProduct(p)}
                  style={styles.card}
                >
                  <View style={styles.cardImgWrap}>
                    <Image
                      source={{ uri: resolveImageUrl(p.image) }}
                      style={styles.cardImg}
                      resizeMode="contain"
                    />
                    {discount > 0 && (
                      <View style={styles.offPill}>
                        <Text style={styles.offText}>{discount}% OFF</Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {p.title}
                  </Text>

                  <View style={styles.ratingRow}>
                    <View style={styles.ratingBadge}>
                      <Star size={10} color={COLORS.white} fill={COLORS.white} />
                      <Text style={styles.ratingBadgeText}>
                        {Number(p.rating || 4.5).toFixed(1)}
                      </Text>
                    </View>
                    <Text style={styles.ratingCount}>({p.ratingCount || 0})</Text>
                  </View>

                  <View style={styles.cardPriceRow}>
                    <Text style={styles.cardPrice}>
                      ₹{Number(p.price || 0).toLocaleString('en-IN')}
                    </Text>
                    {p.originalPrice > p.price && (
                      <Text style={styles.cardMrp}>
                        ₹{Number(p.originalPrice || 0).toLocaleString('en-IN')}
                      </Text>
                    )}
                  </View>

                  {p.isOutOfStock ? (
                    <View style={styles.oosBtn}>
                      <Text style={styles.oosBtnText}>Out of Stock</Text>
                    </View>
                  ) : qty > 0 ? (
                    <View style={styles.cardActions}>
                      <View style={styles.miniStepper}>
                        <TouchableOpacity
                          onPress={() => updateQty(p.id, qty - 1)}
                          style={styles.miniStepBtn}
                        >
                          <Minus size={13} color={COLORS.navy} />
                        </TouchableOpacity>
                        <Text style={styles.miniQty}>{qty}</Text>
                        <TouchableOpacity
                          onPress={() => updateQty(p.id, qty + 1)}
                          style={styles.miniStepBtn}
                        >
                          <Plus size={13} color={COLORS.navy} />
                        </TouchableOpacity>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleBuyNow(p)}
                        style={styles.buySmallBtn}
                      >
                        <Text style={styles.buySmallText}>Buy</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={styles.cardActions}>
                      <TouchableOpacity
                        onPress={() => addToCart(p, 1)}
                        style={styles.addSmallBtn}
                      >
                        <Text style={styles.addSmallText}>+ Add</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleBuyNow(p)}
                        style={styles.buySmallBtn}
                      >
                        <Text style={styles.buySmallText}>
                          {p.vertical === 'services' ? 'Book' : 'Buy'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Product Detail Sheet */}
      <ProductDetailModal
        product={detailProduct}
        visible={Boolean(detailProduct)}
        qtyInCart={detailProduct ? getItemQty(detailProduct.id) : 0}
        onClose={() => setDetailProduct(null)}
        onAddToCart={(p) => addToCart(p, 1)}
        onUpdateQty={updateQty}
        onBuyNow={handleBuyNow}
      />

      {/* Location / GPS Picker Modal */}
      <Modal
        visible={locModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLocModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Delivery Location</Text>
            <TouchableOpacity
              onPress={handleDetectGps}
              disabled={detectingGps}
              style={styles.gpsBtn}
            >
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
            <TextInput
              value={cityInput}
              onChangeText={setCityInput}
              placeholder="e.g. Hyderabad"
              style={styles.modalInput}
            />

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
              <TouchableOpacity
                onPress={() => setLocModalOpen(false)}
                style={styles.modalCancel}
              >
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
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
  },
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
  scrollBody: { paddingHorizontal: 14, paddingBottom: 24 },
  spotlightCard: {
    backgroundColor: COLORS.navy,
    borderRadius: 18,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  spotlightLeft: { flex: 1 },
  spotlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  spotlightBadgeText: { color: '#FDE047', fontSize: 10, fontWeight: '900' },
  spotlightTitle: { color: COLORS.white, fontSize: 16, fontWeight: '900' },
  spotlightSub: { color: 'rgba(255,255,255,0.8)', fontSize: 11.5, marginTop: 4 },
  spotlightImg: { width: 82, height: 82, borderRadius: 12, backgroundColor: '#1E293B' },
  catStrip: { gap: 8, paddingVertical: 6 },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  catChipText: { fontSize: 12, fontWeight: '700', color: COLORS.graphite },
  catChipTextActive: { color: COLORS.white },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 13, fontWeight: '900', color: COLORS.navy, letterSpacing: 0.5 },
  sectionCount: { fontSize: 11.5, color: COLORS.slate, fontWeight: '600' },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: COLORS.graphite },
  emptySub: { fontSize: 12, color: COLORS.slate, marginTop: 4, textAlign: 'center' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  card: {
    width: '48.4%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardImgWrap: {
    height: 120,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  cardImg: { width: '92%', height: '92%' },
  offPill: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: COLORS.quickOrange,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  offText: { color: COLORS.white, fontSize: 9.5, fontWeight: '900' },
  cardTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, height: 34 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.quickGreen,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
  },
  ratingBadgeText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  ratingCount: { fontSize: 10.5, color: COLORS.slate },
  cardPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6 },
  cardPrice: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  cardMrp: { fontSize: 11, color: COLORS.slate, textDecorationLine: 'line-through' },
  cardActions: { flexDirection: 'row', gap: 6, marginTop: 8 },
  addSmallBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.quickOrange,
    backgroundColor: '#FFF7ED',
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  addSmallText: { fontSize: 11.5, fontWeight: '800', color: COLORS.quickOrange },
  buySmallBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  buySmallText: { fontSize: 11.5, fontWeight: '800', color: COLORS.white },
  miniStepper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 9,
    paddingHorizontal: 6,
  },
  miniStepBtn: { paddingVertical: 6, paddingHorizontal: 2 },
  miniQty: { fontSize: 12, fontWeight: '900', color: COLORS.navy },
  oosBtn: {
    marginTop: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  oosBtnText: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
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
  modalSave: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
  },
  modalSaveText: { fontWeight: '800', color: COLORS.white },
});
