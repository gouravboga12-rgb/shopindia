import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  Search,
  Star,
  Plus,
  Minus,
  ArrowLeft,
  ShoppingCart,
  ChevronRight,
  ShoppingBag,
  Zap,
  Wrench,
  X,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { useCart } from '../../context/CartContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { SafeImage } from '../../components/SafeImage';
import {
  ScrollViewportProvider,
  AnimatedEntranceCard,
  useScrollViewport,
} from '../../components/AnimatedEntranceCard';
import type { Product, VerticalType } from '../../types';

function normalizeVertical(v?: string): VerticalType {
  if (!v) return 'shop';
  const lower = String(v).toLowerCase();
  if (lower.startsWith('quick')) return 'quick';
  if (lower.startsWith('service') || lower.startsWith('hvac') || lower.includes('service')) return 'services';
  return 'shop';
}

const MODULE_INFO: Record<
  VerticalType,
  {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    productSearchPlaceholder: string;
    emptyText: string;
    accent: string;
    icon: React.ComponentType<any>;
  }
> = {
  shop: {
    title: 'Shop Categories',
    subtitle: 'Mobiles, Electronics, Fashion, Home & Living',
    searchPlaceholder: 'Search in Shop categories...',
    productSearchPlaceholder: 'Search Shop products in this category...',
    emptyText: 'No shop categories found',
    accent: COLORS.shopBlue,
    icon: ShoppingBag,
  },
  quick: {
    title: 'Quick Categories',
    subtitle: '15-30 Min Groceries, Food, Dairy & Pharmacy',
    searchPlaceholder: 'Search grocery, food & pharmacy categories...',
    productSearchPlaceholder: 'Search Quick items in this category...',
    emptyText: 'No quick categories found',
    accent: COLORS.quickOrange,
    icon: Zap,
  },
  services: {
    title: 'Services Categories',
    subtitle: 'AC Repair, Deep Cleaning, Plumber & Vehicle Care',
    searchPlaceholder: 'Search appliance, home & vehicle services...',
    productSearchPlaceholder: 'Search services in this category...',
    emptyText: 'No service categories found',
    accent: COLORS.quickGreen,
    icon: Wrench,
  },
};

