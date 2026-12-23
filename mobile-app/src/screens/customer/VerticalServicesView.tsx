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
import { Home, Wrench, Star, Clock, ShieldCheck, Calendar, Bell, LayoutGrid } from 'lucide-react-native';
import { api } from '../../api/client';
import { COLORS } from '../../constants/theme';
import { SafeImage } from '../../components/SafeImage';
import { AnimatedEntranceCard } from '../../components/AnimatedEntranceCard';
import {
  OperatingHoursModal,
  OperatingShuttersBanner,
  useOperatingStatus,
} from '../../components/OperatingHoursBannerModal';
import type { Product } from '../../types';

const HOME_CATEGORIES = [
  'All',
  'AC Repair & Service',
  'Electrician & Home Wiring',
  'Plumber & Sanitary Care',
  'Deep House Cleaning & Pest',
  'Appliance Maintenance',
  'Salon & Grooming at Home',
  'Carpentry & Woodwork',
  'Painting & Waterproofing',
];

const VEHICLE_CATEGORIES = [
  'All',
  'Periodic Car/Bike Service',
  'Doorstep Foam Wash & Spa',
  'Emergency Roadside Towing (24x7)',
  'Battery Jumpstart & Check',
  'Brakes, Tyres & Wheel Balancing',
];

interface Props {
  products: Product[];
  categories?: any[];
  city: string;
  pincode: string;
  lat?: number;
  lng?: number;
  locality?: string;
  onOpenService: (p: Product) => void;
  onBookService?: (p: Product) => void;
}

function isVehicleService(p: any): boolean {
  return (
    p.subVertical === 'vehicle_service' ||
    p.serviceType === 'vehicle' ||
    String(p.category || '').toLowerCase().includes('vehicle') ||
    String(p.category || '').toLowerCase().includes('car') ||
    String(p.category || '').toLowerCase().includes('bike') ||
    String(p.title || '').toLowerCase().includes('towing')
  );
}

