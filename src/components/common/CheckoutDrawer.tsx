import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useCustomer } from '../../context/CustomerContext';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { getBrowserCoordinates, reverseGeocodeMapbox, searchAddressesMapbox, type GeocodedAddress } from '../../lib/mapbox';
import { isProductOutOfStock } from '../../lib/stock';
import { X, ChevronRight, ChevronDown, ChevronUp, ShieldCheck, Loader2, MapPin, CheckCircle2, FileText, Wrench, Truck, AlertTriangle, Search } from 'lucide-react';
import { PrescriptionUploadModal } from './PrescriptionUploadModal';
import { FreeDeliveryProgressBar } from './FreeDeliveryProgressBar';
import { LocationModal } from './LocationModal';

interface StoreQuoteBreakdown {
  channel: string;
  vendorId?: string | null;
  vendorName: string;
  originCity?: string;
  pickupPincode?: string;
  deliveryPincode?: string;
  itemCount: number;
  itemsSubtotal: number;
  platformFee: number;
  shippingFee: number | null;
  distanceKm?: number | null;
  reRouted?: boolean;
  chargeableWeightKg?: number;
  dimensionsLabel?: string;
  courierName?: string;
  estimatedDeliveryDays?: string;
  etd?: string | null;
  serviceable: boolean;
  isEstimated?: boolean;
  reason?: string | null;
}

interface LiveCheckoutQuote {
  subtotal: number;
  deliveryFee: number | null;
  platformFee: number | null;
  discount: number;
  total: number;
  pincodeRequired?: boolean;
  allServiceable: boolean;
  serviceabilityStatus?: string;
  unavailableItems?: Array<{ productId?: string; name?: string; reason?: string; message?: string; distanceKm?: number | null }>;
  unserviceableMessage?: string | null;
  storeCount: number;
  storeBreakdown?: StoreQuoteBreakdown[];
  freeDeliveryProgress?: {
    shop: { enabled: boolean; threshold: number; subtotal: number; remaining: number; unlocked: boolean };
    quick: { enabled: boolean; threshold: number; subtotal: number; remaining: number; unlocked: boolean };
  };
}

interface CheckoutDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  subtotal: number;
  discount: number;
  delivery: number;
  platformFee?: number;
  total: number;
  couponCode?: string;
}

