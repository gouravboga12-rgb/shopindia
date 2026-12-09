import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
} from 'react-native';
import {
  Star,
  Heart,
  Plus,
  Minus,
  Sparkles,
  LayoutGrid,
  ChevronRight,
  Clock,
} from 'lucide-react-native';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import type { Product } from '../../types';

const PASTEL_COLORS = [
  '#EEF2FF',
  '#EBF2FE',
  '#F5F0FF',
  '#FDF2F8',
  '#FFFBEB',
  '#F0FDF4',
  '#ECFEFF',
  '#FEF3C7',
];
const POPULAR_BRANDS = ["Levi's", 'Nike', 'OnePlus', 'Puma', 'Samsung', 'Sony', 'boAt', 'Apple'];

interface Props {
  products: Product[];
  categories: any[];
  banners?: any[];
  dealsConfig?: {
    isActive?: boolean;
    showTimer?: boolean;
    timerMode?: 'midnight' | 'custom';
    customEndTime?: string;
    title?: string;
    productIds?: string[];
  } | null;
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
  banners = [],
  dealsConfig,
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
  const [currentSlide, setCurrentSlide] = useState(0);
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });

  // Autoplay hero banner carousel every 5s matching VerticalShopMobile.tsx
  useEffect(() => {
    if (!banners || banners.length <= 1) {
      setCurrentSlide(0);
      return;
    }
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % banners.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [banners]);

  // Countdown timer for Deals of the Day
  useEffect(() => {
    const calc = () => {
      const now = new Date();
      let target = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23,
        59,
        59,
        999
      ).getTime();
      if (dealsConfig?.timerMode === 'custom' && dealsConfig?.customEndTime) {
        const parsed = new Date(dealsConfig.customEndTime).getTime();
        if (!isNaN(parsed)) target = parsed;
      }
      const diff = Math.max(0, target - now.getTime());
      setTimeLeft({
        days: Math.floor(diff / (1000 * 60 * 60 * 24)),
        hours: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
        minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
        seconds: Math.floor((diff % (1000 * 60)) / 1000),
      });
    };
    calc();
    const timer = setInterval(calc, 1000);
    return () => clearInterval(timer);
  }, [dealsConfig?.timerMode, dealsConfig?.customEndTime]);

  // Strictly vertical === 'shop'
  const shopProducts = useMemo(
    () => products.filter((p) => p.vertical === 'shop'),
    [products]
  );

  // Active ShopIndia categories dynamically matching VerticalShopMobile.tsx (2x5 circular grid)
  const shopCategories = useMemo(
    () =>
      categories.filter((c) => {
        if (c.isActive === false) return false;
        const v = String(c.vertical || 'shop').toLowerCase();
        return v === 'shop' || v === 'traditional';
      }),
    [categories]
  );

  const displayCategorySlots = useMemo(() => {
    const slots: Array<{
      id: string;
      name: string;
      image?: string | null;
      bg: string;
      isAll?: boolean;
      isMore?: boolean;
    }> = [
      { id: '__all__', name: 'All Categories', bg: '#EEF2FF', isAll: true },
    ];

    if (shopCategories.length <= 9) {
      shopCategories.forEach((cat, idx) => {
        slots.push({
          id: cat.id,
          name: cat.name,
          image: cat.image,
          bg: PASTEL_COLORS[idx % PASTEL_COLORS.length],
        });
      });
    } else {
      shopCategories.slice(0, 8).forEach((cat, idx) => {
        slots.push({
          id: cat.id,
          name: cat.name,
          image: cat.image,
          bg: PASTEL_COLORS[idx % PASTEL_COLORS.length],
        });
      });
      slots.push({
        id: '__more__',
        name: 'More',
        bg: '#F3F4F6',
        isMore: true,
      });
    }
    return slots;
  }, [shopCategories]);

  // Curated Deals of the Day matching admin config or limited deals fallback
  const dealsProducts = useMemo(() => {
    if (dealsConfig?.productIds && dealsConfig.productIds.length > 0) {
      const matched = dealsConfig.productIds
        .map((id) => products.find((p) => p.id === id))
        .filter(Boolean) as Product[];
      if (matched.length > 0) return matched;
    }
    return shopProducts.slice(0, 6);
  }, [dealsConfig, products, shopProducts]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'ALL') return shopProducts;
    return shopProducts.filter(
      (p) => p.category === selectedCategory || p.categoryId === selectedCategory
    );
  }, [shopProducts, selectedCategory]);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const activeBanner = banners.length > 0 ? banners[currentSlide % banners.length] : null;

  return (
    <View style={styles.wrap}>
      {/* 1. 2x5 Circular Categories Card FIRST — Exact Match to VerticalShopMobile.tsx */}
      <View style={styles.catBoxCard}>
        <View style={styles.catGrid5}>
          {displayCategorySlots.map((slot) => {
            const active = selectedCategory === slot.name;
            return (
              <TouchableOpacity
                key={slot.id}
                activeOpacity={0.85}
                onPress={() => {
                  if (slot.isAll || slot.isMore) {
                    onBrowseAllCategories();
                  } else {
                    onSelectCategory(active ? 'ALL' : slot.name);
                  }
                }}
                style={styles.catSlot}
              >
                <View
                  style={[
                    styles.catCircle,
                    { backgroundColor: slot.bg },
                    active && styles.catCircleActive,
                  ]}
                >
                  {slot.isAll ? (
                    <LayoutGrid size={19} color="#4F46E5" strokeWidth={2.3} />
                  ) : slot.isMore ? (
                    <View style={styles.dotsRow}>
                      <View style={styles.moreDot} />
                      <View style={styles.moreDot} />
                      <View style={styles.moreDot} />
                    </View>
                  ) : slot.image ? (
                    <Image
                      source={{ uri: resolveImageUrl(slot.image) }}
                      style={styles.catCircleImg}
                      resizeMode="contain"
                    />
                  ) : (
                    <Text style={styles.catInitial}>
                      {String(slot.name || 'C').slice(0, 2).toUpperCase()}
                    </Text>
                  )}
                </View>
                <Text
                  style={[styles.catLabel, active && { color: COLORS.shopBlue }]}
                  numberOfLines={2}
                >
                  {slot.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 2. Full-Bleed Auto-Playing Hero Banner Carousel matching VerticalShopMobile.tsx */}
      {activeBanner ? (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={onBrowseAllCategories}
          style={styles.bannerCard}
        >
          <Image
            source={{ uri: resolveImageUrl(activeBanner.image) }}
            style={styles.bannerImg}
            resizeMode="cover"
          />
          <View style={styles.bannerOverlay} />
          <View style={styles.bannerContent}>
            <View style={styles.superDealPill}>
              <Text style={styles.superDealText}>SUPER DEAL</Text>
            </View>
            <Text style={styles.bannerTitle} numberOfLines={2}>
              {activeBanner.title}
            </Text>
            {activeBanner.subtitle ? (
              <Text style={styles.bannerSub} numberOfLines={1}>
                {activeBanner.subtitle}
              </Text>
            ) : null}
          </View>
          {banners.length > 1 && (
            <View style={styles.bannerDots}>
              {banners.map((_, idx) => (
                <TouchableOpacity
                  key={`bd-${idx}`}
                  onPress={() => setCurrentSlide(idx)}
                  style={[
                    styles.bannerDot,
                    currentSlide % banners.length === idx
                      ? styles.bannerDotActive
                      : styles.bannerDotInactive,
                  ]}
                />
              ))}
            </View>
          )}
        </TouchableOpacity>
      ) : spotlight ? (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={onBrowseAllCategories}
          style={styles.bannerCard}
        >
          {spotlight.image ? (
            <Image
              source={{ uri: resolveImageUrl(spotlight.image) }}
              style={styles.bannerImg}
              resizeMode="cover"
            />
          ) : null}
          <View style={styles.bannerOverlay} />
          <View style={styles.bannerContent}>
            <View style={styles.superDealPill}>
              <Sparkles size={10} color={COLORS.white} />
              <Text style={styles.superDealText}>
                {spotlight.badge || 'SUPER DEAL'}
              </Text>
            </View>
            <Text style={styles.bannerTitle} numberOfLines={2}>
              {spotlight.title || 'ShopIndia Mega Deals'}
            </Text>
            <Text style={styles.bannerSub} numberOfLines={1}>
              {spotlight.subtitle || 'Verified national brands & fast delivery across India.'}
            </Text>
          </View>
        </TouchableOpacity>
      ) : null}

      {/* 3. Deals of the Day Card matching VerticalShopMobile.tsx */}
      {dealsConfig?.isActive !== false && dealsProducts.length > 0 && (
        <View style={styles.dealsBox}>
          <View style={styles.dealsHeader}>
            <View style={styles.dealsTitleWrap}>
              <Text style={styles.sectionTitle}>
                {dealsConfig?.title || 'DEALS OF THE DAY'}
              </Text>
              {dealsConfig?.showTimer !== false && (
                <View style={styles.timerBadge}>
                  <Clock size={10} color={COLORS.danger} />
                  <Text style={styles.timerTxt}>
                    {timeLeft.days > 0 ? `${timeLeft.days}d ` : ''}
                    {pad2(timeLeft.hours)}h {pad2(timeLeft.minutes)}m {pad2(timeLeft.seconds)}s
                  </Text>
                </View>
              )}
            </View>
            <TouchableOpacity onPress={onBrowseAllCategories} style={styles.seeAllRow}>
              <Text style={styles.seeAllTxt}>See All</Text>
              <ChevronRight size={12} color={COLORS.shopBlue} />
            </TouchableOpacity>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dealStrip}
          >
            {dealsProducts.map((p) => {
              const disc =
                p.originalPrice > p.price
                  ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
                  : 0;
              return (
                <TouchableOpacity
                  key={`deal-${p.id}`}
                  onPress={() => onOpenProduct(p)}
                  style={styles.dealCard}
                >
                  <Image
                    source={{ uri: resolveImageUrl(p.image) }}
                    style={styles.dealImg}
                    resizeMode="contain"
                  />
                  <Text style={styles.dealTitle} numberOfLines={1}>
                    {p.title}
                  </Text>
                  <View style={styles.priceRow}>
                    <Text style={styles.dealPrice}>
                      ₹{Number(p.price || 0).toLocaleString('en-IN')}
                    </Text>
                    {disc > 0 && <Text style={styles.dealOff}>{disc}% OFF</Text>}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* 4. Popular Brands Strip */}
      <Text style={styles.sectionTitle}>TOP BRANDS</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.brandStrip}
      >
        {POPULAR_BRANDS.map((brand) => (
          <TouchableOpacity
            key={brand}
            onPress={() => onSearchBrand(brand)}
            style={styles.brandChip}
          >
            <Text style={styles.brandChipText}>{brand}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* 5. Just For You 2-Column Grid */}
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>
          {selectedCategory === 'ALL' ? 'JUST FOR YOU' : selectedCategory.toUpperCase()}
        </Text>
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
                  <Image
                    source={{ uri: resolveImageUrl(p.image) }}
                    style={styles.cardImg}
                    resizeMode="contain"
                  />
                  <TouchableOpacity
                    onPress={() => onToggleWishlist(p.id)}
                    style={styles.heartBtn}
                  >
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
  wrap: { gap: 14 },
  catBoxCard: {
    backgroundColor: COLORS.white,
    borderRadius: 24,
    paddingHorizontal: 10,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catGrid5: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 14,
  },
  catSlot: {
    width: '20%',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  catCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  catCircleActive: {
    borderColor: COLORS.shopBlue,
  },
  catCircleImg: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  catInitial: {
    fontSize: 13,
    fontWeight: '900',
    color: '#4F46E5',
  },
  dotsRow: { flexDirection: 'row', gap: 3, alignItems: 'center' },
  moreDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#18181B' },
  catLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: COLORS.graphite,
    textAlign: 'center',
    lineHeight: 12,
  },
  bannerCard: {
    width: '100%',
    height: 172,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#09090B',
    justifyContent: 'center',
  },
  bannerImg: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  bannerOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  bannerContent: {
    paddingHorizontal: 20,
    gap: 5,
  },
  superDealPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.quickOrange,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 2,
  },
  superDealText: {
    color: COLORS.white,
    fontSize: 8.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  bannerTitle: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
    maxWidth: '78%',
  },
  bannerSub: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11.5,
    fontWeight: '600',
    maxWidth: '80%',
  },
  bannerDots: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  bannerDot: { height: 4, borderRadius: 2 },
  bannerDotActive: { width: 16, backgroundColor: COLORS.white },
  bannerDotInactive: { width: 5, backgroundColor: 'rgba(255,255,255,0.45)' },
  dealsBox: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  dealsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 10,
  },
  dealsTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 99,
  },
  timerTxt: { fontSize: 9.5, fontWeight: '900', color: COLORS.danger },
  seeAllRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllTxt: { fontSize: 11, fontWeight: '900', color: COLORS.shopBlue },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  sectionTitle: { fontSize: 12, fontWeight: '900', color: COLORS.navy, letterSpacing: 0.5 },
  sectionMeta: { fontSize: 11, color: COLORS.slate, fontWeight: '700' },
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
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dealImg: { width: '100%', height: 82, backgroundColor: COLORS.white, borderRadius: 8 },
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
  oosBtn: {
    marginTop: 8,
    backgroundColor: '#F1F5F9',
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  oosText: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
});
