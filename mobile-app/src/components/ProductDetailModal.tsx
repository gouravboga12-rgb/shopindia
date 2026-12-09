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
} from 'lucide-react-native';
import { API_BASE } from '../api/client';
import { COLORS } from '../constants/theme';
import type { Product } from '../types';

export function resolveImageUrl(raw?: string): string {
  if (!raw) return 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `${API_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`;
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
  const [bookingMode, setBookingMode] = useState<'instant' | 'scheduled'>('instant');
  const [selectedDay, setSelectedDay] = useState<string>('Today');
  const [selectedSlot, setSelectedSlot] = useState<string>(DEFAULT_SERVICE_SLOTS[0]);
  const [serviceNotes, setServiceNotes] = useState('');

  // Rx state
  const [rxUrl, setRxUrl] = useState('');
  const [rxPatientName, setRxPatientName] = useState('');
  const [rxPatientAge, setRxPatientAge] = useState('');
  const [uploadingRx, setUploadingRx] = useState(false);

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
  }, [product?.id]);

  if (!product) return null;

  const images = product.images && product.images.length > 0 ? product.images : [product.image];
  const discount =
    product.originalPrice > product.price
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;
  const serviceSlots =
    Array.isArray((product as any).serviceSlots) && (product as any).serviceSlots.length > 0
      ? ((product as any).serviceSlots as string[])
      : DEFAULT_SERVICE_SLOTS;

  const isService = product.vertical === 'services';
  const showRxSection = Boolean(product.requiresPrescription || product.prescriptionOptional);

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
      ...product,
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
                ? '⚡ QUICK 10-MIN'
                : isService
                ? '🛠 DOORSTEP SERVICE'
                : '🛍 SHOP INDIA'}
            </Text>
            <View style={styles.topActionRow}>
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
                <Image
                  key={`${product.id}-img-${idx}`}
                  source={{ uri: resolveImageUrl(uri) }}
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
              <Text style={styles.price}>₹{Number(product.price || 0).toLocaleString('en-IN')}</Text>
              {discount > 0 && (
                <>
                  <Text style={styles.mrp}>
                    ₹{Number(product.originalPrice || 0).toLocaleString('en-IN')}
                  </Text>
                  <Text style={styles.discount}>{discount}% OFF</Text>
                </>
              )}
            </View>

            {(product as any).vendor?.name ? (
              <View style={styles.vendorBox}>
                <ShieldCheck size={15} color={COLORS.quickGreen} />
                <Text style={styles.vendorText}>
                  Fulfilled by <Text style={styles.vendorBold}>{(product as any).vendor.name}</Text>
                  {(product as any).vendor?.city ? ` • ${(product as any).vendor.city}` : ''}
                </Text>
              </View>
            ) : null}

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
                  </>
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

          <View style={styles.footer}>
            {product.isOutOfStock ? (
              <View style={styles.oosBanner}>
                <Text style={styles.oosText}>Currently Out of Stock</Text>
              </View>
            ) : (
              <>
                {qtyInCart > 0 ? (
                  <View style={styles.qtyControl}>
                    <TouchableOpacity
                      onPress={() => onUpdateQty(product.id, qtyInCart - 1)}
                      style={styles.qtyStepBtn}
                    >
                      <Minus size={16} color={COLORS.navy} />
                    </TouchableOpacity>
                    <Text style={styles.qtyVal}>{qtyInCart}</Text>
                    <TouchableOpacity
                      onPress={() => onUpdateQty(product.id, qtyInCart + 1)}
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
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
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
});