const CustomerCategoriesContent: React.FC = () => {
  const { notifyScroll } = useScrollViewport();
  const navigation = useNavigation<any>();
  const { activeVertical, itemCount, selectedLocation, addToCart, updateQty, getItemQty } =
    useCart();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<{ id: string; name: string } | null>(
    null
  );
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  // Reset selected category & query whenever active storefront vertical switches
  useEffect(() => {
    setSelectedCategory(null);
    setQuery('');
  }, [activeVertical]);

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedLocation.pincode) qs.set('pincode', selectedLocation.pincode);
      if (selectedLocation.city) qs.set('city', selectedLocation.city);
      const [prodsRes, catsRes] = await Promise.all([
        api.get<Product[]>(`/api/products?${qs.toString()}`),
        api.get<any[]>('/api/categories'),
      ]);
      setProducts(Array.isArray(prodsRes) ? prodsRes : []);
      setCategories(Array.isArray(catsRes) ? catsRes : []);
    } catch {
      // keep previous list
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedLocation.pincode, selectedLocation.city]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const currentModule = MODULE_INFO[activeVertical] || MODULE_INFO.shop;
  const ModuleIcon = currentModule.icon;

  // Products scoped strictly to the active vertical
  const verticalProducts = useMemo(
    () => products.filter((p) => normalizeVertical(p.vertical) === activeVertical),
    [products, activeVertical]
  );

  // Categories scoped strictly to the active vertical
  const activeVerticalCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories.filter((c) => {
      if (c.isActive === false) return false;
      if (normalizeVertical(c.vertical) !== activeVertical) return false;
      if (!q || selectedCategory) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.slug || '').toLowerCase().includes(q)
      );
    });
  }, [categories, activeVertical, query, selectedCategory]);

  const getProductCount = useCallback(
    (cat: any) =>
      verticalProducts.filter(
        (p) =>
          p.categoryId === cat.id ||
          (p.category && String(p.category).toLowerCase() === String(cat.name || '').toLowerCase()) ||
          (Array.isArray(p.tags) && p.tags.includes(cat.name))
      ).length,
    [verticalProducts]
  );

  const categoryProducts = useMemo(() => {
    if (!selectedCategory) return [];
    const q = query.trim().toLowerCase();
    const selNameLower = selectedCategory.name.toLowerCase();
    return verticalProducts.filter((p) => {
      const matchesCat =
        p.categoryId === selectedCategory.id ||
        (p.category && String(p.category).toLowerCase() === selNameLower) ||
        (Array.isArray(p.tags) && p.tags.includes(selectedCategory.name));
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q) ||
        String(p.description || '').toLowerCase().includes(q)
      );
    });
  }, [verticalProducts, selectedCategory, query]);

  const handleBuyNow = (p: Product) => {
    if (getItemQty(p.id) === 0) addToCart(p, 1);
    setDetailProduct(null);
    navigation.navigate('Cart');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Clean Single-Module Header matching Website Categories.tsx */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            onPress={() => {
              if (selectedCategory) {
                setSelectedCategory(null);
                setQuery('');
              } else {
                navigation.navigate('Home');
              }
            }}
            style={styles.backBtn}
          >
            <ArrowLeft size={19} color={COLORS.graphite} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {selectedCategory ? selectedCategory.name : currentModule.title}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {selectedCategory ? `Inside ${currentModule.title}` : currentModule.subtitle}
            </Text>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Cart')} style={styles.cartBtn}>
            <ShoppingCart size={17} color={COLORS.graphite} />
            {itemCount > 0 && (
              <View style={styles.cartBadge}>
                <Text style={styles.cartBadgeText}>{itemCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.searchWrap}>
          <Search size={15} color={COLORS.slate} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={
              selectedCategory
                ? currentModule.productSearchPlaceholder
                : currentModule.searchPlaceholder
            }
            placeholderTextColor={COLORS.slate}
            style={styles.searchInput}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <X size={15} color={COLORS.slate} />
            </TouchableOpacity>
          )}
        </View>

        {selectedCategory && (
          <TouchableOpacity
            onPress={() => {
              setSelectedCategory(null);
              setQuery('');
            }}
            style={styles.crumbBar}
          >
            <ArrowLeft size={13} color={currentModule.accent} />
            <Text style={[styles.crumbText, { color: currentModule.accent }]}>
              All {currentModule.title} • {selectedCategory.name}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
        onScroll={() => notifyScroll()}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
          />
        }
      >
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.navy} style={{ marginTop: 40 }} />
        ) : !selectedCategory ? (
          activeVerticalCategories.length === 0 ? (
            <View style={styles.emptyCard}>
              <ModuleIcon size={36} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {query ? `No categories matching "${query}"` : currentModule.emptyText}
              </Text>
              <Text style={styles.emptySub}>
                {query
                  ? 'Try another keyword or clear search.'
                  : 'Categories added for this storefront appear here automatically.'}
              </Text>
              {query.length > 0 && (
                <TouchableOpacity
                  onPress={() => setQuery('')}
                  style={[styles.clearBtn, { backgroundColor: currentModule.accent }]}
                >
                  <Text style={styles.clearBtnText}>Clear Search</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            /* 3-Column Clean Circular Category Grid matching Website Categories.tsx */
            <View style={styles.catGrid}>
              {activeVerticalCategories.map((cat, idx) => {
                const count = getProductCount(cat);
                return (
                  <AnimatedEntranceCard key={cat.id} index={idx} style={styles.catCard}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => {
                        setSelectedCategory({ id: cat.id, name: cat.name });
                        setQuery('');
                      }}
                      style={{ alignItems: 'center', width: '100%' }}
                    >
                      <View style={styles.catImgCircle}>
                        {cat.image ? (
                          <SafeImage
                            uri={cat.image}
                            fallbackType={activeVertical === 'services' ? 'service' : activeVertical === 'quick' ? 'quick' : 'shop'}
                            style={styles.catImg}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text style={styles.catInitial}>
                            {String(cat.name || 'C').charAt(0).toUpperCase()}
                          </Text>
                        )}
                      </View>
                      <Text style={styles.catName} numberOfLines={2}>
                        {cat.name}
                      </Text>
                      {count > 0 ? (
                        <Text style={styles.catCount}>
                          {count} {count === 1 ? 'item' : 'items'}
                        </Text>
                      ) : (
                        <View style={styles.exploreRow}>
                          <Text style={styles.catCount}>Explore</Text>
                          <ChevronRight size={10} color={COLORS.slate} />
                        </View>
                      )}
                    </TouchableOpacity>
                  </AnimatedEntranceCard>
                );
              })}
            </View>
          )
        ) : categoryProducts.length === 0 ? (
          <View style={styles.emptyCard}>
            <ModuleIcon size={34} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>No items found in {selectedCategory.name}</Text>
            <Text style={styles.emptySub}>
              Try another category inside {currentModule.title} or clear your search.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setSelectedCategory(null);
                setQuery('');
              }}
              style={[styles.clearBtn, { backgroundColor: currentModule.accent }]}
            >
              <Text style={styles.clearBtnText}>Back to Categories</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.prodGrid}>
            {categoryProducts.map((p, idx) => {
              const qty = getItemQty(p.id);
              return (
                <AnimatedEntranceCard key={p.id} index={idx} style={styles.prodCard}>
                  <TouchableOpacity
                    onPress={() => setDetailProduct(p)}
                    activeOpacity={0.9}
                  >
                    <SafeImage
                      uri={p.image}
                      fallbackType={activeVertical === 'services' ? 'service' : activeVertical === 'quick' ? 'quick' : 'shop'}
                      style={styles.prodImg}
                      resizeMode="contain"
                    />
                    <Text style={styles.prodTitle} numberOfLines={2}>
                      {p.title}
                    </Text>
                    <View style={styles.meta}>
                      <Star size={11} color={COLORS.quickGreen} fill={COLORS.quickGreen} />
                      <Text style={styles.metaText}>{Number(p.rating || 4.5).toFixed(1)}</Text>
                      <Text style={styles.catLabel} numberOfLines={1}>
                        • {p.category || currentModule.title}
                      </Text>
                    </View>
                    <View style={styles.priceRow}>
                      <Text style={styles.price}>₹{Number(p.price || 0).toLocaleString('en-IN')}</Text>
                      {qty > 0 ? (
                        <View style={styles.stepper}>
                          <TouchableOpacity onPress={() => updateQty(p.id, qty - 1)}>
                            <Minus size={14} color={COLORS.navy} />
                          </TouchableOpacity>
                          <Text style={styles.qty}>{qty}</Text>
                          <TouchableOpacity onPress={() => updateQty(p.id, qty + 1)}>
                            <Plus size={14} color={COLORS.navy} />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          disabled={p.isOutOfStock}
                          onPress={() => addToCart(p, 1)}
                          style={[
                            styles.addBtn,
                            { borderColor: currentModule.accent },
                            p.isOutOfStock && { opacity: 0.4 },
                          ]}
                        >
                          <Text style={[styles.addText, { color: currentModule.accent }]}>
                            {p.isOutOfStock ? 'OOS' : '+ Add'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                </AnimatedEntranceCard>
              );
            })}
          </View>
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
    </SafeAreaView>
  );
};

export const CustomerCategoriesScreen: React.FC = () => (
  <ScrollViewportProvider>
    <CustomerCategoriesContent />
  </ScrollViewportProvider>
);

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
  },
  headerTitle: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  headerSub: { fontSize: 11, fontWeight: '600', color: COLORS.slate, marginTop: 1 },
  cartBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartBadge: {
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
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  cartBadgeText: { color: COLORS.white, fontSize: 9.5, fontWeight: '900' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.graphite, padding: 0 },
  crumbBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  crumbText: { fontSize: 12, fontWeight: '800' },
  body: { padding: 14, paddingBottom: 30 },
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 30,
    alignItems: 'center',
    marginTop: 16,
    gap: 8,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite, textAlign: 'center' },
  emptySub: { fontSize: 12, color: COLORS.slate, textAlign: 'center' },
  clearBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 99,
  },
  clearBtnText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  catCard: {
    width: '31.3%',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  catImgCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    overflow: 'hidden',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  catImg: { width: '100%', height: '100%' },
  catInitial: { fontSize: 18, fontWeight: '900', color: COLORS.slate },
  catName: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.graphite,
    textAlign: 'center',
    minHeight: 30,
  },
  catCount: { fontSize: 10, fontWeight: '600', color: COLORS.slate, marginTop: 2 },
  exploreRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  prodGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  prodCard: {
    width: '48.4%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  prodImg: {
    width: '100%',
    height: 110,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    marginBottom: 8,
  },
  prodTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, height: 34 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  metaText: { fontSize: 11, fontWeight: '800', color: COLORS.graphite },
  catLabel: { fontSize: 10.5, color: COLORS.slate, flex: 1 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  price: { fontSize: 14, fontWeight: '900', color: COLORS.graphite },
  addBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
  },
  addText: { fontSize: 11.5, fontWeight: '800' },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  qty: { fontSize: 12, fontWeight: '900', color: COLORS.navy },
});
