import React, { useState, useEffect } from 'react';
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
import * as ImagePicker from 'expo-image-picker';
import {
  X,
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
} from 'lucide-react-native';
import { API_BASE, api } from '../api/client';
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
import type { Product } from '../types';

export function resolveImageUrl(raw?: string): string {
  return normalizeImageUri(raw, 'shop');
}

const DEFAULT_SERVICE_SLOTS = [
  '09:00 AM - 11:00 AM',
  '11:00 AM - 01:00 PM',
  '02:00 PM - 04:00 PM',
  '04:00 PM - 06:00 PM',
];

const SERVICE_DAYS = ['Today', 'Tomorrow', 'In 2 Days'];

interface Props {
  product: Product | null;
  visible: boolean;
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
  qtyInCart,
  isWishlisted = false,
  onToggleWishlist,
  onClose,
  onAddToCart,
  onUpdateQty,
  onBuyNow,
}) => {
  const { selectedLocation, getItemQty } = useCart();
  const { operatingStatus, refreshOperatingStatus } = useOperatingStatus();
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [bookingMode, setBookingMode] = useState<'instant' | 'scheduled'>('instant');
  const [selectedDay, setSelectedDay] = useState<string>('Today');
  const [selectedSlot, setSelectedSlot] = useState<string>(DEFAULT_SERVICE_SLOTS[0]);
  const [serviceNotes, setServiceNotes] = useState('');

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

  useEffect(() => {
    if (!product) return;
    const rawSlots = (product as any).serviceSlots as string[] | undefined;
    setBookingMode('instant');
    setSelectedDay('Today');
    setSelectedSlot(
      Array.isArray(rawSlots) && rawSlots.length > 0 ? rawSlots[0] : DEFAULT_SERVICE_SLOTS[0]
    );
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
  }, [product?.id, visible, refreshOperatingStatus]);

  if (!product) return null;

  const rawVariants = Array.isArray(product.variants) ? product.variants : [];
  const activeVariant = rawVariants.find((v) => v.id === selectedVariantId) || rawVariants.find((v) => v.isDefault) || rawVariants[0] || null;
  const effectiveProduct: Product = activeVariant
    ? {
        ...product,
        variantId: activeVariant.id,
        variantName: activeVariant.name,
        price: activeVariant.price,
        originalPrice: activeVariant.mrp || product.originalPrice,
        stock: activeVariant.stock,
        isOutOfStock: activeVariant.stock <= 0,
        weightGrams: activeVariant.weightGrams || product.weightGrams,
      }
    : product;
  const activeCartKey = effectiveProduct.variantId ? `${effectiveProduct.id}::${effectiveProduct.variantId}` : effectiveProduct.id;
  const activeQtyInCart = rawVariants.length > 0 ? getItemQty(activeCartKey) : qtyInCart;

  const images = product.images && product.images.length > 0 ? product.images : [product.image];
  const discount =
    effectiveProduct.originalPrice > effectiveProduct.price
      ? Math.round(((effectiveProduct.originalPrice - effectiveProduct.price) / effectiveProduct.originalPrice) * 100)
      : 0;
  const serviceSlots =
    Array.isArray((product as any).serviceSlots) && (product as any).serviceSlots.length > 0
      ? ((product as any).serviceSlots as string[])
      : DEFAULT_SERVICE_SLOTS;

  const isService = product.vertical === 'services';
  const isQuick = product.vertical === 'quick';
  const { isShuttersDown } = isQuick
    ? getActiveBreakState(operatingStatus, 'quick')
    : isService
    ? getActiveBreakState(operatingStatus, 'services')
    : { isShuttersDown: false };

  const scheduledConflict =
    isService && bookingMode === 'scheduled'
      ? getServiceSlotConflict(operatingStatus, selectedDay, selectedSlot)
      : { hasConflict: false, reason: '', windowLabel: '' };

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

  const handleUploadRx = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Allow gallery access to upload a prescription.');
      return;
    }
    const pick = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (pick.canceled || !pick.assets?.[0]) return;

    setUploadingRx(true);
    try {
      const asset = pick.assets[0];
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
          ? 'Instant Arrival (Within 45 mins)'
          : `${selectedDay} • ${selectedSlot}`;
      deliveryTime = slotLabel;
      nextSpecs['Booking Mode'] = bookingMode;
      nextSpecs['Scheduled Slot'] = slotLabel;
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
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.topHandleRow}>
            <Text style={styles.verticalTag}>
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
              <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
              {images.map((uri, idx) => (
                <SafeImage
                  key={`${product.id}-img-${idx}`}
                  uri={uri}
                  fallbackType={product.vertical === 'services' ? 'service' : product.vertical === 'quick' ? 'quick' : 'shop'}
                  style={styles.heroImage}
                  resizeMode="contain"
                />
              ))}
            </ScrollView>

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
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.variantHeading}>Select Pack / Size</Text>
                  {activeVariant && (
                    <Text style={styles.variantStockTxt}>
                      {activeVariant.stock > 0 ? `${activeVariant.stock} in stock` : 'Out of stock'}
                    </Text>
                  )}
                </View>
                <View style={styles.variantChipsRow}>
                  {rawVariants.map((v) => {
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

            {/* Doorstep Service Booking Mode & Time-Slot Selector */}
            {isService && (
              <View style={styles.sectionBox}>
                <View style={styles.rowIcon}>
                  <Calendar size={15} color={COLORS.quickGreen} />
                  <Text style={styles.sectionTitle}>Booking Mode & Preferred Slot</Text>
                </View>

                <View style={styles.modeRow}>
                  <TouchableOpacity
                    onPress={() => setBookingMode('instant')}
                    style={[styles.modeChip, bookingMode === 'instant' && styles.modeChipActive]}
                  >
                    <Text
                      style={[
                        styles.modeChipTxt,
                        bookingMode === 'instant' && { color: COLORS.white },
                      ]}
                    >
                      ⚡ Instant (~45 mins)
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setBookingMode('scheduled')}
                    style={[styles.modeChip, bookingMode === 'scheduled' && styles.modeChipActive]}
                  >
                    <Text
                      style={[
                        styles.modeChipTxt,
                        bookingMode === 'scheduled' && { color: COLORS.white },
                      ]}
                    >
                      📅 Schedule Time Slot
                    </Text>
                  </TouchableOpacity>
                </View>

                {bookingMode === 'scheduled' && (
                  <>
                    <View style={[styles.slotGrid, { marginTop: 8 }]}>
                      {SERVICE_DAYS.map((day) => (
                        <TouchableOpacity
                          key={day}
                          onPress={() => setSelectedDay(day)}
                          style={[styles.slotChip, selectedDay === day && styles.slotChipActive]}
                        >
                          <Text
                            style={[
                              styles.slotChipText,
                              selectedDay === day && styles.slotChipTextActive,
                            ]}
                          >
                            {day}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View style={[styles.slotGrid, { marginTop: 8 }]}>
                      {serviceSlots.map((slot) => (
                        <TouchableOpacity
                          key={slot}
                          onPress={() => setSelectedSlot(slot)}
                          style={[styles.slotChip, selectedSlot === slot && styles.slotChipActive]}
                        >
                          <Text
                            style={[
                              styles.slotChipText,
                              selectedSlot === slot && styles.slotChipTextActive,
                            ]}
                          >
                            {slot}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {scheduledConflict.hasConflict && (
                      <View style={styles.slotConflictBox}>
                        <Text style={styles.slotConflictTxt}>
                          ⏸ {scheduledConflict.reason} ({scheduledConflict.windowLabel} IST) — please pick another slot.
                        </Text>
                      </View>
                    )}
                  </>
                )}

                {bookingMode === 'instant' && isShuttersDown && (
                  <View style={{ marginTop: 8 }}>
                    <OperatingShuttersBanner
                      status={operatingStatus}
                      vertical="services"
                      onPress={() => setOperatingModalOpen(true)}
                    />
                  </View>
                )}

                <TextInput
                  value={serviceNotes}
                  onChangeText={setServiceNotes}
                  placeholder="Optional appliance/problem details or landmark..."
                  style={styles.input}
                />
              </View>
            )}

            {/* Pharmacy Doctor Prescription Upload */}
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
                  style={styles.input}
                />
                <TextInput
                  value={rxPatientAge}
                  onChangeText={setRxPatientAge}
                  placeholder="Patient Age (optional)"
                  keyboardType="number-pad"
                  style={styles.input}
                />

                <TouchableOpacity
                  disabled={uploadingRx}
                  onPress={handleUploadRx}
                  style={styles.rxUploadBtn}
                >
                  {uploadingRx ? (
                    <ActivityIndicator size="small" color={COLORS.shopBlue} />
                  ) : rxUrl ? (
                    <>
                      <CheckCircle2 size={15} color={COLORS.quickGreen} />
                      <Text style={[styles.rxUploadTxt, { color: COLORS.quickGreen }]}>
                        Prescription Uploaded ✓ (Tap to change)
                      </Text>
                    </>
                  ) : (
                    <>
                      <Upload size={15} color={COLORS.shopBlue} />
                      <Text style={styles.rxUploadTxt}>Select & Upload Prescription Photo</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {product.description ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Highlights & Description</Text>
                <Text style={styles.description}>{product.description}</Text>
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
        </View>
      </View>

      <OperatingHoursModal
        visible={operatingModalOpen}
        onClose={() => setOperatingModalOpen(false)}
        status={operatingStatus}
        vertical={isService ? 'services' : 'quick'}
      />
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
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    maxHeight: '90%',
    paddingTop: 14,
  },
  topHandleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verticalTag: { fontSize: 11, fontWeight: '800', color: COLORS.navy },
  closeBtn: {
    padding: 6,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
  },
  scrollBody: { padding: 18, paddingBottom: 24 },
  heroImage: {
    width: 310,
    height: 220,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    marginRight: 10,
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
    marginTop: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  slotConflictTxt: { fontSize: 11.5, fontWeight: '700', color: '#92400E' },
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
