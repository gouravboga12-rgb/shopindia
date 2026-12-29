import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { useProducts } from '../hooks/useProducts';
import { useCustomer } from '../context/CustomerContext';
import { useIsMobile } from '../hooks/useMediaQuery';
import { Star, ShoppingCart, Zap, ArrowLeft, Heart, Share2, MapPin, ChevronRight, ShieldCheck, Truck, RefreshCcw, Mic, Battery, Bluetooth, Cpu, Smartphone, Calendar, Wrench, CheckCircle2, Bell, Play, Loader2, AlertTriangle, Barcode, Copy, Check } from 'lucide-react';
import { requireCustomerAuth } from '../lib/customerAuth';
import { api } from '../lib/api';
import { isProductOutOfStock } from '../lib/stock';
import { TimeSlotWheelPickerModal, type SlotConfirmationData } from '../components/common/TimeSlotWheelPickerModal';
import { PrescriptionUploadModal } from '../components/common/PrescriptionUploadModal';
import { motion } from 'framer-motion';
import { groupVariantsByColor, formatVariantDisplayLabel, isLightHex } from '../lib/colorUtils';
import { EAN_VARIANT_SESSION_KEY } from '../lib/eanLookup';
import type { Product } from '../data/types';

export const ProductDetailPage: React.FC = () => {
  const { selectedProductId, addToCart, navigateTo, goBack, currentVertical, cart, userCoords, addNotification, location } = useApp();
  const { reviews, wishlist, toggleWishlist, recordView, addresses, isAuthenticated } = useCustomer();
  const isMobile = useIsMobile();
  const { products, loading } = useProducts();
  const [directProduct, setDirectProduct] = useState<Product | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [eanCopied, setEanCopied] = useState(false);
  const [isNotified, setIsNotified] = useState(false);
  const [isSlotPickerOpen, setIsSlotPickerOpen] = useState(false);
  const [rxModalProduct, setRxModalProduct] = useState<Product | null>(null);
  const [pendingBuyNowAfterRx, setPendingBuyNowAfterRx] = useState(false);

  const [checkPincode, setCheckPincode] = useState('');
  const [pincodeChecking, setPincodeChecking] = useState(false);
  const [pincodeError, setPincodeError] = useState<string | null>(null);
  const [pincodeQuote, setPincodeQuote] = useState<{
    serviceable: boolean;
    shippingFee: number;
    estimatedDeliveryDays?: string;
    etd?: string | null;
    originCity?: string;
    deliveryPincode: string;
    reason?: string;
  } | null>(null);
  const [shopFreeShipping, setShopFreeShipping] = useState<{ enabled: boolean; threshold: number }>({
    enabled: false,
    threshold: 0,
  });

  useEffect(() => {
    api.get<{ settings?: any }>('/api/orders/pricing-config')
      .then((res) => {
        if (res?.settings) {
          setShopFreeShipping({
            enabled: String(res.settings.shiprocket_free_delivery_enabled) === 'true',
            threshold: parseFloat(res.settings.shiprocket_free_threshold) || 0,
          });
        }
      })
      .catch(() => {});
  }, []);

  const cartItemCount = (cart || []).reduce((acc, item) => acc + item.quantity, 0);

  // Retrieve the selected product (fallback to direct API fetch if shared link opened directly)
  const product = products.find(p => p.id === selectedProductId) || (directProduct?.id === selectedProductId ? directProduct : undefined);

  useEffect(() => {
    setDirectProduct(null);
    if (!selectedProductId) return;
    if (!products.some(p => p.id === selectedProductId)) {
      api.get<Product>(`/api/products/${encodeURIComponent(selectedProductId)}`)
        .then((res) => {
          if (res?.id) setDirectProduct(res);
        })
        .catch(() => {});
    }
  }, [selectedProductId, products]);

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const rawVariants = Array.isArray(product?.variants) ? product.variants : [];
  const colorGroups = React.useMemo(() => groupVariantsByColor(rawVariants), [rawVariants]);
  const hasColorVariants = colorGroups.length > 0;
  const hasDistinctSizes = React.useMemo(() => {
    if (!hasColorVariants) return rawVariants.length > 0;
    return rawVariants.some((v) => {
      const cName = String(v.colorName || '').trim().toLowerCase();
      const vName = String(v.name || '').trim().toLowerCase();
      return Boolean(vName && cName && vName !== cName);
    });
  }, [rawVariants, hasColorVariants]);

  useEffect(() => {
    if (rawVariants.length > 0) {
      const pendingVariantId = typeof window !== 'undefined' ? sessionStorage.getItem(EAN_VARIANT_SESSION_KEY) : null;
      if (pendingVariantId) {
        sessionStorage.removeItem(EAN_VARIANT_SESSION_KEY);
      }
      const matched = pendingVariantId ? rawVariants.find((v) => v.id === pendingVariantId) : null;
      const def = matched || rawVariants.find((v) => v.isDefault) || rawVariants[0];
      setSelectedVariantId(def.id);
    } else {
      setSelectedVariantId(null);
    }
  }, [product?.id]);

  const activeVariant = rawVariants.find((v) => v.id === selectedVariantId) || rawVariants.find((v) => v.isDefault) || rawVariants[0] || null;
  const activeEan = activeVariant?.ean || product?.ean || null;

  const handleCopyEan = () => {
    if (!activeEan) return;
    navigator.clipboard?.writeText(activeEan).catch(() => {});
    setEanCopied(true);
    setTimeout(() => setEanCopied(false), 1800);
  };
  const activeColorGroup = React.useMemo(() => {
    if (!hasColorVariants) return null;
    const key = String(activeVariant?.colorName || '').trim().toLowerCase();
    return colorGroups.find((g) => g.key === key) || colorGroups[0] || null;
  }, [colorGroups, hasColorVariants, activeVariant?.colorName]);

  const handleSelectColor = (groupKey: string) => {
    const grp = colorGroups.find((g) => g.key === groupKey);
    if (!grp || grp.variants.length === 0) return;
    const currentSizeName = String(activeVariant?.name || '').trim().toLowerCase();
    const sameSize = hasDistinctSizes
      ? grp.variants.find((v) => String(v.name || '').trim().toLowerCase() === currentSizeName && (v.stock ?? 0) > 0) ||
        grp.variants.find((v) => String(v.name || '').trim().toLowerCase() === currentSizeName)
      : null;
    const nextVar = sameSize || grp.variants.find((v) => (v.stock ?? 0) > 0) || grp.variants[0];
    setSelectedVariantId(nextVar.id);
    setSelectedMediaIndex(0);
  };

  const effectiveProduct: Product | undefined = product
    ? activeVariant
      ? {
          ...product,
          image: activeColorGroup?.imageUrl || activeVariant.imageUrl || product.image,
          variantId: activeVariant.id,
          variantName: formatVariantDisplayLabel(activeVariant),
          colorName: activeVariant.colorName || activeColorGroup?.colorName || null,
          colorHex: activeVariant.colorHex || activeColorGroup?.colorHex || null,
          price: activeVariant.price,
          originalPrice: activeVariant.mrp || product.originalPrice,
          stock: activeVariant.stock,
          isOutOfStock: activeVariant.stock <= 0,
          weightGrams: activeVariant.weightGrams || product.weightGrams,
        }
      : product
    : undefined;

  const handleShareProduct = async () => {
    if (!product) return;
    const uniqueUrl = `${window.location.origin}/product/${encodeURIComponent(product.id)}`;
    const shareTitle = `${product.title} — ₹${Number(product.price || 0).toLocaleString('en-IN')}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: shareTitle,
          text: `Check out ${product.title} on ShopIndia:`,
          url: uniqueUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard?.writeText(uniqueUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2200);
    } catch {}
  };
  const isWishlisted = product ? wishlist.includes(product.id) : false;
  const isServices = currentVertical === 'services' || product?.vertical === 'services' || (product as any)?.type === 'hvac_service' || (product as any)?.fulfillmentType === 'hvac_service';
  const isShopProduct = Boolean(product && !isServices && product.vertical === 'shop');

  const resolvedUserPincode = React.useMemo(() => {
    if (isAuthenticated && addresses.length > 0) {
      const def = addresses.find((a) => a.isDefault) || addresses[0];
      const pin = String(def?.pincode || '').replace(/\D/g, '').slice(0, 6);
      if (/^[1-9][0-9]{5}$/.test(pin)) return pin;
    }
    const coordPin = String(userCoords?.pincode || '').replace(/\D/g, '').slice(0, 6);
    if (/^[1-9][0-9]{5}$/.test(coordPin)) return coordPin;
    return '';
  }, [isAuthenticated, addresses, userCoords?.pincode]);

  const handleCheckPincode = React.useCallback(async (rawPin?: string, targetProductId?: string) => {
    const pid = targetProductId || product?.id;
    const pin = String(rawPin !== undefined ? rawPin : checkPincode).replace(/\D/g, '').slice(0, 6);
    if (!pid) return;
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setPincodeError('Please enter a valid 6-digit Indian pincode.');
      setPincodeQuote(null);
      return;
    }

    setPincodeChecking(true);
    setPincodeError(null);
    try {
      const res: any = await api.post('/api/orders/quote', {
        items: [{ productId: pid, quantity: 1 }],
        deliveryPincode: pin,
        latitude: userCoords?.lat ?? undefined,
        longitude: userCoords?.lng ?? undefined,
      });
      const q = res?.quote;
      const st = q?.storeBreakdown?.find((s: any) => s.channel === 'traditional');
      const serviceable = Boolean(q && q.allServiceable && (!st || st.serviceable));
      setPincodeQuote({
        serviceable,
        shippingFee: Number(st?.shippingFee ?? q?.deliveryFee ?? 0),
        estimatedDeliveryDays: st?.estimatedDeliveryDays,
        etd: st?.etd || null,
        originCity: st?.originCity,
        deliveryPincode: pin,
        reason: !serviceable ? (q?.unserviceableMessage || st?.reason || `Delivery is unavailable to pincode ${pin}.`) : undefined,
      });
    } catch (err: any) {
      setPincodeError(err?.message || 'Unable to check delivery availability right now.');
      setPincodeQuote(null);
    } finally {
      setPincodeChecking(false);
    }
  }, [product?.id, checkPincode, userCoords?.lat, userCoords?.lng]);

  useEffect(() => {
    setPincodeQuote(null);
    setPincodeError(null);
    if (isShopProduct && product?.id && resolvedUserPincode) {
      setCheckPincode(resolvedUserPincode);
      void handleCheckPincode(resolvedUserPincode, product.id);
    }
  }, [product?.id, isShopProduct, resolvedUserPincode]);

  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number>(0);

  const mediaItems = React.useMemo(() => {
    if (!product) return [];
    const items: Array<{ type: 'image' | 'video'; url: string }> = [];
    const colorImgs = activeColorGroup?.images && activeColorGroup.images.length > 0
      ? activeColorGroup.images
      : (activeColorGroup?.imageUrl ? [activeColorGroup.imageUrl] : []);
    const colorVideo = activeColorGroup?.videoUrl || null;

    if (colorImgs.length > 0) {
      colorImgs.forEach(url => items.push({ type: 'image', url }));
    } else if (product.images && product.images.length > 0) {
      product.images.forEach(url => items.push({ type: 'image', url }));
    } else if (product.image) {
      items.push({ type: 'image', url: product.image });
    }
    if (colorVideo) {
      items.push({ type: 'video', url: colorVideo });
    } else if (product.videoUrl) {
      items.push({ type: 'video', url: product.videoUrl });
    }
    return items;
  }, [product?.id, product?.images, product?.image, product?.videoUrl, activeColorGroup?.key, activeColorGroup?.images, activeColorGroup?.imageUrl, activeColorGroup?.videoUrl]);

  const activeMedia = mediaItems[selectedMediaIndex] || mediaItems[0] || (product ? { type: 'image', url: product.image } : null);

  // Automatically scroll to top of page whenever a product is selected/opened and record view
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    setSelectedMediaIndex(0);
    if (product?.id) {
      recordView(product.id);
    }
  }, [selectedProductId, product?.id, recordView]);

  const needsRxUpload = (target: Product | null | undefined) => {
    if (!target) return false;
    const isRxProd = Boolean(target.requiresPrescription || (target as any).prescriptionOptional);
    if (!isRxProd) return false;
    const existing = (cart || []).find(i => i.product.id === target.id);
    return !existing?.product?.specs?.['Prescription URL'] && !target.specs?.['Prescription URL'];
  };

  const handleAddToCart = () => {
    if (!requireCustomerAuth('add this item to your cart')) return;
    if (!product) return;
    if (!effectiveProduct) return;
    if (isProductOutOfStock(effectiveProduct)) {
      alert('This product is currently out of stock.');
      return;
    }
    if (isServices) {
      setIsSlotPickerOpen(true);
      return;
    }
    if (needsRxUpload(effectiveProduct)) {
      setPendingBuyNowAfterRx(false);
      setRxModalProduct(effectiveProduct);
      return;
    }
    addToCart(effectiveProduct);
  };

  const handleBuyNow = () => {
    if (!requireCustomerAuth('buy this product')) return;
    if (effectiveProduct) {
      if (isProductOutOfStock(effectiveProduct)) {
        alert('This product is currently out of stock.');
        return;
      }
      if (isServices) {
        setIsSlotPickerOpen(true);
        return;
      }
      if (needsRxUpload(effectiveProduct)) {
        setPendingBuyNowAfterRx(true);
        setRxModalProduct(effectiveProduct);
        return;
      }
      if (addToCart(effectiveProduct)) navigateTo('cart');
    }
  };

  const handleBookNow = () => {
    if (!requireCustomerAuth('book this service')) return;
    if (product) {
      setIsSlotPickerOpen(true);
    }
  };

  const handleConfirmSlotBooking = (slotData: SlotConfirmationData) => {
    if (!product) return;
    const isInstant = slotData.mode === 'instant';
    const dateStr = isInstant ? 'Today' : (slotData.date || 'Tomorrow');
    const timeStr = isInstant ? 'Instant Match (15–30 Min ETA)' : (slotData.time || '10:00 AM');
    const formattedSlot = isInstant
      ? '⚡ Instant Match (15–30 Min ETA)'
      : `${dateStr} at ${timeStr}`;

    const bookingDetails: Product = {
      ...product,
      deliveryTime: formattedSlot,
      specs: {
        ...product.specs,
        'Scheduled Slot': formattedSlot,
        'Booking Mode': isInstant ? 'instant' : 'scheduled',
        'Selected Address ID': slotData.selectedAddressId || '',
        'Address Details': slotData.addressDetails || '',
        'Customer Phone': slotData.contactPhone || '',
        'Customer WhatsApp': slotData.whatsappPhone || '',
        'Special Notes': slotData.notes || '',
        'Service Vertical': product.subVertical === 'vehicle_service' ? 'Vehicle Services' : 'Home Services',
        'Technician': 'Certified Professional Assigned',
      },
    };
    addToCart(bookingDetails);
    setIsSlotPickerOpen(false);
    navigateTo('cart');
  };

  const handleNotifyMe = async () => {
    if (!product || isNotified) return;
    try {
      const rawBase = import.meta.env.VITE_API_URL || '';
      const base = rawBase.replace(/\/api\/?$/, '').replace(/\/$/, '');
      await fetch(`${base}/api/products/demand-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceName: product.title,
          category: product.category,
          locality: location || userCoords?.city,
          pincode: userCoords?.pincode,
          city: userCoords?.city,
          lat: userCoords?.lat,
          lng: userCoords?.lng,
        }),
      });

      setIsNotified(true);
      addNotification({
        type: 'service',
        title: 'Demand Request Registered 🔔',
        message: `We've noted your request for "${product.title}" in ${location || userCoords?.city || 'your area'}. We will notify you when coverage goes live!`,
        icon: Bell,
        color: 'text-blue-600',
        bg: 'bg-blue-50',
      });
    } catch (err) {
      console.error('Failed to register demand lead:', err);
    }
  };

  // Real live verified customer reviews matching this product
  const liveReviews = (reviews || []).filter(r =>
    r.productId === product?.id ||
    (product?.title && r.productName && r.productName.toLowerCase() === product.title.toLowerCase())
  );

  // Combine vendor-curated showcase reviews with live customer reviews
  const displayReviews = [
    ...(product?.showcaseReviews || []).map((sr: any) => ({
      name: sr.name || 'Verified Customer',
      rating: Number(sr.rating || 5),
      date: sr.date || 'Verified Buyer',
      title: sr.title || 'Verified Customer Review',
      comment: sr.comment || '',
      images: [],
      isVerified: true
    })),
    ...liveReviews.map(r => ({
      name: 'Verified Customer',
      rating: r.rating,
      date: new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      title: r.title,
      comment: r.body,
      images: r.images || [],
      isVerified: true
    }))
  ];

  // Helper to reliably classify Quick Commerce sub-verticals (Grocery vs Food vs Pharmacy)
  const resolveQuickSubVertical = (p: Product): 'grocery' | 'food' | 'pharmacy' => {
    if (p.subVertical === 'grocery' || p.subVertical === 'food' || p.subVertical === 'pharmacy') {
      return p.subVertical;
    }
    const text = `${p.category || ''} ${p.title || ''} ${p.description || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
    if (
      text.includes('pharma') ||
      text.includes('medicine') ||
      text.includes('tablet') ||
      text.includes('capsule') ||
      text.includes('syrup') ||
      text.includes('first aid') ||
      text.includes('rx') ||
      text.includes('paracetamol') ||
      text.includes('dolo') ||
      text.includes('limcee') ||
      text.includes('benadryl') ||
      text.includes('cough') ||
      text.includes('vitamin')
    ) {
      return 'pharmacy';
    }
    if (
      text.includes('food') ||
      text.includes('biryani') ||
      text.includes('briyani') ||
      text.includes('pizza') ||
      text.includes('burger') ||
      text.includes('meal') ||
      text.includes('paneer') ||
      text.includes('kitchen') ||
      text.includes('curry') ||
      text.includes('curries') ||
      text.includes('shake') ||
      text.includes('dessert') ||
      text.includes('thali') ||
      text.includes('roll') ||
      text.includes('rice') ||
      text.includes('bakery') ||
      text.includes('fast food') ||
      text.includes('tandoor') ||
      text.includes('brownie')
    ) {
      return 'food';
    }
    return 'grocery';
  };

  // Relevant recommendations: strictly isolated by vertical & sub-vertical (Grocery vs Food vs Pharmacy)
  const similarProducts = product ? (() => {
    // 1. Strict Vertical Isolation: Must be in the exact same vertical (no cross-panel contamination)
    const sameVertical = products.filter(p => p.id !== product.id && p.vertical === product.vertical);

    // 2. Strict SubVertical Isolation for Quick Shopping
    let candidatePool = sameVertical;
    if (product.vertical === 'quick') {
      const currentSub = resolveQuickSubVertical(product);
      // Strictly only products belonging to the SAME sub-vertical (Never mix Grocery, Food, or Pharmacy)
      candidatePool = sameVertical.filter(p => resolveQuickSubVertical(p) === currentSub);
    } else if (product.vertical === 'services') {
      candidatePool = sameVertical.filter(p => p.serviceType === product.serviceType || p.subVertical === product.subVertical);
    }

    // 3. Exact Category match within the isolated pool
    const sameCategory = candidatePool.filter(p =>
      (product.categoryId && p.categoryId && p.categoryId === product.categoryId) ||
      (product.category && p.category && p.category.trim().toLowerCase() === product.category.trim().toLowerCase())
    );

    // If matching category products exist, prioritize them (up to 5)
    if (sameCategory.length >= 3) {
      return sameCategory.slice(0, 5);
    }

    // If exact category has fewer than 3, supplement ONLY from the same isolated pool (e.g. only other Grocery items for Grocery)
    const combined = [...sameCategory];
    for (const p of candidatePool) {
      if (combined.length >= 5) break;
      if (!combined.some(c => c.id === p.id)) {
        combined.push(p);
      }
    }

    return combined.slice(0, 5);
  })() : [];

  // Desktop Page Layout
  const renderDesktop = () => {
    if (loading) {
      return (
        <div className="max-w-7xl mx-auto px-12 py-8 text-left">
          <div className="animate-pulse flex flex-col gap-8">
            <div className="h-4 bg-slate-200 rounded w-1/4"></div>
            <div className="grid grid-cols-5 gap-8">
              <div className="col-span-2 h-[500px] bg-slate-200 rounded-[20px]"></div>
              <div className="col-span-3 flex flex-col gap-4">
                <div className="h-10 bg-slate-200 rounded w-3/4"></div>
                <div className="h-6 bg-slate-200 rounded w-1/2"></div>
                <div className="h-20 bg-slate-200 rounded w-full mt-4"></div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (!product) {
      return (
        <div className="max-w-7xl mx-auto px-12 py-20 text-center">
          <h2 className="text-2xl font-bold text-brand-slate">Product not found</h2>
          <button onClick={() => navigateTo('home')} className="mt-4 px-6 py-2 bg-brand-blue text-white rounded-full">Return Home</button>
        </div>
      );
    }

    return (
      <div className="max-w-7xl mx-auto px-12 py-8 text-left select-none text-brand-graphite font-sans">
        {/* Navigation Bar for Desktop & Tablet */}
        <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
          <button
            onClick={goBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all active:scale-95 cursor-pointer shadow-2xs"
            title="Go back to recent page"
          >
            <ArrowLeft size={16} strokeWidth={2.5} />
            <span>Back to {currentVertical === 'quick' ? 'Quick Shopping' : currentVertical === 'services' ? 'Services' : 'ShopIndia'}</span>
          </button>

          {/* Breadcrumbs */}
          <div className="flex items-center gap-2 text-xs text-slate-500 font-bold font-heading uppercase tracking-wider">
            <button onClick={() => navigateTo('home')} className="hover:text-blue-600 hover:underline transition-colors cursor-pointer">Home</button>
            <ChevronRight size={13} className="text-slate-400 shrink-0" />
            <button onClick={() => navigateTo('search')} className="hover:text-blue-600 hover:underline capitalize transition-colors cursor-pointer">{isServices ? 'Services' : product.vertical} Catalog</button>
            <ChevronRight size={13} className="text-slate-400 shrink-0" />
            <span className="text-slate-900 font-black truncate max-w-xs">{product.title}</span>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-8">
          {/* Left Column: Image & Checkout Buttons (Span 2) */}
          <div className="col-span-2 flex flex-col gap-5">
            <div className="border rounded-[20px] p-6 aspect-square flex items-center justify-center relative bg-white border-brand-border shadow-premium overflow-hidden">
              {/* Floating Wishlist Heart & Share Link */}
              <div className="absolute top-4 right-4 flex items-center gap-2 z-20">
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={handleShareProduct}
                  title="Share unique product link"
                  className="p-2.5 rounded-full bg-white text-zinc-600 hover:text-brand-blue shadow-soft border border-brand-border transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Share2 size={16} />
                  {linkCopied && <span className="text-[10px] font-bold text-emerald-600 pr-0.5">Copied!</span>}
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.85 }}
                  onClick={() => product && toggleWishlist(product.id)}
                  className="p-2.5 rounded-full bg-white text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors cursor-pointer"
                >
                  <Heart size={16} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                </motion.button>
              </div>

              {activeMedia?.type === 'video' ? (
                <video
                  src={activeMedia.url}
                  controls
                  autoPlay
                  muted
                  playsInline
                  className="max-h-full max-w-full rounded-xl object-contain z-10"
                />
              ) : (
                <img src={activeMedia?.url || product.image} alt={product.title} className="max-h-full max-w-full object-contain rounded" />
              )}
            </div>

            {/* Media Thumbnails Gallery (Multiple Photos + Video) */}
            {mediaItems.length > 1 && (
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-thin">
                {mediaItems.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedMediaIndex(idx)}
                    className={`relative w-16 h-16 rounded-xl border-2 overflow-hidden bg-white shrink-0 transition-all cursor-pointer ${
                      selectedMediaIndex === idx
                        ? 'border-brand-blue shadow-md scale-105'
                        : 'border-slate-200 hover:border-slate-300 opacity-70 hover:opacity-100'
                    }`}
                  >
                    {item.type === 'video' ? (
                      <div className="w-full h-full bg-slate-900 flex flex-col items-center justify-center text-white relative">
                        <Play size={18} className="fill-white" />
                        <span className="text-[9px] font-bold mt-0.5">Video</span>
                      </div>
                    ) : (
                      <img src={item.url} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* CTA action buttons (16px curved) */}
            {product.isOutOfStock || (product.stock !== undefined && product.stock <= 0) ? (
              <div className="w-full py-3.5 rounded-button bg-gray-100 text-gray-400 flex items-center justify-center gap-2 text-sm font-black uppercase tracking-wider select-none font-heading border border-gray-200 cursor-not-allowed">
                <span>{isServices ? 'Currently Unavailable' : 'Out of Stock'}</span>
              </div>
            ) : isServices ? (
              product.isServiceAvailable === false ? (
                <div className="w-full space-y-2.5">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-semibold flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Service Not Available in Your Locality Yet</span>
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    onClick={handleNotifyMe}
                    className={`w-full py-4 rounded-button text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-premium cursor-pointer transition-all ${isNotified
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                        : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white'
                      }`}
                  >
                    <Bell size={16} className={isNotified ? 'fill-emerald-600' : ''} />
                    <span>{isNotified ? 'Notification Set ✓' : 'Notify Me When Available'}</span>
                  </motion.button>
                </div>
              ) : (
                <div className="w-full">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    onClick={handleBookNow}
                    className="w-full py-4 rounded-button bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-center gap-2.5 shadow-premium transition-all uppercase tracking-wider font-black text-sm font-heading cursor-pointer"
                  >
                    <Calendar size={18} />
                    <span>Book Service Now</span>
                  </motion.button>
                </div>
              )
            ) : (
              <div className="grid grid-cols-2 gap-3 text-xs font-extrabold select-none font-heading">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={handleAddToCart}
                  className="w-full py-3.5 rounded-button bg-brand-orange hover:bg-orange-655 text-white flex items-center justify-center gap-2 shadow-premium transition-all uppercase tracking-wider font-black"
                >
                  <ShoppingCart size={16} />
                  <span>Add to Cart</span>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={handleBuyNow}
                  className="w-full py-3.5 rounded-button bg-brand-blue hover:bg-blue-600 text-white flex items-center justify-center gap-2 shadow-premium transition-all uppercase tracking-wider font-black"
                >
                  <Zap size={16} />
                  <span>Buy Now</span>
                </motion.button>
              </div>
            )}
          </div>

          {/* Right Column: Info details (Span 3) */}
          <div className="col-span-3 flex flex-col gap-6">
            <div>
              <h1 className="text-lg font-bold leading-relaxed mb-2.5 font-heading text-brand-graphite">
                {product.title}
              </h1>
              <div className="flex items-center gap-2 mb-3 leading-none">
                <div className="flex items-center gap-0.5 bg-brand-green text-white font-extrabold text-xs px-2 py-0.5 rounded shadow-soft font-numbers">
                  <span>{product.rating}</span>
                  <Star size={10} className="fill-white text-white" />
                </div>
                <span className="text-xs text-brand-slate font-bold font-numbers">
                  ({product.ratingCount.toLocaleString('en-IN')} {isServices ? 'Verified Service Reviews' : 'Customer Reviews'})
                </span>
              </div>
            </div>

            {/* Price Details */}
            <div className="flex items-baseline gap-3 border-b border-brand-border/10 pb-5 leading-none font-numbers">
              <span className="text-2xl font-black text-brand-graphite">₹{(effectiveProduct?.price ?? product.price).toLocaleString('en-IN')}</span>
              {(effectiveProduct?.originalPrice ?? product.originalPrice) > (effectiveProduct?.price ?? product.price) && (
                <>
                  <span className="text-sm text-brand-slate line-through">₹{(effectiveProduct?.originalPrice ?? product.originalPrice).toLocaleString('en-IN')}</span>
                  <span className="text-sm font-black text-brand-orange uppercase tracking-wider">
                    {Math.round((((effectiveProduct?.originalPrice ?? product.originalPrice) - (effectiveProduct?.price ?? product.price)) / (effectiveProduct?.originalPrice ?? product.originalPrice)) * 100)}% off
                  </span>
                </>
              )}
            </div>

            {rawVariants.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                {hasColorVariants && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Color: <span className="text-brand-blue normal-case font-extrabold">{activeColorGroup?.colorName}</span>
                      </span>
                      {!hasDistinctSizes && activeVariant && (
                        <span className={`text-[11px] font-bold ${activeVariant.stock > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {colorGroups.map((grp) => {
                        const isSel = grp.key === activeColorGroup?.key;
                        const isOos = grp.totalStock <= 0;
                        const checkColor = isLightHex(grp.colorHex) ? '#0f172a' : '#ffffff';
                        return (
                          <button
                            key={grp.key}
                            type="button"
                            onClick={() => handleSelectColor(grp.key)}
                            className="flex flex-col items-center gap-1 cursor-pointer group"
                          >
                            <span
                              className={`relative w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center transition-all ${
                                isSel ? 'ring-2 ring-offset-2 ring-brand-blue scale-105' : 'hover:scale-105'
                              } ${isOos ? 'opacity-50' : ''}`}
                              style={{ backgroundColor: grp.colorHex }}
                            >
                              {isSel && !isOos && (
                                <span style={{ color: checkColor }} className="text-xs font-black leading-none">✓</span>
                              )}
                              {isOos && (
                                <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                  <span className="w-9 h-[2px] bg-red-600 -rotate-45 block" />
                                </span>
                              )}
                            </span>
                            <span className={`text-[10.5px] max-w-[74px] truncate ${isSel ? 'font-extrabold text-slate-900' : 'font-medium text-slate-500'}`}>
                              {grp.colorName}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(!hasColorVariants || hasDistinctSizes) && (
                  <div className={`space-y-2 ${hasColorVariants ? 'pt-2.5 border-t border-slate-200' : ''}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-700">Select Pack / Size</span>
                      {activeVariant && (
                        <span className={`text-[11px] font-bold ${activeVariant.stock > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(hasColorVariants && activeColorGroup ? activeColorGroup.variants : rawVariants).map((v) => {
                        const isSel = v.id === activeVariant?.id;
                        const vOut = (v.stock ?? 0) <= 0;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setSelectedVariantId(v.id)}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                              isSel
                                ? vOut
                                  ? 'bg-red-600 text-white border-red-600 shadow-xs'
                                  : 'bg-brand-blue text-white border-brand-blue shadow-xs'
                                : vOut
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                                  : 'bg-white text-slate-800 border-slate-200 hover:border-brand-blue'
                            }`}
                          >
                            {v.name} • ₹{Number(v.price).toLocaleString('en-IN')}{vOut ? ' (Out of Stock)' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Live Pincode Availability, ETA & Shipping Price Checker (ShopIndia only) */}
            {isShopProduct && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-brand-graphite flex items-center gap-1.5 font-heading">
                    <Truck size={14} className="text-brand-blue" />
                    <span>Check Delivery &amp; Shipping</span>
                  </span>
                  {resolvedUserPincode && (
                    <span className="text-[11px] font-bold text-slate-500">
                      Detected: {resolvedUserPincode}
                    </span>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={checkPincode}
                    onChange={(e) => setCheckPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCheckPincode();
                      }
                    }}
                    placeholder="Enter 6-digit delivery pincode"
                    className="flex-1 px-3 py-2 text-xs font-bold font-numbers bg-white border border-slate-200 rounded-xl outline-none focus:border-brand-blue"
                  />
                  <button
                    type="button"
                    disabled={pincodeChecking}
                    onClick={() => void handleCheckPincode()}
                    className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                  >
                    {pincodeChecking ? <Loader2 size={13} className="animate-spin" /> : null}
                    <span>{pincodeChecking ? 'Checking...' : 'Check'}</span>
                  </button>
                </div>

                {pincodeError && (
                  <p className="text-xs font-bold text-red-600 flex items-center gap-1.5">
                    <AlertTriangle size={13} className="shrink-0" />
                    <span>{pincodeError}</span>
                  </p>
                )}

                {pincodeQuote && !pincodeChecking && (
                  pincodeQuote.serviceable ? (
                    <div className="p-3 rounded-xl bg-emerald-50/90 border border-emerald-200 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2 font-extrabold text-emerald-900">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                          <span>Deliverable to {pincodeQuote.deliveryPincode}</span>
                        </span>
                        <span className="font-numbers font-black text-emerald-800">
                          Shipping: {pincodeQuote.shippingFee === 0 ? 'FREE' : `₹${pincodeQuote.shippingFee}`}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold text-emerald-800">
                        {(() => {
                          const minDays = parseInt(String(pincodeQuote.estimatedDeliveryDays || '3').match(/\d+/)?.[0] || '3', 10);
                          if (minDays === 0) return '⚡ Estimated Same-Day Delivery';
                          if (minDays === 1) return '🚀 Estimated Delivery Tomorrow (1 Day)';
                          return `🚚 Estimated Delivery in ${pincodeQuote.estimatedDeliveryDays || '3-4'} Days${pincodeQuote.etd ? ` (by ${pincodeQuote.etd})` : ''}`;
                        })()}
                      </p>
                      <p className="text-[10.5px] text-emerald-700/90 font-semibold">
                        {pincodeQuote.originCity ? `Dispatched from ${pincodeQuote.originCity} • ` : ''}Live rate matches your Checkout bill.
                      </p>
                      {shopFreeShipping.enabled && shopFreeShipping.threshold > 0 && (
                        <p className="text-[11px] font-bold text-emerald-800 pt-0.5">
                          {pincodeQuote.shippingFee === 0 || (product && product.price >= shopFreeShipping.threshold)
                            ? '🎉 Qualifies for Free ShopIndia Shipping!'
                            : `💡 Free ShopIndia shipping on orders above ₹${shopFreeShipping.threshold.toLocaleString('en-IN')}`}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5 text-red-600" />
                      <span>{pincodeQuote.reason || `Delivery is unavailable to pincode ${pincodeQuote.deliveryPincode}.`}</span>
                    </div>
                  )
                )}
              </div>
            )}

            {/* Product Description */}
            {(product.description || activeEan) && (
              <div className="py-4 border-t border-brand-border/20 flex flex-col gap-2.5 text-left">
                <span className="font-black text-xs uppercase tracking-widest font-heading text-brand-graphite">
                  About this {isServices ? 'Service' : 'Item'}
                </span>
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/60 shadow-2xs space-y-3">
                  {product.description && (
                    <p className="text-xs text-brand-slate font-medium leading-relaxed whitespace-pre-line">
                      {product.description}
                    </p>
                  )}
                  {activeEan && (
                    <div className={`flex items-center justify-between gap-2 text-xs ${product.description ? 'pt-2.5 border-t border-slate-200/70' : ''}`}>
                      <div className="flex items-center gap-2">
                        <Barcode size={15} className="text-slate-600 shrink-0" />
                        <span className="font-bold text-slate-600">EAN Number:</span>
                        <span className="font-numbers font-black text-slate-900 tracking-wide">{activeEan}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyEan}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-400 text-[11px] font-bold text-slate-700 cursor-pointer"
                      >
                        {eanCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                        <span>{eanCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Specs tables (20px curves) */}
            {product.specs && Object.keys(product.specs).length > 0 && (
              <div className="flex flex-col gap-3">
                <span className="font-black text-xs uppercase tracking-widest font-heading text-brand-graphite">
                  {isServices ? 'Service Inclusions & Scope' : 'Specifications & Features'}
                </span>
                <div className="border border-brand-border rounded-card overflow-hidden text-xs shadow-soft">
                  {Object.entries(product.specs).map(([key, val], idx) => (
                    <div key={key} className={`grid grid-cols-3 p-3 text-left ${idx % 2 === 0 ? 'bg-slate-50/50' : 'bg-white'
                      } border-b border-brand-border last:border-0`}>
                      <span className="font-extrabold text-brand-slate">{key}</span>
                      <span className="col-span-2 font-bold text-brand-graphite">{val}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Reviews list */}
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs uppercase tracking-widest font-heading text-brand-graphite">
                  {isServices ? 'Ratings & Service Feedback' : 'Ratings & Customer Reviews'}
                </span>
                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 size={13} /> {displayReviews.length} Verified Reviews
                </span>
              </div>
              <div className="flex flex-col gap-3">
                {displayReviews.length === 0 ? (
                  <div className="p-6 border border-brand-border/80 rounded-2xl text-center bg-slate-50/50">
                    <p className="text-xs font-bold text-brand-graphite">No verified reviews for this {isServices ? 'service' : 'product'} yet.</p>
                    <p className="text-[11px] text-brand-slate mt-1">Verified customers who booked or ordered this item can submit feedback from their account.</p>
                  </div>
                ) : (
                  displayReviews.map((rev, i) => (
                    <div key={i} className="p-4 sm:p-5 border border-brand-border rounded-2xl text-left shadow-soft bg-white">
                      <div className="flex justify-between items-center mb-2 leading-none font-heading">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-xs text-brand-graphite">{rev.name}</span>
                          {rev.isVerified && (
                            <span className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full font-bold border border-emerald-200/60 flex items-center gap-0.5">
                              <CheckCircle2 size={10} /> Verified
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-brand-slate font-bold font-numbers">{rev.date}</span>
                      </div>
                      <div className="flex items-center gap-2 mb-2">
                        <div className="flex gap-0.5 text-[#ffe500]">
                          {Array.from({ length: rev.rating }).map((_, idx) => (
                            <Star key={idx} size={12} className="fill-brand-orange text-brand-orange" />
                          ))}
                        </div>
                        {rev.title && <span className="text-xs font-extrabold text-brand-graphite">{rev.title}</span>}
                      </div>
                      <p className="text-xs text-brand-slate font-medium leading-relaxed bg-slate-50/50 p-2.5 rounded-xl border border-slate-100/80">{rev.comment}</p>
                      {rev.images && rev.images.length > 0 && (
                        <div className="flex gap-2 mt-2.5 flex-wrap">
                          {rev.images.map((img, idx) => (
                            <img key={idx} src={img} alt="review attachment" className="w-14 h-14 rounded-xl object-cover border border-slate-200 shadow-sm" />
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Recommended Products */}
        {similarProducts.length > 0 && (
          <div className="mt-16 pt-10 border-t border-brand-border/20">
            <h2 className="text-xl font-bold mb-6 font-heading text-brand-graphite">
              {isServices ? 'Recommended Services' : 'Recommended for you'}
            </h2>
            <div className="grid grid-cols-5 gap-5">
              {similarProducts.map((p) => {
                const pDiscount = Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100);
                const pOutOfStock = isProductOutOfStock(p);
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      navigateTo('detail', p.id);
                    }}
                    className="border rounded-xl flex flex-col group cursor-pointer hover:shadow-hover-lift transition-all duration-300 overflow-hidden bg-white border-brand-border/60 hover:border-brand-blue/30"
                  >
                    <div className="w-full aspect-square flex items-center justify-center p-4 bg-white relative">
                      <img src={p.image} alt={p.title} className={`max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300 ${pOutOfStock ? 'opacity-50 grayscale-[35%]' : ''}`} />
                      {pOutOfStock ? (
                        <span className="absolute top-2 left-2 bg-red-600 text-white text-[9.5px] font-black px-2 py-0.5 rounded shadow-sm uppercase tracking-wider">
                          Out of Stock
                        </span>
                      ) : pDiscount > 0 ? (
                        <span className="absolute top-2 left-2 bg-[#ECFDF5] border border-brand-green/10 text-brand-green text-[10px] font-black px-1.5 py-0.5 rounded shadow-sm font-numbers uppercase tracking-wider">
                          {pDiscount}% OFF
                        </span>
                      ) : null}
                    </div>
                    <div className="p-4 flex flex-col flex-grow">
                      <h3 className="text-xs font-bold line-clamp-2 leading-relaxed mb-2 font-heading text-brand-graphite group-hover:text-brand-blue">
                        {p.title}
                      </h3>
                      <div className="mt-auto flex flex-col font-numbers">
                        <span className={`text-sm font-black ${isServices ? 'text-white' : 'text-brand-graphite'}`}>₹{p.price.toLocaleString('en-IN')}</span>
                        {p.originalPrice > p.price && (
                          <span className="text-[10px] text-brand-slate line-through mt-0.5">₹{p.originalPrice.toLocaleString('en-IN')}</span>
                        )}
                      </div>

                      {/* Add to Cart & Buy Now Action Buttons */}
                      {pOutOfStock ? (
                        <div className="mt-3 pt-2.5 border-t border-brand-border/40">
                          <button
                            type="button"
                            disabled
                            onClick={(e) => e.stopPropagation()}
                            className="w-full py-1.5 px-2 rounded-lg bg-slate-100 border border-red-200 text-red-600 font-extrabold text-[11px] uppercase tracking-wider cursor-not-allowed"
                          >
                            Out of Stock
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5 mt-3 pt-2.5 border-t border-brand-border/40">
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (p.vertical === 'services' || (p as any).type === 'hvac_service' || (p as any).fulfillmentType === 'hvac_service') {
                                navigateTo('detail', p.id);
                                return;
                              }
                              if (needsRxUpload(p)) {
                                setPendingBuyNowAfterRx(false);
                                setRxModalProduct(p);
                                return;
                              }
                              addToCart(p);
                            }}
                            className="py-1.5 px-1.5 rounded-lg bg-orange-50 hover:bg-orange-100 border border-brand-orange/30 text-brand-orange font-extrabold text-[11px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                            title="Add to Cart"
                          >
                            <ShoppingCart size={11} className="text-brand-orange shrink-0" />
                            <span>Add</span>
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (p.vertical === 'services' || (p as any).type === 'hvac_service' || (p as any).fulfillmentType === 'hvac_service') {
                                navigateTo('detail', p.id);
                                return;
                              }
                              if (!requireCustomerAuth('buy this product')) return;
                              if (needsRxUpload(p)) {
                                setPendingBuyNowAfterRx(true);
                                setRxModalProduct(p);
                                return;
                              }
                              if (addToCart(p)) navigateTo('cart');
                            }}
                            className="py-1.5 px-1.5 rounded-lg bg-brand-blue hover:bg-blue-700 text-white font-extrabold text-[11px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                            title="Buy Now"
                          >
                            <Zap size={11} className="fill-amber-400 text-amber-400 shrink-0" />
                            <span>Buy Now</span>
                          </motion.button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Mobile Page Layout
  const renderMobile = () => {
    if (loading) {
      return (
        <div className="pb-24 bg-white animate-pulse">
          <div className="w-full aspect-square bg-slate-200"></div>
          <div className="p-4 flex flex-col gap-3">
            <div className="h-8 bg-slate-200 rounded w-3/4"></div>
            <div className="h-6 bg-slate-200 rounded w-1/2"></div>
            <div className="h-16 bg-slate-200 rounded w-full mt-2"></div>
          </div>
        </div>
      );
    }

    if (!product) {
      return (
        <div className="py-20 text-center">
          <h2 className="text-xl font-bold text-brand-slate">Product not found</h2>
          <button onClick={() => navigateTo('home')} className="mt-4 px-6 py-2 bg-brand-blue text-white rounded-full">Return Home</button>
        </div>
      );
    }

    return (
      <div className="w-full flex flex-col bg-white min-h-screen text-left pb-36 select-none text-brand-graphite font-sans selection:bg-brand-blue/20">
        {/* Navigation header row */}
        <div className="px-4 py-3.5 sticky top-0 z-30 flex items-center justify-between border-b bg-white/80 backdrop-blur-xl border-slate-200/60 text-brand-graphite shadow-[0_4px_20px_-10px_rgba(0,0,0,0.05)]">
          <button
            onClick={goBack}
            className="w-9 h-9 rounded-full flex items-center justify-center transition-colors active:scale-95 bg-slate-100 hover:bg-slate-200 text-zinc-700"
          >
            <ArrowLeft size={18} strokeWidth={2.5} className="text-zinc-700" />
          </button>
          <span className="font-extrabold text-xs tracking-wider font-heading uppercase text-zinc-800">
            {isServices ? 'Service Details' : 'Product Details'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => product && toggleWishlist(product.id)}
              className="w-9 h-9 rounded-full flex items-center justify-center transition-colors active:scale-95 bg-slate-100 hover:bg-slate-200 text-zinc-700 cursor-pointer"
            >
              <Heart size={16} strokeWidth={2.5} className={isWishlisted ? "fill-brand-red text-brand-red" : "text-zinc-700"} />
            </button>
            <button
              onClick={() => navigateTo('cart')}
              className="w-9 h-9 rounded-full flex items-center justify-center transition-colors active:scale-95 bg-slate-100 hover:bg-slate-200 text-zinc-700 relative cursor-pointer"
            >
              <ShoppingCart size={16} strokeWidth={2.2} className="text-zinc-700" />
              {cartItemCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-black text-white font-numbers shadow-sm border-2 border-white">
                  {cartItemCount}
                </span>
              )}
            </button>
            <button
              onClick={handleShareProduct}
              title="Share product link"
              className="w-9 h-9 rounded-full flex items-center justify-center transition-colors active:scale-95 bg-slate-100 hover:bg-slate-200 text-zinc-700 cursor-pointer relative"
            >
              <Share2 size={16} strokeWidth={2.5} className="text-zinc-700" />
              {linkCopied && (
                <span className="absolute -bottom-6 right-0 bg-emerald-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap shadow">
                  Copied!
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Large picture / Video Player */}
        <div className="w-full aspect-square sm:aspect-[4/3] flex items-center justify-center p-6 border-b relative overflow-hidden bg-gradient-to-b from-slate-50 via-white to-slate-50/40 border-slate-200/60">
          <div className="absolute inset-0 bg-brand-blue/5 blur-3xl rounded-full scale-150 opacity-40 mix-blend-multiply"></div>

          {activeMedia?.type === 'video' ? (
            <video
              src={activeMedia.url}
              controls
              autoPlay
              muted
              playsInline
              className="max-h-full max-w-full rounded-2xl object-contain z-10"
            />
          ) : (
            <img
              src={activeMedia?.url || product.image}
              alt={product.title}
              className="max-h-full max-w-full object-contain drop-shadow-[0_16px_32px_rgba(0,0,0,0.12)] z-10 transition-transform duration-500 ease-out hover:scale-[1.03]"
            />
          )}
        </div>

        {/* Mobile Media Thumbnails Gallery */}
        {mediaItems.length > 1 && (
          <div className="flex items-center gap-2 px-5 py-2.5 overflow-x-auto bg-white border-b border-slate-100">
            {mediaItems.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedMediaIndex(idx)}
                className={`relative w-14 h-14 rounded-xl border-2 overflow-hidden bg-white shrink-0 transition-all ${
                  selectedMediaIndex === idx
                    ? 'border-brand-blue shadow-sm scale-105'
                    : 'border-slate-200 opacity-60'
                }`}
              >
                {item.type === 'video' ? (
                  <div className="w-full h-full bg-slate-900 flex flex-col items-center justify-center text-white">
                    <Play size={14} className="fill-white" />
                    <span className="text-[8px] font-bold">Video</span>
                  </div>
                ) : (
                  <img src={item.url} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Product / Service details */}
        <div className="p-5 flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <h1 className="text-[17px] font-extrabold leading-snug tracking-tight font-heading text-brand-graphite">{product.title}</h1>
            <div className="flex items-center gap-2.5 leading-none">
              <div className="flex items-center justify-center gap-0.5 bg-[#17B169] text-white font-black text-xs px-2 py-0.5 rounded-[5px] font-numbers shadow-[0_2px_8px_rgba(23,177,105,0.25)]">
                <span>{product.rating}</span>
                <Star size={9} className="fill-white text-white" />
              </div>
              <span className="text-xs text-slate-500 font-bold font-numbers tracking-tight">({product.ratingCount.toLocaleString('en-IN')} Reviews)</span>
            </div>
          </div>

          {/* Pricing detail */}
          <div className="flex items-end gap-2.5 border-b border-slate-200/60 pb-6 leading-none font-numbers">
            <span className="text-3xl font-black text-brand-graphite tracking-tighter">₹{(effectiveProduct?.price ?? product.price).toLocaleString('en-IN')}</span>
            {(effectiveProduct?.originalPrice ?? product.originalPrice) > (effectiveProduct?.price ?? product.price) && (
              <>
                <span className="text-[13px] text-slate-400 line-through mb-1 font-semibold">₹{(effectiveProduct?.originalPrice ?? product.originalPrice).toLocaleString('en-IN')}</span>
                <span className="text-xs font-black text-brand-orange uppercase tracking-widest mb-1.5 bg-orange-50 px-1.5 py-0.5 rounded text-orange-600">
                  {Math.round((((effectiveProduct?.originalPrice ?? product.originalPrice) - (effectiveProduct?.price ?? product.price)) / (effectiveProduct?.originalPrice ?? product.originalPrice)) * 100)}% OFF
                </span>
              </>
            )}
          </div>

          {rawVariants.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
              {hasColorVariants && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Color: <span className="text-brand-blue normal-case font-extrabold">{activeColorGroup?.colorName}</span>
                    </span>
                    {!hasDistinctSizes && activeVariant && (
                      <span className={`text-[11px] font-bold ${activeVariant.stock > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {colorGroups.map((grp) => {
                      const isSel = grp.key === activeColorGroup?.key;
                      const isOos = grp.totalStock <= 0;
                      const checkColor = isLightHex(grp.colorHex) ? '#0f172a' : '#ffffff';
                      return (
                        <button
                          key={grp.key}
                          type="button"
                          onClick={() => handleSelectColor(grp.key)}
                          className="flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <span
                            className={`relative w-9 h-9 rounded-full border border-slate-300 flex items-center justify-center transition-all ${
                              isSel ? 'ring-2 ring-offset-2 ring-brand-blue scale-105' : ''
                            } ${isOos ? 'opacity-50' : ''}`}
                            style={{ backgroundColor: grp.colorHex }}
                          >
                            {isSel && !isOos && (
                              <span style={{ color: checkColor }} className="text-xs font-black leading-none">✓</span>
                            )}
                            {isOos && (
                              <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                <span className="w-9 h-[2px] bg-red-600 -rotate-45 block" />
                              </span>
                            )}
                          </span>
                          <span className={`text-[10.5px] max-w-[74px] truncate ${isSel ? 'font-extrabold text-slate-900' : 'font-medium text-slate-500'}`}>
                            {grp.colorName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(!hasColorVariants || hasDistinctSizes) && (
                <div className={`space-y-2 ${hasColorVariants ? 'pt-2.5 border-t border-slate-200' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-700">Select Pack / Size</span>
                    {activeVariant && (
                      <span className={`text-[11px] font-bold ${activeVariant.stock > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(hasColorVariants && activeColorGroup ? activeColorGroup.variants : rawVariants).map((v) => {
                      const isSel = v.id === activeVariant?.id;
                      const vOut = (v.stock ?? 0) <= 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVariantId(v.id)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                            isSel
                              ? vOut
                                ? 'bg-red-600 text-white border-red-600 shadow-xs'
                                : 'bg-brand-blue text-white border-brand-blue shadow-xs'
                              : vOut
                                ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                                : 'bg-white text-slate-800 border-slate-200 hover:border-brand-blue'
                          }`}
                        >
                          {v.name} • ₹{Number(v.price).toLocaleString('en-IN')}{vOut ? ' (Out)' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mobile Live Pincode Availability, ETA & Shipping Checker (ShopIndia only) */}
          {isShopProduct && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-brand-graphite flex items-center gap-1.5 font-heading">
                  <Truck size={13} className="text-brand-blue" />
                  <span>Check Delivery &amp; Shipping</span>
                </span>
                {resolvedUserPincode && (
                  <span className="text-[10.5px] font-bold text-slate-500">Pin: {resolvedUserPincode}</span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={checkPincode}
                  onChange={(e) => setCheckPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit pincode"
                  className="flex-1 px-3 py-2 text-xs font-bold font-numbers bg-white border border-slate-200 rounded-xl outline-none focus:border-brand-blue"
                />
                <button
                  type="button"
                  disabled={pincodeChecking}
                  onClick={() => void handleCheckPincode()}
                  className="px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-black uppercase tracking-wider disabled:opacity-60 flex items-center gap-1"
                >
                  {pincodeChecking ? <Loader2 size={12} className="animate-spin" /> : null}
                  <span>{pincodeChecking ? '...' : 'Check'}</span>
                </button>
              </div>
              {pincodeError && (
                <p className="text-[11px] font-bold text-red-600">{pincodeError}</p>
              )}
              {pincodeQuote && !pincodeChecking && (
                pincodeQuote.serviceable ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] space-y-1">
                    <div className="flex items-center justify-between font-extrabold text-emerald-900">
                      <span>✓ Deliverable to {pincodeQuote.deliveryPincode}</span>
                      <span className="font-numbers font-black">
                        Shipping: {pincodeQuote.shippingFee === 0 ? 'FREE' : `₹${pincodeQuote.shippingFee}`}
                      </span>
                    </div>
                    <p className="font-bold text-emerald-800">
                      {(() => {
                        const minDays = parseInt(String(pincodeQuote.estimatedDeliveryDays || '3').match(/\d+/)?.[0] || '3', 10);
                        if (minDays === 0) return '⚡ Estimated Same-Day Delivery';
                        if (minDays === 1) return '🚀 Estimated Delivery Tomorrow (1 Day)';
                        return `🚚 Delivery in ${pincodeQuote.estimatedDeliveryDays || '3-4'} Days${pincodeQuote.etd ? ` (by ${pincodeQuote.etd})` : ''}`;
                      })()}
                    </p>
                    {shopFreeShipping.enabled && shopFreeShipping.threshold > 0 && (
                      <p className="text-[10.5px] font-bold text-emerald-800">
                        {pincodeQuote.shippingFee === 0 || (product && product.price >= shopFreeShipping.threshold)
                          ? '🎉 Qualifies for Free ShopIndia Shipping!'
                          : `💡 Free shipping above ₹${shopFreeShipping.threshold.toLocaleString('en-IN')}`}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[11px] font-bold text-red-700">
                    {pincodeQuote.reason || `Delivery is unavailable to pincode ${pincodeQuote.deliveryPincode}.`}
                  </div>
                )
              )}
            </div>
          )}

          {/* Product Description */}
          {(product.description || activeEan) && (
            <div className="flex flex-col gap-2 py-2 text-left">
              <span className="text-xs uppercase font-black tracking-widest text-slate-400 font-heading">
                About this {isServices ? 'Service' : 'Item'}
              </span>
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/50 space-y-2.5">
                {product.description && (
                  <p className="text-xs text-slate-600 font-medium leading-relaxed whitespace-pre-line">
                    {product.description}
                  </p>
                )}
                {activeEan && (
                  <div className={`flex items-center justify-between gap-2 text-xs ${product.description ? 'pt-2 border-t border-slate-200/70' : ''}`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <Barcode size={15} className="text-slate-600 shrink-0" />
                      <span className="font-bold text-slate-600 shrink-0">EAN Number:</span>
                      <span className="font-numbers font-black text-slate-900 tracking-wide truncate">{activeEan}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyEan}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 shrink-0 cursor-pointer"
                    >
                      {eanCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      <span>{eanCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Key Specs / Service Inclusions */}
          {product.specs && Object.keys(product.specs).length > 0 && (
            <div className="flex flex-col gap-3 mt-1">
              <span className="text-xs uppercase font-black tracking-widest text-slate-400 font-heading">
                {isServices ? 'Service Inclusions & Details' : 'Key Specifications'}
              </span>
              <div className="flex flex-col gap-2.5">
                {Object.entries(product.specs).map(([key, val]) => {
                  const keyLower = key.toLowerCase();
                  let Icon = Zap;
                  if (keyLower.includes('mic') || keyLower.includes('audio')) Icon = Mic;
                  else if (keyLower.includes('battery') || keyLower.includes('power')) Icon = Battery;
                  else if (keyLower.includes('connect') || keyLower.includes('bluetooth')) Icon = Bluetooth;
                  else if (keyLower.includes('processor') || keyLower.includes('chip')) Icon = Cpu;
                  else if (keyLower.includes('display') || keyLower.includes('screen')) Icon = Smartphone;
                  else if (keyLower.includes('slot') || keyLower.includes('time') || keyLower.includes('schedule')) Icon = Calendar;
                  else if (keyLower.includes('technician') || keyLower.includes('warranty')) Icon = Wrench;

                  return (
                    <div key={key} className="flex items-center gap-3.5 p-4 bg-slate-50/80 border border-slate-200/50 rounded-2xl transition-colors hover:bg-slate-100/80">
                      <div className="text-zinc-600 shrink-0 w-8 flex justify-center bg-white p-2 rounded-full shadow-sm border border-slate-100">
                        <Icon size={16} strokeWidth={2.5} />
                      </div>
                      <div className="grid grid-cols-[1fr_1.5fr] w-full items-center gap-3">
                        <span className="text-xs font-bold text-slate-500">{key}</span>
                        <span className="text-[13px] font-black text-zinc-800 leading-tight">{val}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trust Badges */}
          <div className="grid grid-cols-3 gap-2 p-5 mt-4 bg-white rounded-2xl border border-slate-200/60 shadow-[0_2px_12px_-4px_rgba(0,0,0,0.05)]">
            <div className="flex flex-col items-center text-center gap-2">
              <div className={`p-2.5 rounded-full ${isServices ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-zinc-700'}`}>
                <ShieldCheck size={18} strokeWidth={2.5} />
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-black text-zinc-800 tracking-tight">{isServices ? '100% Verified' : '100% Original'}</span>
                <span className="text-xs font-bold text-slate-400">{isServices ? 'Professionals' : 'Products'}</span>
              </div>
            </div>
            <div className="flex flex-col items-center text-center gap-2 relative before:content-[''] before:absolute before:left-0 before:top-[10%] before:h-[80%] before:w-px before:bg-slate-100">
              <div className={`p-2.5 rounded-full ${isServices ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-zinc-700'}`}>
                {isServices ? <Calendar size={18} strokeWidth={2.5} /> : <Truck size={18} strokeWidth={2.5} />}
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-black text-zinc-800 tracking-tight">{isServices ? 'On-Time Arrival' : 'Fast Delivery'}</span>
                <span className="text-xs font-bold text-slate-400">{isServices ? 'Doorstep Service' : 'In Minutes'}</span>
              </div>
            </div>
            <div className="flex flex-col items-center text-center gap-2 relative before:content-[''] before:absolute before:left-0 before:top-[10%] before:h-[80%] before:w-px before:bg-slate-100">
              <div className={`p-2.5 rounded-full ${isServices ? 'bg-amber-50 text-amber-700' : 'bg-slate-50 text-zinc-700'}`}>
                <RefreshCcw size={18} strokeWidth={2.5} />
              </div>
              <div className="flex flex-col">
                <span className="text-xs font-black text-zinc-800 tracking-tight">{isServices ? 'Service Cover' : 'Easy Returns'}</span>
                <span className="text-xs font-bold text-slate-400">{isServices ? '30-Day Guarantee' : 'Hassle Free'}</span>
              </div>
            </div>
          </div>
          {/* Mobile Ratings & Customer Reviews */}
          <div className="mt-4 p-5 rounded-2xl border bg-white border-slate-200/60">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs uppercase font-black tracking-widest font-heading text-slate-400">
                {isServices ? 'Service Feedback' : 'Customer Reviews'}
              </span>
              <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-0.5">
                <CheckCircle2 size={11} /> {displayReviews.length} Reviews
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {displayReviews.length === 0 ? (
                <div className="p-5 rounded-xl border text-center bg-slate-50/50 border-slate-100">
                  <p className="text-xs font-bold text-brand-graphite">No verified reviews yet</p>
                  <p className="text-[11px] text-brand-slate mt-0.5">Reviews appear here once verified customers submit their ratings.</p>
                </div>
              ) : (
                displayReviews.map((rev, i) => (
                  <div key={i} className="p-4 rounded-xl border text-left bg-slate-50/50 border-slate-100">
                    <div className="flex justify-between items-center mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-xs text-brand-graphite">{rev.name}</span>
                        {rev.isVerified && (
                          <span className="text-[9px] bg-emerald-50 text-emerald-700 px-1.5 py-0.2 rounded font-bold">Verified</span>
                        )}
                      </div>
                      <span className="text-[10px] text-brand-slate font-numbers">{rev.date}</span>
                    </div>
                    <div className="flex items-center gap-1 mb-1.5">
                      <div className="flex gap-0.5 text-[#ffe500]">
                        {Array.from({ length: rev.rating }).map((_, idx) => (
                          <Star key={idx} size={10} className="fill-brand-orange text-brand-orange" />
                        ))}
                      </div>
                      {rev.title && <span className="text-xs font-bold text-brand-graphite ml-1">{rev.title}</span>}
                    </div>
                    <p className="text-xs text-brand-slate leading-relaxed">{rev.comment}</p>
                    {rev.images && rev.images.length > 0 && (
                      <div className="flex gap-2 mt-2 flex-wrap">
                        {rev.images.map((img, idx) => (
                          <img key={idx} src={img} alt="review" className="w-12 h-12 rounded-lg object-cover border border-slate-200" />
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Mobile Recommended Services/Products */}
        {similarProducts.length > 0 && (
          <div className="mt-2 pt-6 pb-4 border-t bg-white border-slate-200/60">
            <h2 className="px-5 text-sm font-black uppercase tracking-widest font-heading mb-4 text-slate-400">
              {isServices ? 'Recommended Services' : 'Recommended for you'}
            </h2>
            <div className="grid grid-cols-2 gap-3 px-4 pb-4">
              {similarProducts.slice(0, 4).map((p) => {
                const pDiscount = Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100);
                const pOutOfStock = isProductOutOfStock(p);
                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                      navigateTo('detail', p.id);
                    }}
                    className="w-full flex-col border rounded-xl flex group cursor-pointer overflow-hidden shadow-sm bg-white border-slate-200/60"
                  >
                    <div className="w-full aspect-square flex items-center justify-center p-3 bg-white relative border-b border-slate-100">
                      <img src={p.image} alt={p.title} className={`max-h-full max-w-full object-contain ${pOutOfStock ? 'opacity-50 grayscale-[35%]' : ''}`} />
                      {pOutOfStock ? (
                        <span className="absolute top-1.5 left-1.5 bg-red-600 text-white text-[8.5px] font-black px-1.5 py-0.5 rounded shadow-sm uppercase tracking-wider">
                          Out of Stock
                        </span>
                      ) : pDiscount > 0 ? (
                        <span className="absolute top-1.5 left-1.5 bg-[#ECFDF5] border border-brand-green/10 text-brand-green text-[9px] font-black px-1 py-0.5 rounded shadow-sm font-numbers uppercase tracking-widest">
                          {pDiscount}% OFF
                        </span>
                      ) : null}
                    </div>
                    <div className="p-3 flex flex-col flex-grow">
                      <h3 className="text-[11px] font-bold line-clamp-2 leading-snug mb-1.5 font-heading text-brand-graphite">
                        {p.title}
                      </h3>
                      <div className="mt-auto flex flex-col font-numbers">
                        <span className={`text-[13px] font-black tracking-tight ${isServices ? 'text-white' : 'text-brand-graphite'}`}>₹{p.price.toLocaleString('en-IN')}</span>
                        {p.originalPrice > p.price && (
                          <span className="text-[9px] text-slate-400 line-through mt-0.5">₹{p.originalPrice.toLocaleString('en-IN')}</span>
                        )}
                      </div>

                      {/* Add to Cart & Buy Now Mobile Action Buttons */}
                      {pOutOfStock ? (
                        <div className="mt-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            disabled
                            onClick={(e) => e.stopPropagation()}
                            className="w-full py-1 px-1 rounded-lg bg-slate-100 border border-red-200 text-red-600 font-extrabold text-[9.5px] uppercase tracking-wider cursor-not-allowed"
                          >
                            Out of Stock
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1 mt-2 pt-2 border-t border-slate-100">
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (p.vertical === 'services' || (p as any).type === 'hvac_service' || (p as any).fulfillmentType === 'hvac_service') {
                                navigateTo('detail', p.id);
                                return;
                              }
                              if (needsRxUpload(p)) {
                                setPendingBuyNowAfterRx(false);
                                setRxModalProduct(p);
                                return;
                              }
                              addToCart(p);
                            }}
                            className="py-1 px-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-brand-orange/30 text-brand-orange font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                            title="Add to Cart"
                          >
                            <ShoppingCart size={10} className="text-brand-orange shrink-0" />
                            <span>Add</span>
                          </motion.button>
                          <motion.button
                            whileTap={{ scale: 0.94 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (p.vertical === 'services' || (p as any).type === 'hvac_service' || (p as any).fulfillmentType === 'hvac_service') {
                                navigateTo('detail', p.id);
                                return;
                              }
                              if (!requireCustomerAuth('buy this product')) return;
                              if (needsRxUpload(p)) {
                                setPendingBuyNowAfterRx(true);
                                setRxModalProduct(p);
                                return;
                              }
                              if (addToCart(p)) navigateTo('cart');
                            }}
                            className="py-1 px-1 rounded-lg bg-brand-blue hover:bg-blue-700 text-white font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                            title="Buy Now"
                          >
                            <Zap size={10} className="fill-amber-400 text-amber-400 shrink-0" />
                            <span>Buy</span>
                          </motion.button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating Mobile Bottom CTA Buttons */}
        <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-200/60 z-45 text-center select-none shadow-[0_-8px_20px_-8px_rgba(0,0,0,0.1)] px-4 py-3 pb-safe">
          {product.isOutOfStock || (product.stock !== undefined && product.stock <= 0) ? (
            <div className="w-full h-[52px] bg-gray-100 text-gray-400 border border-gray-200 flex items-center justify-center gap-2 uppercase text-xs font-black rounded-full tracking-wide cursor-not-allowed">
              <span>{isServices ? 'Service Currently Unavailable' : 'Out of Stock'}</span>
            </div>
          ) : isServices ? (
            product.isServiceAvailable === false ? (
              <button
                onClick={handleNotifyMe}
                className={`w-full h-[52px] text-white flex items-center justify-center gap-2 uppercase active:scale-[0.98] transition-all rounded-full tracking-wide font-black text-sm font-heading shadow-md cursor-pointer ${isNotified
                    ? 'bg-emerald-600'
                    : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700'
                  }`}
              >
                <Bell size={18} className={isNotified ? 'fill-white' : ''} />
                <span>{isNotified ? 'Notification Set ✓' : 'Notify Me When Available'}</span>
              </button>
            ) : (
              <button
                onClick={handleBookNow}
                className="w-full h-[52px] bg-amber-600 hover:bg-amber-700 text-white flex items-center justify-center gap-2 uppercase active:scale-[0.98] transition-all rounded-full tracking-wide shadow-[0_4px_16px_rgba(217,119,6,0.35)] font-black text-sm font-heading cursor-pointer"
              >
                <Calendar size={18} strokeWidth={2.5} />
                <span>Book Service Now</span>
              </button>
            )
          ) : (
            <div className="grid grid-cols-2 gap-3 text-xs font-extrabold font-heading">
              <button
                onClick={handleAddToCart}
                className="w-full h-[52px] text-zinc-800 bg-white border-2 border-slate-200/80 flex items-center justify-center gap-2 uppercase hover:bg-slate-50 active:scale-[0.98] transition-all rounded-full tracking-wide shadow-sm font-black"
              >
                <ShoppingCart size={17} strokeWidth={2.5} />
                <span>Add to Cart</span>
              </button>
              <button
                onClick={handleBuyNow}
                className="w-full h-[52px] bg-[#0A1022] text-white flex items-center justify-center gap-2 uppercase hover:bg-black active:scale-[0.98] transition-all rounded-full tracking-wide shadow-[0_4px_14px_rgba(10,16,34,0.3)] font-black"
              >
                <Zap size={17} fill="white" strokeWidth={2} />
                <span>Buy Now</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {isMobile ? renderMobile() : renderDesktop()}
      <TimeSlotWheelPickerModal
        isOpen={isSlotPickerOpen}
        onClose={() => setIsSlotPickerOpen(false)}
        serviceId={product?.id}
        serviceTitle={product?.title || ''}
        price={product?.price || 0}
        supportedBookingModes={
          product?.tags?.includes('instant_only')
            ? 'instant'
            : product?.tags?.includes('scheduled_only')
            ? 'scheduled'
            : 'both'
        }
        onConfirm={handleConfirmSlotBooking}
      />
      <PrescriptionUploadModal
        isOpen={Boolean(rxModalProduct)}
        onClose={() => {
          setRxModalProduct(null);
          setPendingBuyNowAfterRx(false);
        }}
        productName={rxModalProduct?.title}
        isRequired={rxModalProduct?.requiresPrescription}
        onUploadSuccess={(data) => {
          if (rxModalProduct) {
            const rxProduct: Product = {
              ...rxModalProduct,
              specs: {
                ...rxModalProduct.specs,
                'Prescription URL': data.prescriptionUrl,
                'Prescription File': data.fileName,
                'Patient Name': data.patientName,
                'Patient Age': data.patientAge || '',
                'Doctor Note': data.notes || '',
              },
            };
            addToCart(rxProduct);
            setRxModalProduct(null);
            if (pendingBuyNowAfterRx) {
              setPendingBuyNowAfterRx(false);
              navigateTo('cart');
            }
          }
        }}
        onSkip={() => {
          if (rxModalProduct) {
            addToCart(rxModalProduct);
            setRxModalProduct(null);
            if (pendingBuyNowAfterRx) {
              setPendingBuyNowAfterRx(false);
              navigateTo('cart');
            }
          }
        }}
      />
    </>
  );
};
