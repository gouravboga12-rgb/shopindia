import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  StyleSheet,
} from 'react-native';
import { pickImageWithFallback } from '../../utils/imagePicker';
import { Clock, Zap, Plus, Minus, FileText, Heart, Store } from 'lucide-react-native';
import { API_BASE } from '../../api/client';
import { COLORS } from '../../constants/theme';
import { SafeImage } from '../../components/SafeImage';
import { AnimatedEntranceCard } from '../../components/AnimatedEntranceCard';
import {
  OperatingHoursModal,
  OperatingShuttersBanner,
  getActiveBreakState,
  useOperatingStatus,
} from '../../components/OperatingHoursBannerModal';
import { groupVariantsByColor } from '../../utils/colorUtils';
import { PrescriptionUploadModal } from '../../components/PrescriptionUploadModal';
import type { Product } from '../../types';

const QUICK_DEPARTMENTS = [
  { id: 'grocery', label: 'Grocery', emoji: '🥦', badge: '15-25 MINS', accent: '#16A34A', bg: '#ECFDF5' },
  { id: 'food', label: 'Food & Dining', emoji: '🍲', badge: '25-30 MINS', accent: '#EA580C', bg: '#FFF7ED' },
  { id: 'pharmacy', label: 'Pharmacy', emoji: '💊', badge: '20-30 MINS', accent: '#2563EB', bg: '#EFF6FF' },
] as const;

interface Props {
  products: Product[];
  locationLabel?: string;
  onExploreShop?: () => void;
  onOpenProduct: (p: Product) => void;
  onAddToCart: (p: Product) => void;
  onUpdateQty: (id: string, qty: number) => void;
  onBuyNow: (p: Product) => void;
  getItemQty: (id: string) => number;
  wishlistIds: string[];
  onToggleWishlist: (productId: string) => void;
}

