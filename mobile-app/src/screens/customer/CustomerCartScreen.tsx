import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  AppState,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { pickImageWithFallback } from '../../utils/imagePicker';
import {
  Trash2,
  Plus,
  Minus,
  Tag,
  MapPin,
  CheckCircle2,
  ShoppingBag,
  CreditCard,
  Banknote,
  AlertTriangle,
  Navigation,
  FileText,
  Clock,
  Store,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import { API_BASE, api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { FreeDeliveryProgressBar } from '../../components/FreeDeliveryProgressBar';
import { OperatingHoursModal } from '../../components/OperatingHoursBannerModal';
import { PrescriptionUploadModal } from '../../components/PrescriptionUploadModal';
import {
  RazorpayCheckoutModal,
  type RazorpaySuccessPayload,
} from '../../components/RazorpayCheckoutModal';

const isCartItemOutOfStock = (p: any) =>
  Boolean(p?.isOutOfStock || (typeof p?.stock === 'number' && p.stock <= 0));

export const CustomerCartScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { isAuthenticated, isGuest, user, logout } = useAuth();
  const {
    items,
    subtotal,
    selectedLocation,
    detectGpsLocation,
    updateQty,
    updateCartItemProduct,
    removeFromCart,
    clearCart,
  } = useCart();
  const { showInAppBanner } = useNotifications();

  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showAllAddresses, setShowAllAddresses] = useState(false);
  const [isAddingAddress, setIsAddingAddress] = useState(false);

  const [fullName, setFullName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState(selectedLocation.city || 'Hyderabad');
  const [stateName, setStateName] = useState('Telangana');
  const [pincode, setPincode] = useState(selectedLocation.pincode || '500060');
  const [savingAddr, setSavingAddr] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [pinnedCoords, setPinnedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [addrSearchQuery, setAddrSearchQuery] = useState('');
  const [addrSearchResults, setAddrSearchResults] = useState<any[]>([]);
  const [addrSearching, setAddrSearching] = useState(false);
  const [showCharges, setShowCharges] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const lastDefaultIdRef = useRef<string | null>(null);
  const appliedServiceAddrIdRef = useRef<string | null>(null);
  const addrSectionYRef = useRef<number>(0);

  useEffect(() => {
    if (!isAddingAddress || addrSearchQuery.trim().length < 2) {
      setAddrSearchResults([]);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      setAddrSearching(true);
      try {
        const res = await api.get<{ results?: any[] }>(
          `/api/tracking/search-address?q=${encodeURIComponent(addrSearchQuery.trim())}`,
          { signal: controller.signal }
        );
        if (!cancelled) setAddrSearchResults(Array.isArray(res?.results) ? res.results : []);
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') setAddrSearchResults([]);
      } finally {
        if (!cancelled) setAddrSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
      controller.abort();
    };
  }, [isAddingAddress, addrSearchQuery]);

  // Coupons state
  const [couponCode, setCouponCode] = useState('');
  const [couponApplied, setCouponApplied] = useState(false);
  const [appliedCouponData, setAppliedCouponData] = useState<any>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState<any[]>([]);

  // Operating status & free delivery rule fallback + live quote
  const [operatingStatus, setOperatingStatus] = useState<any>(null);
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);
  const [freeRules, setFreeRules] = useState({
    shopEnabled: false,
    shopThreshold: 0,
    quickEnabled: false,
    quickThreshold: 0,
  });
  const [quote, setQuote] = useState<any>(null);
  const [quoting, setQuoting] = useState(false);
  const [uploadingRxId, setUploadingRxId] = useState<string | null>(null);
  const [rxModalProduct, setRxModalProduct] = useState<any | null>(null);

  // Payment state matching CheckoutDrawer.tsx
  const isShopOrder = useMemo(
    () => items.some((it) => (it.product.vertical || 'shop') === 'shop'),
    [items]
  );
  const [paymentMethod, setPaymentMethod] = useState<'razorpay' | 'cod'>('razorpay');
  const [placing, setPlacing] = useState(false);

  // Active Razorpay WebView Modal state
  const [rzpSession, setRzpSession] = useState<{
    visible: boolean;
    keyId: string;
    razorpayOrderId: string;
    amount: number;
    currency: string;
    description: string;
    pendingOrderPayload: any;
  } | null>(null);

  useEffect(() => {
    if (isShopOrder && paymentMethod === 'cod') {
      setPaymentMethod('razorpay');
    }
  }, [isShopOrder, paymentMethod]);

  // Sync user name & phone when updated in profile
  useEffect(() => {
    if (user?.name && !fullName) setFullName(user.name);
    if (user?.phone) setPhone(user.phone);
  }, [user?.name, user?.phone]);

  // Fetch platform operating status & free delivery rules (initial, focus, foreground & 30s poll)
  const loadPricingConfig = useCallback(() => {
    api
      .get<any>('/api/orders/pricing-config')
      .then((res) => {
        if (res?.operatingStatus) setOperatingStatus(res.operatingStatus);
        if (res?.settings) {
          setFreeRules({
            shopEnabled: String(res.settings.shiprocket_free_delivery_enabled) === 'true',
            shopThreshold: parseFloat(res.settings.shiprocket_free_threshold) || 0,
            quickEnabled: String(res.settings.quick_free_delivery_enabled) === 'true',
            quickThreshold: parseFloat(res.settings.quick_free_threshold) || 0,
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadPricingConfig();
    const timer = setInterval(loadPricingConfig, 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') loadPricingConfig();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [loadPricingConfig]);

  useFocusEffect(
    useCallback(() => {
      loadPricingConfig();
    }, [loadPricingConfig])
  );

  const loadAddresses = useCallback(async () => {
    if (!isAuthenticated || isGuest) {
      setAddresses([]);
      setSelectedAddressId(null);
      return;
    }
    try {
      const res = await api.get<{ addresses: any[] }>('/api/customer/addresses');
      const list = res?.addresses || [];
      setAddresses(list);
      if (list.length > 0) {
        const def = list.find((a) => a.isDefault) || list[0];
        const defaultChanged = lastDefaultIdRef.current !== def.id;
        lastDefaultIdRef.current = def.id;
        const currentStillExists = selectedAddressId && list.some((a) => a.id === selectedAddressId);
        // Auto-sync to default address on initial load, when default changed in Account, or if previous selection was deleted
        if (defaultChanged || !currentStillExists) {
          setSelectedAddressId(def.id);
          setPinnedCoords(
            def.latitude && def.longitude ? { lat: Number(def.latitude), lng: Number(def.longitude) } : null
          );
          setFullName(def.fullName || user?.name || '');
          setPhone(def.mobile || user?.phone || '');
          setAddressLine([def.line1, def.line2, def.landmark].filter(Boolean).join(', '));
          setCity(def.city || 'Hyderabad');
          setStateName(def.state || 'Telangana');
          setPincode(def.pincode || '500060');
        }
      } else {
        lastDefaultIdRef.current = null;
        setIsAddingAddress(true);
      }
    } catch {
      // keep existing
    }
  }, [isAuthenticated, isGuest, user, selectedAddressId]);

  useEffect(() => {
    loadAddresses();
  }, [loadAddresses]);

  useFocusEffect(
    useCallback(() => {
      loadAddresses();
    }, [loadAddresses])
  );

  // Auto-select the exact Saved Address chosen inside ServiceBookingModal (once per service address ID)
  const serviceSelectedAddrId = useMemo(() => {
    const svc = items.find((it) => it.product.specs?.['Selected Address ID']);
    return svc?.product.specs?.['Selected Address ID'] || null;
  }, [items]);

  useEffect(() => {
    if (!serviceSelectedAddrId || addresses.length === 0) return;
    if (appliedServiceAddrIdRef.current === serviceSelectedAddrId) return;
    const match = addresses.find((a) => a.id === serviceSelectedAddrId);
    if (!match) return;
    appliedServiceAddrIdRef.current = serviceSelectedAddrId;
    setIsAddingAddress(false);
    setSelectedAddressId(match.id);
    setPinnedCoords(
      match.latitude && match.longitude ? { lat: Number(match.latitude), lng: Number(match.longitude) } : null
    );
    setFullName(match.fullName || user?.name || '');
    setPhone(match.mobile || user?.phone || '');
    setAddressLine([match.line1, match.line2, match.landmark].filter(Boolean).join(', '));
    setCity(match.city || 'Hyderabad');
    setStateName(match.state || 'Telangana');
    setPincode(match.pincode || '500060');
  }, [serviceSelectedAddrId, addresses, user?.name, user?.phone]);

  // Pre-fill blank Cart address/phone from ServiceBookingModal specs if provided
  useEffect(() => {
    const svc = items.find(
      (it) => it.product.specs?.['Service Address'] || it.product.specs?.['Contact Phone']
    );
    if (!svc) return;
    if (!addressLine.trim() && svc.product.specs?.['Service Address']) {
      setAddressLine(svc.product.specs['Service Address']);
    }
    if (!phone.trim() && svc.product.specs?.['Contact Phone']) {
      setPhone(svc.product.specs['Contact Phone']);
    }
  }, [items, addressLine, phone]);

  // Load Admin-created Active Coupons only when cart verticals change (not on every +/- qty tap)
  const cartVerticalsKey = useMemo(
    () => Array.from(new Set(items.map((it) => it.product.vertical || 'shop'))).sort().join(','),
    [items]
  );

  useEffect(() => {
    if (!cartVerticalsKey) {
      setAvailableCoupons([]);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    api
      .get<{ coupons?: any[] }>(
        `/api/customer/coupons/available?verticals=${encodeURIComponent(cartVerticalsKey)}`,
        { signal: controller.signal }
      )
      .then((res) => {
        if (!cancelled) setAvailableCoupons(res?.coupons || []);
      })
      .catch((err: any) => {
        if (!cancelled && err?.name !== 'AbortError') setAvailableCoupons([]);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cartVerticalsKey]);

  const validateAndApplyCoupon = useCallback(
    async (rawCode: string, isAutoRevalidate = false) => {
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
          items: items.map((it) => ({
            productId: it.product.id,
            quantity: it.quantity,
            price: it.product.price,
            vertical: it.product.vertical || 'shop',
          })),
        });
        if (res?.valid && res.coupon) {
          setCouponCode(res.coupon.code);
          setCouponApplied(true);
          setAppliedCouponData({
            ...res.coupon,
            discountAmount: res.discountAmount,
          });
          setCouponMsg(
            `"${res.coupon.code}" applied! You save ₹${Number(
              res.discountAmount || 0
            ).toLocaleString('en-IN')}.`
          );
        }
      } catch (err: any) {
        setCouponApplied(false);
        setAppliedCouponData(null);
        setCouponMsg(
          isAutoRevalidate
            ? `Coupon removed: ${err?.message || 'Cart no longer qualifies.'}`
            : err?.message || 'Invalid or ineligible coupon code.'
        );
      } finally {
        setValidatingCoupon(false);
      }
    },
    [items]
  );

  useEffect(() => {
    if (couponApplied && appliedCouponData?.code && items.length > 0) {
      const t = setTimeout(() => {
        validateAndApplyCoupon(appliedCouponData.code, true);
      }, 350);
      return () => clearTimeout(t);
    } else if (items.length === 0 && couponApplied) {
      setCouponApplied(false);
      setAppliedCouponData(null);
      setCouponMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const handleRemoveCoupon = () => {
    setCouponApplied(false);
    setAppliedCouponData(null);
    setCouponCode('');
    setCouponMsg(null);
  };

  // Authoritative Live Quote parsing res.quote cleanly (debounced + AbortController)
  const fetchQuote = useCallback(async (signal?: AbortSignal) => {
    const cleanPin = pincode.replace(/\D/g, '');
    if (items.length === 0 || cleanPin.length !== 6) {
      setQuote(null);
      return;
    }
    const selAddr = addresses.find((a) => a.id === selectedAddressId);
    const vertical = items[0]?.product?.vertical || 'shop';
    const verticalChannel =
      vertical === 'quick'
        ? 'quick_commerce'
        : vertical === 'services'
        ? 'hvac_service'
        : 'traditional';

    setQuoting(true);
    try {
      const res = await api.post<any>(
        '/api/orders/quote',
        {
          items: items.map((it) => ({
            productId: it.product.id,
            variantId: it.product.variantId,
            variantName: it.product.variantName,
            vendorId: it.product.vendorId,
            categoryId: it.product.categoryId,
            price: it.product.price,
            quantity: it.quantity,
            deliveryTime: it.product.deliveryTime,
          })),
          addressId: isAddingAddress ? undefined : (selAddr?.id || undefined),
          deliveryPincode: cleanPin,
          // Strictly use the booking address's own coordinates — never leak stale GPS
          latitude: isAddingAddress ? (pinnedCoords?.lat ?? undefined) : (selAddr?.latitude ?? undefined),
          longitude: isAddingAddress ? (pinnedCoords?.lng ?? undefined) : (selAddr?.longitude ?? undefined),
          couponCode: couponApplied && appliedCouponData?.code ? appliedCouponData.code : undefined,
          location: [addressLine, city, cleanPin].filter(Boolean).join(', '),
          vertical: verticalChannel,
        },
        signal ? { signal } : undefined
      );
      if (!signal?.aborted) {
        setQuote(res?.quote || res || null);
      }
    } catch (err: any) {
      if (!signal?.aborted && err?.name !== 'AbortError') {
        setQuote(null);
      }
    } finally {
      if (!signal?.aborted) {
        setQuoting(false);
      }
    }
  }, [
    items,
    pincode,
    addresses,
    selectedAddressId,
    pinnedCoords?.lat,
    pinnedCoords?.lng,
    couponApplied,
    appliedCouponData?.code,
    addressLine,
    city,
    isAddingAddress,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const t = setTimeout(() => {
      fetchQuote(controller.signal);
    }, 350);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [fetchQuote]);

  const handleSelectSavedAddress = (addr: any) => {
    setIsAddingAddress(false);
    setSelectedAddressId(addr.id);
    setPinnedCoords(
      addr.latitude && addr.longitude ? { lat: Number(addr.latitude), lng: Number(addr.longitude) } : null
    );
    setFullName(addr.fullName || fullName);
    setPhone(addr.mobile || phone);
    setAddressLine([addr.line1, addr.line2, addr.landmark].filter(Boolean).join(', '));
    setCity(addr.city || city);
    setStateName(addr.state || stateName);
    setPincode(addr.pincode || pincode);
  };

  const handleAutoFillGps = async () => {
    setDetectingGps(true);
    try {
      const loc = await detectGpsLocation();
      if (loc) {
        if (loc.lat && loc.lng) {
          setPinnedCoords({ lat: loc.lat, lng: loc.lng });
          const rev = await api
            .get<any>(`/api/tracking/reverse-geocode?lat=${loc.lat}&lng=${loc.lng}`)
            .catch(() => null);
          if (rev?.line1) {
            setAddressLine([rev.line1, rev.line2].filter(Boolean).join(', '));
          }
          if (rev?.city) setCity(rev.city);
          if (rev?.state) setStateName(rev.state);
          if (rev?.pincode && /^\d{6}$/.test(String(rev.pincode))) {
            setPincode(String(rev.pincode));
          } else {
            setPincode(loc.pincode);
          }
        } else {
          setCity(loc.city);
          setPincode(loc.pincode);
        }
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSaveNewAddress = async () => {
    const cleanPin = pincode.replace(/\D/g, '');
    if (!addressLine.trim() || cleanPin.length !== 6 || !phone.trim()) {
      Alert.alert(
        'Incomplete Address',
        'Please enter mobile number, house/street address, and a valid 6-digit pincode.'
      );
      return;
    }
    setSavingAddr(true);
    try {
      const res = await api.post<any>('/api/customer/addresses', {
        label: addrLabel.trim() || 'Home',
        fullName: fullName.trim() || user?.name || 'Customer',
        mobile: phone.trim(),
        line1: addressLine.trim(),
        city: city.trim() || 'Hyderabad',
        state: stateName.trim() || 'Telangana',
        pincode: cleanPin,
        latitude: pinnedCoords?.lat ?? undefined,
        longitude: pinnedCoords?.lng ?? undefined,
      });
      await loadAddresses();
      if (res?.address?.id) setSelectedAddressId(res.address.id);
      setIsAddingAddress(false);
      showInAppBanner({ title: 'Address Saved', body: `${addrLabel} • ${cleanPin}` });
    } catch (err: any) {
      Alert.alert('Address Error', err?.message || 'Unable to save address.');
    } finally {
      setSavingAddr(false);
    }
  };

  const handleUploadItemRx = async (product: any) => {
    setUploadingRxId(product.id);
    try {
      const asset = await pickImageWithFallback('gallery', {
        quality: 0.85,
        base64: false,
      });
      if (!asset) return;
      const form = new FormData();
      form.append('prescription', {
        uri: asset.uri,
        name: asset.fileName || `rx_${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      } as any);

      const res = await fetch(`${API_BASE}/api/orders/upload-prescription`, {
        method: 'POST',
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) throw new Error(json?.error || 'Upload failed.');

      updateCartItemProduct(product.id, {
        ...product,
        specs: {
          ...(product.specs || {}),
          'Prescription URL': json.url,
        },
      });
      showInAppBanner({ title: 'Prescription Attached', body: 'Verified Rx ready for checkout.' });
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Unable to upload prescription.');
    } finally {
      setUploadingRxId(null);
    }
  };

  const operatingBlockReason = useMemo(() => {
    if (!operatingStatus) return null;
    const hasQuick = items.some((it) => it.product.vertical === 'quick');
    const hasServices = items.some((it) => it.product.vertical === 'services');
    if (!hasQuick && !hasServices) return null;

    const targetsCart = (target: string) => {
      if (target === 'both') return hasQuick || hasServices;
      if (target === 'quick') return hasQuick;
      if (target === 'services') return hasServices;
      return false;
    };

    if (operatingStatus.fridayBreak?.isActive && targetsCart(operatingStatus.fridayBreak.verticals)) {
      return `Orders temporarily paused for Friday Break (${operatingStatus.fridayBreak.formattedStart} – ${operatingStatus.fridayBreak.formattedEnd}).`;
    }
    if (
      operatingStatus.midnightBlackout?.isActive &&
      targetsCart(operatingStatus.midnightBlackout.verticals)
    ) {
      return `Quick & Service orders paused during overnight hours (${operatingStatus.midnightBlackout.formattedStart} – ${operatingStatus.midnightBlackout.formattedEnd}).`;
    }
    return null;
  }, [operatingStatus, items]);

  const missingMandatoryRx = useMemo(
    () => items.find((it) => it.product.requiresPrescription && !it.product.specs?.['Prescription URL']),
    [items]
  );

  const hasOutOfStockItem = useMemo(
    () => items.some((it) => isCartItemOutOfStock(it.product)),
    [items]
  );
  const deliveryFee = Number(quote?.deliveryFee ?? 0);
  const platformFee = Number(quote?.platformFee ?? 0);
  const discountAmt = Number(
    quote?.discount ?? (couponApplied ? appliedCouponData?.discountAmount || 0 : 0)
  );
  const grandTotal = Number(
    quote && !quote.pincodeRequired
      ? quote.total
      : Math.max(0, subtotal - discountAmt + deliveryFee + platformFee)
  );
  const unserviceable = Boolean(quote && quote.allServiceable === false);

  const finalizeOrderAfterPayment = async (
    orderPayload: any,
    razorpayPayment?: RazorpaySuccessPayload
  ) => {
    setPlacing(true);
    try {
      const finalPayload = razorpayPayment
        ? {
            ...orderPayload,
            paymentMethod: 'razorpay',
            paymentMethodId: 'razorpay',
            razorpayPayment: {
              orderId: razorpayPayment.razorpay_order_id,
              paymentId: razorpayPayment.razorpay_payment_id,
              signature: razorpayPayment.razorpay_signature,
            },
          }
        : orderPayload;

      const res = await api.post<any>('/api/orders', finalPayload);
      clearCart();
      handleRemoveCoupon();
      const orderNum =
        res?.orderNumber || res?.order?.orderNumber || res?.subOrders?.[0]?.orderNumber || '';
      showInAppBanner({
        title: razorpayPayment ? 'Payment Verified & Order Placed!' : 'Order Placed Successfully!',
        body: orderNum ? `Order #${orderNum} is confirmed.` : 'Your order is confirmed.',
        type: 'order',
      });
      navigation.navigate('Orders');
    } catch (err: any) {
      Alert.alert(
        'Order Verification Notice',
        err?.message || 'Unable to place order. Please contact support if amount was debited.'
      );
    } finally {
      setPlacing(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (items.length === 0 || unserviceable || operatingBlockReason || hasOutOfStockItem) {
      if (hasOutOfStockItem) {
        Alert.alert('Out of Stock Item', 'Remove out-of-stock items before checking out.');
      }
      return;
    }

    if (isGuest || !isAuthenticated) {
      Alert.alert(
        'Sign In Required',
        'Please sign in with your Customer account or Google to complete checkout.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Go to Login', onPress: () => logout() },
        ]
      );
      return;
    }

    if (missingMandatoryRx) {
      Alert.alert(
        'Prescription Required',
        `Please upload a doctor prescription for "${missingMandatoryRx.product.title}".`
      );
      return;
    }

    const cleanPin = pincode.replace(/\D/g, '');
    if (cleanPin.length !== 6 || !addressLine.trim() || !phone.trim()) {
      Alert.alert(
        'Delivery Details Required',
        'Enter receiver mobile, full street address, and a valid 6-digit pincode.'
      );
      return;
    }

    const selAddr = addresses.find((a) => a.id === selectedAddressId);
    const serviceItem = items.find(
      (it) => it.product.deliveryTime || it.product.specs?.['Scheduled Slot'] || it.product.vertical === 'services'
    );
    const scheduledSlotInfo =
      serviceItem?.product.deliveryTime || serviceItem?.product.specs?.['Scheduled Slot'] || undefined;
    const bookingMode =
      serviceItem?.product.specs?.['Booking Mode'] ||
      (scheduledSlotInfo?.includes('Instant') ? 'instant' : serviceItem ? 'scheduled' : undefined);
    const combinedNotes = [
      scheduledSlotInfo,
      serviceItem?.product.specs?.['Service Address']
        ? `Service Address: ${serviceItem.product.specs['Service Address']}`
        : null,
      serviceItem?.product.specs?.['Contact Phone']
        ? `Contact: ${serviceItem.product.specs['Contact Phone']}`
        : null,
      serviceItem?.product.specs?.['WhatsApp Number']
        ? `WhatsApp: ${serviceItem.product.specs['WhatsApp Number']}`
        : null,
      serviceItem?.product.specs?.['Special Notes']
        ? `Note: ${serviceItem.product.specs['Special Notes']}`
        : null,
    ]
      .filter(Boolean)
      .join(' | ');

    const rxItem = items.find(
      (it) => it.product.specs?.['Prescription URL'] || it.product.requiresPrescription
    );

    const vertical = items[0]?.product?.vertical || 'shop';
    const baseOrderPayload = {
      items: items.map((it) => ({
        productId: it.product.id,
        variantId: it.product.variantId,
        variantName: it.product.variantName,
        quantity: it.quantity,
        price: it.product.price,
        deliveryTime: it.product.deliveryTime,
        specs: it.product.specs,
      })),
      vertical,
      addressId: isAddingAddress ? undefined : (selAddr?.id || undefined),
      deliveryPincode: cleanPin,
      latitude: isAddingAddress ? (pinnedCoords?.lat ?? undefined) : (selAddr?.latitude ?? undefined),
      longitude: isAddingAddress ? (pinnedCoords?.lng ?? undefined) : (selAddr?.longitude ?? undefined),
      couponCode: couponApplied && appliedCouponData?.code ? appliedCouponData.code : undefined,
      location: `${addressLine.trim()}, ${city.trim() || 'Hyderabad'} - ${cleanPin}`,
      total: grandTotal,
      notes: combinedNotes || undefined,
      bookingMode,
      prescriptionUrl: rxItem?.product.specs?.['Prescription URL'] || undefined,
      prescriptionPatient: rxItem?.product.specs?.['Patient Name'] || undefined,
      prescriptionAge: rxItem?.product.specs?.['Patient Age'] || undefined,
    };

    // Enforce Online Razorpay for ShopIndia orders
    const effectivePayment = isShopOrder ? 'razorpay' : paymentMethod;

    if (effectivePayment === 'cod') {
      await finalizeOrderAfterPayment({
        ...baseOrderPayload,
        paymentMethod: 'cod',
        paymentMethodId: 'COD',
      });
      return;
    }

    // Real Atomic Razorpay Pre-Order Intent Flow — NO database order created until Razorpay succeeds
    setPlacing(true);
    try {
      const intent = await api.post<{
        razorpayOrderId: string;
        amount: number;
        currency: string;
        keyId: string;
        receiptNumber: string;
      }>('/api/payments/create-intent', {
        items: baseOrderPayload.items,
        total: grandTotal,
        addressId: baseOrderPayload.addressId,
        deliveryPincode: cleanPin,
        latitude: baseOrderPayload.latitude,
        longitude: baseOrderPayload.longitude,
        couponCode: baseOrderPayload.couponCode,
        location: baseOrderPayload.location,
        vertical,
      });

      setRzpSession({
        visible: true,
        keyId: intent.keyId,
        razorpayOrderId: intent.razorpayOrderId,
        amount: intent.amount,
        currency: intent.currency || 'INR',
        description: `Order Checkout (${intent.receiptNumber})`,
        pendingOrderPayload: baseOrderPayload,
      });
    } catch (err: any) {
      Alert.alert(
        'Payment Initialization Failed',
        err?.message || 'Unable to start Razorpay checkout.'
      );
    } finally {
      setPlacing(false);
    }
  };

  if (items.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Your Cart</Text>
        </View>
        <View style={styles.emptyBox}>
          <ShoppingBag size={44} color={COLORS.slate} />
          <Text style={styles.emptyTitle}>Your Cart is Empty</Text>
          <Text style={styles.emptySub}>
            Explore ShopIndia, Quick 10-Min groceries, or Doorstep Services.
          </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.shopNowBtn}>
            <Text style={styles.shopNowText}>Browse Storefront</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Cart & Checkout ({items.length})</Text>
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {operatingBlockReason && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setOperatingModalOpen(true)}
            style={styles.warnBanner}
          >
            <Clock size={16} color="#B45309" />
            <Text style={styles.warnText}>{operatingBlockReason} Tap for reopening countdown.</Text>
          </TouchableOpacity>
        )}

        {/* Cart Items */}
        {items.map(({ product, quantity }) => {
          const cartKey = product.variantId ? `${product.id}::${product.variantId}` : product.id;
          const needsRx = product.requiresPrescription && !product.specs?.['Prescription URL'];
          const hasRx = Boolean(product.specs?.['Prescription URL']);
          return (
            <View key={cartKey} style={styles.itemCardWrap}>
              <View style={styles.itemCard}>
                <Image
                  source={{ uri: resolveImageUrl(product.image) }}
                  style={styles.itemImg}
                  resizeMode="contain"
                />
                <View style={styles.itemInfo}>
                  <Text style={styles.itemTitle} numberOfLines={2}>
                    {product.title}{product.variantName ? ` (${product.variantName})` : ''}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {product.vertical.toUpperCase()}
                    {product.deliveryTime ? ` • ${product.deliveryTime}` : ''}
                  </Text>
                  <Text style={styles.itemPrice}>
                    ₹{(Number(product.price || 0) * quantity).toLocaleString('en-IN')}
                  </Text>
                </View>
                <View style={styles.itemControls}>
                  <View style={styles.stepper}>
                    <TouchableOpacity onPress={() => updateQty(cartKey, quantity - 1)}>
                      <Minus size={14} color={COLORS.navy} />
                    </TouchableOpacity>
                    <Text style={styles.qtyVal}>{quantity}</Text>
                    <TouchableOpacity onPress={() => updateQty(cartKey, quantity + 1)}>
                      <Plus size={14} color={COLORS.navy} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => removeFromCart(cartKey)} style={styles.delBtn}>
                    <Trash2 size={15} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              </View>

              {(needsRx || hasRx) && (
                <TouchableOpacity
                  disabled={uploadingRxId === product.id}
                  onPress={() => setRxModalProduct(product)}
                  style={[styles.rxInlineBtn, hasRx && styles.rxInlineBtnDone]}
                >
                  <FileText size={13} color={hasRx ? COLORS.quickGreen : COLORS.danger} />
                  <Text
                    style={[
                      styles.rxInlineTxt,
                      { color: hasRx ? COLORS.quickGreen : COLORS.danger },
                    ]}
                  >
                    {uploadingRxId === product.id
                      ? 'Uploading Prescription...'
                      : hasRx
                      ? 'Prescription Uploaded ✓ (Tap to update)'
                      : 'Upload Mandatory Prescription (Rx)'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}

        {/* Delivery Address */}
        <View
          style={styles.sectionCard}
          onLayout={(e) => {
            addrSectionYRef.current = e.nativeEvent.layout.y;
          }}
        >
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.rowGap}>
              <MapPin size={16} color={COLORS.navy} />
              <Text style={styles.sectionTitle}>Delivery Address</Text>
            </View>
            <TouchableOpacity onPress={() => setIsAddingAddress((v) => !v)}>
              <Text style={styles.linkTxt}>
                {isAddingAddress ? 'Select Saved' : '+ Add New Address'}
              </Text>
            </TouchableOpacity>
          </View>

          {addresses.length > 0 && !isAddingAddress && (
            <View style={{ marginBottom: 10 }}>
              <View style={styles.addrChipsWrap}>
                {(showAllAddresses ? addresses : addresses.slice(0, 2)).map((addr) => {
                  const active = selectedAddressId === addr.id;
                  return (
                    <TouchableOpacity
                      key={addr.id}
                      onPress={() => handleSelectSavedAddress(addr)}
                      style={[styles.savedChip, active && styles.savedChipActive]}
                    >
                      <Text style={[styles.savedLabel, active && { color: COLORS.navy }]} numberOfLines={2}>
                        {addr.label || 'Home'}{addr.isDefault ? ' ★ Default' : ''} • {addr.city || ''} - {addr.pincode}
                      </Text>
                      {addr.line1 ? (
                        <Text style={styles.savedAddrSub} numberOfLines={1}>
                          {addr.line1}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
              {addresses.length > 2 && (
                <TouchableOpacity
                  onPress={() => setShowAllAddresses((v) => !v)}
                  style={styles.viewMoreAddrBtn}
                >
                  <Text style={styles.viewMoreAddrTxt}>
                    {showAllAddresses
                      ? 'Show fewer addresses'
                      : `View ${addresses.length - 2} more saved address${addresses.length - 2 === 1 ? '' : 'es'}`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {isAddingAddress && (
            <View style={{ marginBottom: 8, gap: 6 }}>
              {/* Live Area / Colony Search Autocomplete */}
              <View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                    backgroundColor: '#F8FAFC',
                    borderRadius: 10,
                    paddingHorizontal: 10,
                  }}
                >
                  <Search size={14} color={COLORS.shopBlue} />
                  <TextInput
                    value={addrSearchQuery}
                    onChangeText={setAddrSearchQuery}
                    placeholder="Search area, colony, landmark or pincode..."
                    style={{ flex: 1, paddingVertical: 8, fontSize: 12.5, color: COLORS.graphite }}
                  />
                  {addrSearching && <ActivityIndicator size="small" color={COLORS.shopBlue} />}
                </View>
                {addrSearchResults.length > 0 && (
                  <View
                    style={{
                      marginTop: 4,
                      borderWidth: 1,
                      borderColor: COLORS.border,
                      borderRadius: 10,
                      backgroundColor: COLORS.white,
                      overflow: 'hidden',
                    }}
                  >
                    {addrSearchResults.slice(0, 5).map((geo, idx) => (
                      <TouchableOpacity
                        key={`${geo.latitude}-${geo.longitude}-${idx}`}
                        onPress={() => {
                          setSelectedAddressId(null);
                          setAddressLine(
                            geo.line1 ||
                              [geo.road, geo.colony || geo.area].filter(Boolean).join(', ') ||
                              geo.formattedAddress ||
                              ''
                          );
                          if (geo.city || geo.district) setCity(geo.city || geo.district);
                          if (geo.state) setStateName(geo.state);
                          if (geo.pincode && /^\d{6}$/.test(String(geo.pincode))) {
                            setPincode(String(geo.pincode));
                          }
                          if (geo.latitude && geo.longitude) {
                            setPinnedCoords({ lat: Number(geo.latitude), lng: Number(geo.longitude) });
                          }
                          setAddrSearchQuery('');
                          setAddrSearchResults([]);
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderBottomWidth: idx < Math.min(addrSearchResults.length, 5) - 1 ? 1 : 0,
                          borderBottomColor: '#F1F5F9',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <MapPin size={13} color={COLORS.shopBlue} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.graphite }} numberOfLines={1}>
                            {geo.area || geo.colony || geo.road || geo.city}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: COLORS.slate }} numberOfLines={1}>
                            {[geo.city, geo.state, geo.pincode].filter(Boolean).join(', ')}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
              <TouchableOpacity
                disabled={detectingGps}
                onPress={handleAutoFillGps}
                style={styles.gpsFillBtn}
              >
                {detectingGps ? (
                  <ActivityIndicator size="small" color={COLORS.shopBlue} />
                ) : (
                  <>
                    <Navigation size={13} color={COLORS.shopBlue} />
                    <Text style={styles.gpsFillTxt}>Auto-Fill Address via GPS</Text>
                  </>
                )}
              </TouchableOpacity>
              <TextInput
                value={addrLabel}
                onChangeText={setAddrLabel}
                placeholder="Address Label (Home / Work)"
                style={styles.input}
              />
            </View>
          )}

          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Receiver Full Name"
            style={styles.input}
          />
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="10-digit Mobile Number"
            keyboardType="phone-pad"
            style={styles.input}
          />
          <TextInput
            value={addressLine}
            onChangeText={(t) => {
              setSelectedAddressId(null);
              setPinnedCoords(null);
              setAddressLine(t);
            }}
            placeholder="House / Flat No, Street, Landmark"
            style={styles.input}
          />
          <View style={styles.rowInputs}>
            <TextInput
              value={city}
              onChangeText={(t) => {
                setSelectedAddressId(null);
                setPinnedCoords(null);
                setCity(t);
              }}
              placeholder="City"
              style={[styles.input, { flex: 1 }]}
            />
            <TextInput
              value={pincode}
              onChangeText={(t) => {
                setSelectedAddressId(null);
                setPinnedCoords(null);
                setPincode(t);
              }}
              placeholder="Pincode"
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.input, { width: 110 }]}
            />
          </View>

          {isAddingAddress && isAuthenticated && !isGuest && (
            <TouchableOpacity
              disabled={savingAddr}
              onPress={handleSaveNewAddress}
              style={styles.saveAddrBtn}
            >
              <Text style={styles.saveAddrTxt}>
                {savingAddr ? 'Saving Address...' : 'Save Address to Account'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Prominent Not Deliverable Indicator (Cloned from Website CheckoutDrawer) */}
        {!quoting && unserviceable && (
          <View
            style={{
              backgroundColor: '#FEF2F2',
              borderWidth: 1.5,
              borderColor: '#FECACA',
              borderRadius: 16,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <AlertTriangle size={17} color={COLORS.danger} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 13, fontWeight: '900', color: '#991B1B' }}>
                  Not Deliverable at Selected Address
                </Text>
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#B91C1C', lineHeight: 16 }}>
                  Currently not available at this address. Please change your delivery address or location.
                </Text>
                {Array.isArray(quote?.unavailableItems) && quote.unavailableItems.length > 0 && (
                  <View style={{ marginTop: 4, gap: 2 }}>
                    {quote.unavailableItems.slice(0, 4).map((ui: any, idx: number) => (
                      <Text key={`${ui.productId || idx}`} style={{ fontSize: 11, fontWeight: '700', color: '#B91C1C' }}>
                        • {ui.name || 'Item'}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, paddingLeft: 25, flexWrap: 'wrap' }}>
              <TouchableOpacity
                onPress={() => {
                  setIsAddingAddress(false);
                  setShowAllAddresses(true);
                  scrollRef.current?.scrollTo({ y: Math.max(0, addrSectionYRef.current - 12), animated: true });
                }}
                style={{
                  backgroundColor: COLORS.white,
                  borderWidth: 1,
                  borderColor: '#FCA5A5',
                  paddingHorizontal: 11,
                  paddingVertical: 7,
                  borderRadius: 9,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#B91C1C' }}>
                  Change Delivery Address
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('Home', { openLocationModal: true })}
                style={{
                  backgroundColor: COLORS.danger,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 9,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.white }}>
                  Change Location
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Promo Coupons Card — Cloned from Website Cart.tsx (Admin Available Coupons + Validation) */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.rowGap}>
              <Tag size={16} color={COLORS.quickOrange} />
              <Text style={styles.sectionTitle}>
                {couponApplied ? 'Coupon Applied' : 'Apply Coupon Code'}
              </Text>
            </View>
            {couponApplied && (
              <TouchableOpacity onPress={handleRemoveCoupon}>
                <Text style={styles.removeTxt}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.rowInputs}>
            <TextInput
              value={couponCode}
              onChangeText={(t) => setCouponCode(t.toUpperCase())}
              placeholder="Enter coupon code"
              autoCapitalize="characters"
              style={[styles.input, { flex: 1, marginTop: 0 }]}
            />
            <TouchableOpacity
              disabled={validatingCoupon}
              onPress={() => validateAndApplyCoupon(couponCode, false)}
              style={[styles.applyBtn, validatingCoupon && { opacity: 0.6 }]}
            >
              <Text style={styles.applyText}>{validatingCoupon ? '...' : 'Apply'}</Text>
            </TouchableOpacity>
          </View>

          {couponMsg ? (
            <Text
              style={[
                styles.couponMsg,
                { color: couponApplied ? COLORS.quickGreen : COLORS.danger },
              ]}
            >
              {couponMsg}
            </Text>
          ) : null}

          {/* Admin-Created Available Coupons List */}
          {availableCoupons.length > 0 && (
            <View style={styles.availWrap}>
              <Text style={styles.availHead}>
                AVAILABLE COUPONS ({availableCoupons.length})
              </Text>
              {availableCoupons.map((c) => {
                const eligibleSub = items
                  .filter((it) => {
                    const iv = it.product.vertical || 'shop';
                    return c.vertical === 'both'
                      ? iv === 'shop' || iv === 'quick'
                      : c.vertical === iv;
                  })
                  .reduce((s, it) => s + Number(it.product.price || 0) * it.quantity, 0);
                const meetsMin = eligibleSub >= (c.minOrderValue || 0);
                const isSelected = couponApplied && appliedCouponData?.code === c.code;
                const shortfall = Math.max(0, Math.ceil((c.minOrderValue || 0) - eligibleSub));

                return (
                  <View
                    key={c.id}
                    style={[
                      styles.couponCard,
                      isSelected && styles.couponCardActive,
                      !meetsMin && { opacity: 0.8 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.couponTitle} numberOfLines={1}>
                        {c.title || 'Special Offer'}
                      </Text>
                      <View style={styles.couponMetaRow}>
                        <View style={styles.codeBadge}>
                          <Text style={styles.codeBadgeTxt}>{c.code}</Text>
                        </View>
                        <Text style={styles.couponOffTxt}>
                          {c.discountType === 'PERCENTAGE'
                            ? `${c.discountValue}% OFF`
                            : `₹${c.discountValue} OFF`}
                          {c.maxDiscount && c.discountType === 'PERCENTAGE'
                            ? ` (up to ₹${c.maxDiscount})`
                            : ''}
                        </Text>
                      </View>
                      <Text style={styles.couponSubTxt}>
                        {meetsMin
                          ? `${c.verticalLabel || c.vertical}${
                              c.minOrderValue > 0 ? ` • Min ₹${c.minOrderValue}` : ''
                            }`
                          : `Add ₹${shortfall.toLocaleString('en-IN')} more to unlock (Min ₹${
                              c.minOrderValue
                            })`}
                      </Text>
                    </View>
                    <TouchableOpacity
                      disabled={!meetsMin || validatingCoupon || isSelected}
                      onPress={() => validateAndApplyCoupon(c.code, false)}
                      style={[
                        styles.couponApplyBtn,
                        isSelected && { backgroundColor: COLORS.quickGreen },
                        !meetsMin && { backgroundColor: '#CBD5E1' },
                      ]}
                    >
                      <Text style={styles.couponApplyTxt}>
                        {isSelected ? 'Applied' : meetsMin ? 'Apply' : 'Locked'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Payment Method Selector — Real Razorpay Gateway vs COD */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <CreditCard size={16} color={COLORS.shopBlue} />
            <Text style={styles.sectionTitle}>Payment Method</Text>
          </View>

          <TouchableOpacity
            onPress={() => setPaymentMethod('razorpay')}
            style={[
              styles.payCard,
              (paymentMethod === 'razorpay' || isShopOrder) && styles.payCardActive,
            ]}
          >
            <CreditCard
              size={18}
              color={paymentMethod === 'razorpay' || isShopOrder ? COLORS.shopBlue : COLORS.slate}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.payTitle}>Pay Online via Razorpay</Text>
              <Text style={styles.paySub}>UPI (GPay / PhonePe), Cards, Wallets & NetBanking</Text>
            </View>
            <CheckCircle2
              size={18}
              color={paymentMethod === 'razorpay' || isShopOrder ? COLORS.shopBlue : '#CBD5E1'}
            />
          </TouchableOpacity>

          {isShopOrder ? (
            <Text style={styles.shopPayNotice}>
              Online Razorpay payment is required for ShopIndia national courier orders.
            </Text>
          ) : (
            <TouchableOpacity
              onPress={() => setPaymentMethod('cod')}
              style={[
                styles.payCard,
                { marginTop: 8 },
                paymentMethod === 'cod' && styles.payCardActive,
              ]}
            >
              <Banknote
                size={18}
                color={paymentMethod === 'cod' ? COLORS.quickGreen : COLORS.slate}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.payTitle}>Cash / UPI on Delivery</Text>
                <Text style={styles.paySub}>Pay partner via Cash or UPI QR when delivered</Text>
              </View>
              <CheckCircle2
                size={18}
                color={paymentMethod === 'cod' ? COLORS.quickGreen : '#CBD5E1'}
              />
            </TouchableOpacity>
          )}
        </View>

        {/* Independent Free Delivery Progress Bars (ShopIndia & Quick Instant) */}
        {(() => {
          const shopSub = items
            .filter((it) => (it.product.vertical || 'shop') === 'shop')
            .reduce((s, it) => s + Number(it.product.price || 0) * it.quantity, 0);
          const quickSub = items
            .filter((it) => it.product.vertical === 'quick')
            .reduce((s, it) => s + Number(it.product.price || 0) * it.quantity, 0);

          const shopProg = quote?.freeDeliveryProgress?.shop || {
            enabled: freeRules.shopEnabled && freeRules.shopThreshold > 0,
            threshold: freeRules.shopThreshold,
            subtotal: shopSub,
          };
          const quickProg = quote?.freeDeliveryProgress?.quick || {
            enabled: freeRules.quickEnabled && freeRules.quickThreshold > 0,
            threshold: freeRules.quickThreshold,
            subtotal: quickSub,
          };

          return (
            <>
              {shopSub > 0 && (
                <FreeDeliveryProgressBar
                  enabled={Boolean(shopProg.enabled)}
                  threshold={Number(shopProg.threshold || 0)}
                  currentSubtotal={Number(shopProg.subtotal ?? shopSub)}
                  verticalLabel={quickSub > 0 ? 'ShopIndia' : undefined}
                />
              )}
              {quickSub > 0 && (
                <FreeDeliveryProgressBar
                  enabled={Boolean(quickProg.enabled)}
                  threshold={Number(quickProg.threshold || 0)}
                  currentSubtotal={Number(quickProg.subtotal ?? quickSub)}
                  verticalLabel={shopSub > 0 ? 'Quick Instant' : undefined}
                />
              )}
            </>
          );
        })()}

        {/* Store Routing & Serviceability + Authoritative Price Breakdown */}
        <View style={styles.sectionCard}>
          {Array.isArray(quote?.storeBreakdown) && quote.storeBreakdown.length > 0 && (
            <View style={styles.breakdownBox}>
              {quote.storeBreakdown.map((sb: any, idx: number) => {
                const etaText =
                  sb.serviceable === false
                    ? 'Not Available'
                    : sb.channel === 'quick_commerce'
                    ? '10-20 mins'
                    : sb.channel === 'hvac_service'
                    ? 'As scheduled'
                    : sb.estimatedDeliveryDays
                    ? /min|day|scheduled/i.test(String(sb.estimatedDeliveryDays))
                      ? String(sb.estimatedDeliveryDays)
                      : `${sb.estimatedDeliveryDays} days`
                    : '';
                return (
                  <View key={`sb-${idx}`} style={styles.sbRow}>
                    <Store size={12} color={COLORS.slate} />
                    <Text style={styles.sbText} numberOfLines={2}>
                      {sb.vendorName || 'ShopIndia'}
                      {sb.reRouted ? ' (Nearest Store)' : ''}
                      {sb.originCity
                        ? ` • From ${sb.originCity}${city ? ` → ${city}` : ''}`
                        : ''}
                      {sb.courierName ? ` (${sb.courierName})` : ''}
                      {etaText ? ` • ${etaText}` : ''}
                    </Text>
                    {sb.serviceable === false && (
                      <Text style={[styles.sbFeeTxt, { color: COLORS.danger }]}>Unavailable</Text>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {/* Collapsible Charges Breakdown — hidden until user taps "View all charges"; Delivery fee LAST */}
          {!unserviceable && (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => setShowCharges((v) => !v)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 6,
                marginBottom: showCharges ? 4 : 0,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.shopBlue }}>
                {showCharges ? 'Hide charges' : 'View all charges'}
              </Text>
              {showCharges ? (
                <ChevronUp size={15} color={COLORS.shopBlue} />
              ) : (
                <ChevronDown size={15} color={COLORS.shopBlue} />
              )}
            </TouchableOpacity>
          )}

          {showCharges && !unserviceable && (
            <View style={{ paddingBottom: 4 }}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Item Subtotal</Text>
                <Text style={styles.summaryVal}>₹{subtotal.toLocaleString('en-IN')}</Text>
              </View>
              {discountAmt > 0 && (
                <View style={styles.summaryRow}>
                  <Text style={[styles.summaryLabel, { color: COLORS.quickGreen }]}>
                    Coupon Discount
                  </Text>
                  <Text style={[styles.summaryVal, { color: COLORS.quickGreen }]}>
                    -₹{discountAmt.toLocaleString('en-IN')}
                  </Text>
                </View>
              )}
              {platformFee > 0 && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Platform & Handling Fee</Text>
                  <Text style={styles.summaryVal}>₹{platformFee}</Text>
                </View>
              )}
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Delivery & Shipping Fee</Text>
                <Text style={[styles.summaryVal, deliveryFee === 0 && { color: COLORS.quickGreen }]}>
                  {quoting ? '...' : deliveryFee > 0 ? `₹${deliveryFee}` : 'FREE'}
                </Text>
              </View>
            </View>
          )}

          <View style={[styles.summaryRow, styles.totalRow]}>
            <Text style={styles.totalLabel}>Total Payable</Text>
            <Text style={styles.totalVal}>₹{Number(grandTotal).toLocaleString('en-IN')}</Text>
          </View>

          {hasOutOfStockItem && (
            <View style={styles.errBanner}>
              <AlertTriangle size={15} color={COLORS.danger} />
              <Text style={styles.errText}>
                One or more items in your cart are out of stock. Remove them to proceed.
              </Text>
            </View>
          )}

          <TouchableOpacity
            disabled={placing || unserviceable || Boolean(operatingBlockReason) || hasOutOfStockItem}
            onPress={handlePlaceOrder}
            style={[
              styles.placeBtn,
              (placing || unserviceable || Boolean(operatingBlockReason) || hasOutOfStockItem) && { opacity: 0.55 },
            ]}
          >
            {placing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={styles.placeBtnText}>
                {isGuest
                  ? 'Sign In & Checkout'
                  : unserviceable
                  ? 'Not Deliverable at Selected Address'
                  : (isShopOrder || paymentMethod === 'razorpay')
                  ? `Pay ₹${Number(grandTotal).toLocaleString('en-IN')} via Razorpay`
                  : `Place Order (₹${Number(grandTotal).toLocaleString('en-IN')} COD)`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {rzpSession && (
        <RazorpayCheckoutModal
          visible={rzpSession.visible}
          keyId={rzpSession.keyId}
          razorpayOrderId={rzpSession.razorpayOrderId}
          amount={rzpSession.amount}
          currency={rzpSession.currency}
          description={rzpSession.description}
          prefill={{
            name: fullName || user?.name,
            email: user?.email,
            contact: phone || user?.phone,
          }}
          onSuccess={(payload) => {
            const pendingPayload = rzpSession.pendingOrderPayload;
            setRzpSession(null);
            finalizeOrderAfterPayment(pendingPayload, payload);
          }}
          onDismiss={() => {
            setRzpSession(null);
          }}
          onError={(msg) => {
            setRzpSession(null);
            Alert.alert('Payment Not Completed', msg || 'Razorpay checkout was cancelled.');
          }}
        />
      )}

      <OperatingHoursModal
        visible={operatingModalOpen}
        onClose={() => setOperatingModalOpen(false)}
        status={operatingStatus}
        vertical={items.some((it) => it.product.vertical === 'services') ? 'services' : 'quick'}
      />

      <PrescriptionUploadModal
        visible={Boolean(rxModalProduct)}
        productName={rxModalProduct?.title}
        isRequired={Boolean(rxModalProduct?.requiresPrescription)}
        initialUrl={rxModalProduct?.specs?.['Prescription URL'] || ''}
        initialPatientName={rxModalProduct?.specs?.['Patient Name'] || ''}
        initialPatientAge={rxModalProduct?.specs?.['Patient Age'] || ''}
        onClose={() => setRxModalProduct(null)}
        onConfirm={(data) => {
          if (rxModalProduct) {
            updateCartItemProduct(rxModalProduct.id, {
              ...rxModalProduct,
              specs: {
                ...(rxModalProduct.specs || {}),
                'Prescription URL': data.url,
                ...(data.patientName ? { 'Patient Name': data.patientName } : {}),
                ...(data.patientAge ? { 'Patient Age': data.patientAge } : {}),
              },
            });
            showInAppBanner({ title: 'Prescription Attached', body: 'Verified Rx ready for checkout.' });
          }
          setRxModalProduct(null);
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: COLORS.graphite, marginTop: 12 },
  emptySub: { fontSize: 13, color: COLORS.slate, textAlign: 'center', marginTop: 6 },
  shopNowBtn: {
    marginTop: 18,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  shopNowText: { color: COLORS.white, fontWeight: '800', fontSize: 14 },
  body: { padding: 14, gap: 12, paddingBottom: 32 },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
  },
  warnText: { flex: 1, fontSize: 12, fontWeight: '700', color: '#92400E' },
  itemCardWrap: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemImg: { width: 64, height: 64, borderRadius: 10, backgroundColor: '#F8FAFC' },
  itemInfo: { flex: 1 },
  itemTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.graphite },
  itemMeta: { fontSize: 10, fontWeight: '800', color: COLORS.slate, marginTop: 2 },
  itemPrice: { fontSize: 15, fontWeight: '900', color: COLORS.navy, marginTop: 4 },
  itemControls: { alignItems: 'flex-end', gap: 8 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  qtyVal: { fontSize: 13, fontWeight: '900', color: COLORS.navy },
  delBtn: { padding: 4 },
  rxInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.danger,
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingVertical: 8,
  },
  rxInlineBtnDone: { borderColor: COLORS.quickGreen, backgroundColor: '#ECFDF5' },
  rxInlineTxt: { fontSize: 11.5, fontWeight: '800' },
  sectionCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  linkTxt: { fontSize: 12, fontWeight: '800', color: COLORS.shopBlue },
  removeTxt: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
  addrChipsWrap: { gap: 8 },
  savedChip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  savedChipActive: { borderColor: COLORS.navy, backgroundColor: '#EFF6FF' },
  savedLabel: { fontSize: 12, fontWeight: '800', color: COLORS.slate },
  savedAddrSub: { fontSize: 11, color: COLORS.slate, marginTop: 2 },
  viewMoreAddrBtn: {
    marginTop: 8,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  viewMoreAddrTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.shopBlue },
  gpsFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 9,
  },
  gpsFillTxt: { fontSize: 12, fontWeight: '800', color: COLORS.shopBlue },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    marginTop: 8,
    color: COLORS.graphite,
  },
  rowInputs: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  saveAddrBtn: {
    marginTop: 10,
    backgroundColor: COLORS.navy,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  saveAddrTxt: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
  applyBtn: {
    backgroundColor: COLORS.shopBlue,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
  },
  applyText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  couponMsg: { fontSize: 12, fontWeight: '700', marginTop: 8 },
  availWrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  availHead: { fontSize: 10.5, fontWeight: '900', color: COLORS.slate, letterSpacing: 0.6 },
  couponCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
  },
  couponCardActive: { borderColor: COLORS.quickGreen, backgroundColor: '#ECFDF5' },
  couponTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  couponMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  codeBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  codeBadgeTxt: { fontSize: 10.5, fontWeight: '900', color: '#92400E' },
  couponOffTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.quickGreen },
  couponSubTxt: { fontSize: 10.5, color: COLORS.slate, marginTop: 3 },
  couponApplyBtn: {
    backgroundColor: COLORS.shopBlue,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  couponApplyTxt: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  payCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.2,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
  },
  payCardActive: { borderColor: COLORS.shopBlue, backgroundColor: '#EFF6FF' },
  payTitle: { fontSize: 13, fontWeight: '800', color: COLORS.graphite },
  paySub: { fontSize: 11, color: COLORS.slate, marginTop: 1 },
  shopPayNotice: { fontSize: 11, color: COLORS.slate, marginTop: 8, fontWeight: '600' },
  breakdownBox: {
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 4,
  },
  sbRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sbText: { fontSize: 11.5, color: COLORS.slate, fontWeight: '600', flex: 1 },
  sbFeeTxt: { fontSize: 11.5, color: COLORS.graphite, fontWeight: '900' },
  errBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errText: { flex: 1, fontSize: 11.5, fontWeight: '700', color: COLORS.danger },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  summaryLabel: { fontSize: 13, color: COLORS.slate, fontWeight: '600' },
  summaryVal: { fontSize: 13.5, color: COLORS.graphite, fontWeight: '800' },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 10,
    marginTop: 4,
    marginBottom: 14,
  },
  totalLabel: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  totalVal: { fontSize: 17, fontWeight: '900', color: COLORS.navy },
  placeBtn: {
    backgroundColor: COLORS.quickOrange,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  placeBtnText: { color: COLORS.white, fontSize: 15, fontWeight: '900' },
});
