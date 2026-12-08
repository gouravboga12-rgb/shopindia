import React, { useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
} from 'react-native';
import { Star, Heart, Plus, Minus, Sparkles, LayoutGrid, ChevronRight } from 'lucide-react-native';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import type { Product } from '../../types';

const PASTEL_COLORS = ['#EEF2FF', '#EBF2FE', '#F5F0FF', '#FDF2F8', '#FFFBEB', '#F0FDF4', '#ECFEFF', '#FEF3C7'];
const POPULAR_BRANDS = ["Levi's", 'Nike', 'OnePlus', 'Puma', 'Samsung', 'Sony', 'boAt', 'Apple'];

interface Props {
  products: Product[];
  categories: any[];
  spotlight: any;
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  onBrowseAllCategories: () => void;
  onSearchBrand: (brand: string) => void;
  onOpenProduct: (p: Product) => void;
  onAddToCart: (p: Product) => void;
  onUpdateQty: (id: string, qty: number) => void;
  onBuyNow: (p: Product) => void;
  getItemQty: (id: string) => number;
  wishlistIds: string[];
  onToggleWishlist: (productId: string) => void;
}

export const VerticalShopView: React.FC<Props> = ({
  products,
  categories,
  spotlight,
  selectedCategory,
  onSelectCategory,
  onBrowseAllCategories,
  onSearchBrand,
  onOpenProduct,
  onAddToCart,
  onUpdateQty,
  onBuyNow,
  getItemQty,
  wishlistIds,
  onToggleWishlist,
}) => {
  // Strictly vertical === 'shop'
  const shopProducts = useMemo(
    () => products.filter((p) => p.vertical === 'shop'),
    [products]
  );

  const shopCategories = useMemo(
    () =>
      categories
        .filter((c) => {
          const v = String(c.vertical || 'shop').toLowerCase();
          return v === 'shop' || v === 'traditional';
        })
        .slice(0, 7),
    [categories]
  );

  const limitedDeals = useMemo(() => shopProducts.slice(0, 6), [shopProducts]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'ALL') return shopProducts;
    return shopProducts.filter(
      (p) => p.category === selectedCategory || p.categoryId === selectedCategory
    );
  }, [shopProducts, selectedCategory]);

  return (
    <View style={styles.wrap}>
      {/* Spotlight Hero Promo */}
      <View style={styles.heroCard}>
        <View style={styles.heroLeft}>
          <View style={styles.heroBadge}>
            <Sparkles size={11} color="#FDE047" />
            <Text style={styles.heroBadgeText}>{spotlight?.badge || 'SHOPINDIA FEATURED'}</Text>
          </View>
          <Text style={styles.heroTitle}>{spotlight?.title || 'ShopIndia Mega Deals'}</Text>
          <Text style={styles.heroSub} numberOfLines={2}>
            {spotlight?.subtitle || 'Verified national brands & fast tracked delivery across India.'}
          </Text>
          <TouchableOpacity onPress={onBrowseAllCategories} style={styles.heroCta}>
            <Text style={styles.heroCtaText}>{spotlight?.actionText || 'Explore Catalog'}</Text>
            <ChevronRight size={13} color={COLORS.navy} />
          </TouchableOpacity>
        </View>
        {spotlight?.image ? (
          <Image
            source={{ uri: resolveImageUrl(spotlight.image) }}
            style={styles.heroImg}
            resizeMode="cover"
          />
        ) : null}
      </View>

      {/* 2x4 Category Grid matching VerticalShopMobile */}
      <Text style={styles.sectionTitle}>SHOP BY CATEGORY</Text>
      <View style={styles.catGrid}>
        <TouchableOpacity
          onPress={() => onSelectCategory('ALL')}
          style={[styles.catTile, { backgroundColor: '#EEF2FF' }, selectedCategory === 'ALL' && styles.catTileActive]}
        >
          <View style={styles.catIconCircle}>
            <LayoutGrid size={18} color={COLORS.navy} />
          </View>
          <Text style={styles.catTileText} numberOfLines={2}>
            All Items
          </Text>
        </TouchableOpacity>
        {shopCategories.map((cat, idx) => {
          const active = selectedCategory === cat.name;
          return (
            <TouchableOpacity
              key={cat.id}
              onPress={() => onSelectCategory(active ? 'ALL' : cat.name)}
              style={[
                styles.catTile,
                { backgroundColor: PASTEL_COLORS[(idx + 1) % PASTEL_COLORS.length] },
                active && styles.catTileActive,
              ]}
            >
              {cat.image ? (
                <Image source={{ uri: resolveImageUrl(cat.image) }} style={styles.catThumb} resizeMode="cover" />
              ) : (
                <View style={styles.catIconCircle}>
                  <Text style={styles.catInitial}>{String(cat.name || 'C')[0]}</Text>
                </View>
              )}
              <Text style={styles.catTileText} numberOfLines={2}>
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Popular Brands Strip */}
      <Text style={styles.sectionTitle}>TOP BRANDS</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.brandStrip}>
        {POPULAR_BRANDS.map((brand) => (
          <TouchableOpacity key={brand} onPress={() => onSearchBrand(brand)} style={styles.brandChip}>
            <Text style={styles.brandChipText}>{brand}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Limited Stock Deals */}
      {limitedDeals.length > 0 && (
        <>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>LIMITED STOCK DEALS</Text>
            <Text style={styles.sectionMeta}>Fast Moving</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dealStrip}>
            {limitedDeals.map((p) => {
              const disc = p.originalPrice > p.price ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100) : 0;
              return (
                <TouchableOpacity key={`deal-${p.id}`} onPress={() => onOpenProduct(p)} style={styles.dealCard}>
                  <Image source={{ uri: resolveImageUrl(p.image) }} style={styles.dealImg} resizeMode="contain" />
                  <Text style={styles.dealTitle} numberOfLines={1}>{p.title}</Text>
                  <View style={styles.priceRow}>
                    <Text style={styles.dealPrice}>₹{Number(p.price || 0).toLocaleString('en-IN')}</Text>
                    {disc > 0 && <Text style={styles.dealOff}>{disc}% OFF</Text>}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </>
      )}

      {/* Just For You 2-Column Grid */}
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>JUST FOR YOU</Text>
        <Text style={styles.sectionMeta}>{filteredProducts.length} products</Text>
      </View>

      {filteredProducts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No ShopIndia products found</Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {filteredProducts.map((p) => {
            const qty = getItemQty(p.id);
            const liked = wishlistIds.includes(p.id);
            const discount =
              p.originalPrice > p.price
                ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
                : 0;
            return (
              <TouchableOpacity
                key={p.id}
                activeOpacity={0.9}
                onPress={() => onOpenProduct(p)}
                style={styles.card}
              >
                <View style={styles.cardImgWrap}>
                  <Image source={{ uri: resolveImageUrl(p.image) }} style={styles.cardImg} resizeMode="contain" />
                  <TouchableOpacity onPress={() => onToggleWishlist(p.id)} style={styles.heartBtn}>
                    <Heart
                      size={14}
                      color={liked ? COLORS.danger : COLORS.slate}
                      fill={liked ? COLORS.danger : 'transparent'}
                    />
                  </TouchableOpacity>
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
                    <Text style={styles.ratingText}>{Number(p.rating || 4.5).toFixed(1)}</Text>
                  </View>
                  <Text style={styles.ratingCount}>({p.ratingCount || 0})</Text>
                </View>

                <View style={styles.priceRow}>
                  <Text style={styles.cardPrice}>₹{Number(p.price || 0).toLocaleString('en-IN')}</Text>
                  {p.originalPrice > p.price && (
                    <Text style={styles.cardMrp}>₹{Number(p.originalPrice || 0).toLocaleString('en-IN')}</Text>
                  )}
                </View>

                {p.isOutOfStock ? (
                  <View style={styles.oosBtn}>
                    <Text style={styles.oosText}>Out of Stock</Text>
                  </View>
                ) : qty > 0 ? (
                  <View style={styles.cardActions}>
                    <View style={styles.stepper}>
                      <TouchableOpacity onPress={() => onUpdateQty(p.id, qty - 1)}>
                        <Minus size={13} color={COLORS.navy} />
                      </TouchableOpacity>
                      <Text style={styles.qtyVal}>{qty}</Text>
                      <TouchableOpacity onPress={() => onUpdateQty(p.id, qty + 1)}>
                        <Plus size={13} color={COLORS.navy} />
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity onPress={() => onBuyNow(p)} style={styles.buyBtn}>
                      <Text style={styles.buyText}>Buy</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.cardActions}>
                    <TouchableOpacity onPress={() => onAddToCart(p)} style={styles.addBtn}>
                      <Text style={styles.addText}>Add</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => onBuyNow(p)} style={styles.buyBtn}>
                      <Text style={styles.buyText}>⚡ Buy</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  heroCard: {
    backgroundColor: COLORS.navy,
    borderRadius: 18,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroLeft: { flex: 1 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  heroBadgeText: { color: '#FDE047', fontSize: 10, fontWeight: '900' },
  heroTitle: { color: COLORS.white, fontSize: 16.5, fontWeight: '900' },
  heroSub: { color: 'rgba(255,255,255,0.82)', fontSize: 11.5, marginTop: 3 },
  heroCta: {
    alignSelf: 'flex-start',
    marginTop: 10,
    backgroundColor: COLORS.white,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroCtaText: { color: COLORS.navy, fontSize: 11.5, fontWeight: '800' },
  heroImg: { width: 84, height: 84, borderRadius: 12, backgroundColor: '#1E293B' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  sectionTitle: { fontSize: 12.5, fontWeight: '900', color: COLORS.navy, letterSpacing: 0.5 },
  sectionMeta: { fontSize: 11, color: COLORS.slate, fontWeight: '700' },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  catTile: {
    width: '23%',
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  catTileActive: { borderColor: COLORS.navy },
  catIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catThumb: { width: 36, height: 36, borderRadius: 10 },
  catInitial: { fontSize: 15, fontWeight: '900', color: COLORS.navy },
  catTileText: { fontSize: 10.5, fontWeight: '700', color: COLORS.graphite, textAlign: 'center' },
  brandStrip: { gap: 8 },
  brandChip: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  brandChipText: { fontSize: 12, fontWeight: '800', color: COLORS.graphite },
  dealStrip: { gap: 10 },
  dealCard: {
    width: 132,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dealImg: { width: '100%', height: 82, backgroundColor: '#F8FAFC', borderRadius: 8 },
  dealTitle: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite, marginTop: 6 },
  dealPrice: { fontSize: 13, fontWeight: '900', color: COLORS.navy },
  dealOff: { fontSize: 10, fontWeight: '800', color: COLORS.quickOrange },
  emptyBox: {
    backgroundColor: COLORS.white,
    padding: 24,
    borderRadius: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 14, fontWeight: '800', color: COLORS.slate },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  card: {
    width: '48.4%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardImgWrap: {
    height: 118,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  cardImg: { width: '90%', height: '90%' },
  heartBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(255,255,255,0.9)',
    padding: 5,
    borderRadius: 99,
  },
  offPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: COLORS.quickOrange,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  offText: { color: COLORS.white, fontSize: 9.5, fontWeight: '900' },
  cardTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, height: 34 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.quickGreen,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
  },
  ratingText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  ratingCount: { fontSize: 10.5, color: COLORS.slate },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 5 },
  cardPrice: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  cardMrp: { fontSize: 11, color: COLORS.slate, textDecorationLine: 'line-through' },
  cardActions: { flexDirection: 'row', gap: 6, marginTop: 8 },
  addBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.quickOrange,
    backgroundColor: '#FFF7ED',
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  addText: { fontSize: 11.5, fontWeight: '800', color: COLORS.quickOrange },
  buyBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  buyText: { fontSize: 11.5, fontWeight: '800', color: COLORS.white },
  stepper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 9,
    paddingHorizontal: 6,
  },
  qtyVal: { fontSize: 12, fontWeight: '900', color: COLORS.navy },
  oosBtn: { marginTop: 8, backgroundColor: '#F1F5F9', borderRadius: 9, paddingVertical: 7, alignItems: 'center' },
  oosText: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
});
