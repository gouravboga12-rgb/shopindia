import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useIsMobile } from '../hooks/useMediaQuery';
import { ShoppingCart, Trash2, Plus, Minus, ArrowRight, ArrowLeft, ShieldCheck, Ticket, Clock, Calendar, Zap, FileText, AlertTriangle } from 'lucide-react';
import { motion } from 'framer-motion';
import { CheckoutDrawer } from '../components/common/CheckoutDrawer';
import { FreeDeliveryProgressBar } from '../components/common/FreeDeliveryProgressBar';
import { requireCustomerAuth } from '../lib/customerAuth';
import { useProducts } from '../hooks/useProducts';
import { isProductOutOfStock, getAvailableStock } from '../lib/stock';
import { PlatformOperatingHoursModal, type OperatingHoursStatus } from '../components/common/PlatformOperatingHoursModal';
import { TimeSlotWheelPickerModal, type SlotConfirmationData } from '../components/common/TimeSlotWheelPickerModal';
import { PrescriptionUploadModal } from '../components/common/PrescriptionUploadModal';
import { api } from '../lib/api';
import type { Product } from '../data/types';

export const CartPage: React.FC = () => {
  const { cart, updateQuantity, updateCartItemProduct, removeFromCart, getCartTotal, navigateTo, currentVertical } = useApp();
  const isMobile = useIsMobile();
  const { products: liveCatalogProducts } = useProducts();

  const liveProductMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of liveCatalogProducts) {
      map.set(p.id, p);
    }
    return map;
  }, [liveCatalogProducts]);

  const getCartItemStockIssue = (item: { product: Product; quantity: number }) => {
    const liveProd = liveProductMap.get(item.product.id) || item.product;
    const outOfStock = isProductOutOfStock(liveProd);
    const maxStock = getAvailableStock(liveProd);
    if (outOfStock) {
      return { outOfStock: true, maxStock: 0, message: 'Out of Stock — Remove this item to proceed' };
    }
    if (maxStock !== null && item.quantity > maxStock) {
      return {
        outOfStock: false,
        maxStock,
        message: `Only ${maxStock} unit${maxStock === 1 ? '' : 's'} left in stock`,
      };
    }
    return null;
  };

  const hasStockIssues = useMemo(
    () => cart.some((item) => getCartItemStockIssue(item) !== null),
    [cart, liveProductMap]
  );
  const [couponCode, setCouponCode] = useState('');
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState<any[]>([]);
  const [appliedCouponData, setAppliedCouponData] = useState<{
    code: string;
    title?: string;
    discountType: string;
    discountValue: number;
    discountAmount: number;
    vertical?: string;
  } | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [operatingStatus, setOperatingStatus] = useState<OperatingHoursStatus | null>(null);
  const [showOperatingModal, setShowOperatingModal] = useState<boolean>(false);
  const [editingServiceForSlot, setEditingServiceForSlot] = useState<Product | null>(null);
  const [pendingCheckoutAfterSlot, setPendingCheckoutAfterSlot] = useState<boolean>(false);
  const [editingRxProduct, setEditingRxProduct] = useState<Product | null>(null);
  const [pendingCheckoutAfterRx, setPendingCheckoutAfterRx] = useState<boolean>(false);

  const isMandatoryMissingRx = (p: any): boolean =>
    Boolean(p?.requiresPrescription && !p?.specs?.['Prescription URL']);

  const isRxProduct = (p: any): boolean =>
    Boolean(p?.requiresPrescription || p?.prescriptionOptional || p?.specs?.['Prescription URL']);

  const isServiceProduct = (p: any): boolean =>
    p?.vertical === 'services' || p?.type === 'hvac_service' || p?.fulfillmentType === 'hvac_service';

  const hasConfiguredSlot = (p: any): boolean =>
    Boolean(p?.specs?.['Scheduled Slot'] && p?.specs?.['Booking Mode']);

  const [pricingConfig, setPricingConfig] = useState<any>({
    shiprocket_base_fee: 49,
    shiprocket_free_threshold: 499,
    shiprocket_free_delivery_enabled: 'false',
    quick_customer_base_fee: 35,
    quick_customer_per_km: 7,
    quick_free_threshold: 999,
    quick_free_delivery_enabled: 'false',
    platform_charge_pct: 3.0
  });

  const [pricingQuote, setPricingQuote] = useState<{
    deliveryFee: number;
    platformFee: number;
    discount?: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    api.get<{ settings?: any; operatingStatus?: any }>('/api/orders/pricing-config')
      .then(d => {
        if (d?.settings) {
          setPricingConfig(d.settings);
        }
        if (d?.operatingStatus) {
          setOperatingStatus(d.operatingStatus);
        }
      })
      .catch(() => {});
  }, []);

  const isShopItem = (p: Product) => (p.vertical || 'shop') === 'shop' && (p as any).type !== 'hvac_service';
  const hasTraditionalOnly = cart.length > 0 && cart.every(i => isShopItem(i.product));
  const hasAnyTraditional = cart.some(i => isShopItem(i.product));

  const cartVerticalsKey = useMemo(
    () =>
      Array.from(
        new Set(cart.map(i => (isServiceProduct(i.product) ? 'services' : (i.product.vertical || 'shop'))))
      )
        .sort()
        .join(','),
    [cart]
  );

  useEffect(() => {
    if (!cartVerticalsKey) {
      setAvailableCoupons([]);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    api.get<{ coupons?: any[] }>(
      `/api/customer/coupons/available?verticals=${encodeURIComponent(cartVerticalsKey)}`,
      { signal: controller.signal }
    )
      .then(res => {
        if (!cancelled) setAvailableCoupons(res?.coupons || []);
      })
      .catch(() => {
        if (!cancelled) setAvailableCoupons([]);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cartVerticalsKey]);

  useEffect(() => {
    if (cart.length === 0 || hasTraditionalOnly) {
      setPricingQuote(null);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const payload = {
        items: cart.map(i => ({
          productId: i.product.id,
          variantId: i.product.variantId,
          variantName: i.product.variantName,
          vendorId: i.product.vendorId,
          categoryId: i.product.categoryId,
          price: i.product.price,
          quantity: i.quantity
        })),
        vertical: currentVertical === 'quick' ? 'quick_commerce' : (currentVertical === 'services' ? 'hvac_service' : 'traditional'),
        couponCode: couponApplied && couponCode ? couponCode.trim().toUpperCase() : undefined,
      };
      api.post<{ success?: boolean; quote?: any }>('/api/orders/quote', payload, { signal: controller.signal })
        .then(data => {
          if (!cancelled && data?.success && data.quote) {
            setPricingQuote({
              deliveryFee: data.quote.deliveryFee,
              platformFee: data.quote.platformFee,
              discount: data.quote.discount,
              total: data.quote.total
            });
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [cart, currentVertical, hasTraditionalOnly, couponApplied, couponCode]);

  const cartTotal = getCartTotal();
  const discountVal = couponApplied
    ? (pricingQuote?.discount != null ? pricingQuote.discount : (appliedCouponData?.discountAmount || 0))
    : 0;

  const shopSubtotal = useMemo(
    () => cart.filter(i => isShopItem(i.product)).reduce((s, i) => s + i.product.price * i.quantity, 0),
    [cart]
  );
  const quickSubtotal = useMemo(
    () => cart.filter(i => !isShopItem(i.product) && !isServiceProduct(i.product)).reduce((s, i) => s + i.product.price * i.quantity, 0),
    [cart]
  );

  const shopFreeEnabled = String(pricingConfig.shiprocket_free_delivery_enabled) === 'true';
  const shopFreeThreshold = Math.max(0, parseFloat(pricingConfig.shiprocket_free_threshold) || 0);
  const shopFreeUnlocked = shopFreeEnabled && shopFreeThreshold > 0 && shopSubtotal >= shopFreeThreshold;

  const quickFreeEnabled = String(pricingConfig.quick_free_delivery_enabled) === 'true';
  const quickFreeThreshold = Math.max(0, parseFloat(pricingConfig.quick_free_threshold) || 0);

  const hasQuickItems = quickSubtotal > 0;
  const baseDelivery = hasQuickItems
    ? (parseFloat(pricingConfig.quick_customer_base_fee) || 35)
    : 0;
  const freeThreshold = hasQuickItems ? quickFreeThreshold : 0;
  const isFreeDeliveryEnabled = hasQuickItems ? quickFreeEnabled : false;

  const fallbackDelivery = quickSubtotal === 0 ? 0 : (isFreeDeliveryEnabled && freeThreshold > 0 && quickSubtotal >= freeThreshold ? 0 : baseDelivery);

  const deliveryCharges = pricingQuote != null ? pricingQuote.deliveryFee : fallbackDelivery;
  const platformFee = pricingQuote != null
    ? pricingQuote.platformFee
    : 0;
  const finalTotal = hasAnyTraditional
    ? Math.max(0, cartTotal - discountVal)
    : (pricingQuote != null
        ? Math.max(0, pricingQuote.total)
        : Math.max(0, cartTotal - discountVal + deliveryCharges + platformFee));

  const validateAndApplyCoupon = async (rawCode: string, isAutoRevalidate = false) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) {
      setCouponApplied(false);
      setAppliedCouponData(null);
      setCouponMsg(isAutoRevalidate ? null : 'Please enter a coupon code.');
      return;
    }
    setValidatingCoupon(true);
    try {
      const res = await api.post<{
        valid: boolean;
        discountAmount: number;
        coupon?: any;
        error?: string;
      }>('/api/customer/coupons/validate', {
        code: clean,
        items: cart.map(i => ({
          productId: i.product.id,
          quantity: i.quantity,
          price: i.product.price,
          vertical: isServiceProduct(i.product) ? 'services' : (i.product.vertical || 'shop'),
        })),
      });
      if (res?.valid && res.coupon) {
        setCouponCode(res.coupon.code);
        setCouponApplied(true);
        setAppliedCouponData({
          code: res.coupon.code,
          title: res.coupon.title,
          discountType: res.coupon.discountType,
          discountValue: res.coupon.discountValue,
          discountAmount: res.discountAmount,
          vertical: res.coupon.vertical,
        });
        setCouponMsg(`"${res.coupon.code}" applied! You save ₹${Number(res.discountAmount || 0).toLocaleString('en-IN')}.`);
      }
    } catch (err: any) {
      setCouponApplied(false);
      setAppliedCouponData(null);
      setCouponMsg(isAutoRevalidate ? `Coupon removed: ${err?.message || 'Cart no longer qualifies.'}` : (err?.message || 'Invalid or ineligible coupon code.'));
    } finally {
      setValidatingCoupon(false);
    }
  };

  useEffect(() => {
    if (couponApplied && couponCode && cart.length > 0) {
      validateAndApplyCoupon(couponCode, true);
    } else if (cart.length === 0 && couponApplied) {
      setCouponApplied(false);
      setAppliedCouponData(null);
      setCouponMsg(null);
    }
  }, [cart]);

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    validateAndApplyCoupon(couponCode, false);
  };

  const handleRemoveCoupon = () => {
    setCouponApplied(false);
    setAppliedCouponData(null);
    setCouponCode('');
    setCouponMsg(null);
  };

  const renderCouponCard = (compact = false) => (
    <div className={`bg-white border ${compact ? 'border-slate-200/60 rounded-3xl p-5 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.05)]' : 'border-brand-border rounded-card p-5 shadow-premium'}`}>
      <div className="flex items-center justify-between border-b pb-2 mb-3.5">
        <span className="text-brand-graphite font-black text-xs uppercase tracking-wider flex items-center gap-2 font-heading">
          <Ticket size={15} className="text-brand-orange" />
          {couponApplied ? 'Coupon Applied' : 'Apply Coupon Code'}
        </span>
        {couponApplied && (
          <button
            type="button"
            onClick={handleRemoveCoupon}
            className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
          >
            Remove
          </button>
        )}
      </div>

      <form onSubmit={handleApplyCoupon} className="flex gap-2 leading-none">
        <input
          type="text"
          placeholder="Enter coupon code"
          value={couponCode}
          onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
          className="w-full px-3.5 py-2 border border-brand-border bg-slate-50 rounded-input text-xs font-bold uppercase focus:outline-none focus:border-brand-blue"
        />
        <motion.button
          whileTap={{ scale: 0.95 }}
          type="submit"
          disabled={validatingCoupon}
          className="px-5 bg-brand-blue text-white rounded-button text-xs font-black uppercase tracking-wider disabled:opacity-50 cursor-pointer shrink-0"
        >
          {validatingCoupon ? '...' : 'Apply'}
        </motion.button>
      </form>

      {couponMsg && (
        <span className={`text-xs font-bold block mt-2.5 leading-normal ${couponApplied ? 'text-brand-green' : 'text-brand-red'}`}>
          {couponMsg}
        </span>
      )}

      {availableCoupons.length > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block">
            Available Coupons ({availableCoupons.length})
          </span>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
            {availableCoupons.map((c) => {
              const eligibleSub = cart
                .filter(i => {
                  const iv = isServiceProduct(i.product) ? 'services' : (i.product.vertical || 'shop');
                  return c.vertical === 'both' ? (iv === 'shop' || iv === 'quick') : c.vertical === iv;
                })
                .reduce((s, i) => s + i.product.price * i.quantity, 0);
              const meetsMin = eligibleSub >= (c.minOrderValue || 0);
              const isSelected = couponApplied && appliedCouponData?.code === c.code;
              const shortfall = Math.max(0, Math.ceil((c.minOrderValue || 0) - eligibleSub));

              return (
                <div
                  key={c.id}
                  className={`p-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-emerald-50 border-emerald-300'
                      : meetsMin
                      ? 'bg-slate-50/70 border-slate-200 hover:border-blue-300'
                      : 'bg-slate-50/40 border-slate-200/60 opacity-80'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-zinc-800 truncate">{c.title || 'Special Offer'}</div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[10px] font-black tracking-wider">
                        {c.code}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700">
                        {c.discountType === 'PERCENTAGE' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                        {c.maxDiscount && c.discountType === 'PERCENTAGE' ? ` (up to ₹${c.maxDiscount})` : ''}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {meetsMin
                        ? `${c.verticalLabel}${c.minOrderValue > 0 ? ` • Min ₹${c.minOrderValue}` : ''}`
                        : `Add ₹${shortfall.toLocaleString('en-IN')} more to unlock (Min ₹${c.minOrderValue})`}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!meetsMin || validatingCoupon || isSelected}
                    onClick={() => validateAndApplyCoupon(c.code, false)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : meetsMin
                        ? 'bg-brand-blue hover:bg-blue-700 text-white cursor-pointer'
                        : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {isSelected ? 'Applied' : meetsMin ? 'Apply' : 'Locked'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const isOperatingBlocked = () => {
    if (!operatingStatus) return false;

    // Detect whether the current cart or active context contains Quick Commerce items or Services
    const hasQuick = cart.some(item => item.product?.vertical === 'quick') || currentVertical === 'quick';
    const hasServices = cart.some(item => item.product?.vertical === 'services' || (item.product as any)?.type === 'hvac_service') || currentVertical === 'services';

    // Shop India (standard e-commerce, 2-5 day delivery) operates 24/7 and is NEVER blocked by night or prayer hours
    if (!hasQuick && !hasServices) {
      return false;
    }

    const isTarget = (target: string) => {
      if (target === 'both') return hasQuick || hasServices;
      if (target === 'quick') return hasQuick;
      if (target === 'services') return hasServices;
      return false;
    };

    if (operatingStatus.fridayBreak?.isActive && isTarget(operatingStatus.fridayBreak.verticals)) {
      return true;
    }
    if (operatingStatus.midnightBlackout?.isActive && isTarget(operatingStatus.midnightBlackout.verticals)) {
      return true;
    }
    return false;
  };

  const handleConfirmSlotBooking = (slotData: SlotConfirmationData) => {
    if (!editingServiceForSlot) return;
    const isInstant = slotData.mode === 'instant';
    const dateStr = isInstant ? 'Today' : (slotData.date || 'Tomorrow');
    const timeStr = isInstant ? 'Instant Match (15–30 Min ETA)' : (slotData.time || '10:00 AM');
    const formattedSlot = isInstant
      ? '⚡ Instant Match (15–30 Min ETA)'
      : `${dateStr} at ${timeStr}`;

    const updatedProduct: Product = {
      ...editingServiceForSlot,
      deliveryTime: formattedSlot,
      specs: {
        ...editingServiceForSlot.specs,
        'Scheduled Slot': formattedSlot,
        'Booking Mode': isInstant ? 'instant' : 'scheduled',
        'Selected Address ID': slotData.selectedAddressId || '',
        'Address Details': slotData.addressDetails || '',
        'Customer Phone': slotData.contactPhone || '',
        'Customer WhatsApp': slotData.whatsappPhone || '',
        'Special Notes': slotData.notes || '',
        'Technician': 'Certified Professional Assigned',
      },
    };

    updateCartItemProduct(updatedProduct);

    const remainingUnconfigured = cart.find(item => {
      if (item.product.id === updatedProduct.id) return false;
      return isServiceProduct(item.product) && !hasConfiguredSlot(item.product);
    });

    if (remainingUnconfigured) {
      setEditingServiceForSlot(remainingUnconfigured.product);
      return;
    }

    setEditingServiceForSlot(null);
    if (pendingCheckoutAfterSlot) {
      setPendingCheckoutAfterSlot(false);
      const mandatoryMissingRx = cart.find(item => isMandatoryMissingRx(item.product));
      if (mandatoryMissingRx) {
        setPendingCheckoutAfterRx(true);
        setEditingRxProduct(mandatoryMissingRx.product);
        return;
      }
      setIsCheckoutOpen(true);
    }
  };

  const handleCheckout = () => {
    if (hasStockIssues) {
      alert('Some items in your cart are out of stock or exceed available vendor quantity. Please remove or adjust them before checkout.');
      return;
    }
    if (isOperatingBlocked()) {
      setShowOperatingModal(true);
      return;
    }
    if (!requireCustomerAuth('proceed to checkout and place an order')) return;

    // Verify whether any service item in the cart needs slot/timing selection (including mixed 3-vertical carts)
    const unconfiguredService = cart.find(item =>
      isServiceProduct(item.product) && !hasConfiguredSlot(item.product)
    );

    if (unconfiguredService) {
      setPendingCheckoutAfterSlot(true);
      setEditingServiceForSlot(unconfiguredService.product);
      return;
    }

    const mandatoryMissingRx = cart.find(item => isMandatoryMissingRx(item.product));
    if (mandatoryMissingRx) {
      setPendingCheckoutAfterRx(true);
      setEditingRxProduct(mandatoryMissingRx.product);
      return;
    }

    setIsCheckoutOpen(true);
  };

  const renderDesktop = () => {
    return (
      <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-12 text-left select-none text-brand-graphite font-sans">
        <h1 className="text-xl font-bold mb-6 flex items-center gap-2.5 font-heading uppercase tracking-wider">
          <ShoppingCart size={20} className="text-brand-blue" />
          <span>Shopping Cart ({cart.length} items)</span>
        </h1>

        {cart.length === 0 ? (
          <div className="w-full py-20 bg-white border border-brand-border rounded-card flex flex-col items-center justify-center text-center p-6 shadow-premium">
            <span className="text-4xl mb-4">🛒</span>
            <h3 className="text-sm font-extrabold text-brand-graphite mb-1.5 font-heading">Your cart is empty</h3>
            <p className="text-xs text-brand-slate max-w-sm mb-6 font-semibold">Explore our fresh catalog categories and fill up your box!</p>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => navigateTo('home')}
              className="px-5 py-2.5 bg-brand-blue text-white rounded-button text-xs font-extrabold shadow-premium hover:bg-blue-650 transition-colors uppercase tracking-wider"
            >
              Start Shopping
            </motion.button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {/* Left: Cart Items List (Span 2) */}
            <div className="md:col-span-2 flex flex-col gap-4">
              <div className="flex flex-col gap-4">
                {cart.map(item => {
                  const itemDiscount = Math.round(((item.product.originalPrice - item.product.price) / item.product.originalPrice) * 100);
                  const liveProd = liveProductMap.get(item.product.id) || item.product;
                  const stockIssue = getCartItemStockIssue(item);
                  const maxStock = getAvailableStock(liveProd);
                  const atMaxStock = maxStock !== null && item.quantity >= maxStock;
                  return (
                    <div
                      key={`${item.product.id}-${item.product.deliveryTime || ''}`}
                      className="bg-white border border-brand-border rounded-card p-5 flex gap-5 shadow-premium hover:border-brand-border/80 transition-all relative"
                    >
                      <div
                        onClick={() => navigateTo('detail', item.product.id)}
                        className="w-24 h-24 rounded-card overflow-hidden shrink-0 bg-brand-elevated border border-brand-border/40 p-2 flex items-center justify-center shadow-soft cursor-pointer hover:border-brand-blue/50 transition-colors"
                      >
                        <img src={item.product.image} alt={item.product.title} className="max-h-full max-w-full object-contain" />
                      </div>

                      <div className="flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex justify-between items-start leading-none pr-8">
                            <h3
                              onClick={() => navigateTo('detail', item.product.id)}
                              className="font-extrabold text-xs text-brand-graphite line-clamp-1 hover:text-brand-blue cursor-pointer font-heading transition-colors"
                            >
                              {item.product.title}{item.product.variantName ? ` (${item.product.variantName})` : ''}
                            </h3>
                            <button
                              onClick={() => removeFromCart(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id)}
                              className="text-brand-slate hover:text-brand-red p-1 transition-colors"
                              aria-label="Remove item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          {item.product.colorHex && (
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block"
                                style={{ backgroundColor: item.product.colorHex }}
                              />
                              <span>{item.product.colorName || item.product.variantName}</span>
                            </div>
                          )}
                          {item.product.specs?.['Weight'] && (
                            <span className="text-xs text-brand-slate font-extrabold block mt-1">Pack Size: {item.product.specs['Weight']}</span>
                          )}
                          {stockIssue && (
                            <div className="mt-2 p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-xs text-red-700 font-bold">
                              <div className="flex items-center gap-1.5">
                                <AlertTriangle size={13} className="shrink-0 text-red-600" />
                                <span>{stockIssue.message}</span>
                              </div>
                              {stockIssue.outOfStock ? (
                                <button
                                  type="button"
                                  onClick={() => removeFromCart(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id)}
                                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-black cursor-pointer hover:bg-red-700"
                                >
                                  Remove
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, stockIssue.maxStock)}
                                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-black cursor-pointer hover:bg-red-700"
                                >
                                  Set to {stockIssue.maxStock}
                                </button>
                              )}
                            </div>
                          )}
                          {(isServiceProduct(item.product) || item.product.specs?.['Scheduled Slot']) && (
                            <div className={`mt-2.5 p-2 rounded-xl border flex items-center justify-between gap-3 ${
                              hasConfiguredSlot(item.product)
                                ? 'bg-teal-50/90 border-teal-200'
                                : 'bg-amber-50 border-amber-300'
                            }`}>
                              <div className={`flex items-center gap-1.5 text-xs font-bold ${
                                hasConfiguredSlot(item.product) ? 'text-teal-900' : 'text-amber-900'
                              }`}>
                                {item.product.specs?.['Booking Mode'] === 'instant' ? (
                                  <>
                                    <Zap size={13} className="text-amber-500 fill-amber-400 shrink-0" />
                                    <span>⚡ Instant Match (15–30 Min ETA)</span>
                                  </>
                                ) : hasConfiguredSlot(item.product) ? (
                                  <>
                                    <Calendar size={13} className="text-teal-600 shrink-0" />
                                    <span>📅 Scheduled: {item.product.specs?.['Scheduled Slot'] || item.product.deliveryTime}</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock size={13} className="text-amber-600 shrink-0" />
                                    <span>Schedule Timing Required</span>
                                  </>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setEditingServiceForSlot(item.product)}
                                className={`px-2.5 py-1 text-[11px] font-black rounded-lg text-white shadow-xs cursor-pointer transition-colors ${
                                  hasConfiguredSlot(item.product)
                                    ? 'bg-teal-600 hover:bg-teal-700'
                                    : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                              >
                                {hasConfiguredSlot(item.product) ? 'Change Slot' : 'Select Time Slot'}
                              </button>
                            </div>
                          )}
                          {isRxProduct(item.product) && (
                            <div className={`mt-2.5 p-2 rounded-xl border flex items-center justify-between gap-3 ${
                              item.product.specs?.['Prescription URL']
                                ? 'bg-emerald-50/90 border-emerald-200'
                                : item.product.requiresPrescription
                                ? 'bg-red-50 border-red-200'
                                : 'bg-amber-50 border-amber-200'
                            }`}>
                              <div className={`flex items-center gap-1.5 text-xs font-bold ${
                                item.product.specs?.['Prescription URL']
                                  ? 'text-emerald-900'
                                  : item.product.requiresPrescription
                                  ? 'text-red-900'
                                  : 'text-amber-900'
                              }`}>
                                <FileText size={13} className="shrink-0" />
                                <span>
                                  {item.product.specs?.['Prescription URL']
                                    ? `Rx Attached (${item.product.specs['Patient Name'] || 'Uploaded'})`
                                    : item.product.requiresPrescription
                                    ? "Doctor's Prescription (Rx) Required"
                                    : 'Prescription Optional (Upload Rx)'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingCheckoutAfterRx(false);
                                  setEditingRxProduct(item.product);
                                }}
                                className={`px-2.5 py-1 text-[11px] font-black rounded-lg text-white shadow-xs cursor-pointer transition-colors ${
                                  item.product.specs?.['Prescription URL']
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : item.product.requiresPrescription
                                    ? 'bg-red-600 hover:bg-red-700'
                                    : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                              >
                                {item.product.specs?.['Prescription URL'] ? 'Edit Rx' : 'Upload Rx'}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between mt-3 font-numbers">
                          <div className="flex items-baseline gap-1.5 leading-none">
                            <span className="text-sm font-extrabold text-brand-graphite">₹{item.product.price}</span>
                            {item.product.originalPrice > item.product.price && (
                              <>
                                <span className="text-xs text-brand-slate line-through">₹{item.product.originalPrice}</span>
                                <span className="text-xs font-black text-brand-orange uppercase tracking-wider">{itemDiscount}% off</span>
                              </>
                            )}
                          </div>

                          {/* Plus Minus count */}
                          <div className="flex items-center border border-brand-blue bg-brand-blue text-white rounded-button overflow-hidden text-xs font-bold shadow-soft">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, item.quantity - 1)}
                              className="px-2 py-1.5 hover:bg-blue-600 transition-colors shrink-0 cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus size={11} strokeWidth={3} />
                            </button>
                            <span className="min-w-[28px] px-2 text-center select-none">{item.quantity}</span>
                            <button
                              type="button"
                              disabled={atMaxStock || Boolean(stockIssue?.outOfStock)}
                              onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, item.quantity + 1)}
                              className="px-2 py-1.5 hover:bg-blue-600 transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              aria-label="Increase quantity"
                            >
                              <Plus size={11} strokeWidth={3} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Pricing Receipt column (Span 1) */}
            <div className="md:col-span-1 flex flex-col gap-5">
              {/* Coupon card */}
              {renderCouponCard(false)}

              {/* Dynamic Free Delivery Progress (Independent for ShopIndia & Quick Instant) */}
              {shopSubtotal > 0 && (
                <FreeDeliveryProgressBar
                  enabled={shopFreeEnabled}
                  threshold={shopFreeThreshold}
                  currentSubtotal={shopSubtotal}
                  verticalLabel={quickSubtotal > 0 ? 'ShopIndia' : ''}
                />
              )}
              {quickSubtotal > 0 && (
                <FreeDeliveryProgressBar
                  enabled={quickFreeEnabled}
                  threshold={quickFreeThreshold}
                  currentSubtotal={quickSubtotal}
                  verticalLabel={shopSubtotal > 0 ? 'Quick Instant' : ''}
                />
              )}

              {/* Bill Details */}
              <div className="bg-white border border-brand-border rounded-card p-5 shadow-premium flex flex-col gap-4 font-numbers select-none">
                <span className="text-brand-graphite font-black text-xs uppercase tracking-wider font-heading border-b border-brand-border/10 pb-2 text-left">
                  Bill & Pricing Receipt
                </span>
                <div className="flex flex-col gap-2.5 text-xs text-brand-slate font-bold">
                  <div className="flex justify-between items-center">
                    <span>{hasTraditionalOnly ? 'Product Charge (Items)' : 'Items Subtotal'}</span>
                    <span className="text-brand-graphite">₹{cartTotal.toLocaleString('en-IN')}</span>
                  </div>
                  {couponApplied && discountVal > 0 && (
                    <div className="flex justify-between items-center text-brand-green">
                      <span>
                        Coupon ({appliedCouponData?.code || couponCode.toUpperCase()}
                        {appliedCouponData?.discountType === 'PERCENTAGE' ? ` - ${appliedCouponData.discountValue}%` : ''})
                      </span>
                      <span>- ₹{discountVal.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  {hasAnyTraditional ? (
                    shopFreeUnlocked ? (
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 leading-snug">
                        🎉 Free ShopIndia shipping unlocked! Platform charge &amp; estimated delivery date are calculated at Checkout.
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-[11px] font-semibold text-blue-900 leading-snug">
                        📦 Platform charge &amp; live shipping fee (with delivery date) are calculated at Checkout when you select your delivery pincode.
                      </div>
                    )
                  ) : (
                    <>
                      <div className="flex justify-between items-center">
                        <span>Delivery Charges</span>
                        <span className={deliveryCharges === 0 ? 'text-brand-green' : 'text-brand-graphite'}>
                          {deliveryCharges === 0 ? 'FREE' : `₹${deliveryCharges}`}
                        </span>
                      </div>
                      {platformFee > 0 && (
                        <div className="flex justify-between items-center">
                          <span>Platform Fee</span>
                          <span className="text-brand-graphite">₹{platformFee.toLocaleString('en-IN')}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between items-center border-b border-brand-border pb-3.5 text-[11px] text-gray-400 font-normal">
                    <span>Taxes (GST Included)</span>
                    <span>Included</span>
                  </div>
                  <div className="flex justify-between items-center text-sm font-black text-brand-graphite pt-1 leading-none">
                    <span>{hasAnyTraditional ? 'Subtotal (Excl. Fees)' : 'Total Amount to Pay'}</span>
                    <span>₹{finalTotal.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                <div className="border-t border-brand-border pt-4 flex flex-col gap-3">
                  {isOperatingBlocked() && (
                    <div
                      onClick={() => setShowOperatingModal(true)}
                      className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between cursor-pointer hover:bg-amber-100 transition-colors"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                        <Clock size={15} className="text-amber-600 flex-shrink-0" />
                        <span>Ordering is temporarily paused. Tap to see resume time.</span>
                      </div>
                      <span className="text-[11px] font-black text-amber-700 underline">Details</span>
                    </div>
                  )}
                  {hasStockIssues && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs font-bold text-red-700">
                      <AlertTriangle size={15} className="text-red-600 shrink-0" />
                      <span>Please remove or adjust out-of-stock items before proceeding.</span>
                    </div>
                  )}
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    disabled={hasStockIssues}
                    onClick={handleCheckout}
                    className={`w-full py-3.5 ${
                      hasStockIssues
                        ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                        : isOperatingBlocked()
                        ? 'bg-amber-600 hover:bg-amber-700 text-white'
                        : 'bg-brand-green hover:bg-emerald-650 text-white'
                    } rounded-button text-xs font-black uppercase tracking-widest flex items-center justify-center gap-1.5 shadow-premium`}
                  >
                    <span>
                      {hasStockIssues
                        ? 'Resolve Out-of-Stock Items'
                        : isOperatingBlocked()
                        ? 'Ordering Paused — View Hours'
                        : 'Proceed to Checkout'}
                    </span>
                    <ArrowRight size={14} />
                  </motion.button>
                  <div className="flex gap-2.5 items-center justify-center text-xs text-brand-slate font-extrabold select-none">
                    <ShieldCheck size={14} className="text-brand-green" />
                    <span>Safe payments & 100% genuine products</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMobile = () => {
    return (
      <div className="w-full flex flex-col bg-slate-50/50 min-h-screen text-left pb-44 select-none text-brand-graphite font-sans">
        {/* Glassmorphism Header */}
        <div className="px-5 py-4 sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-slate-200/60 shadow-[0_4px_20px_-10px_rgba(0,0,0,0.05)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigateTo('home')} className="p-1.5 -ml-1 rounded-full text-slate-600 hover:text-slate-900 active:scale-90 transition-all">
              <ArrowLeft size={18} />
            </button>
            <span className="font-black text-[13px] uppercase tracking-widest font-heading text-zinc-800">
              Shopping Cart <span className="text-brand-slate font-bold">({cart.length})</span>
            </span>
          </div>
          <button onClick={() => navigateTo('home')} className="text-xs font-bold text-brand-blue">
            Add More
          </button>
        </div>

        {cart.length === 0 ? (
          <div className="m-5 py-24 bg-white border border-slate-200/60 rounded-3xl flex flex-col items-center justify-center text-center p-8 shadow-[0_8px_30px_rgb(0,0,0,0.04)] select-none">
            <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6 shadow-inner">
              <ShoppingCart size={32} className="text-slate-300" strokeWidth={2} />
            </div>
            <h3 className="text-sm font-black text-zinc-800 mb-2 font-heading tracking-tight">Your cart is empty</h3>
            <p className="text-xs text-slate-500 max-w-[200px] mb-8 font-semibold leading-relaxed">Looks like you haven't added anything to your cart yet.</p>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => navigateTo('home')}
              className="px-8 py-3.5 bg-[#0A1022] text-white rounded-full text-xs font-bold shadow-[0_4px_14px_rgba(10,16,34,0.3)] tracking-wide transition-colors hover:bg-black"
            >
              Start Shopping
            </motion.button>
          </div>
        ) : (
          <div className="p-4 flex flex-col gap-5">
            {/* List */}
            <div className="flex flex-col gap-4">
              {cart.map(item => {
                const liveProd = liveProductMap.get(item.product.id) || item.product;
                const stockIssue = getCartItemStockIssue(item);
                const maxStock = getAvailableStock(liveProd);
                const atMaxStock = maxStock !== null && item.quantity >= maxStock;
                return (
                  <div
                    key={`${item.product.id}-${item.product.deliveryTime || ''}`}
                    className="bg-white border border-slate-200/60 rounded-3xl p-4 flex gap-4 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.05)] relative"
                  >
                    <div
                      onClick={() => navigateTo('detail', item.product.id)}
                      className="w-24 h-24 bg-gradient-to-b from-slate-50 to-white border border-slate-100 rounded-2xl p-2.5 flex items-center justify-center shrink-0 shadow-sm relative overflow-hidden cursor-pointer"
                    >
                      <div className="absolute inset-0 bg-brand-blue/5 blur-xl rounded-full scale-150 opacity-30 mix-blend-multiply"></div>
                      <img src={item.product.image} alt={item.product.title} className="max-h-full max-w-full object-contain relative z-10 drop-shadow-md" />
                    </div>

                    <div className="flex-1 flex flex-col justify-between py-1">
                      <div>
                        <div className="flex justify-between items-start leading-tight pr-8">
                          <h3
                            onClick={() => navigateTo('detail', item.product.id)}
                            className="font-extrabold text-[13px] text-zinc-800 line-clamp-2 tracking-tight cursor-pointer hover:text-brand-blue transition-colors"
                          >
                            {item.product.title}{item.product.variantName ? ` (${item.product.variantName})` : ''}
                          </h3>
                          <button
                            onClick={() => removeFromCart(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id)}
                            className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-slate-50 hover:bg-slate-100 text-slate-400 hover:text-red-500 transition-colors"
                          >
                            <Trash2 size={14} strokeWidth={2.5} />
                          </button>
                        </div>
                        {item.product.colorHex && (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block"
                              style={{ backgroundColor: item.product.colorHex }}
                            />
                            <span>{item.product.colorName || item.product.variantName}</span>
                          </div>
                        )}
                        {stockIssue && (
                          <div className="mt-2 p-2 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-[11px] text-red-700 font-bold">
                            <span className="truncate">{stockIssue.message}</span>
                            {stockIssue.outOfStock ? (
                              <button
                                type="button"
                                onClick={() => removeFromCart(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id)}
                                className="px-2 py-0.5 rounded-lg bg-red-600 text-white text-[10px] font-black shrink-0"
                              >
                                Remove
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, stockIssue.maxStock)}
                                className="px-2 py-0.5 rounded-lg bg-red-600 text-white text-[10px] font-black shrink-0"
                              >
                                Set {stockIssue.maxStock}
                              </button>
                            )}
                          </div>
                        )}
                        {(isServiceProduct(item.product) || item.product.specs?.['Scheduled Slot']) && (
                          <div className={`mt-2 p-2 rounded-xl border flex items-center justify-between gap-2 ${
                            hasConfiguredSlot(item.product)
                              ? 'bg-teal-50/90 border-teal-200'
                              : 'bg-amber-50 border-amber-300'
                          }`}>
                            <div className={`flex items-center gap-1 text-[11px] font-bold truncate ${
                              hasConfiguredSlot(item.product) ? 'text-teal-900' : 'text-amber-900'
                            }`}>
                              {item.product.specs?.['Booking Mode'] === 'instant' ? (
                                <>
                                  <Zap size={12} className="text-amber-500 fill-amber-400 shrink-0" />
                                  <span className="truncate">⚡ Instant (15–30 Min)</span>
                                </>
                              ) : hasConfiguredSlot(item.product) ? (
                                <>
                                  <Calendar size={12} className="text-teal-600 shrink-0" />
                                  <span className="truncate">{item.product.specs?.['Scheduled Slot'] || item.product.deliveryTime}</span>
                                </>
                              ) : (
                                <>
                                  <Clock size={12} className="text-amber-600 shrink-0" />
                                  <span className="truncate">Select Time Slot</span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditingServiceForSlot(item.product)}
                              className={`px-2 py-0.5 text-[10px] font-black rounded-lg text-white shrink-0 shadow-xs cursor-pointer ${
                                hasConfiguredSlot(item.product) ? 'bg-teal-600' : 'bg-amber-600'
                              }`}
                            >
                              {hasConfiguredSlot(item.product) ? 'Edit' : 'Select'}
                            </button>
                          </div>
                        )}
                        {isRxProduct(item.product) && (
                          <div className={`mt-2 p-2 rounded-xl border flex items-center justify-between gap-2 ${
                            item.product.specs?.['Prescription URL']
                              ? 'bg-emerald-50/90 border-emerald-200'
                              : item.product.requiresPrescription
                              ? 'bg-red-50 border-red-200'
                              : 'bg-amber-50 border-amber-200'
                          }`}>
                            <div className={`flex items-center gap-1 text-[11px] font-bold truncate ${
                              item.product.specs?.['Prescription URL']
                                ? 'text-emerald-900'
                                : item.product.requiresPrescription
                                ? 'text-red-900'
                                : 'text-amber-900'
                            }`}>
                              <FileText size={12} className="shrink-0" />
                              <span className="truncate">
                                {item.product.specs?.['Prescription URL']
                                  ? `✓ Rx: ${item.product.specs['Patient Name'] || 'Uploaded'}`
                                  : item.product.requiresPrescription
                                  ? 'Rx Required'
                                  : 'Optional Rx'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setPendingCheckoutAfterRx(false);
                                setEditingRxProduct(item.product);
                              }}
                              className={`px-2 py-0.5 text-[10px] font-black rounded-lg text-white shrink-0 shadow-xs cursor-pointer ${
                                item.product.specs?.['Prescription URL']
                                  ? 'bg-emerald-600'
                                  : item.product.requiresPrescription
                                  ? 'bg-red-600'
                                  : 'bg-amber-600'
                              }`}
                            >
                              {item.product.specs?.['Prescription URL'] ? 'Edit' : 'Upload Rx'}
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-end justify-between font-numbers mt-3">
                        <div className="flex items-baseline gap-1.5 leading-none">
                          <span className="text-lg font-black text-zinc-800 tracking-tighter">₹{item.product.price.toLocaleString('en-IN')}</span>
                          {item.product.originalPrice > item.product.price && (
                            <span className="text-xs text-slate-400 line-through font-semibold">₹{item.product.originalPrice.toLocaleString('en-IN')}</span>
                          )}
                        </div>

                        {/* Qty action */}
                        <div className="flex items-center bg-slate-100/80 rounded-full overflow-hidden text-xs font-black shadow-inner border border-slate-200/50">
                          <button
                            onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, item.quantity - 1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-slate-200/80 text-zinc-600 transition-colors active:scale-90"
                          >
                            <Minus size={12} strokeWidth={3} />
                          </button>
                          <span className="w-6 text-center text-zinc-800">{item.quantity}</span>
                          <button
                            type="button"
                            disabled={atMaxStock || Boolean(stockIssue?.outOfStock)}
                            onClick={() => updateQuantity(item.product.variantId ? `${item.product.id}::${item.product.variantId}` : item.product.id, item.quantity + 1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-slate-200/80 text-zinc-600 transition-colors active:scale-90 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Plus size={12} strokeWidth={3} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Mobile Coupon & Available Offers */}
            {renderCouponCard(true)}

            {/* Dynamic Free Delivery Progress (Independent for ShopIndia & Quick Instant) */}
            {shopSubtotal > 0 && (
              <FreeDeliveryProgressBar
                enabled={shopFreeEnabled}
                threshold={shopFreeThreshold}
                currentSubtotal={shopSubtotal}
                verticalLabel={quickSubtotal > 0 ? 'ShopIndia' : ''}
              />
            )}
            {quickSubtotal > 0 && (
              <FreeDeliveryProgressBar
                enabled={quickFreeEnabled}
                threshold={quickFreeThreshold}
                currentSubtotal={quickSubtotal}
                verticalLabel={shopSubtotal > 0 ? 'Quick Instant' : ''}
              />
            )}

            {/* Bill Details */}
            <div className="bg-white border border-slate-200/60 rounded-3xl p-6 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.05)] flex flex-col gap-4 font-numbers select-none">
              <span className="text-zinc-800 font-black text-xs tracking-widest uppercase font-heading border-b border-slate-100 pb-3 text-left">
                Payment Details
              </span>
              <div className="flex flex-col gap-3.5 text-xs text-slate-500 font-bold">
                <div className="flex justify-between items-center">
                  <span>{hasTraditionalOnly ? 'Product Charge (Items)' : 'Subtotal'}</span>
                  <span className="text-zinc-800 font-extrabold text-[13px]">₹{cartTotal.toLocaleString('en-IN')}</span>
                </div>
                {couponApplied && discountVal > 0 && (
                  <div className="flex justify-between items-center text-emerald-600">
                    <span>Coupon ({appliedCouponData?.code || couponCode.toUpperCase()})</span>
                    <span>- ₹{discountVal.toLocaleString('en-IN')}</span>
                  </div>
                )}
                {hasAnyTraditional ? (
                  shopFreeUnlocked ? (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800 leading-snug">
                      🎉 Free ShopIndia shipping unlocked! Platform charge &amp; estimated delivery date are calculated at Checkout.
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-[11px] font-semibold text-blue-900 leading-snug">
                      📦 Platform fee, live shipping charges &amp; estimated delivery date will be calculated at Checkout based on your delivery pincode.
                    </div>
                  )
                ) : (
                  <>
                    <div className="flex justify-between items-center">
                      <span>Delivery fee</span>
                      <span className={deliveryCharges === 0 ? 'text-[#17B169] font-black' : 'text-zinc-800'}>
                        {deliveryCharges === 0 ? 'FREE' : `₹${deliveryCharges}`}
                      </span>
                    </div>
                    {platformFee > 0 && (
                      <div className="flex justify-between items-center">
                        <span>Platform Fee</span>
                        <span className="text-zinc-800 font-bold">₹{platformFee.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                  </>
                )}
                <div className="flex justify-between items-center text-[11px] text-gray-400 font-normal">
                  <span>Taxes (GST Included)</span>
                  <span>Included</span>
                </div>
                <div className="flex justify-between items-center text-sm font-black text-zinc-900 pt-3 border-t border-slate-100 leading-none">
                  <span>{hasAnyTraditional ? 'Subtotal (Excl. Fees)' : 'Total Amount'}</span>
                  <span className="text-lg tracking-tight">₹{finalTotal.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Mobile checkout floating bar (positioned cleanly above the 64px mobile bottom nav) */}
        {cart.length > 0 && (
          <div className="fixed bottom-16 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 px-5 py-3.5 flex flex-col gap-2 z-40 select-none shadow-[0_-8px_25px_-4px_rgba(0,0,0,0.12)]">
            {isOperatingBlocked() && (
              <div
                onClick={() => setShowOperatingModal(true)}
                className="w-full py-1.5 px-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between text-[11px] font-bold text-amber-900"
              >
                <span className="flex items-center gap-1.5">
                  <Clock size={12} className="text-amber-600" />
                  Ordering paused. Tap to see resume time.
                </span>
                <span className="underline font-black text-amber-700">Details</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <div className="flex flex-col leading-none font-numbers">
                <span className="text-xs text-slate-500 font-bold uppercase tracking-wider mb-1 font-sans">
                  {hasAnyTraditional ? 'Subtotal (Excl. Fees)' : 'Total Payable'}
                </span>
                <span className="text-[22px] font-black text-zinc-900 tracking-tighter">₹{finalTotal.toLocaleString('en-IN')}</span>
              </div>
              <motion.button
                whileTap={{ scale: 0.95 }}
                disabled={hasStockIssues}
                onClick={handleCheckout}
                className={`px-7 py-3.5 ${
                  hasStockIssues
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                    : isOperatingBlocked()
                    ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-[0_4px_14px_rgba(23,177,105,0.35)]'
                    : 'bg-[#17B169] hover:bg-emerald-600 text-white shadow-[0_4px_14px_rgba(23,177,105,0.35)]'
                } active:scale-95 rounded-full text-[13px] font-black uppercase tracking-wider flex items-center gap-2 font-heading transition-all`}
              >
                <span>{hasStockIssues ? 'Fix Stock Issues' : isOperatingBlocked() ? 'Ordering Paused' : 'Proceed to Checkout'}</span>
                <ArrowRight size={16} strokeWidth={2.5} />
              </motion.button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {isMobile ? renderMobile() : renderDesktop()}
      <CheckoutDrawer 
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        subtotal={cartTotal}
        discount={discountVal}
        delivery={deliveryCharges}
        platformFee={platformFee}
        total={finalTotal}
        couponCode={couponApplied ? couponCode.toUpperCase() : undefined}
      />
      <PlatformOperatingHoursModal
        isOpen={showOperatingModal}
        onClose={() => setShowOperatingModal(false)}
        status={operatingStatus}
        vertical={currentVertical as any}
      />
      <TimeSlotWheelPickerModal
        isOpen={!!editingServiceForSlot}
        onClose={() => setEditingServiceForSlot(null)}
        serviceId={editingServiceForSlot?.id}
        serviceTitle={editingServiceForSlot?.title || ''}
        price={editingServiceForSlot?.price || 0}
        supportedBookingModes={
          editingServiceForSlot?.tags?.includes('instant_only')
            ? 'instant'
            : editingServiceForSlot?.tags?.includes('scheduled_only')
            ? 'scheduled'
            : 'both'
        }
        onConfirm={handleConfirmSlotBooking}
      />
      <PrescriptionUploadModal
        isOpen={Boolean(editingRxProduct)}
        onClose={() => {
          setEditingRxProduct(null);
          setPendingCheckoutAfterRx(false);
        }}
        productName={editingRxProduct?.title}
        isRequired={editingRxProduct?.requiresPrescription}
        onUploadSuccess={(data) => {
          if (!editingRxProduct) return;
          const updatedRxProduct: Product = {
            ...editingRxProduct,
            specs: {
              ...editingRxProduct.specs,
              'Prescription URL': data.prescriptionUrl,
              'Prescription File': data.fileName,
              'Patient Name': data.patientName,
              'Patient Age': data.patientAge || '',
              'Doctor Note': data.notes || '',
            },
          };
          updateCartItemProduct(updatedRxProduct);

          const remainingMissing = cart.find(
            item => item.product.id !== updatedRxProduct.id && isMandatoryMissingRx(item.product)
          );
          if (remainingMissing) {
            setEditingRxProduct(remainingMissing.product);
            return;
          }

          setEditingRxProduct(null);
          if (pendingCheckoutAfterRx) {
            setPendingCheckoutAfterRx(false);
            setIsCheckoutOpen(true);
          }
        }}
      />
    </>
  );
};