export const VerticalQuickView: React.FC<Props> = ({
  products,
  locationLabel,
  onExploreShop,
  onOpenProduct,
  onAddToCart,
  onUpdateQty,
  onBuyNow,
  getItemQty,
  wishlistIds,
  onToggleWishlist,
}) => {
  const [subDept, setSubDept] = useState<'grocery' | 'food' | 'pharmacy'>('grocery');
  const [activeCat, setActiveCat] = useState<string>('All');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'non_veg'>('all');
  const [rxUploadedUrl, setRxUploadedUrl] = useState<string | null>(null);
  const [rxPatientName, setRxPatientName] = useState('');
  const [rxPatientAge, setRxPatientAge] = useState('');
  const [rxModalOpen, setRxModalOpen] = useState(false);
  const [bannerRxModalOpen, setBannerRxModalOpen] = useState(false);
  const [selectedRxProduct, setSelectedRxProduct] = useState<Product | null>(null);
  const [pendingBuyAfterRx, setPendingBuyAfterRx] = useState(false);
  const { operatingStatus } = useOperatingStatus();
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);

  const { isShuttersDown } = getActiveBreakState(operatingStatus, 'quick');

  // Strictly vertical === 'quick' and strictly separated by department (matching website VerticalQuickCommerceMobile)
  const deptProducts = useMemo(() => {
    return products.filter((p) => {
      if (p.vertical !== 'quick') return false;
      if (p.subVertical) return p.subVertical.toLowerCase() === subDept;

      const text = `${p.category || ''} ${p.title || ''} ${p.description || ''}`.toLowerCase();
      if (subDept === 'pharmacy') {
        return (
          text.includes('pharma') ||
          text.includes('medicine') ||
          text.includes('tablet') ||
          text.includes('capsule') ||
          text.includes('syrup') ||
          text.includes('first aid')
        );
      }
      if (subDept === 'food') {
        return (
          text.includes('food') ||
          text.includes('biryani') ||
          text.includes('pizza') ||
          text.includes('burger') ||
          text.includes('meal') ||
          text.includes('paneer') ||
          text.includes('kitchen') ||
          text.includes('roll')
        );
      }
      return (
        !text.includes('pharma') &&
        !text.includes('medicine') &&
        !text.includes('biryani') &&
        !text.includes('pizza') &&
        !text.includes('burger')
      );
    });
  }, [products, subDept]);

  const categories = useMemo(() => {
    const names = Array.from(new Set(deptProducts.map((p) => p.category).filter(Boolean))) as string[];
    return ['All', ...names];
  }, [deptProducts]);

  const visibleProducts = useMemo(() => {
    return deptProducts.filter((p: any) => {
      if (activeCat !== 'All' && p.category !== activeCat) return false;
      if (subDept === 'food' && dietFilter !== 'all') {
        if (dietFilter === 'veg') return p.isVeg !== false;
        if (dietFilter === 'non_veg') return p.isVeg === false;
      }
      return true;
    });
  }, [deptProducts, activeCat, subDept, dietFilter]);

  const attachRxSpecs = (
    p: Product,
    url: string,
    patientName?: string,
    patientAge?: string
  ): Product => ({
    ...p,
    specs: {
      ...(p.specs || {}),
      'Prescription URL': url,
      ...(patientName ? { 'Patient Name': patientName } : {}),
      ...(patientAge ? { 'Patient Age': patientAge } : {}),
    },
  });

  const handleQuickAddOrBuy = (p: Product, isBuy: boolean) => {
    if (isShuttersDown) {
      setOperatingModalOpen(true);
      return;
    }
    const needsPrompt =
      (p.requiresPrescription || (p as any).prescriptionOptional) &&
      !p.specs?.['Prescription URL'];
    if (needsPrompt) {
      if (rxUploadedUrl) {
        const rxProd = attachRxSpecs(p, rxUploadedUrl, rxPatientName, rxPatientAge);
        if (isBuy) onBuyNow(rxProd);
        else onAddToCart(rxProd);
        return;
      }
      setSelectedRxProduct(p);
      setPendingBuyAfterRx(isBuy);
      setRxModalOpen(true);
      return;
    }
    if (isBuy) onBuyNow(p);
    else onAddToCart(p);
  };

  const activeDeptMeta = QUICK_DEPARTMENTS.find((d) => d.id === subDept)!;

  return (
    <View style={styles.wrap}>
      <OperatingShuttersBanner
        status={operatingStatus}
        vertical="quick"
        onPress={() => setOperatingModalOpen(true)}
      />

      {/* Department Banner */}
      <View style={[styles.deptBanner, { backgroundColor: activeDeptMeta.accent }]}>
        <View style={styles.deptBadge}>
          <Zap size={11} color="#FDE047" />
          <Text style={styles.deptBadgeText}>{activeDeptMeta.badge}</Text>
        </View>
        <Text style={styles.deptBannerTitle}>
          {activeDeptMeta.emoji}{' '}
          {subDept === 'food'
            ? 'Hot & Fresh Food in 25-30 mins'
            : subDept === 'pharmacy'
            ? 'Verified Pharmacy in 20-30 mins'
            : 'Groceries Delivered in 15-25 mins'}
        </Text>
        <Text style={styles.deptBannerSub}>
          Hyper-local dark stores & kitchens around your pincode
        </Text>
      </View>

      {/* 3 Separate Quick Sub-Department Switchers */}
      <View style={styles.deptRow}>
        {QUICK_DEPARTMENTS.map((d) => {
          const active = subDept === d.id;
          return (
            <TouchableOpacity
              key={d.id}
              onPress={() => {
                setSubDept(d.id);
                setActiveCat('All');
                setDietFilter('all');
              }}
              style={[
                styles.deptBtn,
                active && { backgroundColor: d.bg, borderColor: d.accent },
              ]}
            >
              <Text style={styles.deptEmoji}>{d.emoji}</Text>
              <Text style={[styles.deptLabel, active && { color: d.accent }]} numberOfLines={1}>
                {d.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Sub-filters for Food (Veg/Non-Veg) or Pharmacy (Rx Upload) */}
      {subDept === 'food' && (
        <View style={styles.dietRow}>
          {(['all', 'veg', 'non_veg'] as const).map((df) => (
            <TouchableOpacity
              key={df}
              onPress={() => setDietFilter(df)}
              style={[styles.dietChip, dietFilter === df && styles.dietChipActive]}
            >
              <Text style={[styles.dietText, dietFilter === df && { color: COLORS.white }]}>
                {df === 'all' ? 'All Dishes' : df === 'veg' ? '🟢 Pure Veg' : '🔴 Non-Veg'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {subDept === 'pharmacy' && (
        <TouchableOpacity onPress={() => setBannerRxModalOpen(true)} style={styles.rxBanner}>
          <FileText size={16} color={COLORS.shopBlue} />
          <Text style={styles.rxText}>
            {rxUploadedUrl ? 'Prescription Attached ✓ (Auto-applies • Tap to update)' : 'Upload Doctor Prescription (Rx)'}
          </Text>
        </TouchableOpacity>
      )}

      {/* Category Filter Strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catStrip}>
        {categories.map((cat) => (
          <TouchableOpacity
            key={cat}
            onPress={() => setActiveCat(cat)}
            style={[styles.catChip, activeCat === cat && { backgroundColor: activeDeptMeta.accent, borderColor: activeDeptMeta.accent }]}
          >
            <Text style={[styles.catText, activeCat === cat && { color: COLORS.white }]}>{cat}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Quick Items Grid */}
      {visibleProducts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Zap size={28} color={activeDeptMeta.accent} />
          <Text style={styles.emptyTitle}>Express Delivery Unavailable Here</Text>
          <Text style={styles.emptySub}>
            Hyperlocal stores for {activeDeptMeta.label} are not active around{' '}
            {locationLabel || 'your selected pincode'} yet. Explore Pan-India products with doorstep shipping!
          </Text>
          {onExploreShop && (
            <TouchableOpacity onPress={onExploreShop} style={styles.exploreShopBtn}>
              <Store size={14} color={COLORS.white} />
              <Text style={styles.exploreShopTxt}>Explore Pan-India Store</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View style={styles.grid}>
          {visibleProducts.map((p: any, idx: number) => {
            const qty = getItemQty(p.id);
            const liked = wishlistIds.includes(p.id);
            const outOfStock = Boolean(p.isOutOfStock || (typeof p.stock === 'number' && p.stock <= 0));
            return (
              <AnimatedEntranceCard key={p.id} index={idx} style={styles.card}>
                <TouchableOpacity activeOpacity={0.9} onPress={() => onOpenProduct(p)}>
                  <View style={styles.cardImgWrap}>
                    <SafeImage
                      uri={p.image}
                      fallbackType="quick"
                      style={[styles.cardImg, outOfStock && { opacity: 0.45 }]}
                      resizeMode="contain"
                    />
                    <TouchableOpacity onPress={() => onToggleWishlist(p.id)} style={styles.heartBtn}>
                      <Heart size={13} color={liked ? COLORS.danger : COLORS.slate} fill={liked ? COLORS.danger : 'transparent'} />
                    </TouchableOpacity>
                    {outOfStock ? (
                      <View style={[styles.etaBadge, { backgroundColor: '#DC2626' }]}>
                        <Text style={[styles.etaText, { color: COLORS.white }]}>OUT OF STOCK</Text>
                      </View>
                    ) : (
                      <View style={styles.etaBadge}>
                        <Clock size={9} color={activeDeptMeta.accent} />
                        <Text style={[styles.etaText, { color: activeDeptMeta.accent }]}>
                          {p.prepTime || (subDept === 'food' ? '25-30 mins' : '15-25 mins')}
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.cardTitle} numberOfLines={2}>
                    {p.title}
                  </Text>
                  {Array.isArray(p.variants) && (() => {
                    const colors = groupVariantsByColor(p.variants);
                    if (colors.length < 2) return null;
                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 }}>
                        {colors.slice(0, 5).map((col) => (
                          <View
                            key={col.key}
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 4.5,
                              backgroundColor: col.colorHex,
                              borderWidth: 1,
                              borderColor: '#CBD5E1',
                            }}
                          />
                        ))}
                        {colors.length > 5 && (
                          <Text style={{ fontSize: 8.5, fontWeight: '800', color: COLORS.slate }}>
                            +{colors.length - 5}
                          </Text>
                        )}
                      </View>
                    );
                  })()}
                  {p.requiresPrescription && (
                    <Text style={styles.rxReqText}>Rx Required</Text>
                  )}

                  <View style={styles.bottomRow}>
                    <Text style={styles.price}>₹{Number(p.price || 0).toLocaleString('en-IN')}</Text>
                  </View>

                  {outOfStock ? (
                    <View style={styles.oosBtn}>
                      <Text style={styles.oosText}>Out of Stock</Text>
                    </View>
                  ) : (
                    <View style={styles.actionRow}>
                      {qty > 0 ? (
                        <View style={[styles.stepper, { backgroundColor: activeDeptMeta.accent }]}>
                          <TouchableOpacity onPress={() => onUpdateQty(p.id, qty - 1)}>
                            <Minus size={12} color={COLORS.white} />
                          </TouchableOpacity>
                          <Text style={styles.qtyVal}>{qty}</Text>
                          <TouchableOpacity
                            onPress={() => {
                              if (isShuttersDown) {
                                setOperatingModalOpen(true);
                                return;
                              }
                              onUpdateQty(p.id, qty + 1);
                            }}
                          >
                            <Plus size={12} color={COLORS.white} />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => handleQuickAddOrBuy(p, false)}
                          style={[styles.addBtn, { borderColor: activeDeptMeta.accent }]}
                        >
                          <Text style={[styles.addText, { color: activeDeptMeta.accent }]}>ADD</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => handleQuickAddOrBuy(p, true)}
                        style={styles.buyBtn}
                      >
                        <Text style={styles.buyBtnText}>⚡ Buy</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              </AnimatedEntranceCard>
            );
          })}
        </View>
      )}

      <OperatingHoursModal
        visible={operatingModalOpen}
        onClose={() => setOperatingModalOpen(false)}
        status={operatingStatus}
        vertical="quick"
      />

      {/* Top Pharmacy Banner Rx Upload Modal */}
      <PrescriptionUploadModal
        visible={bannerRxModalOpen}
        isRequired={false}
        initialUrl={rxUploadedUrl || ''}
        initialPatientName={rxPatientName}
        initialPatientAge={rxPatientAge}
        onClose={() => setBannerRxModalOpen(false)}
        onConfirm={(data) => {
          setRxUploadedUrl(data.url);
          setRxPatientName(data.patientName);
          setRxPatientAge(data.patientAge);
          setBannerRxModalOpen(false);
          Alert.alert(
            'Prescription Attached',
            'Your Rx will be automatically attached whenever you add or buy pharmacy items.'
          );
        }}
      />

      {/* Medicine Card Add/Buy Rx Prompt Modal */}
      <PrescriptionUploadModal
        visible={rxModalOpen}
        productName={selectedRxProduct?.title}
        isRequired={Boolean(selectedRxProduct?.requiresPrescription)}
        initialUrl={rxUploadedUrl || ''}
        initialPatientName={rxPatientName}
        initialPatientAge={rxPatientAge}
        onClose={() => {
          setRxModalOpen(false);
          setSelectedRxProduct(null);
          setPendingBuyAfterRx(false);
        }}
        onSkipOptional={() => {
          const target = selectedRxProduct;
          const isBuy = pendingBuyAfterRx;
          setRxModalOpen(false);
          setSelectedRxProduct(null);
          setPendingBuyAfterRx(false);
          if (target) {
            if (isBuy) onBuyNow(target);
            else onAddToCart(target);
          }
        }}
        onConfirm={(data) => {
          setRxUploadedUrl(data.url);
          setRxPatientName(data.patientName);
          setRxPatientAge(data.patientAge);
          const target = selectedRxProduct;
          const isBuy = pendingBuyAfterRx;
          setRxModalOpen(false);
          setSelectedRxProduct(null);
          setPendingBuyAfterRx(false);
          if (target) {
            const rxProd = attachRxSpecs(target, data.url, data.patientName, data.patientAge);
            if (isBuy) onBuyNow(rxProd);
            else onAddToCart(rxProd);
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  closedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    padding: 10,
  },
  closedText: { fontSize: 12, fontWeight: '700', color: '#92400E', flex: 1 },
  deptBanner: { borderRadius: 18, padding: 15 },
  deptBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  deptBadgeText: { color: '#FDE047', fontSize: 10, fontWeight: '900' },
  deptBannerTitle: { color: COLORS.white, fontSize: 17, fontWeight: '900' },
  deptBannerSub: { color: 'rgba(255,255,255,0.88)', fontSize: 11.5, marginTop: 2 },
  deptRow: { flexDirection: 'row', gap: 8 },
  deptBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  deptEmoji: { fontSize: 15 },
  deptLabel: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  dietRow: { flexDirection: 'row', gap: 8 },
  dietChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dietChipActive: { backgroundColor: '#EA580C', borderColor: '#EA580C' },
  dietText: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite },
  rxBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    padding: 11,
  },
  rxText: { fontSize: 12.5, fontWeight: '800', color: COLORS.shopBlue },
  catStrip: { gap: 8, paddingVertical: 2 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catText: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 14, fontWeight: '800', color: COLORS.graphite },
  emptySub: { fontSize: 12, color: COLORS.slate, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  card: {
    width: '48.4%',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardImgWrap: {
    height: 110,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  cardImg: { width: '90%', height: '90%' },
  heartBtn: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: 'rgba(255,255,255,0.9)',
    padding: 4,
    borderRadius: 99,
  },
  etaBadge: {
    position: 'absolute',
    bottom: 5,
    left: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.white,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  etaText: { fontSize: 9, fontWeight: '900' },
  cardTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite, height: 34 },
  rxReqText: { fontSize: 10, fontWeight: '800', color: COLORS.shopBlue, marginTop: 2 },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  price: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite },
  actionRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  addBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 6,
    backgroundColor: COLORS.white,
    alignItems: 'center',
  },
  addText: { fontSize: 11, fontWeight: '900' },
  buyBtn: {
    flex: 1,
    backgroundColor: COLORS.navy,
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: 'center',
  },
  buyBtnText: { fontSize: 11, fontWeight: '900', color: COLORS.white },
  oosBtn: {
    marginTop: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  oosText: { fontSize: 10.5, fontWeight: '800', color: '#DC2626' },
  stepper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  qtyVal: { color: COLORS.white, fontSize: 12, fontWeight: '900' },
  exploreShopBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#059669',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  exploreShopTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
});
