import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { useProducts } from '../../hooks/useProducts';
import { useCategories } from '../../hooks/useCategories';
import { useQuickDepartments } from '../../hooks/useQuickDepartments';
import {
  Plus, Minus, Clock, ShoppingCart, ArrowRight, Heart, LayoutGrid,
  Zap, Sparkles, Store, Pill
} from 'lucide-react';
import { motion } from 'framer-motion';
import type { Product } from '../../data/types';
import { FoodCustomizationModal } from '../common/FoodCustomizationModal';
import { PrescriptionUploadModal } from '../common/PrescriptionUploadModal';
import { PlatformOperatingHoursModal } from '../common/PlatformOperatingHoursModal';
import { requireCustomerAuth } from '../../lib/customerAuth';
import { isProductOutOfStock, getAvailableStock } from '../../lib/stock';
import { api } from '../../lib/api';
import { HeroSkeleton, CategoryStripSkeleton, ProductGridSkeleton, ScrollRevealCard, useTransitionSkeleton } from '../common/Skeleton';

export const VerticalQuickCommerce: React.FC = () => {
  const { cart, addToCart, updateQuantity, navigateTo, location, setCurrentVertical } = useApp();
  const { products, loading: productsLoading } = useProducts();
  const { categories: apiCategories } = useCategories();
  const { departments: quickDepts } = useQuickDepartments();

  const [activeSubVertical, setActiveSubVertical] = useState<string>('grocery');
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const { wishlist, toggleWishlist: customerToggleWishlist } = useCustomer();
  const showSkeleton = useTransitionSkeleton(`quick-desktop-${activeSubVertical}`, 220) || (productsLoading && products.length === 0);

  // Modals state
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [rxModalOpen, setRxModalOpen] = useState(false);
  const [selectedRxProduct, setSelectedRxProduct] = useState<Product | null>(null);

  // Operating Hours (Midnight Blackout & Friday Prayer Break)
  const [operatingStatus, setOperatingStatus] = useState<any>(null);
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);

  React.useEffect(() => {
    const fetchStatus = () => {
      api.get<any>('/api/orders/pricing-config')
        .then(d => {
          if (d?.operatingStatus) {
            setOperatingStatus(d.operatingStatus);
          }
        })
        .catch(() => { });
    };
    fetchStatus();
    const timer = setInterval(fetchStatus, 30000);
    return () => clearInterval(timer);
  }, []);

  const isTarget = (target: string) => target === 'both' || target === 'quick';
  const isShuttersDown = Boolean(
    (operatingStatus?.midnightBlackout?.isActive && isTarget(operatingStatus.midnightBlackout.verticals)) ||
    (operatingStatus?.fridayBreak?.isActive && isTarget(operatingStatus.fridayBreak.verticals))
  );
  const isFridayBreak = Boolean(operatingStatus?.fridayBreak?.isActive && isTarget(operatingStatus.fridayBreak.verticals));

  // Reset category & dietary filter on sub-vertical change
  const handleSubVerticalChange = (sub: string) => {
    setActiveSubVertical(sub);
    setSelectedCatId('');
    setDietaryFilter('all');
  };

  // Filter products by vertical and active sub-vertical
  const quickProducts = products.filter((p) => {
    if (p.vertical !== 'quick') return false;
    if (p.subVertical) return p.subVertical.toLowerCase() === activeSubVertical.toLowerCase();

    // Fallback classification based on category or title
    const text = `${p.category || ''} ${p.title || ''} ${p.description || ''}`.toLowerCase();
    if (activeSubVertical === 'pharmacy') {
      return text.includes('pharma') || text.includes('medicine') || text.includes('tablet') || text.includes('capsule') || text.includes('syrup') || text.includes('first aid');
    }
    if (activeSubVertical === 'food') {
      return text.includes('food') || text.includes('biryani') || text.includes('pizza') || text.includes('burger') || text.includes('meal') || text.includes('paneer') || text.includes('kitchen') || text.includes('roll');
    }
    if (activeSubVertical === 'grocery') {
      return !text.includes('pharma') && !text.includes('medicine') && !text.includes('biryani') && !text.includes('pizza') && !text.includes('burger');
    }
    return text.includes(activeSubVertical.toLowerCase().replace(/_/g, ' '));
  });

  const baseFilteredProducts = selectedCatId === '' || selectedCatId === 'All Items' || selectedCatId === 'All Food' || selectedCatId === 'All Medicines'
    ? quickProducts
    : quickProducts.filter((p) => p.category === selectedCatId || (p.tags && p.tags.includes(selectedCatId)));

  const activeProducts = baseFilteredProducts.filter((p) => {
    if (activeSubVertical === 'food' && dietaryFilter !== 'all') {
      if (dietaryFilter === 'veg') return p.isVeg === true;
      if (dietaryFilter === 'non_veg') return p.isVeg === false;
    }
    return true;
  });

  const getCartQty = (id: string) => {
    const item = cart.find((i) => i.product.id === id);
    return item ? item.quantity : 0;
  };

  const toggleWishlist = (productId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    customerToggleWishlist(productId);
  };

  const handleAddToCartWithCustomization = (product: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isShuttersDown) {
      setOperatingModalOpen(true);
      return;
    }
    if (!requireCustomerAuth('add quick commerce items to your cart')) return;
    if ((product.requiresPrescription || (product as any).prescriptionOptional) && !product.specs?.['Prescription URL']) {
      setSelectedRxProduct(product);
      setRxModalOpen(true);
    } else {
      addToCart(product);
    }
  };

  const activeCartItems = cart.filter((i) => i.product.vertical === 'quick');
  const activeCartCount = activeCartItems.reduce((acc, i) => acc + i.quantity, 0);
  const activeCartTotal = activeCartItems.reduce((acc, i) => acc + i.product.price * i.quantity, 0);

  // Dynamically derive live category aisles from Admin API + Products (100% dynamic, zero fake fallbacks)
  const subCategories = useMemo(() => {
    const activeDept = quickDepts.find(d => d.id === activeSubVertical);
    const targetKey = activeDept?.verticalKey || `quick_${activeSubVertical}`;
    const fromApi = apiCategories
      .filter((c) => {
        if (c.isActive === false) return false;
        const v = (c.vertical || '').toLowerCase();
        return v === targetKey || (activeSubVertical === 'grocery' && v === 'quick');
      })
      .map((c) => c.name);

    const fromProds = quickProducts.map((p) => p.category).filter(Boolean);
    const defaultLabel = activeSubVertical === 'food' ? 'All Food' : activeSubVertical === 'pharmacy' ? 'All Medicines' : 'All Items';

    const merged = Array.from(new Set([...fromApi, ...fromProds]));
    return [defaultLabel, ...merged];
  }, [apiCategories, activeSubVertical, quickProducts, quickDepts]);

  const activeDeptObj = quickDepts.find(d => d.id === activeSubVertical);

  if (showSkeleton) {
    return (
      <div className="max-w-[1440px] mx-auto w-full px-8 py-8 flex flex-col gap-6">
        <CategoryStripSkeleton count={6} />
        <HeroSkeleton heightClass="h-[220px]" />
        <ProductGridSkeleton count={8} colsClass="grid-cols-4 gap-5" />
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col min-h-screen bg-brand-bg text-brand-graphite relative select-none font-sans">
      {/* 1. Sub-Vertical Segmented Switcher */}
      <div className="max-w-[1440px] mx-auto w-full px-8 pt-6">
        <div className="bg-white/80 backdrop-blur-md p-2 rounded-3xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
            {quickDepts.map((tab) => {
              const isActive = activeSubVertical === tab.id;
              const activeBg = tab.id === 'food' ? 'bg-orange-600 text-white' : tab.id === 'pharmacy' ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white';
              return (
                <button
                  key={tab.id}
                  onClick={() => handleSubVerticalChange(tab.id)}
                  className={`flex items-center gap-2.5 px-5 py-3 rounded-2xl font-extrabold text-xs transition-all whitespace-nowrap cursor-pointer ${isActive
                      ? `${activeBg} shadow-lg shadow-black/10 scale-[1.02]`
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                    }`}
                >
                  <span className="text-base">{tab.icon}</span>
                  <span className="font-heading tracking-wide">{tab.label}</span>
                  <span
                    className={`text-[10px] uppercase px-2 py-0.5 rounded-full font-black tracking-wider ${isActive ? 'bg-white/25 text-white' : 'bg-slate-200/80 text-slate-600'
                      }`}
                  >
                    {tab.badge}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="text-xs font-semibold text-slate-500 px-3 hidden lg:flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
            <span>
              {activeDeptObj?.tagline || 'ShopIndia Local: One App for Your Neighbourhood.'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Sub-Vertical Hero Banner Strip */}
      <div className="max-w-[1440px] mx-auto w-full px-8 pt-5">
        <div
          className={`w-full p-6 md:p-8 rounded-hero overflow-hidden shadow-premium relative text-white bg-gradient-to-r ${activeSubVertical === 'grocery'
              ? 'from-emerald-700 via-teal-800 to-emerald-950'
              : activeSubVertical === 'food'
                ? 'from-orange-600 via-amber-700 to-orange-950'
                : activeSubVertical === 'pharmacy'
                  ? 'from-blue-700 via-indigo-800 to-slate-950'
                  : 'from-emerald-800 via-teal-900 to-slate-950'
            }`}
        >
          <div className="relative z-10 max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-white/20 backdrop-blur-md">
              <Clock className="w-3.5 h-3.5" />
              {activeSubVertical === 'grocery' && 'Delivered in 15-25 Mins'}
              {activeSubVertical === 'food' && 'Hot & Fresh In 25-30 Mins'}
              {activeSubVertical === 'pharmacy' && 'Verified Pharmacy Dispatch in 20-30 Mins'}
              {!['grocery', 'food', 'pharmacy'].includes(activeSubVertical) && `${activeDeptObj?.badge || 'INSTANT'} • Express 15-25 Mins`}
            </span>
            <h2 className="text-2xl md:text-3xl font-black font-heading tracking-tight">
              {activeSubVertical === 'grocery' && 'Fresh Groceries, Snacks & Daily Essentials'}
              {activeSubVertical === 'food' && 'Order Food Online from Verified Kitchens'}
              {activeSubVertical === 'pharmacy' && '100% Genuine Medicines & Health Wellness'}
              {!['grocery', 'food', 'pharmacy'].includes(activeSubVertical) && `${activeDeptObj?.label || 'Instant'} Store`}
            </h2>
            <p className="text-xs md:text-sm text-white/80 font-medium">
              {activeSubVertical === 'grocery' && 'Dark-store stocked with fresh fruits, farm dairy, and top FMCG brands.'}
              {activeSubVertical === 'food' && 'Live preparation tracking with food safety hygiene guarantee.'}
              {activeSubVertical === 'pharmacy' && '100% genuine OTC wellness essentials, vitamins, first-aid & health care delivered.'}
              {!['grocery', 'food', 'pharmacy'].includes(activeSubVertical) && (activeDeptObj?.tagline || 'Hyperlocal delivery straight to your doorstep.')}
            </p>
          </div>
        </div>
      </div>

      {/* Operating Hours Shutters-Down Banner (Zepto / Blinkit style) */}
      {isShuttersDown && (
        <div className="max-w-[1440px] mx-auto w-full px-8 pt-4">
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 rounded-2xl border border-amber-500/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-2xl shrink-0 border border-amber-500/30">
                {isFridayBreak ? '🕌' : '🔒'}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 bg-amber-500/20 text-amber-300 font-extrabold text-[10px] uppercase tracking-wider rounded-md border border-amber-500/30">
                    {isFridayBreak ? 'Friday Prayer Break' : 'Closed for the Night'}
                  </span>
                  <span className="text-xs text-slate-300 font-medium">Browsing mode only • Ordering paused</span>
                </div>
                <h3 className="text-base font-black text-white mt-0.5">
                  {isFridayBreak ? operatingStatus?.fridayBreak?.title : (operatingStatus?.midnightBlackout?.title || "Closed for the day! We'll be back at 7 AM.")}
                </h3>
                <p className="text-xs text-slate-300">
                  {isFridayBreak ? operatingStatus?.fridayBreak?.message : (operatingStatus?.midnightBlackout?.message || "We are currently closed for the night. You can browse products; orders will reopen at 7:00 AM.")}
                </p>
              </div>
            </div>

            <button
              onClick={() => setOperatingModalOpen(true)}
              className="px-4 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs rounded-xl transition-all shrink-0 cursor-pointer flex items-center gap-1.5 self-start sm:self-auto shadow-md"
            >
              <span>View Opening Time</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3. Main Catalog Area (Aisles & Product Grid) */}
      <div className="max-w-[1440px] mx-auto w-full px-8 py-8 flex flex-col md:flex-row gap-8 items-start">
        {/* Left Category Sidebar */}
        <aside className="w-full md:w-64 shrink-0 flex flex-col gap-2 sticky top-28 bg-white p-4 rounded-card border border-slate-200/80 shadow-soft">
          <div className="flex items-center gap-2 pb-3 mb-1 border-b border-slate-100 text-xs font-black uppercase tracking-wider text-slate-400 font-heading">
            <LayoutGrid size={14} className="text-brand-slate" />
            <span>Category Aisles</span>
          </div>

          <div className="flex flex-row md:flex-col gap-1.5 overflow-x-auto md:overflow-visible pb-2 md:pb-0">
            {subCategories.map((catName) => {
              const isSelected = selectedCatId === catName || (selectedCatId === '' && catName.startsWith('All'));
              return (
                <button
                  key={catName}
                  onClick={() => setSelectedCatId(catName.startsWith('All') ? '' : catName)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all text-left whitespace-nowrap ${isSelected
                      ? activeSubVertical === 'grocery'
                        ? 'bg-emerald-50 text-emerald-800 border-l-4 border-emerald-600'
                        : activeSubVertical === 'food'
                          ? 'bg-orange-50 text-orange-800 border-l-4 border-orange-600'
                          : 'bg-blue-50 text-blue-800 border-l-4 border-blue-600'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                >
                  <span>{catName}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Products Grid */}
        <main className="flex-1 w-full min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="font-heading font-black text-lg text-slate-800 flex items-center gap-2">
              <span>{selectedCatId || subCategories[0]}</span>
              <span className="text-xs font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                {activeProducts.length} items
              </span>
            </h3>

            {/* Veg / Non-Veg Filter Bar for Food Category */}
            {activeSubVertical === 'food' && (
              <div className="flex items-center gap-1.5 bg-slate-100/90 p-1 rounded-2xl border border-slate-200 shadow-2xs self-start sm:self-auto">
                <button
                  onClick={() => setDietaryFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${dietaryFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                    }`}
                >
                  All Food
                </button>
                <button
                  onClick={() => setDietaryFilter('veg')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${dietaryFilter === 'veg'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-emerald-700 hover:bg-emerald-50'
                    }`}
                >
                  <span className="w-2.5 h-2.5 rounded-xs border border-current flex items-center justify-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  </span>
                  <span>Pure Veg</span>
                </button>
                <button
                  onClick={() => setDietaryFilter('non_veg')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${dietaryFilter === 'non_veg'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-rose-700 hover:bg-rose-50'
                    }`}
                >
                  <span className="w-2.5 h-2.5 rounded-xs border border-current flex items-center justify-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  </span>
                  <span>Non-Veg</span>
                </button>
              </div>
            )}
          </div>

          {activeProducts.length === 0 ? (
            quickProducts.length === 0 ? (
              <div className="w-full py-14 text-center bg-white rounded-3xl border border-emerald-100 p-8 space-y-4 shadow-sm">
                <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-100">
                  <Zap className="w-8 h-8 fill-emerald-500 text-emerald-600" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="font-extrabold text-lg text-slate-800">Quick Local Delivery Isn't in Your Area Yet</h4>
                  <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                    We haven't expanded quick-commerce stores to <span className="font-semibold text-slate-700">{location || 'your area'}</span> yet. You can still order over 10,000+ authentic products with nationwide doorstep delivery!
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    onClick={() => {
                      setCurrentVertical('shop');
                    }}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer"
                  >
                    <Store className="w-4 h-4" />
                    <span>Explore Pan-India Store</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full py-16 text-center bg-white rounded-3xl border border-slate-200/80 p-8 space-y-3">
                <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <LayoutGrid className="w-8 h-8" />
                </div>
                <h4 className="font-bold text-slate-700">No products found in this aisle</h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Try picking another category from the left aisle or switch between Grocery, Food, and Pharmacy above.
                </p>
              </div>
            )
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {activeProducts.map((product, idx) => {
                const qty = getCartQty(product.id);
                const outOfStock = isProductOutOfStock(product);
                const maxStock = getAvailableStock(product);
                const atMaxStock = maxStock !== null && qty >= maxStock;
                const discount = product.originalPrice > product.price
                  ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
                  : 0;

                return (
                  <ScrollRevealCard
                    key={product.id}
                    index={idx}
                    cols={4}
                    className="group bg-white rounded-card p-3.5 border border-slate-200/80 hover:border-slate-300 shadow-soft hover:shadow-premium hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between relative cursor-pointer"
                    onClick={() => navigateTo('detail', product.id)}
                  >
                    {/* Wishlist Button */}
                    <button
                      onClick={(e) => toggleWishlist(product.id, e)}
                      className="absolute top-3 right-3 p-1.5 rounded-full bg-white/80 backdrop-blur-md text-slate-400 hover:text-red-500 shadow-soft z-10"
                    >
                      <Heart size={14} className={wishlist.includes(product.id) ? 'fill-red-500 text-red-500' : ''} />
                    </button>

                    {/* Discount Badge */}
                    {discount > 0 && (
                      <span className="absolute top-3 left-3 bg-red-50 text-red-600 text-[10px] font-black px-2 py-0.5 rounded shadow-sm z-10">
                        {discount}% OFF
                      </span>
                    )}

                    {/* Image Container */}
                    <div className="w-full aspect-square flex items-center justify-center mb-3 bg-slate-50 rounded-2xl overflow-hidden p-2 relative">
                      <img
                        src={product.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=60'}
                        alt={product.title}
                        className={`max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300 ${outOfStock ? 'opacity-50 grayscale-[35%]' : ''}`}
                      />
                      {outOfStock && (
                        <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-red-600 text-white text-[9.5px] font-black uppercase tracking-wider shadow-xs">
                          Out of Stock
                        </span>
                      )}
                    </div>

                    {/* Domain Specific Badges */}
                    <div className="space-y-1 mb-2">
                      {activeSubVertical === 'food' && (
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-3 h-3 rounded-sm border flex items-center justify-center ${product.isVeg !== false ? 'border-emerald-600' : 'border-red-600'
                              }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${product.isVeg !== false ? 'bg-emerald-600' : 'bg-red-600'
                                }`}
                            />
                          </span>
                          <span className="text-[11px] font-bold text-slate-500 truncate">
                            {product.restaurantName || product.brand || 'Cloud Kitchen'}
                          </span>
                        </div>
                      )}

                      {activeSubVertical === 'pharmacy' && product.requiresPrescription && (
                        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-bold">
                          <Pill size={10} />
                          <span>Rx Prescription Required</span>
                        </div>
                      )}

                      {/* Delivery Time Badge */}
                      <div className="flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md w-max">
                        <Clock size={10} />
                        <span>{product.prepTime || product.deliveryTime || (activeSubVertical === 'food' ? '25-30 Mins' : '15-25 Mins')}</span>
                      </div>
                      {(product as any).outsideDeliveryZone && (
                        <div className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md w-max">
                          From {(product as any).vendor?.city || 'Another Hub'} • Out of Zone
                        </div>
                      )}
                    </div>

                    {/* Title */}
                    <h4 className="text-xs font-bold text-slate-800 line-clamp-2 leading-relaxed mb-1 min-h-[34px] group-hover:text-brand-green transition-colors">
                      {product.title}
                    </h4>

                    {/* Quantity / Unit */}
                    <div className="text-[11px] text-slate-400 font-semibold mb-3">
                      {product.specs?.['Weight'] || product.packSize || product.cuisine || 'Standard Pack'}
                    </div>

                    {/* Price & Action Row */}
                    <div className="flex items-center justify-between mt-auto pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-col leading-none">
                        <span className="text-sm font-extrabold text-slate-900">₹{product.price}</span>
                        {product.originalPrice > product.price && (
                          <span className="text-[10px] text-slate-400 line-through mt-0.5">₹{product.originalPrice}</span>
                        )}
                      </div>

                      {outOfStock ? (
                        <button
                          type="button"
                          disabled
                          onClick={(e) => e.stopPropagation()}
                          className="px-3 py-1.5 text-[11px] font-black rounded-xl bg-slate-100 border border-red-200 text-red-600 uppercase tracking-wider cursor-not-allowed"
                        >
                          Out of Stock
                        </button>
                      ) : (product as any).outsideDeliveryZone ? (
                        <span className="px-2.5 py-1 text-[10px] font-bold rounded-xl bg-amber-50 border border-amber-200 text-amber-800">
                          Out of Zone
                        </span>
                      ) : qty === 0 ? (
                        <div className="flex items-center gap-1.5">
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isShuttersDown) {
                                setOperatingModalOpen(true);
                                return;
                              }
                              if (!requireCustomerAuth('buy this item')) return;
                              if (addToCart(product)) navigateTo('cart');
                            }}
                            className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all shadow-sm uppercase tracking-wider text-white ${activeSubVertical === 'pharmacy'
                                ? 'bg-blue-600 hover:bg-blue-700'
                                : activeSubVertical === 'food'
                                  ? 'bg-orange-600 hover:bg-orange-700'
                                  : 'bg-emerald-600 hover:bg-emerald-700'
                              }`}
                          >
                            Buy
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={(e) => handleAddToCartWithCustomization(product, e)}
                            className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all shadow-sm uppercase tracking-wider ${activeSubVertical === 'pharmacy'
                                ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                                : activeSubVertical === 'food'
                                  ? 'bg-orange-50 text-orange-700 hover:bg-orange-100 border border-orange-200'
                                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                              }`}
                          >
                            Add
                          </motion.button>
                        </div>
                      ) : (
                        <div className={`flex items-center text-white rounded-xl overflow-hidden text-xs font-bold shadow-sm ${activeSubVertical === 'pharmacy' ? 'bg-blue-600' : activeSubVertical === 'food' ? 'bg-orange-600' : 'bg-emerald-600'
                          }`}>
                          <button
                            onClick={() => updateQuantity(product.id, qty - 1)}
                            className={`px-2 py-1.5 transition-colors ${activeSubVertical === 'pharmacy' ? 'hover:bg-blue-700' : activeSubVertical === 'food' ? 'hover:bg-orange-700' : 'hover:bg-emerald-700'
                              }`}
                          >
                            <Minus size={11} strokeWidth={3} />
                          </button>
                          <span className="px-2 text-center select-none">{qty}</span>
                          <button
                            disabled={atMaxStock}
                            onClick={() => updateQuantity(product.id, qty + 1)}
                            className={`px-2 py-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${activeSubVertical === 'pharmacy' ? 'hover:bg-blue-700' : activeSubVertical === 'food' ? 'hover:bg-orange-700' : 'hover:bg-emerald-700'
                              }`}
                          >
                            <Plus size={11} strokeWidth={3} />
                          </button>
                        </div>
                      )}
                    </div>
                  </ScrollRevealCard>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Floating Bottom Cart Bar */}
      {activeCartCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-full max-w-xl bg-slate-900 text-white px-5 py-3 rounded-3xl shadow-2xl flex items-center justify-between z-40 transition-transform duration-300 hover:bg-black border border-white/10">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-2xl bg-white/10 relative">
              <ShoppingCart size={18} />
              <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] font-black text-white">
                {activeCartCount}
              </span>
            </div>
            <div className="flex flex-col leading-tight text-left">
              <span className="font-extrabold text-sm">₹{activeCartTotal.toLocaleString('en-IN')}</span>
              <span className="text-[10px] text-slate-300 uppercase tracking-wider font-semibold">
                Quick Checkout • 10-25 Mins
              </span>
            </div>
          </div>
          <button
            onClick={() => navigateTo('cart')}
            className="flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-5 py-2 rounded-2xl text-xs font-black shadow-lg transition-colors uppercase tracking-wider cursor-pointer"
          >
            <span>Proceed to Pay</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      {/* Sub-Vertical Modals */}
      <FoodCustomizationModal
        isOpen={Boolean(customizingProduct)}
        onClose={() => setCustomizingProduct(null)}
        product={customizingProduct}
        onAddToCart={(p) => {
          addToCart(p);
        }}
      />

      <PrescriptionUploadModal
        isOpen={rxModalOpen}
        onClose={() => setRxModalOpen(false)}
        productName={selectedRxProduct?.title}
        isRequired={selectedRxProduct?.requiresPrescription}
        onUploadSuccess={(data) => {
          if (selectedRxProduct) {
            const rxProduct: Product = {
              ...selectedRxProduct,
              specs: {
                ...selectedRxProduct.specs,
                'Prescription URL': data.prescriptionUrl,
                'Prescription File': data.fileName,
                'Patient Name': data.patientName,
                'Patient Age': data.patientAge || '',
                'Doctor Note': data.notes || '',
              },
            };
            addToCart(rxProduct);
          }
        }}
        onSkip={() => {
          if (selectedRxProduct) {
            addToCart(selectedRxProduct);
          }
        }}
      />

      {/* Operating Hours Shutters Down Modal */}
      <PlatformOperatingHoursModal
        isOpen={operatingModalOpen}
        onClose={() => setOperatingModalOpen(false)}
        status={operatingStatus}
        vertical="quick"
      />
    </div>
  );
};
