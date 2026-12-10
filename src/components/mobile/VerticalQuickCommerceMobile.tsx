import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { useProducts } from '../../hooks/useProducts';
import { useCategories } from '../../hooks/useCategories';
import { useQuickDepartments } from '../../hooks/useQuickDepartments';
import {
  Plus, Minus, Clock, Heart,
  Zap, Store
} from 'lucide-react';
import type { Product } from '../../data/types';
import { FoodCustomizationModal } from '../common/FoodCustomizationModal';
import { PrescriptionUploadModal } from '../common/PrescriptionUploadModal';
import { PlatformOperatingHoursModal } from '../common/PlatformOperatingHoursModal';
import { requireCustomerAuth } from '../../lib/customerAuth';
import { isProductOutOfStock, getAvailableStock } from '../../lib/stock';
import { api } from '../../lib/api';
import { HeroSkeleton, CategoryStripSkeleton, ProductGridSkeleton, ScrollRevealCard, useTransitionSkeleton } from '../common/Skeleton';

export const VerticalQuickCommerceMobile: React.FC = () => {
  const { cart, addToCart, updateQuantity, navigateTo, location, setCurrentVertical } = useApp();
  const { products, loading: productsLoading } = useProducts();
  const { categories: apiCategories } = useCategories();
  const { departments: quickDepts } = useQuickDepartments();

  const [activeSubVertical, setActiveSubVertical] = useState<string>('grocery');
  const [activeCat, setActiveCat] = useState('');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const { wishlist, toggleWishlist: customerToggleWishlist } = useCustomer();
  const showSkeleton = useTransitionSkeleton(`quick-mobile-${activeSubVertical}`, 220) || (productsLoading && products.length === 0);

  // Modals state
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [rxModalOpen, setRxModalOpen] = useState(false);
  const [selectedRxProduct, setSelectedRxProduct] = useState<Product | null>(null);
  const [pendingBuyAfterRx, setPendingBuyAfterRx] = useState(false);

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
        .catch(() => {});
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

  const handleSubVerticalChange = (sub: string) => {
    setActiveSubVertical(sub);
    setActiveCat('');
    setDietaryFilter('all');
  };

  const quickProducts = products.filter((p) => {
    if (p.vertical !== 'quick') return false;
    if (p.subVertical) return p.subVertical.toLowerCase() === activeSubVertical.toLowerCase();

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

  const baseCurrentProducts = !activeCat || activeCat === 'All'
    ? quickProducts
    : quickProducts.filter((p) => p.category === activeCat || (p.tags && p.tags.includes(activeCat)));

  const currentProducts = baseCurrentProducts.filter((p) => {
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

  const handleAddToCartWithCustomization = (product: Product, e: React.MouseEvent, redirectToCart = false) => {
    e.stopPropagation();
    if (isShuttersDown) {
      setOperatingModalOpen(true);
      return;
    }
    if (!requireCustomerAuth(redirectToCart ? 'buy this item' : 'add quick commerce items to your cart')) return;
    if ((product.requiresPrescription || (product as any).prescriptionOptional) && !product.specs?.['Prescription URL']) {
      setPendingBuyAfterRx(redirectToCart);
      setSelectedRxProduct(product);
      setRxModalOpen(true);
    } else {
      const added = addToCart(product);
      if (redirectToCart && added) {
        navigateTo('cart');
      }
    }
  };


  // Dynamic live categories from database (100% dynamic, zero fake fallbacks)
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
    const merged = Array.from(new Set([...fromApi, ...fromProds]));
    return ['All', ...merged];
  }, [apiCategories, activeSubVertical, quickProducts, quickDepts]);

  if (showSkeleton) {
    return (
      <div className="w-full flex flex-col gap-4 py-4 px-3 bg-[#FAF9F6] min-h-screen pb-32">
        <CategoryStripSkeleton count={4} />
        <HeroSkeleton heightClass="h-[150px]" />
        <ProductGridSkeleton count={6} colsClass="grid-cols-2 gap-3" />
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-3 py-3 px-3 bg-[#FAF9F6] min-h-screen text-slate-800 font-sans pb-32">
      {/* 1. Mobile Sub-Vertical Pill Switcher */}
      <div className="flex items-center gap-1.5 p-1 bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        {quickDepts.map((tab) => {
          const isActive = activeSubVertical === tab.id;
          const activeBg = tab.id === 'food' ? 'bg-orange-600 text-white' : tab.id === 'pharmacy' ? 'bg-blue-600 text-white' : 'bg-emerald-600 text-white';
          return (
            <button
              key={tab.id}
              onClick={() => handleSubVerticalChange(tab.id)}
              className={`flex-1 min-w-[85px] py-2 px-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? `${activeBg} shadow-md`
                  : 'text-slate-600 hover:text-slate-900 bg-slate-50'
              }`}
            >
              <span className="text-sm">{tab.icon}</span>
              <span>{tab.label.replace('Instant ', '').replace(' Delivery', '').replace(' Medicines', '')}</span>
            </button>
          );
        })}
      </div>

      {/* 2. Top Info Strip */}
      <div
        className={`w-full py-2 px-3 rounded-2xl flex justify-between items-center text-xs font-bold border ${
          activeSubVertical === 'grocery'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200/60'
            : activeSubVertical === 'food'
            ? 'bg-orange-50 text-orange-800 border-orange-200/60'
            : 'bg-blue-50 text-blue-800 border-blue-200/60'
        }`}
      >
        <span className="flex items-center gap-1.5">
          <Clock size={13} className="animate-pulse" />
          {activeSubVertical === 'grocery' && 'Delivered in 15-25 mins'}
          {activeSubVertical === 'food' && 'Hot & fresh in 25-30 mins'}
          {activeSubVertical === 'pharmacy' && 'Verified Pharmacy in 20-30 mins'}
        </span>
        <span
          className={`text-[10px] uppercase tracking-wider text-white px-2 py-0.5 rounded-full font-black ${
            activeSubVertical === 'grocery'
              ? 'bg-emerald-600'
              : activeSubVertical === 'food'
              ? 'bg-orange-600'
              : 'bg-blue-600'
          }`}
        >
          {activeSubVertical === 'grocery' ? '15-25 MINS' : activeSubVertical === 'food' ? '25-30 MINS' : 'RX PHARMA'}
        </span>
      </div>

      {/* Operating Hours Shutters-Down Banner (Mobile Zepto / Blinkit style) */}
      {isShuttersDown && (
        <div className="bg-slate-900 text-white p-3.5 rounded-2xl border border-amber-500/40 shadow-lg flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-xl shrink-0">
              {isFridayBreak ? '🕌' : '🔒'}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 font-extrabold text-[9px] uppercase tracking-wider rounded">
                  {isFridayBreak ? 'Friday Break' : 'Closed for the Night'}
                </span>
              </div>
              <h4 className="text-xs font-black text-white mt-0.5">
                {isFridayBreak ? operatingStatus?.fridayBreak?.title : (operatingStatus?.midnightBlackout?.title || "Closed for the day!")}
              </h4>
              <p className="text-[10px] text-slate-300 line-clamp-1">
                Ordering paused • Tap to see reopening time
              </p>
            </div>
          </div>

          <button
            onClick={() => setOperatingModalOpen(true)}
            className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] rounded-xl transition-all shrink-0 cursor-pointer shadow-sm"
          >
            Opening Time
          </button>
        </div>
      )}

      {/* 3. Horizontal Category Chips */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
        {subCategories.map((cat) => {
          const isSelected = activeCat === cat || (!activeCat && cat === 'All');
          return (
            <button
              key={cat}
              onClick={() => setActiveCat(cat === 'All' ? '' : cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                isSelected
                  ? activeSubVertical === 'grocery'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : activeSubVertical === 'food'
                    ? 'bg-orange-600 text-white shadow-sm'
                    : 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200/80'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Veg / Non-Veg Filter for Food Section */}
      {activeSubVertical === 'food' && (
        <div className="flex items-center gap-1.5 p-1 bg-white rounded-2xl border border-slate-200/80 shadow-2xs self-start">
          <button
            onClick={() => setDietaryFilter('all')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition-all ${
              dietaryFilter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            All Food
          </button>
          <button
            onClick={() => setDietaryFilter('veg')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold transition-all ${
              dietaryFilter === 'veg'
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
            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold transition-all ${
              dietaryFilter === 'non_veg'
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

      {/* 4. Product Cards Grid */}
      {currentProducts.length === 0 ? (
        quickProducts.length === 0 ? (
          <div className="w-full py-10 px-4 text-center bg-white rounded-2xl border border-emerald-100 space-y-3.5 my-2">
            <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-100">
              <Zap className="w-7 h-7 fill-emerald-500 text-emerald-600" />
            </div>
            <div className="space-y-1">
              <h4 className="font-extrabold text-base text-slate-800">Express Delivery Unavailable Here</h4>
              <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                Hyperlocal quick stores haven't arrived in <span className="font-semibold text-slate-700">{location || 'your area'}</span> yet. Enjoy 10,000+ products via Pan-India delivery!
              </p>
            </div>
            <button
              onClick={() => {
                setCurrentVertical('shop');
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider shadow-sm"
            >
              <Store className="w-4 h-4" />
              <span>Explore Pan-India Store</span>
            </button>
          </div>
        ) : (
          <div className="w-full py-12 text-center bg-white rounded-2xl border border-slate-200/80 p-6 my-2">
            <p className="text-sm font-bold text-slate-700">No items found in this section</p>
            <p className="text-xs text-slate-400 mt-1">Please try another category or sub-vertical above.</p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
        {currentProducts.map((product, idx) => {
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
              cols={2}
              onClick={() => navigateTo('detail', product.id)}
              className="bg-white p-2.5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between relative isolate active:scale-[0.98] transition-transform"
            >
              <button
                onClick={(e) => toggleWishlist(product.id, e)}
                className="absolute top-2 right-2 p-1 rounded-full bg-white/90 text-slate-400 hover:text-red-500 z-10 shadow-sm"
              >
                <Heart size={12} className={wishlist.includes(product.id) ? 'fill-red-500 text-red-500' : ''} />
              </button>

              {discount > 0 && (
                <span className="absolute top-2 left-2 bg-red-50 text-red-600 text-[9px] font-black px-1.5 py-0.5 rounded z-10">
                  {discount}% OFF
                </span>
              )}

              {/* Product Image */}
              <div className="w-full aspect-square bg-slate-50 rounded-xl overflow-hidden mb-2 flex items-center justify-center p-1 relative">
                <img
                  src={product.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=300&auto=format&fit=crop&q=60'}
                  alt={product.title}
                  className={`max-h-full max-w-full object-contain ${outOfStock ? 'opacity-50 grayscale-[35%]' : ''}`}
                />
                {outOfStock && (
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase tracking-wider shadow-xs">
                    Out of Stock
                  </span>
                )}
              </div>

              {/* Badges */}
              <div className="space-y-0.5 mb-1.5">
                {activeSubVertical === 'food' && (
                  <div className="flex items-center gap-1 text-[10px] text-slate-500 font-semibold truncate">
                    <span
                      className={`w-2.5 h-2.5 rounded-xs border flex items-center justify-center shrink-0 ${
                        product.isVeg !== false ? 'border-emerald-600' : 'border-red-600'
                      }`}
                    >
                      <span className={`w-1 h-1 rounded-full ${product.isVeg !== false ? 'bg-emerald-600' : 'bg-red-600'}`} />
                    </span>
                    <span className="truncate">{product.restaurantName || 'Kitchen'}</span>
                  </div>
                )}

                {(product.requiresPrescription || (product as any).prescriptionOptional) && product.requiresPrescription && (
                  <span className="inline-block text-[9px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                    Rx Required
                  </span>
                )}

                <div className="flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded w-max">
                  <Clock size={9} />
                  <span>{product.prepTime || product.deliveryTime || (activeSubVertical === 'food' ? '25-30 mins' : '15-25 mins')}</span>
                </div>
                {(product as any).outsideDeliveryZone && (
                  <div className="text-[9.5px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded w-max mt-1">
                    From {(product as any).vendor?.city || 'Another Hub'} • Out of Zone
                  </div>
                )}
              </div>

              {/* Title */}
              <h4 className="text-xs font-bold text-slate-800 line-clamp-2 leading-tight min-h-[30px] mb-1">
                {product.title}
              </h4>

              {/* Price */}
              <div className="flex items-baseline gap-1.5 mt-auto pt-1.5 border-t border-slate-100">
                <span className="text-xs font-black text-slate-900">₹{product.price}</span>
                {product.originalPrice > product.price && (
                  <span className="text-[9.5px] text-slate-400 line-through">₹{product.originalPrice}</span>
                )}
              </div>

              {/* Action Buttons: Add & Buy Now */}
              <div className="mt-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                {outOfStock ? (
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className="w-full py-1.5 border border-red-200 bg-slate-100 text-red-600 text-[10px] font-black rounded-lg uppercase tracking-wider cursor-not-allowed"
                  >
                    Out of Stock
                  </button>
                ) : (product as any).outsideDeliveryZone ? (
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className="w-full py-1.5 border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-bold rounded-lg cursor-not-allowed"
                  >
                    Outside Delivery Radius
                  </button>
                ) : qty === 0 ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => handleAddToCartWithCustomization(product, e, false)}
                      className={`py-1.5 px-1 border text-[10px] font-black rounded-lg uppercase cursor-pointer transition-colors ${
                        activeSubVertical === 'pharmacy'
                          ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                          : activeSubVertical === 'food'
                          ? 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleAddToCartWithCustomization(product, e, true)}
                      className={`py-1.5 px-1 text-white text-[10px] font-black rounded-lg uppercase cursor-pointer flex items-center justify-center gap-0.5 transition-colors shadow-2xs ${
                        activeSubVertical === 'pharmacy'
                          ? 'bg-blue-600 hover:bg-blue-700'
                          : activeSubVertical === 'food'
                          ? 'bg-orange-600 hover:bg-orange-700'
                          : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      <Zap size={10} className="fill-amber-300 text-amber-300 shrink-0" />
                      <span className="truncate">Buy Now</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className={`flex items-center justify-between text-white rounded-lg overflow-hidden text-xs font-bold ${
                      activeSubVertical === 'pharmacy' ? 'bg-blue-600' : activeSubVertical === 'food' ? 'bg-orange-600' : 'bg-emerald-600'
                    }`}>
                      <button
                        type="button"
                        onClick={() => updateQuantity(product.id, qty - 1)}
                        className={`px-2 py-1.5 cursor-pointer ${
                          activeSubVertical === 'pharmacy' ? 'hover:bg-blue-700' : activeSubVertical === 'food' ? 'hover:bg-orange-700' : 'hover:bg-emerald-700'
                        }`}
                      >
                        <Minus size={10} strokeWidth={3} />
                      </button>
                      <span className="px-1 text-[11px]">{qty}</span>
                      <button
                        type="button"
                        disabled={atMaxStock}
                        onClick={() => updateQuantity(product.id, qty + 1)}
                        className={`px-2 py-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          activeSubVertical === 'pharmacy' ? 'hover:bg-blue-700' : activeSubVertical === 'food' ? 'hover:bg-orange-700' : 'hover:bg-emerald-700'
                        }`}
                      >
                        <Plus size={10} strokeWidth={3} />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isShuttersDown) {
                          setOperatingModalOpen(true);
                          return;
                        }
                        navigateTo('cart');
                      }}
                      className={`py-1.5 px-1 text-white text-[10px] font-black rounded-lg uppercase cursor-pointer flex items-center justify-center gap-0.5 transition-colors shadow-2xs ${
                        activeSubVertical === 'pharmacy'
                          ? 'bg-blue-700 hover:bg-blue-800'
                          : activeSubVertical === 'food'
                          ? 'bg-orange-700 hover:bg-orange-800'
                          : 'bg-emerald-700 hover:bg-emerald-800'
                      }`}
                    >
                      <Zap size={10} className="fill-amber-300 text-amber-300 shrink-0" />
                      <span className="truncate">Buy Now</span>
                    </button>
                  </div>
                )}
              </div>
            </ScrollRevealCard>
          );
        })}
      </div>
      )}



      {/* Sub-Vertical Modals */}
      <FoodCustomizationModal
        isOpen={Boolean(customizingProduct)}
        onClose={() => setCustomizingProduct(null)}
        product={customizingProduct}
        onAddToCart={(p) => addToCart(p)}
      />

      <PrescriptionUploadModal
        isOpen={rxModalOpen}
        onClose={() => {
          setRxModalOpen(false);
          setPendingBuyAfterRx(false);
        }}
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
            const added = addToCart(rxProduct);
            if (pendingBuyAfterRx && added) {
              setPendingBuyAfterRx(false);
              navigateTo('cart');
            }
          }
        }}
        onSkip={() => {
          if (selectedRxProduct) {
            const added = addToCart(selectedRxProduct);
            if (pendingBuyAfterRx && added) {
              setPendingBuyAfterRx(false);
              navigateTo('cart');
            }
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
