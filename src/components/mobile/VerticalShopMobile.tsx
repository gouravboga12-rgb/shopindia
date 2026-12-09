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

  useEffect(() => {
    api.get<{ banners: any[] }>('/api/banners')
      .then(d => setBanners(d.banners || []))
      .catch(console.error);

    api.get<{ deals: any }>('/api/banners/deals-of-the-day')
      .then(d => {
        if (d?.deals) setDealsConfig(d.deals);
      })
      .catch(console.error);
  }, []);

  const { products, loading: productsLoading } = useProducts();
  const showSkeleton = useTransitionSkeleton('shop-mobile', 220) || (productsLoading && products.length === 0);
  const shopProducts = products.filter(p => p.vertical === 'shop');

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

      {/* 4. Mobile Deals of the Day Box */}
      {dealsConfig.isActive !== false && dealsProducts.length > 0 && (
        <div className="w-full bg-white rounded-[20px] p-5 shadow-soft border border-brand-border flex flex-col gap-4">
          <div className="flex justify-between items-center border-b border-brand-border pb-3 leading-none select-none">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-brand-graphite uppercase tracking-wide font-heading">
                {dealsConfig.title || 'Deals of the Day'}
              </span>
              {dealsConfig.showTimer !== false && (
                <div className="flex items-center gap-1 text-[8.5px] text-brand-red font-black bg-red-50 border border-brand-red/10 px-2 py-0.5 rounded-full font-numbers">
                  <Clock size={8} />
                  <span>
                    {timeLeft.days > 0 ? `${timeLeft.days}d ` : ''}
                    {formatNumber(timeLeft.hours)}h {formatNumber(timeLeft.minutes)}m {formatNumber(timeLeft.seconds)}s
                  </span>
                </div>
              )}
            </div>
            <button
              onClick={() => navigateTo('search')}
              className="text-xs font-black text-brand-blue uppercase tracking-widest flex items-center gap-0.5"
            >
              <span>See All</span>
              <ChevronRight size={10} />
            </button>
          </div>

          {/* Scrollable Deals list */}
          <div className="w-full flex gap-4 overflow-x-auto no-scrollbar scroll-smooth">
            {dealsProducts.map(product => {
              const discount = Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100);
              const isWishlisted = wishlist.includes(product.id);
              return (
                <div
                  key={product.id}
                  onClick={() => navigateTo('detail', product.id)}
                  className="w-full max-w-[110px] shrink-0 flex flex-col text-left cursor-pointer group relative isolate"
                >
                  {/* Wishlist Heart */}
                  <motion.button
                    whileTap={{ scale: 0.8 }}
                    onClick={(e) => toggleWishlist(product.id, e)}
                    className="absolute top-1 right-1 p-1 rounded-full bg-white/95 text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors z-10"
                  >
                    <Heart size={10} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                  </motion.button>

                  <div className="w-full max-w-[110px] aspect-[5/4] border border-brand-border/60 rounded-[16px] flex items-center justify-center p-1 bg-white mb-2 overflow-hidden shadow-sm">
                    <img src={product.image} alt={product.title} className="max-h-full max-w-full object-contain" />
                  </div>
                  <h4 className="text-xs font-bold text-brand-graphite line-clamp-1 leading-snug font-heading px-1">{product.title}</h4>
                  <span className="text-xs font-extrabold text-brand-graphite mt-0.5 font-numbers px-1">₹{product.price.toLocaleString('en-IN')}</span>
                  {product.originalPrice > product.price && (
                    <span className="text-[8.5px] font-black text-brand-orange uppercase tracking-wider font-numbers px-1 mt-0.5">{discount}% OFF</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4.5. Trust Badges Row (Zepto / Blinkit style) */}
      <div className="w-full bg-white rounded-[20px] p-3.5 border border-brand-border shadow-soft grid grid-cols-4 gap-1 select-none">
        {[
          { title: 'Free Delivery', desc: 'Above ₹199', icon: Truck, color: 'text-emerald-600 bg-emerald-50' },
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



      {/* 5. Mobile Product Grid Feed */}
      <div className="w-full flex flex-col gap-2">
        <div className="flex items-center justify-between border-b border-brand-border pb-2.5 mt-2.5 leading-none">
          <span className="text-[10.5px] font-black text-brand-graphite uppercase tracking-wider font-heading">Suggested for You</span>
        </div>

        <div className="grid grid-cols-2 gap-3 select-none">
          {shopProducts.map((product, idx) => {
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
    </div>
  );
};