export const CheckoutDrawer: React.FC<CheckoutDrawerProps> = ({ isOpen, onClose, subtotal, discount, delivery, platformFee = 0, total, couponCode }) => {
  const { addresses, addAddress, profile, isAuthenticated } = useCustomer();
  const { cart, placeOrder, updateCartItemProduct, currentVertical, setLocation } = useApp();

  const isShopVertical = currentVertical === 'shop' || cart.some(item => ((item.product as any)?.category?.vertical || (item.product as any)?.vertical || '').toLowerCase() === 'shop');

  const [selectedAddress, setSelectedAddress] = useState(addresses.find(a => a.isDefault)?.id || addresses[0]?.id || '');
  const [showAllAddresses, setShowAllAddresses] = useState(false);

  const orderedAddresses = React.useMemo(() => {
    if (!isAuthenticated) return [];
    const list = [...addresses];
    list.sort((a, b) => {
      if (a.id === selectedAddress) return -1;
      if (b.id === selectedAddress) return 1;
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return 0;
    });
    return list;
  }, [addresses, selectedAddress, isAuthenticated]);

  const visibleAddresses = showAllAddresses ? orderedAddresses : orderedAddresses.slice(0, 2);
  const hasOutOfStockInCart = cart.some(item => isProductOutOfStock(item.product));
  const [selectedPayment, setSelectedPayment] = useState<'razorpay' | 'COD'>('razorpay');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState<string | null>(null);
  const [detectedCoords, setDetectedCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [prescriptionModalProduct, setPrescriptionModalProduct] = useState<any>(null);
  const [liveQuote, setLiveQuote] = useState<LiveCheckoutQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [freeRuleSettings, setFreeRuleSettings] = useState<{
    shopEnabled: boolean;
    shopThreshold: number;
    quickEnabled: boolean;
    quickThreshold: number;
  }>({
    shopEnabled: false,
    shopThreshold: 0,
    quickEnabled: false,
    quickThreshold: 0,
  });

  React.useEffect(() => {
    if (!isOpen) return;
    api.get<{ settings?: any }>('/api/orders/pricing-config')
      .then((res) => {
        if (res?.settings) {
          setFreeRuleSettings({
            shopEnabled: String(res.settings.shiprocket_free_delivery_enabled) === 'true',
            shopThreshold: parseFloat(res.settings.shiprocket_free_threshold) || 0,
            quickEnabled: String(res.settings.quick_free_delivery_enabled) === 'true',
            quickThreshold: parseFloat(res.settings.quick_free_threshold) || 0,
          });
        }
      })
      .catch(() => {});
  }, [isOpen]);

  // Inline forms state
  const [isAddingAddress, setIsAddingAddress] = useState(false);
  const [newAddr, setNewAddr] = useState({ label: '', fullName: '', mobile: '', line1: '', city: '', state: '', pincode: '' });
  const [addrSearchQuery, setAddrSearchQuery] = useState('');
  const [addrSearchResults, setAddrSearchResults] = useState<GeocodedAddress[]>([]);
  const [addrSearching, setAddrSearching] = useState(false);
  const [showLocModal, setShowLocModal] = useState(false);
  const [showCharges, setShowCharges] = useState(false);
  const addrSectionRef = React.useRef<HTMLDivElement>(null);

  // Sync selected address to the current default address whenever drawer opens or default changes
  const defaultAddrId = React.useMemo(
    () => addresses.find((a) => a.isDefault)?.id || addresses[0]?.id || '',
    [addresses]
  );
  React.useEffect(() => {
    if (!isOpen) return;
    if (defaultAddrId) {
      setSelectedAddress(defaultAddrId);
    }
  }, [isOpen, defaultAddrId]);

  React.useEffect(() => {
    if (!isAddingAddress || addrSearchQuery.trim().length < 2) {
      setAddrSearchResults([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setAddrSearching(true);
      try {
        const results = await searchAddressesMapbox(addrSearchQuery.trim());
        if (!cancelled) setAddrSearchResults(Array.isArray(results) ? results : []);
      } catch {
        if (!cancelled) setAddrSearchResults([]);
      } finally {
        if (!cancelled) setAddrSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [addrSearchQuery, isAddingAddress]);

  const applyCheckoutAddrSuggestion = (geo: GeocodedAddress) => {
    const cleanLine =
      geo.line1 ||
      [geo.road, geo.colony || geo.area || geo.neighborhood].filter(Boolean).join(', ') ||
      geo.formattedAddress?.split(',')[0] ||
      '';
    setNewAddr((prev) => ({
      ...prev,
      fullName: prev.fullName || profile?.name || '',
      mobile: prev.mobile || profile?.phone || '',
      line1: cleanLine || prev.line1,
      city: geo.city || geo.district || prev.city,
      state: geo.state || prev.state,
      pincode: geo.pincode && /^\d{6}$/.test(geo.pincode) ? geo.pincode : prev.pincode,
    }));
    if (geo.latitude && geo.longitude) {
      setDetectedCoords({ latitude: geo.latitude, longitude: geo.longitude });
    }
    setAddrSearchQuery('');
    setAddrSearchResults([]);
    setLocationFeedback(`Selected area: ${geo.area || geo.city || geo.formattedAddress}`);
  };

  // Ensure ShopIndia e-commerce never defaults to or selects COD
  React.useEffect(() => {
    if (isShopVertical && selectedPayment === 'COD') {
      setSelectedPayment('razorpay');
    }
  }, [isShopVertical, selectedPayment]);

  // Live Shiprocket & Nearby Vendor Routing quote recalculation whenever drawer opens or selected address changes
  React.useEffect(() => {
    if (!isOpen || cart.length === 0) return;
    const addrObj = addresses.find(a => a.id === selectedAddress);
    if (!addrObj && !isAddingAddress) {
      setLiveQuote(null);
      return;
    }
    const targetPin = addrObj?.pincode || (newAddr.pincode.length === 6 ? newAddr.pincode : undefined);
    if (!addrObj?.id && !targetPin) return;

    let cancelled = false;
    const controller = new AbortController();
    setQuoteLoading(true);
    setQuoteError(null);

    const timer = setTimeout(() => {
      api.post<{ success?: boolean; quote?: LiveCheckoutQuote }>('/api/orders/quote', {
        items: cart.map(item => ({
          productId: item.product.id,
          variantId: item.product.variantId,
          variantName: item.product.variantName,
          vendorId: item.product.vendorId,
          categoryId: item.product.categoryId,
          price: item.product.price,
          quantity: item.quantity,
        })),
        addressId: isAddingAddress ? undefined : addrObj?.id,
        deliveryPincode: isAddingAddress
          ? (newAddr.pincode.replace(/\D/g, '').length === 6 ? newAddr.pincode.replace(/\D/g, '') : undefined)
          : addrObj?.pincode,
        location: isAddingAddress
          ? [newAddr.line1, newAddr.city, newAddr.state, newAddr.pincode].filter(Boolean).join(', ')
          : undefined,
        // Strictly use the booking address's own coords — NEVER leak browser GPS into a saved address
        latitude: isAddingAddress ? detectedCoords?.latitude : (addrObj?.latitude ?? undefined),
        longitude: isAddingAddress ? detectedCoords?.longitude : (addrObj?.longitude ?? undefined),
        couponCode: couponCode || undefined,
        vertical: currentVertical === 'quick' ? 'quick_commerce' : (currentVertical === 'services' ? 'hvac_service' : 'traditional'),
      }, { signal: controller.signal })
        .then(res => {
          if (!cancelled && res?.success && res.quote) {
            setLiveQuote(res.quote);
          }
        })
        .catch((err: any) => {
          if (!cancelled && err?.name !== 'AbortError') {
            setQuoteError(err?.message || 'Unable to fetch shipping quote.');
          }
        })
        .finally(() => {
          if (!cancelled) setQuoteLoading(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, selectedAddress, addresses, cart, couponCode, currentVertical, isAddingAddress, newAddr.pincode, detectedCoords]);

  const effectiveSubtotal = liveQuote?.subtotal ?? subtotal;
  const effectiveDiscount = liveQuote?.discount ?? discount;
  const effectiveDelivery = liveQuote?.deliveryFee != null ? liveQuote.deliveryFee : delivery;
  const effectivePlatformFee = liveQuote?.platformFee != null ? liveQuote.platformFee : platformFee;
  const effectiveTotal = liveQuote && !liveQuote.pincodeRequired ? liveQuote.total : total;
  const isCheckoutBlockedByServiceability = Boolean(liveQuote && !liveQuote.allServiceable) || Boolean(isShopVertical && liveQuote?.pincodeRequired);

  const handleAutoFillGps = async () => {
    setIsLocating(true);
    setLocationFeedback(null);
    try {
      setIsAddingAddress(true);
      const coords = await getBrowserCoordinates();
      setDetectedCoords(coords);
      const geocoded = await reverseGeocodeMapbox(coords.longitude, coords.latitude);

      const cleanRoad = geocoded.road || '';
      const cleanColony = geocoded.colony || geocoded.village || '';
      const line1 = [cleanRoad, cleanColony].filter(Boolean).join(', ') || geocoded.formattedAddress || '';
      const city = geocoded.city || geocoded.mandal || geocoded.district || '';
      const state = geocoded.state || '';
      const rawPin = geocoded.pincode ? geocoded.pincode.replace(/\D/g, '').slice(0, 6) : '';
      const pincode = rawPin.length === 6 ? rawPin : '';

      setNewAddr(prev => ({
        ...prev,
        fullName: prev.fullName || profile?.name || '',
        mobile: prev.mobile || profile?.phone || '',
        line1: line1 || prev.line1,
        city: city || prev.city,
        state: state || prev.state,
        pincode: pincode || prev.pincode,
      }));

      const summaryLoc = `${city ? city + ', ' : ''}${state}${pincode ? ' - ' + pincode : ''}`;
      setLocationFeedback(
        coords.isApproximate
          ? `Approximate area detected (${summaryLoc}) — please verify exact House/Street`
          : `GPS Detected: ${summaryLoc}`
      );
    } catch (err: any) {
      alert(err.message || 'Could not retrieve GPS location. Please allow browser location access or fill manually.');
    } finally {
      setIsLocating(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (hasOutOfStockInCart) return alert('One or more items in your cart are out of stock. Please remove them before placing your order.');
    if (!selectedAddress) return alert('Please select a delivery address');
    if (!selectedPayment) return alert('Please select a payment method');

    setIsSubmitting(true);
    const selectedAddrObj = addresses.find(a => a.id === selectedAddress);

    // Preserve Services service booking details (Instant vs Scheduled, arrival window, notes)
    const serviceCartItem = cart.find(
      item => item.product.deliveryTime || item.product.specs?.['Scheduled Slot'] || item.product.vertical === 'services'
    );
    const scheduledSlotInfo = serviceCartItem?.product.deliveryTime || serviceCartItem?.product.specs?.['Scheduled Slot'] || null;
    const bookingMode = serviceCartItem?.product.specs?.['Booking Mode'] || (scheduledSlotInfo?.includes('Instant') ? 'instant' : 'scheduled');
    const addressDetailsNote = serviceCartItem?.product.specs?.['Address Details'] || '';
    const specialProblemNote = serviceCartItem?.product.specs?.['Special Notes'] || '';
    const combinedNotes = [
      scheduledSlotInfo,
      addressDetailsNote ? `Landmark/Unit: ${addressDetailsNote}` : null,
      specialProblemNote ? `Note: ${specialProblemNote}` : null
    ].filter(Boolean).join(' | ');

    // Preserve Pharmacy Doctor Prescription details
    const rxItem = cart.find(
      item => item.product.specs?.['Prescription URL'] || item.product.requiresPrescription || (item.product as any)?.prescriptionOptional
    );
    const rxPrescriptionUrl = rxItem?.product.specs?.['Prescription URL'] || null;
    const rxPatientName = rxItem?.product.specs?.['Patient Name'] || null;
    const rxPatientAge = rxItem?.product.specs?.['Patient Age'] || null;
    const rxNote = rxItem?.product.specs?.['Doctor Note'] || null;

    // Validate mandatory doctor prescription
    const mandatoryMissingRx = cart.find(
      item => item.product.requiresPrescription && !item.product.specs?.['Prescription URL']
    );
    if (mandatoryMissingRx) {
      setIsSubmitting(false);
      setPrescriptionModalProduct(mandatoryMissingRx.product);
      return;
    }

    const payload = {
      addressId: selectedAddress,
      deliveryPincode: isAddingAddress ? newAddr.pincode.replace(/\D/g, '').slice(0, 6) : selectedAddrObj?.pincode,
      deliveryName: (isAddingAddress ? newAddr.fullName : (selectedAddrObj?.fullName || (selectedAddrObj as any)?.name || profile?.name))?.trim() || undefined,
      deliveryPhone: (isAddingAddress ? newAddr.mobile : (selectedAddrObj?.mobile || profile?.phone))?.trim() || undefined,
      deliveryAddress: isAddingAddress
        ? {
            line1: newAddr.line1.trim(),
            city: newAddr.city.trim(),
            state: newAddr.state.trim(),
            pincode: newAddr.pincode.replace(/\D/g, '').slice(0, 6),
          }
        : selectedAddrObj
          ? {
              line1: selectedAddrObj.line1,
              line2: selectedAddrObj.line2,
              city: selectedAddrObj.city,
              state: selectedAddrObj.state,
              pincode: selectedAddrObj.pincode,
            }
          : undefined,
      couponCode: couponCode || undefined,
      paymentMethodId: selectedPayment,
      paymentMethod: selectedPayment === 'COD' ? 'cod' : 'razorpay',
      items: cart.map(item => ({
        productId: item.product.id,
        variantId: item.product.variantId,
        variantName: item.product.variantName,
        quantity: item.quantity,
        price: item.product.price,
        deliveryTime: item.product.deliveryTime,
        specs: item.product.specs,
      })),
      total: effectiveTotal,
      notes: combinedNotes || scheduledSlotInfo || undefined,
      bookingMode: bookingMode || undefined,
      prescriptionUrl: rxPrescriptionUrl || undefined,
      prescriptionPatient: rxPatientName || undefined,
      prescriptionAge: rxPatientAge || undefined,
      prescriptionNotes: rxNote || undefined,
      latitude: selectedAddrObj?.latitude ?? undefined,
      longitude: selectedAddrObj?.longitude ?? undefined,
    };

    try {
      if (selectedPayment === 'COD') {
        if (isShopVertical) {
          throw new Error('Cash on Delivery is disabled for standard ShopIndia courier orders.');
        }
        await placeOrder(payload);
        onClose();
        return;
      }

      // Online Payment via Razorpay — Atomic Pre-order Intent Flow (Server-verified amount)
      const res = await api.post<{
        razorpayOrderId: string;
        amount: number;
        currency: string;
        keyId: string;
        receiptNumber: string;
      }>('/api/payments/create-intent', {
        items: payload.items,
        total: effectiveTotal,
        addressId: selectedAddress,
        deliveryPincode: selectedAddrObj?.pincode,
        latitude: payload.latitude,
        longitude: payload.longitude,
        couponCode: couponCode || undefined,
        vertical: currentVertical,
      });

      const Razorpay = (window as any).Razorpay;
      if (!Razorpay) {
        alert('Razorpay SDK is loading. Please try again in a few moments.');
        setIsSubmitting(false);
        return;
      }

      const options = {
        key: res.keyId || (import.meta as any).env.VITE_RAZORPAY_KEY_ID || 'rzp_test_TrcIdNBK1BkfF0',
        amount: res.amount,
        currency: res.currency || 'INR',
        name: 'ShopIndia',
        description: `Order Checkout (${res.receiptNumber})`,
        image: '/favicon.png?v=2',
        order_id: res.razorpayOrderId,
        theme: { color: '#2563eb' },
        handler: async (paymentResponse: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            // Atomically verify payment signature and place confirmed order in PostgreSQL
            await placeOrder({
              ...payload,
              paymentMethod: 'razorpay',
              razorpayPayment: {
                orderId: paymentResponse.razorpay_order_id,
                paymentId: paymentResponse.razorpay_payment_id,
                signature: paymentResponse.razorpay_signature,
              }
            });
            onClose();
          } catch (orderErr: any) {
            alert('Payment was processed but order creation encountered an issue: ' + (orderErr.message || 'Please contact support with payment ID: ' + paymentResponse.razorpay_payment_id));
          } finally {
            setIsSubmitting(false);
          }
        },
        modal: {
          ondismiss: () => {
            // Dismissed without payment: Zero orders created, cart intact
            setIsSubmitting(false);
          },
        },
      };

      const rzp = new Razorpay(options);
      rzp.open();
    } catch (err: any) {
      alert(err.message || 'Failed to initialize payment. Please try again.');
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col font-sans"
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-brand-border bg-slate-50/50">
              <h2 className="text-sm font-black text-brand-graphite font-heading">Checkout</h2>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-white border border-brand-border flex items-center justify-center text-brand-slate hover:bg-slate-50 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">

              {/* Service Timing Banner */}
              {(() => {
                const sItem = cart.find(i => i.product.vertical === 'services' || (i.product as any).type === 'hvac_service' || i.product.specs?.['Scheduled Slot'] || i.product.deliveryTime);
                if (!sItem) return null;
                const slot = sItem.product.deliveryTime || sItem.product.specs?.['Scheduled Slot'] || '⚡ Instant Match (15–30 Min ETA)';
                const isInstant = sItem.product.specs?.['Booking Mode'] === 'instant' || slot.includes('Instant');

                return (
                  <div className="p-3.5 bg-gradient-to-r from-teal-50 to-emerald-50 border border-teal-200/90 rounded-2xl shadow-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                        <Wrench size={12} className="text-teal-600" />
                        <span>Service Timing</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide bg-teal-600 text-white">
                        {isInstant ? '⚡ Instant' : '📅 Scheduled'}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 line-clamp-1">{sItem.product.title}</p>
                    <p className="text-[11.5px] font-bold text-teal-900">{slot}</p>
                  </div>
                );
              })()}

              {/* Pharmacy Doctor Prescription (Rx) Banner */}
              {(() => {
                const pharmacyItem = cart.find(i => 
                  i.product.requiresPrescription || 
                  (i.product as any).prescriptionOptional ||
                  i.product.specs?.['Prescription URL'] ||
                  ((i.product as any).category?.name || '').toLowerCase().includes('pharmacy')
                );
                if (!pharmacyItem) return null;

                const hasRx = Boolean(pharmacyItem.product.specs?.['Prescription URL']);
                const fileName = pharmacyItem.product.specs?.['Prescription File'];
                const patient = pharmacyItem.product.specs?.['Patient Name'];
                const isRequired = pharmacyItem.product.requiresPrescription;

                return (
                  <div className={`p-3.5 rounded-2xl border shadow-xs space-y-2 ${
                    hasRx 
                      ? 'bg-emerald-50/80 border-emerald-200' 
                      : isRequired 
                      ? 'bg-red-50 border-red-200' 
                      : 'bg-amber-50 border-amber-200'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 text-slate-800">
                        <FileText size={12} className={hasRx ? 'text-emerald-600' : isRequired ? 'text-red-600' : 'text-amber-600'} />
                        <span>Doctor's Prescription (Rx)</span>
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide ${
                        hasRx 
                          ? 'bg-emerald-600 text-white' 
                          : isRequired 
                          ? 'bg-red-600 text-white animate-pulse' 
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {hasRx ? '✓ Attached' : isRequired ? 'Mandatory' : 'Optional'}
                      </span>
                    </div>

                    {hasRx ? (
                      <div className="text-xs text-emerald-900 flex items-center justify-between">
                        <div>
                          <p className="font-bold text-emerald-800 line-clamp-1">✓ {fileName || 'Prescription Document'}</p>
                          {patient && <p className="text-[11px] text-emerald-700">Patient: {patient}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPrescriptionModalProduct(pharmacyItem.product)}
                          className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-600 text-white cursor-pointer hover:bg-emerald-700 shadow-xs"
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-700">
                          {isRequired ? 'Upload prescription to proceed with order' : 'Attach doctor prescription if available'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setPrescriptionModalProduct(pharmacyItem.product)}
                          className={`px-3 py-1.5 text-xs font-black rounded-xl text-white cursor-pointer shadow-xs ${
                            isRequired ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          Upload Rx
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Delivery Address */}
              <div ref={addrSectionRef} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-brand-slate font-heading">1. Delivery Address</h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAutoFillGps}
                      disabled={isLocating}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer transition-colors disabled:opacity-50"
                      title="Automatically fill address from device GPS"
                    >
                      {isLocating ? <Loader2 className="w-3 h-3 animate-spin text-emerald-600" /> : <MapPin className="w-3 h-3 text-emerald-600" />}
                      <span>{isLocating ? 'Locating...' : 'Auto-fill with GPS'}</span>
                    </button>
                    {!isAddingAddress && (
                      <button onClick={() => setIsAddingAddress(true)} className="text-xs font-bold text-brand-blue hover:underline cursor-pointer">Add New</button>
                    )}
                  </div>
                </div>

                {locationFeedback && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50/90 border border-emerald-200 rounded-lg text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{locationFeedback} (review and edit below)</span>
                  </div>
                )}

                {isAddingAddress ? (
                  <div className="bg-slate-50 border border-brand-border rounded-xl p-4 space-y-3">
                    {/* Live Area / Colony Search Autocomplete */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Search area, colony, landmark or pincode..."
                        value={addrSearchQuery}
                        onChange={(e) => setAddrSearchQuery(e.target.value)}
                        className="w-full text-xs pl-8 pr-8 py-2 border border-blue-200 rounded-lg outline-none focus:border-brand-blue bg-white font-semibold"
                      />
                      {addrSearching && (
                        <Loader2 className="w-3.5 h-3.5 text-brand-blue animate-spin absolute right-3 top-2.5" />
                      )}
                      {addrSearchResults.length > 0 && (
                        <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-44 overflow-y-auto z-30 divide-y divide-slate-100">
                          {addrSearchResults.map((geo, idx) => (
                            <button
                              key={`${geo.latitude}-${geo.longitude}-${idx}`}
                              type="button"
                              onClick={() => applyCheckoutAddrSuggestion(geo)}
                              className="w-full text-left px-3 py-2 hover:bg-blue-50/70 flex items-start gap-2 cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5 text-brand-blue shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <p className="text-[11px] font-bold text-brand-graphite truncate">
                                  {geo.area || geo.colony || geo.road || geo.city}
                                </p>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {[geo.city, geo.state, geo.pincode].filter(Boolean).join(', ')}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Full Name"
                      value={newAddr.fullName}
                      onChange={e => setNewAddr({ ...newAddr, fullName: e.target.value })}
                      className="w-full text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Mobile Number"
                      value={newAddr.mobile}
                      onChange={e => setNewAddr({ ...newAddr, mobile: e.target.value })}
                      className="w-full text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Flat, House no., Building, Company"
                      value={newAddr.line1}
                      onChange={e => setNewAddr({ ...newAddr, line1: e.target.value })}
                      className="w-full text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="City"
                        value={newAddr.city}
                        onChange={e => setNewAddr({ ...newAddr, city: e.target.value })}
                        className="w-1/2 text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white"
                      />
                      <input
                        type="text"
                        placeholder="State"
                        value={newAddr.state}
                        onChange={e => setNewAddr({ ...newAddr, state: e.target.value })}
                        className="w-1/2 text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Pincode (6 Digits)"
                      value={newAddr.pincode}
                      onChange={e => setNewAddr({ ...newAddr, pincode: e.target.value })}
                      className="w-full text-xs p-2.5 border border-brand-border rounded-lg outline-none focus:border-brand-blue bg-white font-numbers"
                    />
                    <div className="flex gap-2 pt-2">
                      <button
                        onClick={() => { setIsAddingAddress(false); setLocationFeedback(null); }}
                        className="flex-1 py-2 text-xs font-bold text-brand-slate bg-white border border-brand-border rounded-lg cursor-pointer hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={async () => {
                          if (!newAddr.fullName || !newAddr.mobile || !newAddr.line1 || !newAddr.city || !newAddr.state || !newAddr.pincode) return alert("Please fill all details");
                          const norm = (v?: string) => String(v || '').trim().toLowerCase();
                          const duplicate = addresses.find(
                            (a) =>
                              norm(a.line1) === norm(newAddr.line1) &&
                              norm(a.city) === norm(newAddr.city) &&
                              norm(a.pincode) === norm(newAddr.pincode) &&
                              norm(a.mobile) === norm(newAddr.mobile)
                          );
                          if (duplicate) {
                            setSelectedAddress(duplicate.id);
                            const formattedDup = [duplicate.line1, duplicate.line2, duplicate.city, duplicate.pincode].filter(Boolean).join(', ');
                            setLocation(formattedDup, {
                              lat: duplicate.latitude ?? null,
                              lng: duplicate.longitude ?? null,
                              city: duplicate.city,
                              pincode: duplicate.pincode,
                            });
                            setIsAddingAddress(false);
                            setLocationFeedback(null);
                            return;
                          }
                          await addAddress({
                            ...newAddr,
                            label: newAddr.label || 'Home',
                            type: 'home',
                            country: 'India',
                            latitude: detectedCoords?.latitude,
                            longitude: detectedCoords?.longitude,
                            isDefault: true
                          });
                          const formatted = [newAddr.line1, newAddr.city, newAddr.pincode].filter(Boolean).join(', ');
                          setLocation(formatted, {
                            lat: detectedCoords?.latitude ?? null,
                            lng: detectedCoords?.longitude ?? null,
                            city: newAddr.city,
                            pincode: newAddr.pincode
                          });
                          setIsAddingAddress(false);
                          setLocationFeedback(null);
                        }}
                        className="flex-1 py-2 text-xs font-bold text-white bg-brand-blue rounded-lg cursor-pointer hover:bg-blue-700"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : orderedAddresses.length === 0 ? (
                  <div className="bg-white border border-dashed border-brand-border rounded-xl p-4 text-center">
                    <p className="text-xs text-brand-slate font-semibold mb-2">No saved addresses found.</p>
                    <button onClick={() => setIsAddingAddress(true)} className="px-4 py-2 bg-brand-blue/10 text-brand-blue rounded-button text-xs font-bold cursor-pointer">Add Delivery Address</button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {visibleAddresses.map(addr => (
                      <label
                        key={addr.id}
                        onClick={() => {
                          setSelectedAddress(addr.id);
                          const formatted = [addr.line1, addr.line2, addr.city, addr.pincode].filter(Boolean).join(', ');
                          setLocation(formatted, {
                            lat: addr.latitude ?? null,
                            lng: addr.longitude ?? null,
                            city: addr.city,
                            pincode: addr.pincode
                          });
                        }}
                        className={`flex items-start gap-3 p-3 border rounded-xl cursor-pointer transition-all ${selectedAddress === addr.id ? 'border-brand-blue bg-blue-50/50' : 'border-brand-border bg-white hover:border-brand-border/80'}`}
                      >
                        <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${selectedAddress === addr.id ? 'border-brand-blue' : 'border-slate-300'}`}>
                          {selectedAddress === addr.id && <div className="w-2 h-2 rounded-full bg-brand-blue" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-brand-graphite text-xs">{addr.label || 'Home'}</span>
                            {addr.isDefault && (
                              <span className="text-[9px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                                Default
                              </span>
                            )}
                            <span className="text-xs text-brand-slate font-bold font-numbers">{addr.mobile}</span>
                            {addr.latitude && addr.longitude && (
                              <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                <MapPin className="w-2.5 h-2.5 text-emerald-600" /> GPS Pin
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-brand-slate mt-0.5 leading-relaxed">{addr.line1}, {addr.city}, {addr.state} - {addr.pincode}</p>
                        </div>
                      </label>
                    ))}
                    {orderedAddresses.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setShowAllAddresses(prev => !prev)}
                        className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-brand-blue flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {showAllAddresses ? (
                          <>
                            <span>Show fewer addresses</span>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            <span>
                              View {orderedAddresses.length - 2} more saved address{orderedAddresses.length - 2 === 1 ? '' : 'es'}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Prominent Not Deliverable Indicator (Quick / Services / ShopIndia) */}
              {!quoteLoading && liveQuote && !liveQuote.allServiceable && (
                <div className="p-3.5 rounded-2xl border-2 border-red-200 bg-red-50 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-black text-red-800">Not Deliverable at Selected Address</p>
                      <p className="text-[11px] font-semibold text-red-700 leading-relaxed">
                        Currently not available at this address. Please change your delivery address or location.
                      </p>
                      {Array.isArray(liveQuote.unavailableItems) && liveQuote.unavailableItems.length > 0 && (
                        <ul className="list-disc list-inside text-[10.5px] font-semibold text-red-700 pt-0.5 space-y-0.5">
                          {liveQuote.unavailableItems.slice(0, 4).map((ui, idx) => (
                            <li key={`${ui.productId || idx}`}>
                              {ui.name || 'Item'}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-6">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingAddress(false);
                        setShowAllAddresses(true);
                        addrSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 text-[11px] font-extrabold hover:bg-red-100 cursor-pointer transition-colors"
                    >
                      Change Delivery Address
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLocModal(true)}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-extrabold hover:bg-red-700 cursor-pointer transition-colors"
                    >
                      Change Location
                    </button>
                  </div>
                </div>
              )}

            {/* Delivery & Shipping Live Store Breakdown */}
              {(quoteLoading || quoteError || (liveQuote?.storeBreakdown && liveQuote.storeBreakdown.length > 0)) && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-brand-slate font-heading flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-brand-blue" />
                      <span>{isShopVertical ? 'Shipping & Delivery ETA' : 'Fulfillment & Store Routing'}</span>
                    </h3>
                    {liveQuote?.storeBreakdown && liveQuote.storeBreakdown.filter(s => s.channel === 'traditional').length > 1 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {liveQuote.storeBreakdown.filter(s => s.channel === 'traditional').length} Separate Vendor Shipments
                      </span>
                    )}
                  </div>

                  {quoteLoading ? (
                    <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/70 flex items-center gap-2 text-xs font-bold text-blue-900">
                      <Loader2 className="w-4 h-4 animate-spin text-brand-blue shrink-0" />
                      <span>Checking availability &amp; live delivery charges for this address...</span>
                    </div>
                  ) : quoteError ? (
                    <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{quoteError}</span>
                    </div>
                  ) : liveQuote?.unserviceableMessage && isShopVertical ? (
                    <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{liveQuote.unserviceableMessage}</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {liveQuote?.storeBreakdown
                        ?.map((st, idx) => {
                          const isTrad = st.channel === 'traditional';
                          const minDays = parseInt(String(st.estimatedDeliveryDays || '3').match(/\d+/)?.[0] || '3', 10);
                          const etaBadge = !st.serviceable
                            ? 'Not Deliverable'
                            : !isTrad
                            ? (st.channel === 'quick_commerce' ? `⚡ 10–20 min${st.distanceKm != null ? ` • ${st.distanceKm} km` : ''}` : '🛠️ Doorstep Service')
                            : minDays === 0
                            ? '⚡ Same-Day Delivery'
                            : minDays === 1
                            ? '🚀 Delivery Tomorrow (1 Day)'
                            : `🚚 Delivery in ${st.estimatedDeliveryDays} Days${st.etd ? ` (by ${st.etd})` : ''}`;

                          return (
                            <div
                              key={`${st.vendorId || 'store'}-${idx}`}
                              className={`p-3 rounded-xl border text-xs space-y-1 ${
                                st.serviceable ? 'bg-slate-50 border-slate-200' : 'bg-red-50 border-red-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-extrabold text-brand-graphite truncate">{st.vendorName}</span>
                                  {st.reRouted && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">
                                      Nearest Store
                                    </span>
                                  )}
                                </div>
                                {!st.serviceable && (
                                  <span className="font-black text-red-600 shrink-0 text-[11px]">Unavailable</span>
                                )}
                                {showCharges && st.serviceable && (
                                  <span className={`font-black font-numbers shrink-0 ${st.shippingFee === 0 ? 'text-emerald-700' : 'text-brand-graphite'}`}>
                                    {st.shippingFee === 0 ? 'FREE' : `₹${st.shippingFee}`}
                                  </span>
                                )}
                              </div>
                              {isTrad && (
                                <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 font-semibold">
                                  <span>
                                    {(() => {
                                      const destCity = addresses.find(a => a.id === selectedAddress)?.city;
                                      return `From ${st.originCity || 'Vendor'}${destCity ? ` → ${destCity}` : ''} • ${st.chargeableWeightKg || 0.5} kg`;
                                    })()}
                                  </span>
                                  <span className="text-slate-600">{st.courierName}</span>
                                </div>
                              )}
                              <div className="flex items-center justify-between pt-1">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  st.serviceable ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-100 text-red-700'
                                }`}>
                                  {etaBadge}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {st.itemCount} item(s){isTrad ? ' • Separate GST Invoice' : ''}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {/* Independent Free Delivery Progress Banner (ShopIndia & Quick Instant) */}
              {(() => {
                const isItemService = (p: any) => p?.vertical === 'services' || p?.type === 'hvac_service' || p?.fulfillmentType === 'hvac_service';
                const isItemShop = (p: any) => (p?.vertical || 'shop') === 'shop' && !isItemService(p);
                const shopSub = cart.filter(i => isItemShop(i.product)).reduce((s, i) => s + i.product.price * i.quantity, 0);
                const quickSub = cart.filter(i => !isItemShop(i.product) && !isItemService(i.product)).reduce((s, i) => s + i.product.price * i.quantity, 0);

                const shopProg = liveQuote?.freeDeliveryProgress?.shop || {
                  enabled: freeRuleSettings.shopEnabled && freeRuleSettings.shopThreshold > 0,
                  threshold: freeRuleSettings.shopThreshold,
                  subtotal: shopSub,
                };
                const quickProg = liveQuote?.freeDeliveryProgress?.quick || {
                  enabled: freeRuleSettings.quickEnabled && freeRuleSettings.quickThreshold > 0,
                  threshold: freeRuleSettings.quickThreshold,
                  subtotal: quickSub,
                };

                return (
                  <div className="space-y-2.5">
                    {shopSub > 0 && (
                      <FreeDeliveryProgressBar
                        enabled={shopProg.enabled}
                        threshold={shopProg.threshold}
                        currentSubtotal={shopProg.subtotal}
                        verticalLabel={quickSub > 0 ? 'ShopIndia' : ''}
                        compact
                      />
                    )}
                    {quickSub > 0 && (
                      <FreeDeliveryProgressBar
                        enabled={quickProg.enabled}
                        threshold={quickProg.threshold}
                        currentSubtotal={quickProg.subtotal}
                        verticalLabel={shopSub > 0 ? 'Quick Instant' : ''}
                        compact
                      />
                    )}
                  </div>
                );
              })()}

              {/* Payment Method */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-brand-slate font-heading">2. Payment Method</h3>
                  <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    <span>Razorpay Verified</span>
                  </div>
                </div>

                {isShopVertical && (
                  <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Standard Courier Shipping: Online Payment Only</p>
                      <p className="text-[11px] text-blue-700 mt-0.5 leading-relaxed">
                        To ensure verified express logistics via 3PL courier partners, ShopIndia accepts UPI, Google Pay, PhonePe, Cards, NetBanking, and Wallets.
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2.5">
                  {/* Option 1: Razorpay Online Payment */}
                  <label
                    onClick={() => setSelectedPayment('razorpay')}
                    className={`flex items-start justify-between p-3.5 border-2 rounded-xl cursor-pointer transition-all ${selectedPayment === 'razorpay' ? 'border-brand-blue bg-blue-50/50 shadow-xs' : 'border-brand-border bg-white hover:border-slate-300'}`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${selectedPayment === 'razorpay' ? 'border-brand-blue' : 'border-slate-300'}`}>
                        {selectedPayment === 'razorpay' && <div className="w-2 h-2 rounded-full bg-brand-blue" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-brand-graphite text-xs">Razorpay Secure Checkout</span>
                          <span className="text-[9px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full uppercase tracking-wider">Recommended</span>
                        </div>
                        <p className="text-[11px] text-brand-slate mt-0.5 leading-relaxed">
                          Pay directly with UPI (Google Pay, PhonePe, Paytm, CRED), Credit/Debit Cards, NetBanking, or Wallets.
                        </p>
                      </div>
                    </div>
                  </label>

                  {/* Option 2: Cash on Delivery — Hidden for ShopIndia e-commerce */}
                  {!isShopVertical && (
                    <label
                      onClick={() => setSelectedPayment('COD')}
                      className={`flex items-start justify-between p-3.5 border-2 rounded-xl cursor-pointer transition-all ${selectedPayment === 'COD' ? 'border-brand-blue bg-blue-50/50 shadow-xs' : 'border-brand-border bg-white hover:border-slate-300'}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${selectedPayment === 'COD' ? 'border-brand-blue' : 'border-slate-300'}`}>
                          {selectedPayment === 'COD' && <div className="w-2 h-2 rounded-full bg-brand-blue" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-brand-graphite text-xs">Cash on Delivery (COD)</span>
                            <span className="text-[9px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full uppercase tracking-wider">Pay at Doorstep</span>
                          </div>
                          <p className="text-[11px] text-brand-slate mt-0.5 leading-relaxed">
                            Pay with cash or scan the delivery partner's official Razorpay QR at your doorstep.
                          </p>
                        </div>
                      </div>
                    </label>
                  )}
                </div>
              </div>

            </div>

            {/* Footer Summary */}
            <div className="bg-white border-t border-brand-border p-5 pb-safe">
              {!isCheckoutBlockedByServiceability && (
                <button
                  type="button"
                  onClick={() => setShowCharges((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-extrabold text-brand-blue mb-2.5 cursor-pointer hover:underline"
                >
                  <span>{showCharges ? 'Hide charges' : 'View all charges'}</span>
                  {showCharges ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              )}

              {showCharges && !isCheckoutBlockedByServiceability && (
                <div className="flex flex-col gap-2 mb-3 font-numbers text-xs text-brand-slate font-bold border-b border-brand-border pb-3">
                  <div className="flex justify-between">
                    <span>1. Product Charge ({cart.length} items)</span>
                    <span className="text-brand-graphite">₹{effectiveSubtotal.toLocaleString('en-IN')}</span>
                  </div>
                  {effectiveDiscount > 0 && (
                    <div className="flex justify-between text-brand-green">
                      <span>Discount applied</span>
                      <span>- ₹{effectiveDiscount.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>2. Platform Charge</span>
                    <span className="text-brand-graphite">
                      {quoteLoading && isShopVertical ? 'Calculating...' : `₹${(effectivePlatformFee || 0).toLocaleString('en-IN')}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>3. {isShopVertical ? 'Shipping Charge' : 'Delivery Fee'}</span>
                    <span className={effectiveDelivery === 0 ? 'text-brand-green' : 'text-brand-graphite'}>
                      {quoteLoading
                        ? 'Calculating...'
                        : effectiveDelivery === 0
                        ? 'FREE'
                        : `₹${effectiveDelivery.toLocaleString('en-IN')}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-400 font-normal">
                    <span>Taxes (GST Included)</span>
                    <span>Included</span>
                  </div>
                </div>
              )}

              <div className="flex justify-between mb-4 text-sm font-black text-brand-graphite font-numbers">
                <span>Total Payable</span>
                <span>₹{effectiveTotal.toLocaleString('en-IN')}</span>
              </div>

              <button
                disabled={isSubmitting || quoteLoading || isCheckoutBlockedByServiceability || hasOutOfStockInCart || !selectedAddress || (!selectedPayment && selectedPayment !== 'COD')}
                onClick={handlePlaceOrder}
                className="w-full py-3.5 bg-brand-green hover:bg-emerald-650 text-white rounded-button text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-premium disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing Order...</span>
                  </>
                ) : isCheckoutBlockedByServiceability ? (
                  <span>Not Deliverable at Selected Address</span>
                ) : (
                  <>
                    <span>Confirm Order — ₹{effectiveTotal.toLocaleString('en-IN')}</span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="mt-3 flex items-center justify-center gap-2 text-[10px] text-slate-500 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-green" />
                <span>100% Secure Checkout with Razorpay Encrypted Gateway</span>
              </div>
            </div>
          </motion.div>
        </>
      )}
      {prescriptionModalProduct && (
        <PrescriptionUploadModal
          isOpen={!!prescriptionModalProduct}
          onClose={() => setPrescriptionModalProduct(null)}
          productName={prescriptionModalProduct?.title}
          isRequired={prescriptionModalProduct?.requiresPrescription}
          onUploadSuccess={(data) => {
            const updatedProduct = {
              ...prescriptionModalProduct,
              specs: {
                ...prescriptionModalProduct.specs,
                'Prescription URL': data.prescriptionUrl,
                'Prescription File': data.fileName,
                'Patient Name': data.patientName,
                'Patient Age': data.patientAge || '',
                'Doctor Note': data.notes || '',
              },
            };
            updateCartItemProduct(updatedProduct);
            setPrescriptionModalProduct(null);
          }}
          onSkip={() => setPrescriptionModalProduct(null)}
        />
      )}
      <LocationModal isOpen={showLocModal} onClose={() => setShowLocModal(false)} />
    </AnimatePresence>
  );
};
