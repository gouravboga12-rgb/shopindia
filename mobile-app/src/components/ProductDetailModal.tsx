import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  Share,
  StyleSheet,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { pickImageWithFallback } from '../utils/imagePicker';
import {
  ChevronLeft,
  Play,
  Star,
  ShieldCheck,
  Clock,
  ShoppingCart,
  Zap,
  Plus,
  Minus,
  Heart,
  FileText,
  Upload,
  CheckCircle2,
  Calendar,
  Truck,
  Share2,
  MapPin,
  Phone,
  MessageSquare,
  Camera,
  AlertCircle,
  Barcode,
  Copy,
  Check,
} from 'lucide-react-native';
import { API_BASE, api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { COLORS } from '../constants/theme';
import { SafeImage, normalizeImageUri } from './SafeImage';
import {
  OperatingHoursModal,
  OperatingShuttersBanner,
  getActiveBreakState,
  getServiceSlotConflict,
  useOperatingStatus,
} from './OperatingHoursBannerModal';
import { groupVariantsByColor, formatVariantDisplayLabel, isLightHex } from '../utils/colorUtils';
import type { Product } from '../types';

export function resolveImageUrl(raw?: string): string {
  return normalizeImageUri(raw, 'shop');
}

const QUICK_TIME_PRESETS = ['09:30 AM', '11:00 AM', '02:30 PM', '05:00 PM', '07:00 PM'];
const MINUTE_OPTIONS = ['00', '15', '30', '45'] as const;

interface DateOption {
  key: string;
  label: string;
  subLabel: string;
  dateObj: Date;
  isFriday: boolean;
}

interface Props {
  product: Product | null;
  visible: boolean;
  initialVariantId?: string | null;
  qtyInCart: number;
  isWishlisted?: boolean;
  onToggleWishlist?: (productId: string) => void;
  onClose: () => void;
  onAddToCart: (product: Product) => void;
  onUpdateQty: (productId: string, qty: number) => void;
  onBuyNow: (product: Product) => void;
}

export const ProductDetailModal: React.FC<Props> = ({
  product,
  visible,
  initialVariantId = null,
  qtyInCart,
  isWishlisted = false,
  onToggleWishlist,
  onClose,
  onAddToCart,
  onUpdateQty,
  onBuyNow,
}) => {
  const { user, isAuthenticated, isGuest } = useAuth();
  const { selectedLocation, getItemQty } = useCart();
  const { operatingStatus, refreshOperatingStatus } = useOperatingStatus();
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [eanCopied, setEanCopied] = useState(false);
  const [bookingMode, setBookingMode] = useState<'instant' | 'scheduled'>('instant');
  const [selectedDateIdx, setSelectedDateIdx] = useState<number>(0);
  const [selectedHour, setSelectedHour] = useState<string>('10');
  const [selectedMinute, setSelectedMinute] = useState<string>('00');
  const [selectedPeriod, setSelectedPeriod] = useState<'AM' | 'PM'>('AM');
  const [serviceAddress, setServiceAddress] = useState('');
  const [serviceContactPhone, setServiceContactPhone] = useState('');
  const [serviceWhatsappPhone, setServiceWhatsappPhone] = useState('');
  const [serviceNotes, setServiceNotes] = useState('');

  const dateOptions: DateOption[] = useMemo(() => {
    const list: DateOption[] = [];
    const today = new Date();
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let i = 0; i < 6; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : weekdays[d.getDay()];
      const subLabel = `${d.getDate()} ${months[d.getMonth()]}`;
      list.push({
        key: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
        label,
        subLabel,
        dateObj: d,
        isFriday: d.getDay() === 5,
      });
    }
    return list;
  }, [visible]);

  // Pincode Delivery Check state (ShopIndia only)
  const [pinCheckInput, setPinCheckInput] = useState(selectedLocation?.pincode || '');
  const [pinCheckLoading, setPinCheckLoading] = useState(false);
  const [pinCheckResult, setPinCheckResult] = useState<{
    checkedPin: string;
    serviceable: boolean;
    shippingFee: number;
    estimatedDays: string;
    etd?: string;
    originCity?: string;
    unlockedFree: boolean;
    message?: string;
  } | null>(null);
  const [pinCheckError, setPinCheckError] = useState<string | null>(null);
  const [shopFreeRule, setShopFreeRule] = useState<{ enabled: boolean; threshold: number }>({
    enabled: false,
    threshold: 0,
  });

  // Rx state
  const [rxUrl, setRxUrl] = useState('');
  const [rxPatientName, setRxPatientName] = useState('');
  const [rxPatientAge, setRxPatientAge] = useState('');
  const [uploadingRx, setUploadingRx] = useState(false);

  const checkPinAvailability = async (rawPin: string) => {
    if (!product) return;
    const cleanPin = rawPin.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      setPinCheckError('Enter a valid 6-digit pincode');
      return;
    }
    setPinCheckError(null);
    setPinCheckLoading(true);
    try {
      const res = await api.post<any>('/api/orders/quote', {
        items: [{ productId: product.id, vendorId: product.vendorId, price: product.price, quantity: 1 }],
        deliveryPincode: cleanPin,
        vertical: 'traditional',
      });
      const q = res?.quote || res;
      const st = Array.isArray(q?.storeBreakdown) ? q.storeBreakdown[0] : null;
      const unlockedFree = Boolean(q?.freeDeliveryProgress?.shop?.unlocked);
      if (q?.allServiceable === false && q?.unserviceableMessage) {
        setPinCheckResult({
          checkedPin: cleanPin,
          serviceable: false,
          shippingFee: 0,
          estimatedDays: '',
          originCity: st?.originCity,
          unlockedFree,
          message: q.unserviceableMessage,
        });
      } else {
        setPinCheckResult({
          checkedPin: cleanPin,
          serviceable: st ? st.serviceable !== false : true,
          shippingFee: Number(st?.shippingFee ?? q?.deliveryFee ?? 0),
          estimatedDays: String(st?.estimatedDeliveryDays || '2-4'),
          etd: st?.etd || undefined,
          originCity: st?.originCity,
          unlockedFree,
        });
      }
    } catch (err: any) {
      setPinCheckError(err?.message || 'Unable to check pincode availability');
    } finally {
      setPinCheckLoading(false);
    }
  };

  useEffect(() => {
    if (!visible || !product || product.vertical !== 'shop') return;
    api
      .get<any>('/api/orders/pricing-config')
      .then((res) => {
        if (res?.settings) {
          setShopFreeRule({
            enabled: String(res.settings.shiprocket_free_delivery_enabled) === 'true',
            threshold: parseFloat(res.settings.shiprocket_free_threshold) || 0,
          });
        }
      })
      .catch(() => {});
  }, [visible, product?.id, product?.vertical]);

  const [activeMediaIdx, setActiveMediaIdx] = useState(0);

  useEffect(() => {
    if (!product) return;
    setActiveMediaIdx(0);
    const tagsLower = Array.isArray((product as any).tags)
      ? (product as any).tags.map((t: any) => String(t).toLowerCase())
      : [];
    const initialMode: 'instant' | 'scheduled' = tagsLower.includes('scheduled_only')
      ? 'scheduled'
      : 'instant';
    setBookingMode(initialMode);
    setSelectedDateIdx(0);
    setSelectedHour('10');
    setSelectedMinute('00');
    setSelectedPeriod('AM');
    setServiceAddress(product.specs?.['Service Address'] || '');
    setServiceContactPhone(product.specs?.['Contact Phone'] || user?.phone || '');
    setServiceWhatsappPhone(product.specs?.['WhatsApp Number'] || user?.phone || '');
    setServiceNotes(product.specs?.['Special Notes'] || '');
    setRxUrl(product.specs?.['Prescription URL'] || '');
    setRxPatientName(product.specs?.['Patient Name'] || '');
    setRxPatientAge(product.specs?.['Patient Age'] || '');
    setPinCheckResult(null);
    setPinCheckError(null);
    const defaultPin = selectedLocation?.pincode || '';
    setPinCheckInput(defaultPin);
    if (visible && product.vertical === 'shop' && /^\d{6}$/.test(defaultPin)) {
      checkPinAvailability(defaultPin);
    }
    if (visible && (product.vertical === 'quick' || product.vertical === 'services')) {
      refreshOperatingStatus();
    }
    if (visible && product.vertical === 'services' && isAuthenticated && !isGuest) {
      api
        .get<{ addresses?: any[] }>('/api/customer/addresses')
        .then((res) => {
          const list = Array.isArray(res?.addresses) ? res.addresses : [];
          const def = list.find((a) => a.isDefault) || list[0];
          if (def?.line1) {
            const full = `${def.line1}${def.line2 ? ', ' + def.line2 : ''}${def.landmark ? ', Landmark: ' + def.landmark : ''}`;
            setServiceAddress((prev) => prev || full);
          }
          if (def?.mobile) {
            setServiceContactPhone((prev) => prev || def.mobile);
            setServiceWhatsappPhone((prev) => prev || def.mobile);
          }
        })
        .catch(() => {});
    }
  }, [product?.id, visible, refreshOperatingStatus, user?.phone, isAuthenticated, isGuest]);

  useEffect(() => {
    if (!product || !visible) return;
    const vars = Array.isArray(product.variants) ? product.variants : [];
    if (vars.length > 0) {
      const matched = initialVariantId ? vars.find((v) => v.id === initialVariantId) : null;
      const def = matched || vars.find((v) => v.isDefault) || vars[0];
      setSelectedVariantId(def.id);
    } else {
      setSelectedVariantId(null);
    }
    setEanCopied(false);
  }, [product?.id, visible, initialVariantId]);

  const currentDateOption = dateOptions[selectedDateIdx] || dateOptions[0];
  const formattedSelectedTime = `${selectedHour}:${selectedMinute} ${selectedPeriod}`;

  const getSelectedTimeMinutes = () => {
    let h = parseInt(selectedHour, 10);
    const m = parseInt(selectedMinute, 10);
    if (selectedPeriod === 'PM' && h < 12) h += 12;
    if (selectedPeriod === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  };

  const isFridayBreakConfigured = Boolean(
    operatingStatus?.fridayBreak?.isEnabled &&
      (!operatingStatus?.fridayBreak?.verticals ||
        operatingStatus.fridayBreak.verticals === 'both' ||
        operatingStatus.fridayBreak.verticals === 'services')
  );

  const scheduleConflict = useMemo(() => {
    if (!product || product.vertical !== 'services' || bookingMode !== 'scheduled') {
      return { hasConflict: false, reason: '', windowLabel: '' };
    }
    const selMin = getSelectedTimeMinutes();

    // 1. Friday Prayer Break
    if (currentDateOption?.isFriday && isFridayBreakConfigured) {
      const fs = (operatingStatus?.fridayBreak?.start || '12:00').split(':').map(Number);
      const fe = (operatingStatus?.fridayBreak?.end || '14:00').split(':').map(Number);
      const fStartMin = fs[0] * 60 + (fs[1] || 0);
      const fEndMin = fe[0] * 60 + (fe[1] || 0);
      if (selMin >= fStartMin && selMin < fEndMin) {
        return {
          hasConflict: true,
          reason: operatingStatus?.fridayBreak?.title || 'Friday Prayer Break (Jummah)',
          windowLabel: `${operatingStatus?.fridayBreak?.formattedStart || '12:00 PM'} – ${operatingStatus?.fridayBreak?.formattedEnd || '02:00 PM'} IST`,
        };
      }
    }

    // 2. Midnight Blackout
    const isMidnightEnabled = Boolean(
      operatingStatus?.midnightBlackout?.isEnabled &&
        (!operatingStatus?.midnightBlackout?.verticals ||
          operatingStatus.midnightBlackout.verticals === 'both' ||
          operatingStatus.midnightBlackout.verticals === 'services')
    );
    if (isMidnightEnabled) {
      const ms = (operatingStatus?.midnightBlackout?.start || '23:00').split(':').map(Number);
      const me = (operatingStatus?.midnightBlackout?.end || '07:00').split(':').map(Number);
      const mStartMin = ms[0] * 60 + (ms[1] || 0);
      const mEndMin = me[0] * 60 + (me[1] || 0);
      const inBlackout =
        mStartMin > mEndMin
          ? selMin >= mStartMin || selMin < mEndMin
          : selMin >= mStartMin && selMin < mEndMin;
      if (inBlackout) {
        return {
          hasConflict: true,
          reason: operatingStatus?.midnightBlackout?.title || 'Overnight Operations Closed',
          windowLabel: `${operatingStatus?.midnightBlackout?.formattedStart || '11:00 PM'} – ${operatingStatus?.midnightBlackout?.formattedEnd || '07:00 AM'} IST`,
        };
      }
    }

    // 3. Past-Time Safeguard (Today: must be >= 45 mins ahead)
    if (selectedDateIdx === 0) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (selMin <= nowMin + 45) {
        return {
          hasConflict: true,
          reason: 'Selected time has passed or is within 45 mins',
          windowLabel: 'Choose a time at least 45 mins ahead, or switch to ⚡ Instant Match (15–30m)',
        };
      }
    }

    return { hasConflict: false, reason: '', windowLabel: '' };
  }, [
    product,
    bookingMode,
    currentDateOption?.isFriday,
    isFridayBreakConfigured,
    operatingStatus,
    selectedDateIdx,
    selectedHour,
    selectedMinute,
    selectedPeriod,
  ]);

  if (!product) return null;

  const rawVariants = Array.isArray(product.variants) ? product.variants : [];
  const colorGroups = groupVariantsByColor(rawVariants);
  const hasColorVariants = colorGroups.length > 0;
  const hasDistinctSizes = hasColorVariants
    ? rawVariants.some((v) => {
        const cName = String(v.colorName || '').trim().toLowerCase();
        const vName = String(v.name || '').trim().toLowerCase();
        return Boolean(vName && cName && vName !== cName);
      })
    : rawVariants.length > 0;

  const activeVariant =
    rawVariants.find((v) => v.id === selectedVariantId) ||
    rawVariants.find((v) => v.isDefault) ||
    rawVariants[0] ||
    null;
  const activeEan = activeVariant?.ean || product.ean || null;

  const activeColorGroup = hasColorVariants
    ? colorGroups.find((g) => g.key === String(activeVariant?.colorName || '').trim().toLowerCase()) ||
      colorGroups[0] ||
      null
    : null;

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
    setActiveMediaIdx(0);
  };

  const effectiveProduct: Product = activeVariant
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
    : product;
  const activeCartKey = effectiveProduct.variantId ? `${effectiveProduct.id}::${effectiveProduct.variantId}` : effectiveProduct.id;
  const activeQtyInCart = rawVariants.length > 0 ? getItemQty(activeCartKey) : qtyInCart;

  const colorImgs = activeColorGroup?.images && activeColorGroup.images.length > 0
    ? activeColorGroup.images
    : activeColorGroup?.imageUrl
    ? [activeColorGroup.imageUrl]
    : [];
  const images = colorImgs.length > 0 ? colorImgs : (product.images && product.images.length > 0 ? product.images : [product.image]);
  const rawVideoCandidate = activeColorGroup?.videoUrl || product.videoUrl;
  const resolvedVideoUrl = rawVideoCandidate ? normalizeImageUri(rawVideoCandidate) : null;
  const mediaItems: Array<{ type: 'image' | 'video'; uri: string }> = [
    ...images.map((uri) => ({ type: 'image' as const, uri })),
    ...(resolvedVideoUrl ? [{ type: 'video' as const, uri: resolvedVideoUrl }] : []),
  ];
  const safeMediaIdx = activeMediaIdx < mediaItems.length ? activeMediaIdx : 0;
  const currentMedia = mediaItems[safeMediaIdx] || { type: 'image' as const, uri: product.image };

  const buildVideoHtml = (rawUrl: string): string => {
    const safeUrl = String(rawUrl)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const ytMatch = rawUrl.match(
      /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i
    );
    if (ytMatch?.[1]) {
      return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body style="margin:0;padding:0;background:#000;width:100vw;height:100vh;overflow:hidden;"><iframe width="100%" height="100%" src="https://www.youtube.com/embed/${ytMatch[1]}?playsinline=1&rel=0" frameborder="0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></body></html>`;
    }
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body style="margin:0;padding:0;background:#000;display:flex;align-items:center;justify-content:center;width:100vw;height:100vh;overflow:hidden;"><video controls playsinline webkit-playsinline preload="metadata" style="width:100%;height:100%;object-fit:contain;background:#000" src="${safeUrl}"></video></body></html>`;
  };
  const discount =
    effectiveProduct.originalPrice > effectiveProduct.price
      ? Math.round(((effectiveProduct.originalPrice - effectiveProduct.price) / effectiveProduct.originalPrice) * 100)
      : 0;
  const tagsLower = Array.isArray((product as any).tags)
    ? (product as any).tags.map((t: any) => String(t).toLowerCase())
    : [];
  const supportedBookingModes: 'both' | 'instant' | 'scheduled' = tagsLower.includes('instant_only')
    ? 'instant'
    : tagsLower.includes('scheduled_only')
    ? 'scheduled'
    : 'both';

  const isService = product.vertical === 'services';
  const isQuick = product.vertical === 'quick';
  const { isShuttersDown } = isQuick
    ? getActiveBreakState(operatingStatus, 'quick')
    : isService
    ? getActiveBreakState(operatingStatus, 'services')
    : { isShuttersDown: false };

  const scheduledConflict = scheduleConflict;

  const stepHour = (delta: number) => {
    let h = parseInt(selectedHour, 10) + delta;
    if (h > 12) h = 1;
    if (h < 1) h = 12;
    setSelectedHour(String(h).padStart(2, '0'));
  };

  const applyTimePreset = (preset: string) => {
    const match = preset.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!match) return;
    setSelectedHour(match[1].padStart(2, '0'));
    setSelectedMinute(match[2]);
    setSelectedPeriod(match[3].toUpperCase() as 'AM' | 'PM');
  };

  const showRxSection = Boolean(product.requiresPrescription || product.prescriptionOptional);
  const outOfStock = Boolean(effectiveProduct.isOutOfStock || (typeof effectiveProduct.stock === 'number' && effectiveProduct.stock <= 0));

  const handleShareProduct = async () => {
    const uniqueShareUrl = `${API_BASE}/api/share/product/${encodeURIComponent(product.id)}`;
    await Share.share({
      title: product.title,
      message: `Check out ${product.title} (₹${Number(product.price || 0).toLocaleString('en-IN')}) on ShopIndia!\n${uniqueShareUrl}`,
      url: uniqueShareUrl,
    }).catch(() => {});
  };

  const handleUploadRx = async (source: 'camera' | 'gallery' = 'gallery') => {
    setUploadingRx(true);
    try {
      const asset = await pickImageWithFallback(source, {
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
      if (!res.ok || !json?.url) {
        throw new Error(json?.error || 'Failed to upload prescription.');
      }
      setRxUrl(json.url);
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Unable to upload prescription.');
    } finally {
      setUploadingRx(false);
    }
  };

  const buildPreparedProduct = (): Product | null => {
    if (isQuick && isShuttersDown) {
      setOperatingModalOpen(true);
      return null;
    }
    if (isService && bookingMode === 'instant' && isShuttersDown) {
      setOperatingModalOpen(true);
      return null;
    }
    if (scheduledConflict.hasConflict) {
      Alert.alert(
        scheduledConflict.reason,
        `Slot unavailable during ${scheduledConflict.windowLabel} IST. Please select another time slot.`
      );
      return null;
    }
    if (product.requiresPrescription && !rxUrl) {
      Alert.alert(
        'Prescription Required',
        'Please upload a clear photo of your doctor prescription before adding this medicine.'
      );
      return null;
    }

    const nextSpecs: Record<string, string> = { ...(product.specs || {}) };
    let deliveryTime = product.deliveryTime;

    if (isService) {
      const slotLabel =
        bookingMode === 'instant'
          ? 'Instant Match (15–30 Min ETA)'
          : `${currentDateOption.label} (${currentDateOption.subLabel}) • ${formattedSelectedTime}`;
      deliveryTime = slotLabel;
      nextSpecs['Booking Mode'] = bookingMode;
      nextSpecs['Scheduled Slot'] = slotLabel;
      if (serviceAddress.trim()) nextSpecs['Service Address'] = serviceAddress.trim();
      if (serviceContactPhone.trim()) nextSpecs['Contact Phone'] = serviceContactPhone.trim();
      if (serviceWhatsappPhone.trim()) nextSpecs['WhatsApp Number'] = serviceWhatsappPhone.trim();
      if (serviceNotes.trim()) nextSpecs['Special Notes'] = serviceNotes.trim();
    }

    if (rxUrl) {
      nextSpecs['Prescription URL'] = rxUrl;
      if (rxPatientName.trim()) nextSpecs['Patient Name'] = rxPatientName.trim();
      if (rxPatientAge.trim()) nextSpecs['Patient Age'] = rxPatientAge.trim();
    }

    return {
      ...effectiveProduct,
      deliveryTime,
      specs: Object.keys(nextSpecs).length > 0 ? nextSpecs : product.specs,
    };
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.fullPageSafe} edges={['top', 'bottom']}>
        <View style={styles.topHandleRow}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.backHeaderBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ChevronLeft size={20} color={COLORS.graphite} />
            <Text style={styles.backHeaderTxt}>Back</Text>
          </TouchableOpacity>
          <Text style={styles.verticalTag} numberOfLines={1}>
            {product.vertical === 'quick'
              ? '⚡ QUICK EXPRESS'
              : isService
              ? '🛠 DOORSTEP SERVICE'
              : '🛍 SHOPINDIA'}
          </Text>
          <View style={styles.topActionRow}>
            <TouchableOpacity
              onPress={handleShareProduct}
              accessibilityLabel="Share Product"
              style={styles.closeBtn}
            >
              <Share2 size={17} color={COLORS.navy} />
            </TouchableOpacity>
            {onToggleWishlist && (
              <TouchableOpacity
                onPress={() => onToggleWishlist(product.id)}
                style={styles.closeBtn}
              >
                <Heart
                  size={18}
                  color={isWishlisted ? COLORS.danger : COLORS.slate}
                  fill={isWishlisted ? COLORS.danger : 'transparent'}
                />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
          <View style={styles.heroStage}>
            {currentMedia.type === 'video' ? (
              <WebView
                source={{ html: buildVideoHtml(currentMedia.uri) }}
                style={styles.heroWebView}
                allowsInlineMediaPlayback
                allowsFullscreenVideo
                mediaPlaybackRequiresUserAction={false}
                javaScriptEnabled
                domStorageEnabled
              />
            ) : (
              <SafeImage
                uri={currentMedia.uri}
                fallbackType={product.vertical === 'services' ? 'service' : product.vertical === 'quick' ? 'quick' : 'shop'}
                style={styles.heroImageFull}
                resizeMode="contain"
              />
            )}
          </View>

          {mediaItems.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbStrip}
            >
              {mediaItems.map((m, idx) => {
                const isSelected = idx === safeMediaIdx;
                return (
                  <TouchableOpacity
                    key={`${product.id}-media-${idx}`}
                    onPress={() => setActiveMediaIdx(idx)}
                    style={[styles.thumbBox, isSelected && styles.thumbBoxActive]}
                  >
                    {m.type === 'video' ? (
                      <View style={styles.videoThumbInner}>
                        <Play size={16} color={COLORS.white} fill={COLORS.white} />
                        <Text style={styles.videoThumbTxt}>Video</Text>
                      </View>
                    ) : (
                      <SafeImage
                        uri={m.uri}
                        fallbackType={product.vertical === 'services' ? 'service' : product.vertical === 'quick' ? 'quick' : 'shop'}
                        style={styles.thumbImg}
                        resizeMode="cover"
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

            <Text style={styles.title}>{product.title}</Text>

            <View style={styles.metaRow}>
              <View style={styles.ratingPill}>
                <Star size={12} color={COLORS.white} fill={COLORS.white} />
                <Text style={styles.ratingText}>
                  {Number(product.rating || 4.5).toFixed(1)}
                </Text>
              </View>
              <Text style={styles.ratingCount}>({product.ratingCount || 0} ratings)</Text>
              {product.deliveryTime ? (
                <View style={styles.timePill}>
                  <Clock size={12} color={COLORS.navy} />
                  <Text style={styles.timeText}>{product.deliveryTime}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.priceRow}>
              <Text style={styles.price}>₹{Number(effectiveProduct.price || 0).toLocaleString('en-IN')}</Text>
              {discount > 0 && (
                <>
                  <Text style={styles.mrp}>
                    ₹{Number(effectiveProduct.originalPrice || 0).toLocaleString('en-IN')}
                  </Text>
                  <Text style={styles.discount}>{discount}% OFF</Text>
                </>
              )}
            </View>

            {rawVariants.length > 0 && (
              <View style={styles.variantBox}>
                {hasColorVariants && (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.variantHeading}>
                        Color: <Text style={{ color: COLORS.shopBlue }}>{activeColorGroup?.colorName}</Text>
                      </Text>
                      {!hasDistinctSizes && activeVariant && (
                        <Text style={[styles.variantStockTxt, activeVariant.stock <= 0 && { color: '#DC2626' }]}>
                          {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                        </Text>
                      )}
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                      {colorGroups.map((grp) => {
                        const isSel = grp.key === activeColorGroup?.key;
                        const isOos = grp.totalStock <= 0;
                        const checkColor = isLightHex(grp.colorHex) ? '#0F172A' : '#FFFFFF';
                        return (
                          <TouchableOpacity
                            key={grp.key}
                            onPress={() => handleSelectColor(grp.key)}
                            style={{ alignItems: 'center', gap: 4 }}
                          >
                            <View
                              style={{
                                width: 38,
                                height: 38,
                                borderRadius: 19,
                                padding: 2,
                                borderWidth: isSel ? 2.5 : 1,
                                borderColor: isSel ? COLORS.shopBlue : 'transparent',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <View
                                style={{
                                  width: 30,
                                  height: 30,
                                  borderRadius: 15,
                                  backgroundColor: grp.colorHex,
                                  borderWidth: 1,
                                  borderColor: '#CBD5E1',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  opacity: isOos ? 0.5 : 1,
                                  overflow: 'hidden',
                                }}
                              >
                                {isSel && !isOos ? (
                                  <Text style={{ color: checkColor, fontSize: 13, fontWeight: '900' }}>✓</Text>
                                ) : null}
                                {isOos ? (
                                  <View
                                    style={{
                                      position: 'absolute',
                                      width: 36,
                                      height: 2,
                                      backgroundColor: '#DC2626',
                                      transform: [{ rotate: '-45deg' }],
                                    }}
                                  />
                                ) : null}
                              </View>
                            </View>
                            <Text
                              numberOfLines={1}
                              style={{
                                fontSize: 10.5,
                                maxWidth: 68,
                                fontWeight: isSel ? '900' : '600',
                                color: isSel ? COLORS.graphite : COLORS.slate,
                              }}
                            >
                              {grp.colorName}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}

                {(!hasColorVariants || hasDistinctSizes) && (
                  <View style={[{ gap: 8 }, hasColorVariants && { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0' }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={styles.variantHeading}>Select Pack / Size</Text>
                      {activeVariant && (
                        <Text style={[styles.variantStockTxt, activeVariant.stock <= 0 && { color: '#DC2626' }]}>
                          {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                        </Text>
                      )}
                    </View>
                    <View style={styles.variantChipsRow}>
                      {(hasColorVariants && activeColorGroup ? activeColorGroup.variants : rawVariants).map((v) => {
                        const isSel = v.id === activeVariant?.id;
                        const vOut = (v.stock ?? 0) <= 0;
                        return (
                          <TouchableOpacity
                            key={v.id}
                            onPress={() => setSelectedVariantId(v.id)}
                            style={[
                              styles.variantChip,
                              isSel && styles.variantChipActive,
                              vOut && !isSel && { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' },
                            ]}
                          >
                            <Text
                              style={[
                                styles.variantChipTxt,
                                isSel && styles.variantChipTxtActive,
                                vOut && !isSel && { color: '#94A3B8', textDecorationLine: 'line-through' },
                              ]}
                            >
                              {v.name} • ₹{Number(v.price).toLocaleString('en-IN')}{vOut ? ' (Out)' : ''}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}

            {(product as any).vendor?.name ? (
              <View style={styles.vendorBox}>
                <ShieldCheck size={15} color={COLORS.quickGreen} />
                <Text style={styles.vendorText}>
                  Fulfilled by <Text style={styles.vendorBold}>{(product as any).vendor.name}</Text>
                  {(product as any).vendor?.city ? ` • ${(product as any).vendor.city}` : ''}
                </Text>
              </View>
            ) : null}

            {/* ShopIndia Pincode Delivery Availability & Shipping Cost */}
            {product.vertical === 'shop' && (
              <View style={styles.sectionBox}>
                <View style={styles.rowIcon}>
                  <Truck size={15} color={COLORS.shopBlue} />
                  <Text style={styles.sectionTitle}>Check Delivery Availability</Text>
                </View>
                <View style={styles.pinRow}>
                  <TextInput
                    value={pinCheckInput}
                    onChangeText={(t) => setPinCheckInput(t.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit pincode"
                    keyboardType="number-pad"
                    maxLength={6}
                    style={[styles.input, { flex: 1, marginTop: 0 }]}
                  />
                  <TouchableOpacity
                    disabled={pinCheckLoading}
                    onPress={() => checkPinAvailability(pinCheckInput)}
                    style={styles.pinBtn}
                  >
                    <Text style={styles.pinBtnTxt}>{pinCheckLoading ? '...' : 'Check'}</Text>
                  </TouchableOpacity>
                </View>

                {pinCheckError ? (
                  <Text style={styles.pinErrTxt}>{pinCheckError}</Text>
                ) : pinCheckResult ? (
                  pinCheckResult.serviceable ? (
                    <View style={styles.pinOkBox}>
                      <View style={styles.pinOkTop}>
                        <Text style={styles.pinOkTitle}>
                          Delivery in {pinCheckResult.estimatedDays} day(s)
                          {pinCheckResult.etd ? ` (by ${pinCheckResult.etd})` : ''}
                        </Text>
                        <Text
                          style={[
                            styles.pinFeeTxt,
                            pinCheckResult.shippingFee === 0 && { color: COLORS.quickGreen },
                          ]}
                        >
                          {pinCheckResult.shippingFee === 0
                            ? 'FREE Shipping'
                            : `Shipping ₹${pinCheckResult.shippingFee}`}
                        </Text>
                      </View>
                      {pinCheckResult.originCity ? (
                        <Text style={styles.pinMetaTxt}>
                          Dispatched from {pinCheckResult.originCity}
                        </Text>
                      ) : null}
                      {shopFreeRule.enabled && shopFreeRule.threshold > 0 && (
                        <Text
                          style={[
                            styles.pinFreeHint,
                            pinCheckResult.unlockedFree && { color: COLORS.quickGreen },
                          ]}
                        >
                          {pinCheckResult.unlockedFree
                            ? 'Qualifies for Free ShopIndia Shipping!'
                            : `Free shipping on ShopIndia orders above ₹${Math.round(shopFreeRule.threshold).toLocaleString('en-IN')}`}
                        </Text>
                      )}
                    </View>
                  ) : (
                    <Text style={styles.pinErrTxt}>
                      {pinCheckResult.message || `Not serviceable to pincode ${pinCheckResult.checkedPin}`}
                    </Text>
                  )
                ) : null}
              </View>
            )}

            {/* Doorstep Service Booking Mode & Time-Slot Selector (Cloned from Website TimeSlotWheelPickerModal) */}
            {isService && (
              <View style={styles.sectionBox}>
                <View style={styles.rowIcon}>
                  <Calendar size={15} color="#0F766E" />
                  <Text style={styles.sectionTitle}>Booking Mode & Doorstep Details</Text>
                </View>

                {supportedBookingModes === 'both' && (
                  <View style={styles.modeRow}>
                    <TouchableOpacity
                      onPress={() => setBookingMode('instant')}
                      style={[
                        styles.modeChip,
                        bookingMode === 'instant' && { backgroundColor: '#FF6B00', borderColor: '#FF6B00' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modeChipTxt,
                          bookingMode === 'instant' && { color: COLORS.white },
                        ]}
                      >
                        ⚡ Instant Match (15–30m)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setBookingMode('scheduled')}
                      style={[
                        styles.modeChip,
                        bookingMode === 'scheduled' && { backgroundColor: '#0F766E', borderColor: '#0F766E' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modeChipTxt,
                          bookingMode === 'scheduled' && { color: COLORS.white },
                        ]}
                      >
                        📅 Schedule for Later
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Option A: Address is confirmed once at Checkout */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4 }}>
                  <MapPin size={13} color="#FF6B00" />
                  <Text style={{ flex: 1, fontSize: 11.5, color: '#475569', fontWeight: '600' }}>
                    You will confirm your saved service address on the next Checkout step.
                  </Text>
                </View>

                {bookingMode === 'instant' && (
                  <View style={styles.instantInfoCard}>
                    <View style={styles.instantIconBox}>
                      <Text style={{ fontSize: 18 }}>⚡</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.instantTitle}>Instant Match Active</Text>
                        <View style={styles.etaOrangePill}>
                          <Text style={styles.etaOrangeTxt}>15–30 MIN ETA</Text>
                        </View>
                      </View>
                      <Text style={styles.instantDesc}>
                        Broadcasted immediately to verified technicians nearby with live GPS tracking.
                      </Text>
                    </View>
                  </View>
                )}

                {bookingMode === 'instant' && isShuttersDown && (
                  <View style={{ marginTop: 4 }}>
                    <OperatingShuttersBanner
                      status={operatingStatus}
                      vertical="services"
                      onPress={() => setOperatingModalOpen(true)}
                    />
                  </View>
                )}

                {bookingMode === 'scheduled' && (
                  <View style={{ gap: 10, marginTop: 4 }}>
                    {/* 1. 6-Day Dynamic Date Selector */}
                    <View style={{ gap: 6 }}>
                      <Text style={styles.svcStepTitle}>1. Select Preferred Date</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {dateOptions.map((opt, idx) => {
                          const isSelected = selectedDateIdx === idx;
                          return (
                            <TouchableOpacity
                              key={opt.key}
                              onPress={() => setSelectedDateIdx(idx)}
                              style={[
                                styles.datePill,
                                isSelected && styles.datePillActive,
                              ]}
                            >
                              <Text style={[styles.datePillTop, isSelected && { color: COLORS.white }]}>
                                {opt.label}
                              </Text>
                              <Text style={[styles.datePillSub, isSelected && { color: '#CCFBF1' }]}>
                                {opt.subLabel}
                              </Text>
                              {opt.isFriday && isFridayBreakConfigured && (
                                <Text style={[styles.friTag, isSelected && { color: COLORS.white, backgroundColor: 'rgba(255,255,255,0.2)' }]}>
                                  🕌 Fri
                                </Text>
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>

                    {/* 2. Dynamic Custom Time Picker + Quick Presets */}
                    <View style={{ gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.svcStepTitle}>2. Choose Arrival Time</Text>
                        <Text style={styles.selectedTimeBadge}>{formattedSelectedTime}</Text>
                      </View>

                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {QUICK_TIME_PRESETS.map((preset) => {
                          const activePreset = formattedSelectedTime === preset;
                          return (
                            <TouchableOpacity
                              key={preset}
                              onPress={() => applyTimePreset(preset)}
                              style={[styles.presetChip, activePreset && styles.presetChipActive]}
                            >
                              <Text style={[styles.presetChipTxt, activePreset && { color: COLORS.white }]}>
                                {preset}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      <View style={styles.timeWheelCard}>
                        {/* Hour Stepper */}
                        <View style={styles.wheelCol}>
                          <Text style={styles.wheelLabel}>HOUR</Text>
                          <View style={styles.wheelStepper}>
                            <TouchableOpacity onPress={() => stepHour(-1)} style={styles.wheelStepBtn}>
                              <Minus size={14} color={COLORS.navy} />
                            </TouchableOpacity>
                            <Text style={styles.wheelValue}>{selectedHour}</Text>
                            <TouchableOpacity onPress={() => stepHour(1)} style={styles.wheelStepBtn}>
                              <Plus size={14} color={COLORS.navy} />
                            </TouchableOpacity>
                          </View>
                        </View>

                        <Text style={styles.wheelColon}>:</Text>

                        {/* Minute Pills */}
                        <View style={[styles.wheelCol, { flex: 1.5 }]}>
                          <Text style={styles.wheelLabel}>MIN</Text>
                          <View style={styles.minRow}>
                            {MINUTE_OPTIONS.map((m) => (
                              <TouchableOpacity
                                key={m}
                                onPress={() => setSelectedMinute(m)}
                                style={[styles.minChip, selectedMinute === m && styles.minChipActive]}
                              >
                                <Text style={[styles.minChipTxt, selectedMinute === m && { color: COLORS.white }]}>
                                  {m}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>

                        {/* AM / PM Toggle */}
                        <View style={styles.wheelCol}>
                          <Text style={styles.wheelLabel}>PERIOD</Text>
                          <View style={styles.periodCol}>
                            {(['AM', 'PM'] as const).map((p) => (
                              <TouchableOpacity
                                key={p}
                                onPress={() => setSelectedPeriod(p)}
                                style={[styles.periodBtn, selectedPeriod === p && styles.periodBtnActive]}
                              >
                                <Text style={[styles.periodTxt, selectedPeriod === p && { color: COLORS.white }]}>
                                  {p}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                      </View>
                    </View>

                    {scheduledConflict.hasConflict && (
                      <View style={styles.slotConflictBox}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <AlertCircle size={14} color="#B91C1C" />
                          <Text style={[styles.slotConflictTxt, { color: '#B91C1C', fontWeight: '900' }]}>
                            {scheduledConflict.reason}
                          </Text>
                        </View>
                        <Text style={[styles.slotConflictTxt, { color: '#991B1B', marginTop: 2 }]}>
                          {scheduledConflict.windowLabel}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                <TextInput
                  value={serviceNotes}
                  onChangeText={setServiceNotes}
                  placeholder="Optional appliance/problem details or instructions..."
                  placeholderTextColor={COLORS.slate}
                  style={styles.input}
                />
              </View>
            )}

            {/* Pharmacy Doctor Prescription Upload (Camera + Gallery) */}
            {showRxSection && (
              <View style={styles.rxBox}>
                <View style={styles.rowIcon}>
                  <FileText size={15} color={COLORS.shopBlue} />
                  <Text style={styles.sectionTitle}>
                    {product.requiresPrescription
                      ? 'Doctor Prescription Required (Rx)'
                      : 'Upload Prescription (Optional)'}
                  </Text>
                </View>

                <TextInput
                  value={rxPatientName}
                  onChangeText={setRxPatientName}
                  placeholder="Patient Name (optional)"
                  placeholderTextColor={COLORS.slate}
                  style={styles.input}
                />
                <TextInput
                  value={rxPatientAge}
                  onChangeText={(t) => setRxPatientAge(t.replace(/\D/g, '').slice(0, 3))}
                  placeholder="Patient Age (optional)"
                  placeholderTextColor={COLORS.slate}
                  keyboardType="number-pad"
                  style={styles.input}
                />

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <TouchableOpacity
                    disabled={uploadingRx}
                    onPress={() => handleUploadRx('camera')}
                    style={[styles.rxUploadBtn, { flex: 1, marginTop: 0, backgroundColor: COLORS.shopBlue, borderStyle: 'solid' }]}
                  >
                    <Camera size={15} color={COLORS.white} />
                    <Text style={[styles.rxUploadTxt, { color: COLORS.white }]}>Take Photo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={uploadingRx}
                    onPress={() => handleUploadRx('gallery')}
                    style={[styles.rxUploadBtn, { flex: 1, marginTop: 0 }]}
                  >
                    <Upload size={15} color={COLORS.shopBlue} />
                    <Text style={styles.rxUploadTxt}>Gallery</Text>
                  </TouchableOpacity>
                </View>

                {uploadingRx && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4 }}>
                    <ActivityIndicator size="small" color={COLORS.shopBlue} />
                    <Text style={{ fontSize: 11.5, color: COLORS.shopBlue, fontWeight: '700' }}>Uploading...</Text>
                  </View>
                )}

                {!uploadingRx && rxUrl ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <CheckCircle2 size={15} color={COLORS.quickGreen} />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.quickGreen }}>
                      Prescription Attached ✓ (Use Camera/Gallery to replace)
                    </Text>
                  </View>
                ) : null}
              </View>
            )}

            {(product.description || activeEan) ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Highlights & Description</Text>
                {product.description ? (
                  <Text style={styles.description}>{product.description}</Text>
                ) : null}
                {activeEan ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={async () => {
                      await Clipboard.setStringAsync(activeEan).catch(() => {});
                      setEanCopied(true);
                      setTimeout(() => setEanCopied(false), 1800);
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      marginTop: product.description ? 10 : 4,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
                      <Barcode size={16} color={COLORS.slate} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.slate }}>EAN Number:</Text>
                      <Text style={{ fontSize: 12.5, fontWeight: '900', color: COLORS.graphite }}>
                        {activeEan}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {eanCopied ? (
                        <Check size={13} color="#16A34A" />
                      ) : (
                        <Copy size={13} color={COLORS.shopBlue} />
                      )}
                      <Text style={{ fontSize: 11, fontWeight: '800', color: eanCopied ? '#16A34A' : COLORS.shopBlue }}>
                        {eanCopied ? 'Copied' : 'Copy'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          {isQuick && isShuttersDown && (
            <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
              <OperatingShuttersBanner
                status={operatingStatus}
                vertical="quick"
                onPress={() => setOperatingModalOpen(true)}
              />
            </View>
          )}

          <View style={styles.footer}>
            {outOfStock ? (
              <View style={styles.oosBanner}>
                <Text style={styles.oosText}>Currently Out of Stock</Text>
              </View>
            ) : (
              <>
                {activeQtyInCart > 0 ? (
                  <View style={styles.qtyControl}>
                    <TouchableOpacity
                      onPress={() => onUpdateQty(activeCartKey, activeQtyInCart - 1)}
                      style={styles.qtyStepBtn}
                    >
                      <Minus size={16} color={COLORS.navy} />
                    </TouchableOpacity>
                    <Text style={styles.qtyVal}>{activeQtyInCart}</Text>
                    <TouchableOpacity
                      onPress={() => onUpdateQty(activeCartKey, activeQtyInCart + 1)}
                      style={styles.qtyStepBtn}
                    >
                      <Plus size={16} color={COLORS.navy} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => {
                      const prepared = buildPreparedProduct();
                      if (prepared) onAddToCart(prepared);
                    }}
                    style={styles.addBtn}
                  >
                    <ShoppingCart size={16} color={COLORS.navy} />
                    <Text style={styles.addBtnText}>Add to Cart</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  onPress={() => {
                    const prepared = buildPreparedProduct();
                    if (prepared) onBuyNow(prepared);
                  }}
                  style={styles.buyBtn}
                >
                  <Zap size={16} color={COLORS.white} />
                  <Text style={styles.buyBtnText}>
                    {isService ? 'Book Service' : 'Buy Now'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          <OperatingHoursModal
            visible={operatingModalOpen}
            onClose={() => setOperatingModalOpen(false)}
            status={operatingStatus}
            vertical={isService ? 'services' : 'quick'}
          />
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  variantBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  variantHeading: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
    textTransform: 'uppercase',
  },
  variantStockTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  variantChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  variantChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  variantChipActive: {
    backgroundColor: '#0F2C59',
    borderColor: '#0F2C59',
  },
  variantChipTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  variantChipTxtActive: {
    color: '#FFFFFF',
  },
  fullPageSafe: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  backHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: 8,
  },
  backHeaderTxt: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.graphite,
  },
  topHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  topActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verticalTag: { fontSize: 11, fontWeight: '800', color: COLORS.navy, flex: 1, textAlign: 'center' },
  closeBtn: {
    padding: 6,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
  },
  scrollBody: { padding: 16, paddingBottom: 24 },
  heroStage: {
    width: '100%',
    height: 280,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  heroImageFull: {
    width: '100%',
    height: '100%',
  },
  heroWebView: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000000',
  },
  thumbStrip: {
    gap: 8,
    paddingTop: 10,
    paddingBottom: 2,
  },
  thumbBox: {
    width: 58,
    height: 58,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    backgroundColor: '#F8FAFC',
  },
  thumbBoxActive: {
    borderColor: COLORS.quickOrange,
    borderWidth: 2,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  videoThumbInner: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  videoThumbTxt: {
    fontSize: 9.5,
    fontWeight: '800',
    color: COLORS.white,
  },
  title: { fontSize: 18, fontWeight: '900', color: COLORS.graphite, marginTop: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.quickGreen,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  ratingText: { color: COLORS.white, fontSize: 11.5, fontWeight: '800' },
  ratingCount: { fontSize: 12, color: COLORS.slate, fontWeight: '600' },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  timeText: { fontSize: 11, fontWeight: '800', color: COLORS.navy },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 12 },
  price: { fontSize: 22, fontWeight: '900', color: COLORS.graphite },
  mrp: { fontSize: 14, color: COLORS.slate, textDecorationLine: 'line-through' },
  discount: { fontSize: 13, fontWeight: '800', color: COLORS.quickGreen },
  vendorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 10,
    borderRadius: 12,
    marginTop: 12,
  },
  vendorText: { fontSize: 12, color: COLORS.graphite, flex: 1 },
  vendorBold: { fontWeight: '800' },
  section: { marginTop: 16 },
  sectionBox: {
    marginTop: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  rxBox: {
    marginTop: 14,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  sectionTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.graphite },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  modeChipActive: { backgroundColor: COLORS.quickGreen, borderColor: COLORS.quickGreen },
  modeChipTxt: { fontSize: 12, fontWeight: '800', color: COLORS.graphite },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  slotChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  slotChipText: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite },
  slotChipTextActive: { color: COLORS.white },
  slotConflictBox: {
    marginTop: 4,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  slotConflictTxt: { fontSize: 11.5, fontWeight: '700', color: '#991B1B' },
  svcLocationCard: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 5,
    marginTop: 4,
  },
  svcLocHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  svcMicroLabel: {
    fontSize: 9.5,
    fontWeight: '900',
    color: COLORS.slate,
    letterSpacing: 0.4,
  },
  autoFetchPill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoFetchTxt: {
    fontSize: 9,
    fontWeight: '800',
    color: '#047857',
  },
  svcLocValue: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  svcPhoneRow: {
    flexDirection: 'row',
    gap: 8,
  },
  instantInfoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 12,
    padding: 10,
    marginTop: 4,
  },
  instantIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FF6B00',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instantTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: COLORS.graphite,
  },
  etaOrangePill: {
    backgroundColor: '#FF6B00',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  etaOrangeTxt: {
    fontSize: 8.5,
    fontWeight: '900',
    color: COLORS.white,
  },
  instantDesc: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
    lineHeight: 15,
  },
  svcStepTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: COLORS.graphite,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  datePill: {
    minWidth: 70,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 2,
  },
  datePillActive: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  datePillTop: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  datePillSub: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.slate,
  },
  friTag: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#047857',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  selectedTimeBadge: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0F766E',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  presetChipActive: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  presetChipTxt: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  timeWheelCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 10,
  },
  wheelCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  wheelLabel: {
    fontSize: 8.5,
    fontWeight: '900',
    color: COLORS.slate,
    letterSpacing: 0.5,
  },
  wheelStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  wheelStepBtn: {
    padding: 3,
  },
  wheelValue: {
    fontSize: 15,
    fontWeight: '900',
    color: COLORS.navy,
    minWidth: 22,
    textAlign: 'center',
  },
  wheelColon: {
    fontSize: 18,
    fontWeight: '900',
    color: COLORS.navy,
    marginTop: 12,
  },
  minRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 4,
  },
  minChip: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#F1F5F9',
  },
  minChipActive: {
    backgroundColor: '#0F766E',
  },
  minChipTxt: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  periodCol: {
    flexDirection: 'row',
    gap: 4,
  },
  periodBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#F1F5F9',
  },
  periodBtnActive: {
    backgroundColor: COLORS.navy,
  },
  periodTxt: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.graphite,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12.5,
    marginTop: 4,
  },
  rxUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.shopBlue,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 11,
    marginTop: 6,
  },
  rxUploadTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.shopBlue },
  description: { fontSize: 13, lineHeight: 20, color: COLORS.slate, marginTop: 4 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  oosBanner: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
  },
  oosText: { color: COLORS.danger, fontWeight: '800', fontSize: 13.5 },
  addBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    borderRadius: 12,
    paddingVertical: 13,
  },
  addBtnText: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  buyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 12,
    paddingVertical: 13,
  },
  buyBtnText: { fontSize: 13.5, fontWeight: '800', color: COLORS.white },
  qtyControl: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    borderRadius: 12,
    paddingVertical: 8,
  },
  qtyStepBtn: { padding: 6 },
  qtyVal: { fontSize: 16, fontWeight: '900', color: COLORS.navy },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  pinBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  pinBtnTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  pinOkBox: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
    gap: 3,
  },
  pinOkTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  pinOkTitle: { fontSize: 12, fontWeight: '800', color: COLORS.graphite, flex: 1 },
  pinFeeTxt: { fontSize: 12, fontWeight: '900', color: COLORS.navy },
  pinMetaTxt: { fontSize: 11, color: COLORS.slate, fontWeight: '600' },
  pinFreeHint: { fontSize: 11, fontWeight: '800', color: '#B45309', marginTop: 2 },
  pinErrTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.danger, marginTop: 4 },
});
