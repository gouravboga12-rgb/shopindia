import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Animated,
  Dimensions,
  Modal,
  TextInput,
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
  Truck,
  Award,
  RotateCcw,
  ShieldCheck,
  Search,
  X,
} from 'lucide-react-native';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { SafeImage } from '../../components/SafeImage';
import { BrandLogo } from '../../components/BrandLogo';
import { AnimatedEntranceCard, AnimatedSection } from '../../components/AnimatedEntranceCard';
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

const BRAND_COLORS: Record<string, string> = {
  apple: '#111827',
  samsung: '#1D4ED8',
  boat: '#DC2626',
  oneplus: '#E11D48',
  levis: '#B91C1C',
  nike: '#0F172A',
  sony: '#1E293B',
  puma: '#047857',
  wildcraft: '#D97706',
  lego: '#DC2626',
};

const normalizeBrand = (str: string) => str.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

interface Props {
  products: Product[];
  categories: any[];
  brands?: any[];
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
  shopFreeConfig?: { enabled: boolean; threshold: number };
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
  scrollY?: Animated.Value;
}

export const VerticalShopView: React.FC<Props> = ({
  products,
  categories,
  brands = [],
  banners = [],
  dealsConfig,
  spotlight,
  shopFreeConfig = { enabled: false, threshold: 0 },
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
  scrollY,
}) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [bannerWidth, setBannerWidth] = useState(Math.max(280, Dimensions.get('window').width - 28));
  const [allBrandsModalOpen, setAllBrandsModalOpen] = useState(false);
  const [brandFilter, setBrandFilter] = useState('');
  const bannerScrollRef = useRef<any>(null);
  const bannerScrollX = useRef(new Animated.Value(0)).current;
  const isBannerDraggingRef = useRef(false);

  const bannerParallaxStyle = scrollY
    ? {
        transform: [
          {
            translateY: scrollY.interpolate({
              inputRange: [-100, 0, 260],
              outputRange: [-30, 0, 62],
              extrapolate: 'clamp',
            }),
          },
          {
            scale: scrollY.interpolate({
              inputRange: [-100, 0, 260],
              outputRange: [1.14, 1, 1.12],
              extrapolate: 'clamp',
            }),
          },
        ],
      }
    : undefined;

  // Autoplay horizontal animated banner carousel every 4.5s (pauses while dragging)
  useEffect(() => {
    if (!banners || banners.length <= 1) {
      setCurrentSlide(0);
      return;
    }
    const timer = setInterval(() => {
      if (isBannerDraggingRef.current) return;
      setCurrentSlide((prev) => {
        const next = (prev + 1) % banners.length;
        bannerScrollRef.current?.scrollTo({ x: next * bannerWidth, animated: true });
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, [banners, bannerWidth]);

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

  // Strictly ShopIndia (traditional) products — never drops items with missing/legacy vertical fields
  const shopProducts = useMemo(
    () =>
      products.filter((p: any) => {
        const v = String(p.vertical || '').toLowerCase();
        const f = String(p.fulfillmentType || '').toLowerCase();
        return v === 'shop' || v === 'traditional' || (!v && (!f || f === 'traditional'));
      }),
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

  // Explore Top Brands: synced from /api/brands -> live ShopIndia products -> fallback defaults
  const allBrands = useMemo(() => {
    const countMap = new Map<string, number>();
    for (const p of shopProducts) {
      const k = normalizeBrand(p.brand || p.brandName || '');
      if (k) countMap.set(k, (countMap.get(k) || 0) + 1);
    }

    const result: Array<{ name: string; logo?: string | null; count: number }> = [];
    const seen = new Set<string>();

    for (const b of brands) {
      if (b?.isActive === false || !b?.name) continue;
      const key = normalizeBrand(b.name);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push({ name: b.name, logo: b.logo || null, count: countMap.get(key) || 0 });
      }
    }

    for (const p of shopProducts) {
      const bName = p.brand || p.brandName;
      if (!bName) continue;
      const key = normalizeBrand(bName);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push({ name: bName, logo: null, count: countMap.get(key) || 0 });
      }
    }

    const fallbackDefaults = ['Apple', 'Samsung', 'boAt', 'OnePlus', "Levi's", 'Nike', 'Sony', 'Puma'];
    for (const fb of fallbackDefaults) {
      const key = normalizeBrand(fb);
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ name: fb, logo: null, count: countMap.get(key) || 0 });
      }
    }

    return result;
  }, [brands, shopProducts]);

  const topBrands = useMemo(() => allBrands.slice(0, 10), [allBrands]);

  const filteredModalBrands = useMemo(() => {
    const q = brandFilter.trim().toLowerCase();
    if (!q) return allBrands;
    return allBrands.filter((b) => b.name.toLowerCase().includes(q));
  }, [allBrands, brandFilter]);

  // Curated Deals of the Day matching Super Admin config strictly (hides if toggled OFF)
  const dealsProducts = useMemo(() => {
    if (dealsConfig?.isActive === false) return [];
    if (dealsConfig?.productIds && dealsConfig.productIds.length > 0) {
      return dealsConfig.productIds
        .map((id) => products.find((p) => p.id === id))
        .filter(Boolean) as Product[];
    }
    return [];
  }, [dealsConfig, products]);

  // Group 100% of active ShopIndia products into Category Sections when viewing ALL
  const populatedCategories = useMemo(() => {
    if (selectedCategory !== 'ALL') {
      const matched = shopProducts.filter(
        (p) => p.category === selectedCategory || p.categoryId === selectedCategory
      );
      return [{ id: 'selected-cat', name: selectedCategory, products: matched }];
    }

    const mappedIds = new Set<string>();
    const sections = shopCategories
      .map((category) => {
        const catProds = shopProducts.filter((p) => {
          if (p.categoryId && p.categoryId === category.id) return true;
          const pCat = (p.category || '').toLowerCase().trim();
          const cName = (category.name || '').toLowerCase().trim();
          const cSlug = (category.slug || '').toLowerCase().trim();
          return pCat === cName || (cSlug && pCat === cSlug) || Boolean(p.tags?.includes(category.name));
        });
        catProds.forEach((p) => mappedIds.add(p.id));
        return { id: category.id, name: category.name, products: catProds };
      })
      .filter((s) => s.products.length > 0);

    const unmapped = shopProducts.filter((p) => !mappedIds.has(p.id));
    if (unmapped.length > 0) {
      const extraMap = new Map<string, Product[]>();
      const fallbackProds: Product[] = [];
      for (const p of unmapped) {
        const rawCat = (p.category || '').trim();
        if (rawCat && rawCat.toLowerCase() !== 'uncategorized') {
          if (!extraMap.has(rawCat)) extraMap.set(rawCat, []);
          extraMap.get(rawCat)!.push(p);
        } else {
          fallbackProds.push(p);
        }
      }
      extraMap.forEach((prods, name) => {
        sections.push({ id: `dyn-${name}`, name, products: prods });
      });
      if (fallbackProds.length > 0) {
        sections.push({ id: 'more-shop', name: 'More ShopIndia Products', products: fallbackProds });
      }
    }

    if (sections.length === 0 && shopProducts.length > 0) {
      return [{ id: 'all-shop', name: 'All ShopIndia Products', products: shopProducts }];
    }
    return sections;
  }, [shopCategories, shopProducts, selectedCategory]);

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const activeBanner = banners.length > 0 ? banners[currentSlide % banners.length] : null;

  const renderProductCard = (p: Product, idx = 0) => {
    const qty = getItemQty(p.id);
    const liked = wishlistIds.includes(p.id);
    const outOfStock = Boolean(p.isOutOfStock || (typeof p.stock === 'number' && p.stock <= 0));
    const lowStock = !outOfStock && typeof p.stock === 'number' && p.stock > 0 && p.stock <= 5;
    const discount =
      p.originalPrice > p.price
        ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
        : 0;

    return (
      <AnimatedEntranceCard key={p.id} index={idx} style={styles.card}>
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => onOpenProduct(p)}
        >
        <View style={styles.cardImgWrap}>
          <SafeImage
            uri={p.image}
            fallbackType="shop"
            style={[styles.cardImg, outOfStock && { opacity: 0.45 }]}
            resizeMode="contain"
          />
          <TouchableOpacity onPress={() => onToggleWishlist(p.id)} style={styles.heartBtn}>
            <Heart
              size={14}
              color={liked ? COLORS.danger : COLORS.slate}
              fill={liked ? COLORS.danger : 'transparent'}
            />
          </TouchableOpacity>
          {outOfStock ? (
            <View style={[styles.offPill, { backgroundColor: '#DC2626' }]}>
              <Text style={styles.offText}>OUT OF STOCK</Text>
            </View>
          ) : lowStock ? (
            <View style={[styles.offPill, { backgroundColor: '#D97706' }]}>
              <Text style={styles.offText}>Only {p.stock} left</Text>
            </View>
          ) : discount > 0 ? (
            <View style={styles.offPill}>
              <Text style={styles.offText}>{discount}% OFF</Text>
            </View>
          ) : null}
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
            <Text style={styles.cardMrp}>
              ₹{Number(p.originalPrice || 0).toLocaleString('en-IN')}
            </Text>
          )}
        </View>

        {outOfStock ? (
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
      </AnimatedEntranceCard>
    );
  };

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

      {/* 2. Animated Swipeable & Auto-Scrolling Hero Banner Carousel */}
      {banners.length > 0 ? (
        <View
          onLayout={(e) => {
            const w = Math.round(e.nativeEvent.layout.width);
            if (w > 0 && Math.abs(w - bannerWidth) > 2) setBannerWidth(w);
          }}
          style={{ position: 'relative' }}
        >
          <Animated.ScrollView
            ref={bannerScrollRef}
            horizontal
            pagingEnabled
            decelerationRate="fast"
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScrollBeginDrag={() => {
              isBannerDraggingRef.current = true;
            }}
            onMomentumScrollEnd={(e) => {
              isBannerDraggingRef.current = false;
              const idx = Math.round((e.nativeEvent.contentOffset.x || 0) / bannerWidth);
              setCurrentSlide(Math.max(0, Math.min(banners.length - 1, idx)));
            }}
            onScrollEndDrag={() => {
              setTimeout(() => {
                isBannerDraggingRef.current = false;
              }, 1200);
            }}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { x: bannerScrollX } } }],
              { useNativeDriver: false }
            )}
          >
            {banners.map((b, idx) => {
              const inputRange = [
                (idx - 1) * bannerWidth,
                idx * bannerWidth,
                (idx + 1) * bannerWidth,
              ];
              const cardScale = bannerScrollX.interpolate({
                inputRange,
                outputRange: [0.94, 1, 0.94],
                extrapolate: 'clamp',
              });
              const cardOpacity = bannerScrollX.interpolate({
                inputRange,
                outputRange: [0.72, 1, 0.72],
                extrapolate: 'clamp',
              });
              const imgShiftX = bannerScrollX.interpolate({
                inputRange,
                outputRange: [-24, 0, 24],
                extrapolate: 'clamp',
              });
              return (
                <Animated.View
                  key={b.id || `banner-${idx}`}
                  style={{
                    width: bannerWidth,
                    opacity: cardOpacity,
                    transform: [{ scale: cardScale }],
                  }}
                >
                  <TouchableOpacity
                    activeOpacity={0.92}
                    onPress={onBrowseAllCategories}
                    style={styles.bannerCard}
                  >
                    <Animated.Image
                      source={{ uri: resolveImageUrl(b.image) }}
                      style={[
                        styles.bannerImg,
                        bannerParallaxStyle,
                        { transform: [...(bannerParallaxStyle?.transform || []), { translateX: imgShiftX }] },
                      ]}
                      resizeMode="cover"
                    />
                    <View style={styles.bannerOverlay} />
                    <View style={styles.bannerContent}>
                      <View style={styles.superDealPill}>
                        <Text style={styles.superDealText}>SUPER DEAL</Text>
                      </View>
                      <Text style={styles.bannerTitle} numberOfLines={2}>
                        {b.title}
                      </Text>
                      {b.subtitle ? (
                        <Text style={styles.bannerSub} numberOfLines={1}>
                          {b.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                </Animated.View>
              );
            })}
          </Animated.ScrollView>
          {banners.length > 1 && (
            <View style={styles.bannerDots}>
              {banners.map((_, idx) => {
                const inputRange = [
                  (idx - 1) * bannerWidth,
                  idx * bannerWidth,
                  (idx + 1) * bannerWidth,
                ];
                const dotWidth = bannerScrollX.interpolate({
                  inputRange,
                  outputRange: [6, 18, 6],
                  extrapolate: 'clamp',
                });
                const dotOpacity = bannerScrollX.interpolate({
                  inputRange,
                  outputRange: [0.45, 1, 0.45],
                  extrapolate: 'clamp',
                });
                return (
                  <TouchableOpacity
                    key={`bd-${idx}`}
                    onPress={() => {
                      setCurrentSlide(idx);
                      bannerScrollRef.current?.scrollTo({ x: idx * bannerWidth, animated: true });
                    }}
                  >
                    <Animated.View
                      style={[
                        styles.bannerDot,
                        { width: dotWidth, opacity: dotOpacity, backgroundColor: COLORS.white },
                      ]}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
      ) : spotlight ? (
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={onBrowseAllCategories}
          style={styles.bannerCard}
        >
          {spotlight.image ? (
            <Animated.Image
              source={{ uri: resolveImageUrl(spotlight.image) }}
              style={[styles.bannerImg, bannerParallaxStyle]}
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

      {/* 3. Explore Top Brands Grid (Synced from /api/brands matching Desktop & Website Mobile) */}
      {topBrands.length > 0 && (
        <AnimatedSection>
        <View style={styles.brandsBox}>
          <View style={styles.sectionHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={styles.accentBar} />
              <Text style={styles.sectionTitle}>EXPLORE TOP BRANDS</Text>
            </View>
            <TouchableOpacity onPress={() => setAllBrandsModalOpen(true)} style={styles.seeAllRow}>
              <Text style={styles.seeAllTxt}>View All</Text>
              <ChevronRight size={12} color={COLORS.shopBlue} />
            </TouchableOpacity>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.brandScrollRow}
          >
            {topBrands.map((b) => {
              const bKey = normalizeBrand(b.name);
              const badgeColor = BRAND_COLORS[bKey] || COLORS.navy;
              return (
                <TouchableOpacity
                  key={b.name}
                  activeOpacity={0.85}
                  onPress={() => onSearchBrand(b.name)}
                  style={styles.brandCardScrollTile}
                >
                  <View style={styles.brandLogoFrame}>
                    <BrandLogo name={b.name} logo={b.logo} color={badgeColor} />
                  </View>
                  <Text style={styles.brandNameTxt} numberOfLines={1}>
                    {b.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
        </AnimatedSection>
      )}

      {/* 4. Deals of the Day Card matching VerticalShopMobile.tsx */}
      {dealsConfig?.isActive !== false && dealsProducts.length > 0 && (
        <AnimatedSection delay={40}>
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
                  <SafeImage
                    uri={p.image}
                    fallbackType="shop"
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
        </AnimatedSection>
      )}

      {/* 4.5 Trust Badges Row with Dynamic Free Shipping Threshold */}
      <AnimatedSection delay={60}>
      <View style={styles.trustRow}>
        {[
          {
            title: shopFreeConfig.enabled && shopFreeConfig.threshold > 0 ? 'Free Delivery' : 'Fast Delivery',
            desc:
              shopFreeConfig.enabled && shopFreeConfig.threshold > 0
                ? `Above ₹${Math.round(shopFreeConfig.threshold).toLocaleString('en-IN')}`
                : 'Pan-India',
            Icon: Truck,
            color: '#059669',
            bg: '#ECFDF5',
          },
          { title: 'Best Quality', desc: '100% Premium', Icon: Award, color: '#2563EB', bg: '#EFF6FF' },
          { title: 'Easy Returns', desc: 'Within 7 Days', Icon: RotateCcw, color: '#EA580C', bg: '#FFF7ED' },
          { title: 'Secure Pay', desc: '100% Safe', Icon: ShieldCheck, color: '#4F46E5', bg: '#EEF2FF' },
        ].map((item) => (
          <View key={item.title} style={styles.trustItem}>
            <View style={[styles.trustIconWrap, { backgroundColor: item.bg }]}>
              <item.Icon size={14} color={item.color} />
            </View>
            <Text style={styles.trustTitle} numberOfLines={1}>{item.title}</Text>
            <Text style={styles.trustDesc} numberOfLines={1}>{item.desc}</Text>
          </View>
        ))}
      </View>
      </AnimatedSection>

      {/* 4.6 Spotlight Brand Promotion */}
      {spotlight && spotlight.isActive !== false && (
        <AnimatedSection delay={80}>
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => onSearchBrand(spotlight.actionLink || '')}
          style={styles.spotlightBox}
        >
          <Text style={styles.spotlightHeader}>SPOTLIGHT BRAND</Text>
          <View style={styles.spotlightCard}>
            {spotlight.image ? (
              <Image
                source={{ uri: resolveImageUrl(spotlight.image) }}
                style={styles.bannerImg}
                resizeMode="cover"
              />
            ) : null}
            <View style={styles.spotlightOverlay} />
            <View style={styles.spotlightBody}>
              <View style={styles.superDealPill}>
                <Sparkles size={10} color={COLORS.white} />
                <Text style={styles.superDealText}>{spotlight.badge || 'PARTNERSHIP'}</Text>
              </View>
              <Text style={styles.spotlightTitle} numberOfLines={1}>
                {spotlight.title || 'Featured Brand Spotlight'}
              </Text>
              {spotlight.subtitle ? (
                <Text style={styles.spotlightSub} numberOfLines={2}>
                  {spotlight.subtitle}
                </Text>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
        </AnimatedSection>
      )}

      {/* 5. Unified ALL ShopIndia Products Grid (100% visible directly on Home without View All gate) */}
      {shopProducts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No ShopIndia products found</Text>
        </View>
      ) : (() => {
        const visibleProducts =
          selectedCategory === 'ALL'
            ? shopProducts
            : populatedCategories[0]?.products || [];
        return (
          <View style={styles.catSecWrap}>
            <View style={styles.sectionHead}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <View style={styles.accentBar} />
                <Text style={styles.sectionTitle} numberOfLines={1}>
                  {selectedCategory === 'ALL'
                    ? `ALL SHOPINDIA PRODUCTS (${shopProducts.length})`
                    : `${selectedCategory.toUpperCase()} (${visibleProducts.length})`}
                </Text>
              </View>
              {selectedCategory !== 'ALL' && (
                <TouchableOpacity onPress={() => onSelectCategory('ALL')} style={styles.seeAllRow}>
                  <Text style={styles.seeAllTxt}>Show All ({shopProducts.length})</Text>
                  <ChevronRight size={12} color={COLORS.shopBlue} />
                </TouchableOpacity>
              )}
            </View>

            {/* Quick Category Filter Chips */}
            {populatedCategories.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingVertical: 6, paddingHorizontal: 1 }}
              >
                <TouchableOpacity
                  onPress={() => onSelectCategory('ALL')}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 99,
                    backgroundColor: selectedCategory === 'ALL' ? COLORS.navy : COLORS.white,
                    borderWidth: 1,
                    borderColor: selectedCategory === 'ALL' ? COLORS.navy : COLORS.border,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '800',
                      color: selectedCategory === 'ALL' ? COLORS.white : COLORS.graphite,
                    }}
                  >
                    All ({shopProducts.length})
                  </Text>
                </TouchableOpacity>
                {populatedCategories.map((catSec) => {
                  const active = selectedCategory === catSec.name;
                  return (
                    <TouchableOpacity
                      key={`chip-${catSec.id}`}
                      onPress={() => onSelectCategory(active ? 'ALL' : catSec.name)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 99,
                        backgroundColor: active ? COLORS.shopBlue : COLORS.white,
                        borderWidth: 1,
                        borderColor: active ? COLORS.shopBlue : COLORS.border,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '800',
                          color: active ? COLORS.white : COLORS.graphite,
                        }}
                      >
                        {catSec.name} ({catSec.products.length})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <View style={styles.grid}>
              {visibleProducts.map((p, idx) => renderProductCard(p, idx))}
            </View>
          </View>
        );
      })()}

      {/* All Top Brands Modal (opened by Explore Top Brands → View All) */}
      <Modal
        visible={allBrandsModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setAllBrandsModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' }}>
          <View
            style={{
              backgroundColor: COLORS.white,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              maxHeight: '82%',
              paddingHorizontal: 16,
              paddingTop: 16,
              paddingBottom: 24,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: '900', color: COLORS.graphite }}>
                All Top Brands ({allBrands.length})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setAllBrandsModalOpen(false);
                  setBrandFilter('');
                }}
                style={{ padding: 6, borderRadius: 99, backgroundColor: '#F1F5F9' }}
              >
                <X size={18} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderWidth: 1,
                borderColor: COLORS.border,
                borderRadius: 12,
                paddingHorizontal: 12,
                backgroundColor: '#F8FAFC',
                marginBottom: 14,
              }}
            >
              <Search size={15} color={COLORS.slate} />
              <TextInput
                value={brandFilter}
                onChangeText={setBrandFilter}
                placeholder="Search brands..."
                style={{ flex: 1, paddingVertical: 9, fontSize: 13.5, color: COLORS.graphite }}
              />
              {brandFilter.length > 0 && (
                <TouchableOpacity onPress={() => setBrandFilter('')}>
                  <X size={14} color={COLORS.slate} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {filteredModalBrands.map((b) => {
                  const bKey = normalizeBrand(b.name);
                  const badgeColor = BRAND_COLORS[bKey] || COLORS.navy;
                  return (
                    <TouchableOpacity
                      key={`mbrand-${b.name}`}
                      activeOpacity={0.85}
                      onPress={() => {
                        setAllBrandsModalOpen(false);
                        setBrandFilter('');
                        onSearchBrand(b.name);
                      }}
                      style={{
                        width: '30.5%',
                        alignItems: 'center',
                        paddingVertical: 12,
                        paddingHorizontal: 6,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        backgroundColor: '#F8FAFC',
                        gap: 6,
                      }}
                    >
                      <View style={styles.brandLogoFrame}>
                        <BrandLogo name={b.name} logo={b.logo} color={badgeColor} />
                      </View>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.graphite }} numberOfLines={1}>
                        {b.name}
                      </Text>
                      {b.count > 0 && (
                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: COLORS.slate }}>
                          {b.count} item{b.count === 1 ? '' : 's'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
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
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 9,
    paddingVertical: 7,
    alignItems: 'center',
  },
  oosText: { fontSize: 11, fontWeight: '800', color: '#DC2626' },
  accentBar: {
    width: 3.5,
    height: 14,
    borderRadius: 2,
    backgroundColor: COLORS.shopBlue,
  },
  brandsBox: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  brandScrollRow: {
    flexDirection: 'row',
    gap: 10,
    paddingRight: 4,
  },
  brandCardScrollTile: {
    width: 92,
    height: 68,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    gap: 5,
  },
  brandLogoFrame: {
    height: 24,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLogoImg: { width: 46, height: 22 },
  brandInitialTxt: { fontSize: 10.5, fontWeight: '900' },
  brandNameTxt: { fontSize: 9.5, fontWeight: '700', color: COLORS.slate },
  trustRow: {
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  trustItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  trustIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  trustTitle: { fontSize: 9.5, fontWeight: '900', color: COLORS.graphite, textAlign: 'center' },
  trustDesc: { fontSize: 8.5, fontWeight: '700', color: COLORS.slate, textAlign: 'center', marginTop: 1 },
  spotlightBox: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  spotlightHeader: { fontSize: 10.5, fontWeight: '900', color: COLORS.slate, letterSpacing: 1 },
  spotlightCard: {
    height: 156,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    justifyContent: 'flex-end',
  },
  spotlightOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  spotlightBody: { padding: 14, gap: 3 },
  spotlightTitle: { color: COLORS.white, fontSize: 15, fontWeight: '900' },
  spotlightSub: { color: 'rgba(255,255,255,0.88)', fontSize: 11, fontWeight: '600' },
  catSecWrap: { gap: 10 },
});