export const VerticalServicesView: React.FC<Props> = ({
  products,
  categories: apiCategories = [],
  city,
  pincode,
  lat,
  lng,
  locality,
  onOpenService,
  onBookService,
}) => {
  const [subType, setSubType] = useState<'all' | 'home' | 'vehicle'>('all');
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [notifiedIds, setNotifiedIds] = useState<Record<string, boolean>>({});
  const locationKey = [
    String(city || '').trim().toLowerCase(),
    String(pincode || '').trim(),
    lat != null ? Number(lat).toFixed(3) : '',
    lng != null ? Number(lng).toFixed(3) : '',
    String(locality || '').trim().toLowerCase(),
  ].join('|');
  const { operatingStatus } = useOperatingStatus();
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);

  const allServices = useMemo(
    () => products.filter((p: any) => p.vertical === 'services'),
    [products]
  );
  const homeCount = useMemo(
    () => allServices.filter((p: any) => !isVehicleService(p)).length,
    [allServices]
  );
  const vehicleCount = useMemo(
    () => allServices.filter((p: any) => isVehicleService(p)).length,
    [allServices]
  );

  // Scoped services list: All Services OR Home Services OR Vehicle Care + smart keyword matching
  const filteredServices = useMemo(() => {
    const scoped = allServices.filter((p: any) => {
      const veh = isVehicleService(p);
      if (subType === 'vehicle') return veh;
      if (subType === 'home') return !veh;
      return true;
    });

    if (!selectedCat || selectedCat === 'All') return scoped;
    const selLower = selectedCat.toLowerCase();

    return scoped.filter((p: any) => {
      if (p.category === selectedCat || (Array.isArray(p.tags) && p.tags.includes(selectedCat))) return true;
      const catLower = String(p.category || '').toLowerCase();
      const titleLower = String(p.title || '').toLowerCase();

      if (selLower.includes('electric') && (catLower.includes('electric') || titleLower.includes('electric') || titleLower.includes('wiring'))) return true;
      if (selLower.includes('plumb') && (catLower.includes('plumb') || titleLower.includes('plumb') || titleLower.includes('pipe') || titleLower.includes('leak') || titleLower.includes('tap'))) return true;
      if (selLower.includes('ac') && (catLower.includes('ac') || titleLower.includes('ac') || titleLower.includes('cooling'))) return true;
      if (selLower.includes('clean') && (catLower.includes('clean') || titleLower.includes('clean') || titleLower.includes('pest'))) return true;
      if (selLower.includes('carpent') && (catLower.includes('carpent') || titleLower.includes('carpent') || titleLower.includes('wood') || titleLower.includes('furniture'))) return true;
      if (selLower.includes('paint') && (catLower.includes('paint') || titleLower.includes('paint'))) return true;
      if (selLower.includes('salon') && (catLower.includes('salon') || titleLower.includes('salon') || titleLower.includes('groom') || titleLower.includes('hair'))) return true;
      if (selLower.includes('appliance') && (catLower.includes('appliance') || titleLower.includes('appliance') || titleLower.includes('machine') || titleLower.includes('refrigerator'))) return true;
      if (selLower.includes('car') && (catLower.includes('car') || titleLower.includes('car'))) return true;
      if (selLower.includes('wash') && (catLower.includes('wash') || titleLower.includes('wash') || titleLower.includes('spa'))) return true;
      if (selLower.includes('towing') && (catLower.includes('tow') || titleLower.includes('tow'))) return true;
      if (selLower.includes('battery') && (catLower.includes('battery') || titleLower.includes('battery'))) return true;

      return catLower.includes(selLower) || titleLower.includes(selLower);
    });
  }, [allServices, subType, selectedCat]);

  // Dynamically derive live category aisles from Admin/Super Admin API + Products + Website Fallbacks
  const categories = useMemo(() => {
    const fromApi = (Array.isArray(apiCategories) ? apiCategories : [])
      .filter((c: any) => {
        if (c.isActive === false) return false;
        const v = String(c.vertical || '').toLowerCase();
        if (subType === 'home') return v === 'services_home' || v === 'services' || v === 'services_custom';
        if (subType === 'vehicle') return v === 'services_vehicle';
        return v === 'services' || v.startsWith('services_') || v.startsWith('hvac');
      })
      .map((c: any) => c.name)
      .filter(Boolean);

    const fromProds = allServices
      .filter((p: any) => {
        const veh = isVehicleService(p);
        if (subType === 'home') return !veh;
        if (subType === 'vehicle') return veh;
        return true;
      })
      .map((p) => p.category)
      .filter(Boolean);

    const fallback =
      subType === 'home'
        ? HOME_CATEGORIES.slice(1)
        : subType === 'vehicle'
        ? VEHICLE_CATEGORIES.slice(1)
        : [...HOME_CATEGORIES.slice(1), ...VEHICLE_CATEGORIES.slice(1)];

    const merged = Array.from(new Set([...fromApi, ...fromProds, ...fallback])).filter(
      (cat) => cat !== 'Electrician & Plumber' && cat !== 'Carpentry & Painting'
    );
    return ['All', ...merged];
  }, [apiCategories, allServices, subType]);

  const handleNotifyMe = async (p: Product) => {
    const notifyKey = `${locationKey}::${p.id}`;
    if (notifiedIds[notifyKey]) return;
    try {
      await api.post('/api/products/demand-lead', {
        productId: p.id,
        serviceName: p.title,
        category: p.category,
        locality: locality || city,
        city,
        pincode,
        lat,
        lng,
      });
      setNotifiedIds((prev) => ({ ...prev, [notifyKey]: true }));
      Alert.alert('Demand Captured', `We will notify you when a verified technician joins ${locality || city || 'your area'}.`);
    } catch {
      setNotifiedIds((prev) => ({ ...prev, [notifyKey]: true }));
    }
  };

  return (
    <View style={styles.wrap}>
      <OperatingShuttersBanner
        status={operatingStatus}
        vertical="services"
        onPress={() => setOperatingModalOpen(true)}
      />
      <View style={styles.heroBanner}>
        <Text style={styles.heroEyebrow}>GLACONS BY SHOPINDIA</Text>
        <Text style={styles.heroTitle}>Doorstep Home & Vehicle Experts</Text>
        <Text style={styles.heroSub}>30-Day Service Warranty • Background-Verified Technicians</Text>
      </View>

      {/* All vs Home vs Vehicle Switcher */}
      <View style={styles.subRow}>
        <TouchableOpacity
          onPress={() => {
            setSubType('all');
            setSelectedCat('All');
          }}
          style={[styles.subBtn, subType === 'all' && styles.subBtnActive]}
        >
          <LayoutGrid size={14} color={subType === 'all' ? COLORS.white : COLORS.navy} />
          <Text style={[styles.subText, subType === 'all' && { color: COLORS.white }]} numberOfLines={1}>
            All ({allServices.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            setSubType('home');
            setSelectedCat('All');
          }}
          style={[styles.subBtn, subType === 'home' && styles.subBtnActive]}
        >
          <Home size={14} color={subType === 'home' ? COLORS.white : COLORS.navy} />
          <Text style={[styles.subText, subType === 'home' && { color: COLORS.white }]} numberOfLines={1}>
            Home ({homeCount})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            setSubType('vehicle');
            setSelectedCat('All');
          }}
          style={[styles.subBtn, subType === 'vehicle' && styles.subBtnActive]}
        >
          <Wrench size={14} color={subType === 'vehicle' ? COLORS.white : COLORS.navy} />
          <Text style={[styles.subText, subType === 'vehicle' && { color: COLORS.white }]} numberOfLines={1}>
            Vehicle ({vehicleCount})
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
          {filteredServices.map((s: any, idx: number) => {
            const unavailable = s.isServiceAvailable === false;
            return (
              <AnimatedEntranceCard key={s.id} index={idx}>
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => !unavailable && onOpenService(s)}
                  style={styles.card}
                >
                <SafeImage
                  uri={s.image}
                  fallbackType="service"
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
                          {notifiedIds[`${locationKey}::${s.id}`] ? 'Notified ✓' : 'Notify Me'}
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity onPress={() => (onBookService || onOpenService)(s)} style={styles.bookBtn}>
                        <Calendar size={12} color={COLORS.white} />
                        <Text style={styles.bookText}>Book Slot</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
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
        vertical="services"
      />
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
