import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { X, Star, ShieldCheck, Clock, ShoppingCart, Zap, Plus, Minus } from 'lucide-react-native';
import { API_BASE } from '../api/client';
import { COLORS } from '../constants/theme';
import type { Product } from '../types';

export function resolveImageUrl(raw?: string): string {
  if (!raw) return 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return `${API_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

interface Props {
  product: Product | null;
  visible: boolean;
  qtyInCart: number;
  onClose: () => void;
  onAddToCart: (product: Product) => void;
  onUpdateQty: (productId: string, qty: number) => void;
  onBuyNow: (product: Product) => void;
}

export const ProductDetailModal: React.FC<Props> = ({
  product,
  visible,
  qtyInCart,
  onClose,
  onAddToCart,
  onUpdateQty,
  onBuyNow,
}) => {
  const [selectedSlot, setSelectedSlot] = useState<string>('10:00 AM');
  if (!product) return null;

  const images = product.images && product.images.length > 0 ? product.images : [product.image];
  const discount =
    product.originalPrice > product.price
      ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
      : 0;
  const serviceSlots = (product as any).serviceSlots as string[] | undefined;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.topHandleRow}>
            <Text style={styles.verticalTag}>
              {product.vertical === 'quick'
                ? '⚡ QUICK 10-MIN'
                : product.vertical === 'services'
                ? '🛠 DOORSTEP SERVICE'
                : '🛍 SHOP INDIA'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={COLORS.graphite} />
            </TouchableOpacity>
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

            {product.vertical === 'services' && Array.isArray(serviceSlots) && serviceSlots.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Select Service Time Slot</Text>
                <View style={styles.slotGrid}>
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
                    onPress={() =>
                      onAddToCart(
                        product.vertical === 'services'
                          ? { ...product, deliveryTime: selectedSlot }
                          : product
                      )
                    }
                    style={styles.addBtn}
                  >
                    <ShoppingCart size={16} color={COLORS.navy} />
                    <Text style={styles.addBtnText}>Add to Cart</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  onPress={() =>
                    onBuyNow(
                      product.vertical === 'services'
                        ? { ...product, deliveryTime: selectedSlot }
                        : product
                    )
                  }
                  style={styles.buyBtn}
                >
                  <Zap size={16} color={COLORS.white} />
                  <Text style={styles.buyBtnText}>
                    {product.vertical === 'services' ? 'Book Service' : 'Buy Now'}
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
    maxHeight: '88%',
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
  title: { fontSize: 18, fontWeight: '800', color: COLORS.graphite, marginTop: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.quickGreen,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  ratingText: { color: COLORS.white, fontSize: 11.5, fontWeight: '800' },
  ratingCount: { fontSize: 12, color: COLORS.slate },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  timeText: { fontSize: 11, fontWeight: '700', color: COLORS.navy },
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
  sectionTitle: { fontSize: 13, fontWeight: '800', color: COLORS.navy, marginBottom: 8 },
  description: { fontSize: 13, color: COLORS.slate, lineHeight: 20 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  slotChipActive: { backgroundColor: '#ECFDF5', borderColor: COLORS.quickGreen },
  slotChipText: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  slotChipTextActive: { color: COLORS.quickGreen },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  addBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    backgroundColor: '#F8FAFC',
  },
  addBtnText: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  buyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: COLORS.navy,
  },
  buyBtnText: { fontSize: 14, fontWeight: '800', color: COLORS.white },
  qtyControl: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  qtyStepBtn: { padding: 4 },
  qtyVal: { fontSize: 15, fontWeight: '900', color: COLORS.navy },
  oosBanner: {
    flex: 1,
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  oosText: { fontSize: 13.5, fontWeight: '800', color: COLORS.danger },
});

