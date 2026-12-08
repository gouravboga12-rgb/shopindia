import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  StyleSheet,
} from 'react-native';
import { Home, Wrench, Star, Clock, ShieldCheck, Calendar, Bell } from 'lucide-react-native';
import { api } from '../../api/client';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import type { Product } from '../../types';

interface Props {
  products: Product[];
  city: string;
  pincode: string;
  onOpenService: (p: Product) => void;
}

export const VerticalServicesView: React.FC<Props> = ({
  products,
  city,
  pincode,
  onOpenService,
}) => {
  const [subType, setSubType] = useState<'home' | 'vehicle'>('home');
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [notifiedIds, setNotifiedIds] = useState<Record<string, boolean>>({});

  // Strictly vertical === 'services' separated into Home vs Vehicle Services
  const filteredServices = useMemo(() => {
    return products.filter((p: any) => {
      if (p.vertical !== 'services') return false;
      const isVehicle =
        p.subVertical === 'vehicle_service' ||
        p.serviceType === 'vehicle' ||
        String(p.category || '').toLowerCase().includes('vehicle') ||
        String(p.category || '').toLowerCase().includes('car') ||
        String(p.category || '').toLowerCase().includes('bike') ||
        String(p.title || '').toLowerCase().includes('towing');

      if (subType === 'vehicle' ? !isVehicle : isVehicle) return false;
      if (selectedCat !== 'All' && p.category !== selectedCat) return false;
      return true;
    });
  }, [products, subType, selectedCat]);

  const categories = useMemo(() => {
    const names = Array.from(
      new Set(
        products
          .filter((p: any) => p.vertical === 'services')
          .map((p) => p.category)
          .filter(Boolean)
      )
    ) as string[];
    return ['All', ...names];
  }, [products]);

  const handleNotifyMe = async (p: Product) => {
    try {
      await api.post('/api/products/demand-lead', {
        productId: p.id,
        serviceName: p.title,
        city,
        pincode,
      });
      setNotifiedIds((prev) => ({ ...prev, [p.id]: true }));
      Alert.alert('Demand Captured', 'We will notify you when a verified technician joins your area.');
    } catch {
      setNotifiedIds((prev) => ({ ...prev, [p.id]: true }));
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.heroBanner}>
        <Text style={styles.heroEyebrow}>GLACONS BY SHOPINDIA</Text>
        <Text style={styles.heroTitle}>Doorstep Home & Vehicle Experts</Text>
        <Text style={styles.heroSub}>30-Day Service Warranty • Background-Verified Technicians</Text>
      </View>

      {/* Home vs Vehicle Switcher */}
      <View style={styles.subRow}>
        <TouchableOpacity
          onPress={() => {
            setSubType('home');
            setSelectedCat('All');
          }}
          style={[styles.subBtn, subType === 'home' && styles.subBtnActive]}
        >
          <Home size={15} color={subType === 'home' ? COLORS.white : COLORS.navy} />
          <Text style={[styles.subText, subType === 'home' && { color: COLORS.white }]}>
            Home Services
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            setSubType('vehicle');
            setSelectedCat('All');
          }}
          style={[styles.subBtn, subType === 'vehicle' && styles.subBtnActive]}
        >
          <Wrench size={15} color={subType === 'vehicle' ? COLORS.white : COLORS.navy} />
          <Text style={[styles.subText, subType === 'vehicle' && { color: COLORS.white }]}>
            Vehicle Care
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catStrip}>
        {categories.map((cat) => (
          <TouchableOpacity
            key={cat}
            onPress={() => setSelectedCat(cat)}
            style={[styles.catChip, selectedCat === cat && styles.catChipActive]}
          >
            <Text style={[styles.catChipText, selectedCat === cat && { color: COLORS.white }]}>
              {cat}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {filteredServices.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTitle}>No {subType} services in this filter</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {filteredServices.map((s: any) => {
            const unavailable = s.isServiceAvailable === false;
            return (
              <TouchableOpacity
                key={s.id}
                activeOpacity={0.9}
                onPress={() => !unavailable && onOpenService(s)}
                style={styles.card}
              >
                <Image
                  source={{ uri: resolveImageUrl(s.image) }}
                  style={styles.thumb}
                  resizeMode="cover"
                />
                <View style={styles.info}>
                  <Text style={styles.title} numberOfLines={2}>
                    {s.title}
                  </Text>
                  <View style={styles.metaRow}>
                    <Star size={11} color={COLORS.servicesGold} fill={COLORS.servicesGold} />
                    <Text style={styles.rating}>{Number(s.rating || 4.8).toFixed(1)}</Text>
                    <Clock size={11} color={COLORS.slate} />
                    <Text style={styles.meta}>{s.durationEstimate || '45 - 90 mins'}</Text>
                  </View>
                  <View style={styles.warrantyRow}>
                    <ShieldCheck size={12} color={COLORS.quickGreen} />
                    <Text style={styles.warrantyText}>30-Day Service Warranty</Text>
                  </View>

                  <View style={styles.bottomRow}>
                    <Text style={styles.price}>₹{Number(s.price || 0).toLocaleString('en-IN')}</Text>
                    {unavailable ? (
                      <TouchableOpacity onPress={() => handleNotifyMe(s)} style={styles.notifyBtn}>
                        <Bell size={12} color={COLORS.servicesGold} />
                        <Text style={styles.notifyText}>
                          {notifiedIds[s.id] ? 'Notified ✓' : 'Notify Me'}
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity onPress={() => onOpenService(s)} style={styles.bookBtn}>
                        <Calendar size={12} color={COLORS.white} />
                        <Text style={styles.bookText}>Book Slot</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  heroBanner: {
    backgroundColor: '#065F46',
    borderRadius: 18,
    padding: 15,
  },
  heroEyebrow: { color: '#A7F3D0', fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
  heroTitle: { color: COLORS.white, fontSize: 17, fontWeight: '900', marginTop: 3 },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11.5, marginTop: 3 },
  subRow: { flexDirection: 'row', gap: 8 },
  subBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 10,
  },
  subBtnActive: { backgroundColor: COLORS.quickGreen, borderColor: COLORS.quickGreen },
  subText: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  catStrip: { gap: 8 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catChipActive: { backgroundColor: '#065F46', borderColor: '#065F46' },
  catChipText: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { fontSize: 14, fontWeight: '800', color: COLORS.slate },
  list: { gap: 10 },
  card: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 12,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  thumb: { width: 92, height: 96, borderRadius: 12, backgroundColor: '#F8FAFC' },
  info: { flex: 1, justifyContent: 'space-between' },
  title: { fontSize: 14, fontWeight: '800', color: COLORS.graphite },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  rating: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite, marginRight: 6 },
  meta: { fontSize: 11.5, color: COLORS.slate },
  warrantyRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  warrantyText: { fontSize: 11, fontWeight: '700', color: COLORS.quickGreen },
  bottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  price: { fontSize: 16, fontWeight: '900', color: COLORS.navy },
  bookBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.quickGreen,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  bookText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  notifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: COLORS.servicesGold,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  notifyText: { color: COLORS.servicesGold, fontSize: 11.5, fontWeight: '800' },
});
