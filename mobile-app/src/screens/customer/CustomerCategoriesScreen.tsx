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
import { useNavigation } from '@react-navigation/native';
import { Search, Star, Plus, Minus } from 'lucide-react-native';
import { api } from '../../api/client';
import { useCart } from '../../context/CartContext';
import { COLORS } from '../../constants/theme';
import { ProductDetailModal, resolveImageUrl } from '../../components/ProductDetailModal';
import type { Product, VerticalType } from '../../types';

const FILTER_TABS: Array<{ id: 'all' | VerticalType; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'shop', label: 'ShopIndia' },
  { id: 'quick', label: 'Quick 10-Min' },
  { id: 'services', label: 'Services' },
];

export const CustomerCategoriesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { selectedLocation, addToCart, updateQty, getItemQty } = useCart();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [verticalFilter, setVerticalFilter] = useState<'all' | VerticalType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (selectedLocation.pincode) qs.set('pincode', selectedLocation.pincode);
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
  }, [selectedLocation.pincode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredCategories = useMemo(() => {
    if (verticalFilter === 'all') return categories;
    return categories.filter((c) => {
      const v = String(c.vertical || 'shop').toLowerCase();
      if (verticalFilter === 'shop') return v === 'shop' || v === 'traditional' || !v;
      if (verticalFilter === 'quick') return v.includes('quick');
      return v.includes('service');
    });
  }, [categories, verticalFilter]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (verticalFilter !== 'all' && p.vertical !== verticalFilter) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter && p.categoryId !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.category || '').toLowerCase().includes(q)
      );
    });
  }, [products, verticalFilter, categoryFilter, query]);

  const handleBuyNow = (p: Product) => {
    if (getItemQty(p.id) === 0) addToCart(p, 1);
    setDetailProduct(null);
    navigation.navigate('Cart');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Browse Categories</Text>
        <View style={styles.searchWrap}>
          <Search size={16} color={COLORS.slate} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search any product, brand, or service..."
            placeholderTextColor={COLORS.slate}
            style={styles.searchInput}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {FILTER_TABS.map((t) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => {
                setVerticalFilter(t.id);
                setCategoryFilter('ALL');
              }}
              style={[styles.pill, verticalFilter === t.id && styles.pillActive]}
            >
              <Text style={[styles.pillText, verticalFilter === t.id && styles.pillTextActive]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          <TouchableOpacity
            onPress={() => setCategoryFilter('ALL')}
            style={[styles.subPill, categoryFilter === 'ALL' && styles.subPillActive]}
          >
            <Text style={[styles.subPillText, categoryFilter === 'ALL' && styles.subPillTextActive]}>
              All Categories
            </Text>
          </TouchableOpacity>
          {filteredCategories.map((c) => {
            const active = categoryFilter === c.name || categoryFilter === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => setCategoryFilter(active ? 'ALL' : c.name)}
                style={[styles.subPill, active && styles.subPillActive]}
              >
                <Text style={[styles.subPillText, active && styles.subPillTextActive]}>
                  {c.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.body}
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
        ) : (
          <View style={styles.grid}>
            {filteredProducts.map((p) => {
              const qty = getItemQty(p.id);
              return (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => setDetailProduct(p)}
                  activeOpacity={0.9}
                  style={styles.card}
                >
                  <Image
                    source={{ uri: resolveImageUrl(p.image) }}
                    style={styles.cardImg}
                    resizeMode="contain"
                  />
                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {p.title}
                  </Text>
                  <View style={styles.meta}>
                    <Star size={11} color={COLORS.quickGreen} fill={COLORS.quickGreen} />
                    <Text style={styles.metaText}>{Number(p.rating || 4.5).toFixed(1)}</Text>
                    <Text style={styles.catLabel} numberOfLines={1}>
                      • {p.category || p.vertical}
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
                        style={[styles.addBtn, p.isOutOfStock && { opacity: 0.4 }]}
                      >
                        <Text style={styles.addText}>{p.isOutOfStock ? 'OOS' : '+ Add'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite, marginBottom: 8 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: COLORS.graphite, padding: 0 },
  row: { gap: 8, paddingVertical: 4 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
  },
  pillActive: { backgroundColor: COLORS.navy },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.graphite },
  pillTextActive: { color: COLORS.white },
  subPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  subPillActive: { borderColor: COLORS.quickOrange, backgroundColor: '#FFF7ED' },
  subPillText: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  subPillTextActive: { color: COLORS.quickOrange },
  body: { padding: 14, paddingBottom: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  card: {
    width: '48.4%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardImg: {
    width: '100%',
    height: 110,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    marginBottom: 8,
  },
  cardTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, height: 34 },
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
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: COLORS.shopBlue,
  },
  addText: { fontSize: 11.5, fontWeight: '800', color: COLORS.shopBlue },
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

