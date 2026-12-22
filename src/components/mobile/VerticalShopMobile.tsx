import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { useProducts } from '../../hooks/useProducts';
import { useCategories } from '../../hooks/useCategories';
import {
  Heart, ShieldCheck,
  Clock, ChevronRight, Truck, Award, RotateCcw, Star,
  ShoppingCart, Zap, LayoutGrid
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from '../../lib/api';
import { requireCustomerAuth } from '../../lib/customerAuth';
import { isProductOutOfStock } from '../../lib/stock';
import { HeroSkeleton, CategoryStripSkeleton, ProductGridSkeleton, ScrollRevealCard, useTransitionSkeleton } from '../common/Skeleton';

const PASTEL_BG = [
  'bg-[#EEF2FF]',
  'bg-[#EBF2FE]',
  'bg-[#F5F0FF]',
  'bg-[#FDF2F8]',
  'bg-[#FFFBEB]',
  'bg-[#F0FDF4]',
  'bg-[#ECFEFF]',
  'bg-[#FEF3C7]'
];

const BRAND_LOGOS: Record<string, string> = {
  'Apple': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/apple.svg',
  'Samsung': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/samsung.svg',
  'boAt': 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="50" y="27" fill="%23E11D48" font-family="Arial,sans-serif" font-weight="900" font-style="italic" font-size="22" text-anchor="middle">bo<tspan fill="%23111827">A</tspan>t</text></svg>',
  'OnePlus': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/oneplus.svg',
  'Levi’s': 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><path fill="%23C41230" d="M0 0h100v28c-12 8-28 12-50 12s-38-4-50-12V0z"/><text x="50" y="24" fill="white" font-family="Arial,sans-serif" font-weight="900" font-size="16" text-anchor="middle" letter-spacing="1">LEVI%27S</text></svg>',
  "Levi's": 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><path fill="%23C41230" d="M0 0h100v28c-12 8-28 12-50 12s-38-4-50-12V0z"/><text x="50" y="24" fill="white" font-family="Arial,sans-serif" font-weight="900" font-size="16" text-anchor="middle" letter-spacing="1">LEVI%27S</text></svg>',
  'Nike': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/nike.svg',
  'Sony': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/sony.svg',
  'Puma': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/puma.svg',
  'Wildcraft': 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><text x="60" y="26" fill="%23D97706" font-family="Arial,sans-serif" font-weight="900" font-size="15" text-anchor="middle" letter-spacing="1.5">WILDCRAFT</text></svg>',
  'LEGO': 'https://cdn.jsdelivr.net/npm/simple-icons@v11/icons/lego.svg',
  'Voltas': 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><text x="50" y="26" fill="%230284C7" font-family="Arial,sans-serif" font-weight="900" font-size="17" text-anchor="middle" letter-spacing="2">VOLTAS</text></svg>',
};

const normalizeBrand = (str: string) => str.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

export const VerticalShopMobile: React.FC = () => {
  const { navigateTo, setSearchQuery, addToCart } = useApp();
  const { wishlist, toggleWishlist: customerToggleWishlist } = useCustomer();
  const { categories: apiCategories } = useCategories();
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [currentSlide, setCurrentSlide] = useState(0);
  const [banners, setBanners] = useState<any[]>([]);

  // Dynamically filter active Shop India categories strictly from the database
  const shopCategories = useMemo(() => {
    return apiCategories.filter(
      (c) => (c.vertical || '').toLowerCase() === 'shop' && c.isActive !== false
    );
  }, [apiCategories]);

  // Construct dynamic 2x5 grid items
  const displayItems = useMemo(() => {
    const items: Array<{
      id: string;
      name: string;
      image?: string | null;
      bg: string;
      isAll?: boolean;
      isMore?: boolean;
      action: () => void;
    }> = [];

    // Slot 0: All Categories -> opens full Shop India Categories page
    items.push({
      id: '__all__',
      name: 'All Categories',
      bg: 'bg-[#EEF2FF]',
      isAll: true,
      action: () => {
        setSearchQuery('');
        navigateTo('category');
      }
    });

    if (shopCategories.length <= 9) {
      shopCategories.forEach((cat, idx) => {
        items.push({
          id: cat.id,
          name: cat.name,
          image: cat.image,
          bg: PASTEL_BG[idx % PASTEL_BG.length],
          action: () => {
            setSearchQuery(cat.name);
            navigateTo('search');
          }
        });
      });
    } else {
      // If more than 9 categories, take first 8 and slot 10 is 'More'
      shopCategories.slice(0, 8).forEach((cat, idx) => {
        items.push({
          id: cat.id,
          name: cat.name,
          image: cat.image,
          bg: PASTEL_BG[idx % PASTEL_BG.length],
          action: () => {
            setSearchQuery(cat.name);
            navigateTo('search');
          }
        });
      });

      items.push({
        id: '__more__',
        name: 'More',
        bg: 'bg-[#F3F4F6]',
        isMore: true,
        action: () => {
          setSearchQuery('');
          navigateTo('category');
        }
      });
    }

    return items;
  }, [shopCategories, navigateTo, setSearchQuery]);
  const [dealsConfig, setDealsConfig] = useState<{
    isActive: boolean;
    showTimer?: boolean;
    timerMode?: 'midnight' | 'custom';
    customEndTime?: string;
    title: string;
    badge: string;
    productIds: string[];
  }>({
    isActive: true,
    showTimer: true,
    timerMode: 'midnight',
    customEndTime: '',
    title: 'Deals of the Day',
    badge: 'Limited Offer',
    productIds: []
  });
  const [spotlightPromo, setSpotlightPromo] = useState<any>(null);
  const [apiBrands, setApiBrands] = useState<Array<{ id?: string; name: string; logo: string | null; isFeatured?: boolean }>>([]);
  const [shopFreeConfig, setShopFreeConfig] = useState<{ enabled: boolean; threshold: number }>({
    enabled: false,
    threshold: 0,
  });

  useEffect(() => {
    api.get<{ banners: any[] }>('/api/banners')
      .then(d => setBanners(d.banners || []))
      .catch(console.error);

    api.get<{ spotlight: any }>('/api/banners/spotlight')
      .then(d => {
        if (d?.spotlight) setSpotlightPromo(d.spotlight);
      })
      .catch(() => {});

    api.get<{ brands: any[] }>('/api/brands')
      .then(d => {
        if (d?.brands && Array.isArray(d.brands)) setApiBrands(d.brands);
      })
      .catch(() => {});

    api.get<{ deals: any }>('/api/banners/deals-of-the-day')
      .then(d => {
        if (d?.deals) setDealsConfig(d.deals);
      })
      .catch(console.error);

    api.get<{ settings?: any }>('/api/orders/pricing-config')
      .then(res => {
        if (res?.settings) {
          setShopFreeConfig({
            enabled: String(res.settings.shiprocket_free_delivery_enabled) === 'true',
            threshold: parseFloat(res.settings.shiprocket_free_threshold) || 0,
          });
        }
      })
      .catch(() => {});
  }, []);

  const { products, loading: productsLoading } = useProducts();
  const showSkeleton = useTransitionSkeleton('shop-mobile', 220) || (productsLoading && products.length === 0);
  const shopProducts = useMemo(() => products.filter(p => p.vertical === 'shop'), [products]);

  // Dynamic Brands grid matching Desktop (Admin Brands -> Live Product Brands -> Fallback Defaults)
  const topBrands = useMemo(() => {
    const result: Array<{ name: string; logo?: string | null }> = [];
    const seen = new Set<string>();

    for (const b of apiBrands) {
      const key = normalizeBrand(b.name);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push({ name: b.name, logo: b.logo });
      }
    }

    for (const p of shopProducts) {
      if (!p.brand) continue;
      const key = normalizeBrand(p.brand);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push({ name: p.brand, logo: BRAND_LOGOS[p.brand] || BRAND_LOGOS[key] || null });
      }
    }

    if (apiBrands.length === 0 && shopProducts.length === 0) {
      const fallbackDefaults = ['Apple', 'Samsung', 'boAt', 'OnePlus', "Levi's", 'Nike', 'Sony', 'Puma'];
      for (const fb of fallbackDefaults) {
        const key = normalizeBrand(fb);
        if (!seen.has(key)) {
          seen.add(key);
          result.push({ name: fb, logo: BRAND_LOGOS[fb] });
        }
      }
    }

    return result.slice(0, 12);
  }, [apiBrands, shopProducts]);

  // Group ALL active ShopIndia products into categories so none are ever hidden
  const populatedCategories = useMemo(() => {
    const mappedProductIds = new Set<string>();

    const fromApi = shopCategories
      .map(category => {
        const categoryProducts = shopProducts.filter(p => {
          if ((p as any).categoryId && (p as any).categoryId === category.id) return true;
          const pCat = (p.category || '').toLowerCase().trim();
          const catName = (category.name || '').toLowerCase().trim();
          const catSlug = (category.slug || '').toLowerCase().trim();
          return pCat === catName || pCat === catSlug || (p.tags && p.tags.includes(category.name));
        });
        categoryProducts.forEach(p => mappedProductIds.add(p.id));
        return {
          id: category.id,
          name: category.name,
          products: categoryProducts,
        };
      })
      .filter(c => c.products.length > 0);

    const unmappedProducts = shopProducts.filter(p => !mappedProductIds.has(p.id));
    if (unmappedProducts.length > 0) {
      const extraMap = new Map<string, typeof shopProducts>();
      const trulyUncategorized: typeof shopProducts = [];

      for (const p of unmappedProducts) {
        const rawCat = (p.category || '').trim();
        if (rawCat && rawCat.toLowerCase() !== 'uncategorized') {
          if (!extraMap.has(rawCat)) extraMap.set(rawCat, []);
          extraMap.get(rawCat)!.push(p);
        } else {
          trulyUncategorized.push(p);
        }
      }

      extraMap.forEach((prods, catTitle) => {
        fromApi.push({
          id: `dyn-${catTitle.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
          name: catTitle,
          products: prods,
        });
      });

      if (trulyUncategorized.length > 0) {
        fromApi.push({
          id: 'cat-more-marketplace',
          name: 'More ShopIndia Products',
          products: trulyUncategorized,
        });
      }
    }

    if (fromApi.length > 0) return fromApi;

    if (shopProducts.length > 0) {
      return [{ id: 'all-shop', name: 'All ShopIndia Products', products: shopProducts }];
    }
    return [];
  }, [shopCategories, shopProducts]);

  // Curated Deals of the Day (Strictly respects Super Admin configuration)
  const dealsProducts = React.useMemo(() => {
    if (dealsConfig.productIds && dealsConfig.productIds.length > 0) {
      return dealsConfig.productIds
        .map(id => products.find(p => p.id === id))
        .filter(Boolean) as typeof shopProducts;
    }
    return [];
  }, [dealsConfig, products, shopProducts]);

  // Autoplay for Hero Carousel
  useEffect(() => {
    if (banners.length === 0) return;
    const timer = setInterval(() => {
      setCurrentSlide(prev => (prev + 1) % banners.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [banners.length]);

  // Authentic Deals countdown timer (calculates genuine real-world remaining time)
  useEffect(() => {
    const calculateTime = () => {
      const now = new Date();
      let targetTime = 0;
      if (dealsConfig.timerMode === 'custom' && dealsConfig.customEndTime) {
        targetTime = new Date(dealsConfig.customEndTime).getTime();
      } else {
        const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        targetTime = midnight.getTime();
      }

      const diff = Math.max(0, targetTime - now.getTime());
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);
      setTimeLeft({ days, hours, minutes, seconds });
    };

    calculateTime();
    const timer = setInterval(calculateTime, 1000);
    return () => clearInterval(timer);
  }, [dealsConfig.timerMode, dealsConfig.customEndTime]);

  const toggleWishlist = (productId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    customerToggleWishlist(productId);
  };

  const formatNumber = (num: number) => String(num).padStart(2, '0');

  if (showSkeleton) {
    return (
      <div className="w-full flex flex-col gap-5 py-4 px-3.5 bg-brand-bg min-h-screen pb-24">
        <CategoryStripSkeleton count={5} />
        <HeroSkeleton heightClass="h-[190px]" />
        <ProductGridSkeleton count={6} colsClass="grid-cols-2 gap-3" />
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-6 py-4 px-3.5 bg-brand-bg min-h-screen text-brand-graphite font-sans pb-24 transition-colors duration-300">

      {/* 2. Circular Categories Grid (Exact 2x5 dynamically loaded from database) */}
      <div className="w-full bg-white border border-brand-border/70 rounded-[24px] p-4 shadow-soft grid grid-cols-5 gap-y-4 gap-x-1.5 select-none justify-items-center">
        {displayItems.map((cat) => {
          return (
            <div
              key={cat.id}
              onClick={cat.action}
              className="flex flex-col items-center text-center cursor-pointer active:scale-95 transition-all w-full"
            >
              <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center mb-1.5 shadow-xs transition-transform hover:scale-105 ${cat.bg}`}>
                {cat.isAll ? (
                  <div className="w-6 h-6 flex items-center justify-center text-indigo-600">
                    <LayoutGrid size={20} strokeWidth={2.5} />
                  </div>
                ) : cat.isMore ? (
                  <div className="flex items-center gap-1 text-zinc-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-800" />
                  </div>
                ) : cat.image ? (
                  <img
                    src={cat.image}
                    alt={cat.name}
                    className="w-8 h-8 sm:w-9 sm:h-9 object-contain rounded-full drop-shadow-xs"
                  />
                ) : (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-indigo-600 font-black text-xs uppercase">
                    {cat.name.slice(0, 2)}
                  </div>
                )}
              </div>
              <span className="text-[9.5px] sm:text-[10.5px] font-bold text-brand-graphite leading-tight line-clamp-2 px-0.5 font-heading text-center">
                {cat.name}
              </span>
            </div>
          );
        })}
      </div>

      {/* 3. Hero Banner Carousel */}
      <div className="w-full aspect-[2/1] rounded-[28px] overflow-hidden shadow-soft relative bg-zinc-950">
        {banners.length > 0 ? (
          <>
            <AnimatePresence mode="wait">
              <motion.div
                key={currentSlide}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6 }}
                className="absolute inset-0 w-full h-full"
                onClick={() => navigateTo('search')}
              >
                <img src={banners[currentSlide].image} alt={banners[currentSlide].title} className="w-full h-full object-cover" />
                <div className="absolute inset-0 flex flex-col justify-center px-6 text-white text-left select-none drop-shadow-md">
                  <span className="text-[7.5px] bg-brand-orange text-white font-black px-2 py-0.5 rounded w-max uppercase tracking-wider mb-2 shadow-soft">
                    Super Deal
                  </span>
                  <h3 className="text-xs font-black line-clamp-1 font-heading uppercase tracking-wide leading-tight drop-shadow">
                    {banners[currentSlide].title}
                  </h3>
                  <p className="text-xs opacity-90 line-clamp-1 text-zinc-300 font-semibold mt-1">
                    {banners[currentSlide].subtitle}
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Carousel indicators dots */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10">
              {banners.map((_, idx) => (
                <button
                  key={idx}
                  onClick={() => setCurrentSlide(idx)}
                  className={`h-1 rounded-full transition-all duration-300 ${currentSlide === idx ? 'w-4 bg-white' : 'w-1 bg-white/40'
                    }`}
                  aria-label={`Slide ${idx + 1}`}
                />
              ))}
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-zinc-500 text-xs bg-[#FAF9F6]">Loading promotions...</div>
        )}
      </div>

      {/* 3.5. Explore Top Brands Grid (Synced from Admin & Live Products) */}
      {topBrands.length > 0 && (
        <div className="w-full bg-white rounded-[20px] p-4 shadow-soft border border-brand-border flex flex-col gap-3 select-none">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <span className="h-3.5 w-1 bg-brand-blue rounded-full" />
              <h3 className="text-[11px] font-black tracking-wider text-brand-graphite uppercase font-heading">
                Explore Top Brands
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                navigateTo('search');
              }}
              className="text-[10.5px] font-black text-brand-blue uppercase tracking-wider flex items-center gap-0.5 cursor-pointer"
            >
              <span>View All</span>
              <ChevronRight size={11} />
            </button>
          </div>
          <div className="flex overflow-x-auto no-scrollbar gap-2.5 pb-1 scroll-smooth">
            {topBrands.map((b) => {
              const logoUrl = b.logo || BRAND_LOGOS[b.name] || BRAND_LOGOS[b.name.replace(/[’']/g, "'")];
              return (
                <div
                  key={b.name}
                  onClick={() => {
                    setSearchQuery(b.name);
                    navigateTo('search');
                  }}
                  className="h-16 min-w-[84px] shrink-0 rounded-xl border border-brand-border/80 bg-slate-50/70 active:scale-95 hover:border-brand-blue/40 flex flex-col items-center justify-center cursor-pointer px-2 text-center gap-1 transition-all"
                >
                  <div className="h-6 w-full flex items-center justify-center px-1">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt={b.name}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          const fallback = e.currentTarget.parentElement?.querySelector('.brand-fallback');
                          if (fallback) (fallback as HTMLElement).style.display = 'block';
                        }}
                        className="max-h-full max-w-[52px] object-contain"
                      />
                    ) : null}
                    <span className={`brand-fallback font-extrabold text-[10px] text-brand-graphite ${logoUrl ? 'hidden' : 'block'}`}>
                      {b.name}
                    </span>
                  </div>
                  <span className="font-bold text-[9.5px] text-slate-500 line-clamp-1">
                    {b.name}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Mobile Deals of the Day / Limited Offers Box */}
      {dealsConfig.isActive !== false && dealsProducts.length > 0 && (
        <div className="w-full bg-white rounded-[20px] p-4 shadow-soft border border-brand-border flex flex-col gap-3.5">
          <div className="flex justify-between items-start gap-2 border-b border-brand-border pb-3 leading-none select-none">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider text-brand-orange bg-orange-50 border border-brand-orange/25 px-2 py-0.5 rounded-full">
                  {dealsConfig.badge || 'Limited Offer'}
                </span>
                {dealsConfig.showTimer !== false && (
                  <div className="flex items-center gap-1 text-[9px] text-brand-red font-black bg-red-50 border border-brand-red/10 px-2 py-0.5 rounded-full font-numbers">
                    <Clock size={8} />
                    <span>
                      {timeLeft.days > 0 ? `${timeLeft.days}d ` : ''}
                      {formatNumber(timeLeft.hours)}h {formatNumber(timeLeft.minutes)}m {formatNumber(timeLeft.seconds)}s
                    </span>
                  </div>
                )}
              </div>
              <span className="text-sm font-black text-brand-graphite uppercase tracking-wide font-heading">
                {dealsConfig.title || 'Deals of the Day'}
              </span>
            </div>
            <button
              onClick={() => navigateTo('search')}
              className="text-xs font-black text-brand-blue uppercase tracking-widest flex items-center gap-0.5 shrink-0 pt-0.5 cursor-pointer"
            >
              <span>See All</span>
              <ChevronRight size={10} />
            </button>
          </div>

          {/* Scrollable Deals list */}
          <div className="w-full flex gap-3 overflow-x-auto no-scrollbar scroll-smooth pb-0.5">
            {dealsProducts.map(product => {
              const discount = Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100);
              const isWishlisted = wishlist.includes(product.id);
              const dealOutOfStock = isProductOutOfStock(product);
              return (
                <div
                  key={product.id}
                  onClick={() => navigateTo('detail', product.id)}
                  className="w-[152px] shrink-0 bg-white border border-brand-border/70 rounded-2xl p-2.5 flex flex-col justify-between text-left cursor-pointer group relative isolate shadow-2xs"
                >
                  {/* Wishlist Heart */}
                  <motion.button
                    whileTap={{ scale: 0.8 }}
                    onClick={(e) => toggleWishlist(product.id, e)}
                    className="absolute top-2 right-2 p-1 rounded-full bg-white/95 text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors z-10 cursor-pointer"
                  >
                    <Heart size={10} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                  </motion.button>

                  <div>
                    <div className="w-full aspect-[5/4] border border-brand-border/50 rounded-xl flex items-center justify-center p-1.5 bg-slate-50/60 mb-2 overflow-hidden relative">
                      <img src={product.image} alt={product.title} className={`max-h-full max-w-full object-contain ${dealOutOfStock ? 'opacity-50 grayscale-[35%]' : ''}`} />
                      {dealOutOfStock && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[8.5px] font-black uppercase tracking-wider">
                          Out of Stock
                        </span>
                      )}
                    </div>
                    <h4 className="text-xs font-bold text-brand-graphite line-clamp-1 leading-snug font-heading">{product.title}</h4>
                    <div className="flex items-baseline gap-1 mt-1 font-numbers">
                      <span className="text-xs font-extrabold text-brand-graphite">₹{product.price.toLocaleString('en-IN')}</span>
                      {product.originalPrice > product.price && (
                        <span className="text-[10px] text-brand-slate line-through">₹{product.originalPrice.toLocaleString('en-IN')}</span>
                      )}
                    </div>
                    {product.originalPrice > product.price && discount > 0 && (
                      <span className="text-[9px] font-black text-brand-orange uppercase tracking-wider font-numbers block">{discount}% OFF</span>
                    )}
                  </div>

                  {dealOutOfStock ? (
                    <button
                      type="button"
                      disabled
                      onClick={(e) => e.stopPropagation()}
                      className="w-full mt-2 py-1.5 rounded-lg bg-slate-100 border border-red-200 text-red-600 text-[9.5px] font-black uppercase tracking-wider cursor-not-allowed"
                    >
                      Out of Stock
                    </button>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 mt-2 pt-2 border-t border-brand-border/40" onClick={(e) => e.stopPropagation()}>
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          addToCart(product);
                        }}
                        className="py-1.5 px-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-brand-orange/30 text-brand-orange font-extrabold text-[10px] flex items-center justify-center gap-0.5 cursor-pointer"
                      >
                        <ShoppingCart size={10} className="shrink-0" />
                        <span>Add</span>
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!requireCustomerAuth('buy this product')) return;
                          if (addToCart(product)) navigateTo('cart');
                        }}
                        className="py-1.5 px-1 rounded-lg bg-brand-blue hover:bg-blue-900 text-white font-extrabold text-[10px] flex items-center justify-center gap-0.5 cursor-pointer"
                      >
                        <Zap size={10} className="fill-amber-400 text-amber-400 shrink-0" />
                        <span>Buy</span>
                      </motion.button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4.5. Trust Badges Row */}
      <div className="w-full bg-white rounded-[20px] p-3.5 border border-brand-border shadow-soft grid grid-cols-4 gap-1 select-none">
        {[
          {
            title: shopFreeConfig.enabled && shopFreeConfig.threshold > 0 ? 'Free Delivery' : 'Fast Delivery',
            desc: shopFreeConfig.enabled && shopFreeConfig.threshold > 0
              ? `Above ₹${Math.round(shopFreeConfig.threshold).toLocaleString('en-IN')}`
              : 'Pan-India',
            icon: Truck,
            color: 'text-emerald-600 bg-emerald-50',
          },
          { title: 'Best Quality', desc: '100% Premium', icon: Award, color: 'text-blue-600 bg-blue-50' },
          { title: 'Easy Returns', desc: 'Within 7 Days', icon: RotateCcw, color: 'text-orange-600 bg-orange-50' },
          { title: 'Secure Pay', desc: '100% Safe', icon: ShieldCheck, color: 'text-indigo-600 bg-indigo-50' }
        ].map((item, idx) => {
          const Icon = item.icon;
          return (
            <div key={idx} className="flex flex-col items-center text-center p-0.5 relative border-r border-brand-border last:border-0">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center mb-1.5 ${item.color} shadow-soft shrink-0`}>
                <Icon size={14} strokeWidth={2.5} />
              </div>
              <span className="text-[9px] sm:text-[10px] font-black text-brand-graphite leading-tight tracking-tight font-heading">{item.title}</span>
              <span className="text-[8px] sm:text-[8.5px] font-bold text-brand-slate mt-0.5 leading-tight">{item.desc}</span>
            </div>
          );
        })}
      </div>



      {/* 4.6. Spotlight Brand Promotion (Synced from Super Admin Promotions) */}
      {spotlightPromo && spotlightPromo.isActive !== false && (
        <div className="w-full bg-white rounded-[20px] p-4 shadow-soft border border-brand-border flex flex-col gap-3 text-left">
          <span className="font-bold text-[11px] tracking-widest text-brand-slate uppercase font-heading">
            Spotlight Brand
          </span>
          <div
            className="relative aspect-[16/9] rounded-2xl overflow-hidden shadow-inner group cursor-pointer bg-neutral-900"
            onClick={() => {
              if (spotlightPromo.actionLink) {
                setSearchQuery(spotlightPromo.actionLink);
              }
              navigateTo('search');
            }}
          >
            <img
              src={spotlightPromo.image || 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400&auto=format'}
              alt={spotlightPromo.title || 'Spotlight Promotion'}
              className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-700 ease-out"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-4 text-white">
              <span className="text-[10px] font-bold uppercase tracking-wider text-brand-orange bg-orange-50/15 border border-brand-orange/30 px-2 py-0.5 rounded w-max mb-1.5 font-heading">
                {spotlightPromo.badge || 'Partnership'}
              </span>
              <h4 className="text-base font-bold leading-tight mb-1 font-heading">
                {spotlightPromo.title || 'Featured Brand Spotlight'}
              </h4>
              {spotlightPromo.subtitle && (
                <p className="text-[11px] text-zinc-200 leading-snug mb-3 font-medium line-clamp-2">
                  {spotlightPromo.subtitle}
                </p>
              )}
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (spotlightPromo.actionLink) {
                    setSearchQuery(spotlightPromo.actionLink);
                  }
                  navigateTo('search');
                }}
                className="px-4 py-1.5 bg-brand-blue text-white rounded-button font-bold text-[11px] tracking-wide w-max shadow hover:bg-blue-650 transition-colors uppercase font-heading cursor-pointer"
              >
                {spotlightPromo.actionText || 'Shop Now'}
              </motion.button>
            </div>
          </div>

          {spotlightPromo.partnerTitle && (
            <div className="flex items-center gap-2.5 pt-1 border-t border-slate-100">
              <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center text-brand-orange shrink-0">
                <Award size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-brand-graphite truncate font-heading">
                  {spotlightPromo.partnerTitle}
                </p>
                {spotlightPromo.partnerSub && (
                  <p className="text-[11px] text-brand-slate font-medium truncate">
                    {spotlightPromo.partnerSub}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. Category-wise Mobile Product Sections (Guarantees all active ShopIndia products display) */}
      <div className="w-full flex flex-col gap-5">
        {populatedCategories.length === 0 ? (
          <div className="w-full bg-white p-6 rounded-[20px] shadow-soft border border-brand-border text-center text-xs font-semibold text-brand-slate">
            No products found in ShopIndia yet.
          </div>
        ) : (
          populatedCategories.map((category) => (
            <div key={category.id} className="w-full flex flex-col gap-2.5">
              <div className="flex items-center justify-between border-b border-brand-border pb-2 mt-1 leading-none px-0.5">
                <div className="flex items-center gap-2">
                  <span className="h-3.5 w-1 bg-brand-blue rounded-full" />
                  <span className="text-[11px] font-black text-brand-graphite uppercase tracking-wider font-heading">
                    {category.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery(category.id === 'all-shop' ? '' : category.name);
                    navigateTo('search');
                  }}
                  className="text-[10.5px] font-black text-brand-blue uppercase tracking-wider flex items-center gap-0.5 cursor-pointer"
                >
                  <span>View All</span>
                  <ChevronRight size={11} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 select-none">
                {category.products.map((product, idx) => {
                  const discount = Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100);
                  const isWishlisted = wishlist.includes(product.id);
                  const outOfStock = isProductOutOfStock(product);
                  const lowStock = !outOfStock && typeof product.stock === 'number' && product.stock > 0 && product.stock <= 5;
                  return (
                    <ScrollRevealCard
                      key={product.id}
                      index={idx}
                      cols={2}
                      onClick={() => navigateTo('detail', product.id)}
                      className="bg-white border border-brand-border/80 rounded-[16px] p-2.5 flex flex-col cursor-pointer relative shadow-sm active:scale-[0.98] transition-transform isolate"
                    >
                      {/* Wishlist Heart */}
                      <motion.button
                        whileTap={{ scale: 0.8 }}
                        onClick={(e) => toggleWishlist(product.id, e)}
                        className="absolute top-2 right-2 p-1.5 rounded-full bg-white/95 text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors z-10"
                      >
                        <Heart size={11} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                      </motion.button>

                      {/* Image panel */}
                      <div className="w-full aspect-[5/4] flex items-center justify-center mb-2 bg-white rounded-[16px] overflow-hidden shadow-sm border border-brand-border/60 relative">
                        <img src={product.image} alt={product.title} className={`max-h-full max-w-full object-contain ${outOfStock ? 'opacity-50 grayscale-[35%]' : ''}`} />
                        {outOfStock ? (
                          <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-red-600 text-white text-[9px] font-black uppercase tracking-wider shadow-xs">
                            Out of Stock
                          </span>
                        ) : lowStock ? (
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[9px] font-black uppercase tracking-wider shadow-xs">
                            Only {product.stock} left
                          </span>
                        ) : null}
                      </div>

                      {/* Content */}
                      <h3 className="text-xs font-bold text-brand-graphite line-clamp-2 leading-snug mb-1 min-h-[30px] font-heading px-0.5">
                        {product.title}
                      </h3>
                      {Array.isArray(product.variants) && (() => {
                        const colors = Array.from(
                          new Map(
                            product.variants
                              .filter((v: any) => v.colorName)
                              .map((v: any) => [String(v.colorName).toLowerCase(), v.colorHex || '#64748b'])
                          ).entries()
                        );
                        if (colors.length < 2) return null;
                        return (
                          <div className="flex items-center gap-1 mb-1 px-0.5">
                            {colors.slice(0, 5).map(([cKey, cHex]) => (
                              <span
                                key={cKey}
                                className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block"
                                style={{ backgroundColor: cHex as string }}
                              />
                            ))}
                            {colors.length > 5 && (
                              <span className="text-[9px] font-bold text-slate-400">+{colors.length - 5}</span>
                            )}
                          </div>
                        );
                      })()}

                      {/* Rating Count */}
                      <div className="flex items-center gap-1.5 mb-2 mt-auto leading-none px-0.5">
                        <div className="flex items-center gap-0.5 bg-brand-green/10 border border-brand-green/20 text-brand-green font-extrabold text-xs px-1.5 py-0.5 rounded shadow-soft font-numbers">
                          <span>{product.rating}</span>
                          <Star size={7} className="fill-brand-green text-brand-green" />
                        </div>
                        <span className="text-xs text-brand-slate font-bold font-numbers">({product.ratingCount.toLocaleString('en-IN')})</span>
                      </div>

                      {/* Price block details */}
                      <div className="flex items-baseline gap-1 mt-1 leading-none font-numbers px-0.5">
                        <span className="text-xs font-extrabold text-brand-graphite">₹{product.price.toLocaleString('en-IN')}</span>
                        {product.originalPrice > product.price && (
                          <>
                            <span className="text-xs text-brand-slate line-through">₹{product.originalPrice.toLocaleString('en-IN')}</span>
                            <span className="text-xs font-black text-brand-orange uppercase tracking-wider">{discount}% Off</span>
                          </>
                        )}
                      </div>

                      {/* Action Buttons: Add to Cart & Buy Now */}
                      {outOfStock ? (
                        <div className="mt-2.5 pt-2 border-t border-brand-border/60">
                          <button
                            type="button"
                            disabled
                            onClick={(e) => e.stopPropagation()}
                            className="w-full py-1.5 px-2 rounded-lg bg-slate-100 border border-red-200 text-red-600 font-extrabold text-[10px] flex items-center justify-center uppercase tracking-wider cursor-not-allowed"
                          >
                            Out of Stock
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5 mt-2.5 pt-2 border-t border-brand-border/60">
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              addToCart(product);
                            }}
                            className="py-1.5 px-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-brand-orange/30 text-brand-orange font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                          >
                            <ShoppingCart size={11} className="text-brand-orange shrink-0" />
                            <span className="truncate">Add to Cart</span>
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!requireCustomerAuth('buy this product')) return;
                              if (addToCart(product)) navigateTo('cart');
                            }}
                            className="py-1.5 px-1 rounded-lg bg-brand-blue hover:bg-blue-900 text-white font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                          >
                            <Zap size={11} className="fill-amber-400 text-amber-400 shrink-0" />
                            <span className="truncate">Buy Now</span>
                          </motion.button>
                        </div>
                      )}
                    </ScrollRevealCard>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

