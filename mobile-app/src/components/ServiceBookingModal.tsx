import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import {
  X,
  Zap,
  Calendar,
  Clock,
  MapPin,
  Phone,
  MessageSquare,
  ChevronDown,
  AlertCircle,
  Sparkles,
  ShieldCheck,
  Check,
} from 'lucide-react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import {
  OperatingHoursModal,
  OperatingShuttersBanner,
  getActiveBreakState,
  useOperatingStatus,
} from './OperatingHoursBannerModal';
import type { Product } from '../types';

export interface ServiceBookingConfirmation {
  mode: 'instant' | 'scheduled';
  date: string;
  time: string;
  selectedAddressId?: string;
  addressDetails: string;
  contactPhone: string;
  whatsappPhone: string;
  notes: string;
}

interface DateOption {
  key: string;
  label: string;
  subLabel: string;
  dateObj: Date;
  isFriday: boolean;
}

const HOUR_OPTIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
const MINUTE_OPTIONS = ['00', '15', '30', '45'];
const QUICK_TIME_PRESETS = ['09:30 AM', '11:00 AM', '02:30 PM', '05:00 PM', '07:00 PM'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Props {
  visible: boolean;
  service: Product | null;
  onClose: () => void;
  onConfirm: (service: Product, slotData: ServiceBookingConfirmation) => void;
}

export const ServiceBookingModal: React.FC<Props> = ({
  visible,
  service,
  onClose,
  onConfirm,
}) => {
  const { user, isAuthenticated, isGuest } = useAuth();
  const { selectedLocation } = useCart();
  const { operatingStatus, refreshOperatingStatus } = useOperatingStatus();
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);

  const tagsLower = useMemo(() => {
    const raw = (service as any)?.tags;
    return Array.isArray(raw) ? raw.map((t: any) => String(t).toLowerCase()) : [];
  }, [service]);

  const supportedBookingModes: 'both' | 'instant' | 'scheduled' = tagsLower.includes('instant_only')
    ? 'instant'
    : tagsLower.includes('scheduled_only')
    ? 'scheduled'
    : 'both';

  const [bookingMode, setBookingMode] = useState<'instant' | 'scheduled'>('instant');
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [selectedAddrId, setSelectedAddrId] = useState<string>('__current__');
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const [checkingServiceability, setCheckingServiceability] = useState(false);
  const [isSelectedAddrServiceable, setIsSelectedAddrServiceable] = useState<boolean | null>(null);
  const [addressDetails, setAddressDetails] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [specialNotes, setSpecialNotes] = useState('');

  const [selectedDateIdx, setSelectedDateIdx] = useState(0);
  const [selectedHour, setSelectedHour] = useState('10');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedPeriod, setSelectedPeriod] = useState<'AM' | 'PM'>('AM');

  const [pickerOpen, setPickerOpen] = useState<'hour' | 'minute' | null>(null);

  const dateOptions: DateOption[] = useMemo(() => {
    const list: DateOption[] = [];
    const today = new Date();
    for (let i = 0; i < 6; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : WEEKDAYS[d.getDay()];
      const subLabel = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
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

  useEffect(() => {
    if (!visible || !service) return;
    setBookingMode(supportedBookingModes === 'scheduled' ? 'scheduled' : 'instant');
    setSelectedDateIdx(0);
    setSelectedHour('10');
    setSelectedMinute('00');
    setSelectedPeriod('AM');
    setPickerOpen(null);
    setShowAddressPicker(false);
    setAddressDetails('');
    setSelectedAddrId('__current__');
    setContactPhone(service.specs?.['Contact Phone'] || user?.phone || '');
    setWhatsappPhone(service.specs?.['WhatsApp Number'] || user?.phone || '');
    setSpecialNotes(service.specs?.['Special Notes'] || '');
    refreshOperatingStatus();

    if (isAuthenticated && !isGuest) {
      api
        .get<{ addresses?: any[] }>('/api/customer/addresses')
        .then((res) => {
          const list = Array.isArray(res?.addresses) ? res.addresses : [];
          setSavedAddresses(list);
          if (list.length > 0) {
            const def = list.find((a) => a.isDefault) || list[0];
            if (def?.id) {
              setSelectedAddrId(def.id);
              if (def.mobile) {
                setContactPhone(def.mobile);
                setWhatsappPhone(def.mobile);
              }
            }
          }
        })
        .catch(() => setSavedAddresses([]));
    } else {
      setSavedAddresses([]);
    }
  }, [visible, service?.id, supportedBookingModes, user?.phone, isAuthenticated, isGuest, refreshOperatingStatus]);

  const selectedAddrObj = useMemo(
    () => (selectedAddrId !== '__current__' ? savedAddresses.find((a) => a.id === selectedAddrId) || null : null),
    [savedAddresses, selectedAddrId]
  );

  // Live technician availability check for the chosen saved address (or current header location)
  useEffect(() => {
    if (!visible || !service) return;
    const params = new URLSearchParams({ vertical: 'services' });
    if (selectedAddrObj) {
      if (selectedAddrObj.latitude != null && selectedAddrObj.longitude != null) {
        params.set('lat', String(selectedAddrObj.latitude));
        params.set('lng', String(selectedAddrObj.longitude));
      }
      if (selectedAddrObj.city) params.set('city', selectedAddrObj.city);
      if (selectedAddrObj.pincode) params.set('pincode', selectedAddrObj.pincode);
    } else {
      if (selectedLocation?.lat != null && selectedLocation?.lng != null) {
        params.set('lat', String(selectedLocation.lat));
        params.set('lng', String(selectedLocation.lng));
      }
      if (selectedLocation?.city) params.set('city', selectedLocation.city);
      if (selectedLocation?.pincode) params.set('pincode', selectedLocation.pincode);
    }

    let cancelled = false;
    const controller = new AbortController();
    setCheckingServiceability(true);
    api
      .get<any[]>(`/api/products?${params.toString()}`, { signal: controller.signal })
      .then((list) => {
        if (cancelled) return;
        const arr = Array.isArray(list) ? list : [];
        const match = arr.find((p) => p.id === service.id);
        setIsSelectedAddrServiceable(
          match ? match.isServiceAvailable !== false : arr.some((p) => p.isServiceAvailable !== false)
        );
      })
      .catch((err: any) => {
        if (!cancelled && err?.name !== 'AbortError') {
          setIsSelectedAddrServiceable(null);
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingServiceability(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    visible,
    service?.id,
    selectedAddrObj?.id,
    selectedAddrObj?.latitude,
    selectedAddrObj?.longitude,
    selectedAddrObj?.city,
    selectedAddrObj?.pincode,
    selectedLocation?.lat,
    selectedLocation?.lng,
    selectedLocation?.city,
    selectedLocation?.pincode,
  ]);

  const currentDateOption = dateOptions[selectedDateIdx] || dateOptions[0];
  const formattedSelectedTime = `${selectedHour}:${selectedMinute} ${selectedPeriod}`;

  const getSelectedTimeMinutes = () => {
    let h = parseInt(selectedHour, 10);
    const m = parseInt(selectedMinute, 10);
    if (selectedPeriod === 'PM' && h < 12) h += 12;
    if (selectedPeriod === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  };

  const { isShuttersDown } = getActiveBreakState(operatingStatus, 'services');

  const isFridayBreakConfigured = Boolean(
    operatingStatus?.fridayBreak?.isEnabled &&
      (!operatingStatus?.fridayBreak?.verticals ||
        operatingStatus.fridayBreak.verticals === 'both' ||
        operatingStatus.fridayBreak.verticals === 'services')
  );

  const fridayConflict = useMemo(() => {
    if (!currentDateOption?.isFriday || !isFridayBreakConfigured) {
      return { hasConflict: false, formattedStart: '', formattedEnd: '' };
    }
    const fs = (operatingStatus?.fridayBreak?.start || '12:00').split(':').map(Number);
    const fe = (operatingStatus?.fridayBreak?.end || '14:00').split(':').map(Number);
    const fStartMin = fs[0] * 60 + (fs[1] || 0);
    const fEndMin = fe[0] * 60 + (fe[1] || 0);
    const selMin = getSelectedTimeMinutes();
    if (selMin >= fStartMin && selMin < fEndMin) {
      return {
        hasConflict: true,
        formattedStart: operatingStatus?.fridayBreak?.formattedStart || '12:00 PM',
        formattedEnd: operatingStatus?.fridayBreak?.formattedEnd || '02:00 PM',
      };
    }
    return { hasConflict: false, formattedStart: '', formattedEnd: '' };
  }, [currentDateOption?.isFriday, isFridayBreakConfigured, operatingStatus, selectedHour, selectedMinute, selectedPeriod]);

  const isMidnightConfigured = Boolean(
    operatingStatus?.midnightBlackout?.isEnabled &&
      (!operatingStatus?.midnightBlackout?.verticals ||
        operatingStatus.midnightBlackout.verticals === 'both' ||
        operatingStatus.midnightBlackout.verticals === 'services')
  );

  const midnightConflict = useMemo(() => {
    if (!isMidnightConfigured) {
      return { hasConflict: false, formattedStart: '', formattedEnd: '' };
    }
    const ms = (operatingStatus?.midnightBlackout?.start || '23:00').split(':').map(Number);
    const me = (operatingStatus?.midnightBlackout?.end || '07:00').split(':').map(Number);
    const mStartMin = ms[0] * 60 + (ms[1] || 0);
    const mEndMin = me[0] * 60 + (me[1] || 0);
    const selMin = getSelectedTimeMinutes();
    const inBlackout =
      mStartMin > mEndMin
        ? selMin >= mStartMin || selMin < mEndMin
        : selMin >= mStartMin && selMin < mEndMin;
    if (inBlackout) {
      return {
        hasConflict: true,
        formattedStart: operatingStatus?.midnightBlackout?.formattedStart || '11:00 PM',
        formattedEnd: operatingStatus?.midnightBlackout?.formattedEnd || '07:00 AM',
      };
    }
    return { hasConflict: false, formattedStart: '', formattedEnd: '' };
  }, [isMidnightConfigured, operatingStatus, selectedHour, selectedMinute, selectedPeriod]);

  const pastConflict = useMemo(() => {
    if (selectedDateIdx !== 0) return { hasConflict: false, reason: '' };
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const selMin = getSelectedTimeMinutes();
    if (selMin <= nowMin + 45) {
      return {
        hasConflict: true,
        reason:
          'This time has already passed or is within 45 mins. Please choose a time at least 45 minutes ahead, or switch to ⚡ Instant Match for 15–30 min emergency dispatch.',
      };
    }
    return { hasConflict: false, reason: '' };
  }, [selectedDateIdx, selectedHour, selectedMinute, selectedPeriod]);

  const hasScheduleConflict =
    fridayConflict.hasConflict || midnightConflict.hasConflict || pastConflict.hasConflict;

  const handleSelectPreset = (preset: string) => {
    const match = preset.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!match) return;
    setSelectedHour(match[1].padStart(2, '0'));
    setSelectedMinute(match[2]);
    setSelectedPeriod(match[3].toUpperCase() as 'AM' | 'PM');
  };

  const handleConfirm = () => {
    if (!service || isSelectedAddrServiceable === false) return;
    if (bookingMode === 'instant') {
      if (isShuttersDown) {
        setOperatingModalOpen(true);
        return;
      }
      onConfirm(service, {
        mode: 'instant',
        date: 'Today',
        time: 'Instant Match (15–30 Min ETA)',
        selectedAddressId: selectedAddrObj?.id,
        addressDetails: addressDetails.trim(),
        contactPhone: contactPhone.trim(),
        whatsappPhone: whatsappPhone.trim(),
        notes: specialNotes.trim(),
      });
    } else {
      if (hasScheduleConflict) return;
      onConfirm(service, {
        mode: 'scheduled',
        date: `${currentDateOption.label} (${currentDateOption.subLabel})`,
        time: formattedSelectedTime,
        selectedAddressId: selectedAddrObj?.id,
        addressDetails: addressDetails.trim(),
        contactPhone: contactPhone.trim(),
        whatsappPhone: whatsappPhone.trim(),
        notes: specialNotes.trim(),
      });
    }
  };

  if (!service) return null;
  const price = Math.round(Number(service.price || 0));

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* Header — 1:1 Website Match */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <View style={styles.badgeRow}>
                <View style={styles.eyebrowPill}>
                  <Text style={styles.eyebrowTxt}>SERVICES DOORSTEP CARE</Text>
                </View>
                <View style={styles.pricePill}>
                  <Text style={styles.pricePillTxt}>₹{price}</Text>
                </View>
              </View>
              <Text style={styles.title} numberOfLines={2}>
                {service.title}
              </Text>
              <Text style={styles.subtitle}>
                Choose instant dispatch or schedule a custom arrival time
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Scrollable Body */}
          <ScrollView
            showsVerticalScrollIndicator={true}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Dual-Mode Segmented Switcher */}
            {supportedBookingModes === 'both' && (
              <View style={styles.modeSwitchTrack}>
                <TouchableOpacity
                  onPress={() => setBookingMode('instant')}
                  style={[
                    styles.modeTab,
                    bookingMode === 'instant' && styles.modeTabInstantActive,
                  ]}
                >
                  <Zap
                    size={13}
                    color={bookingMode === 'instant' ? '#FFFFFF' : '#FF6B00'}
                    fill={bookingMode === 'instant' ? '#FFFFFF' : 'transparent'}
                  />
                  <Text
                    style={[
                      styles.modeTabTxt,
                      bookingMode === 'instant' && { color: '#FFFFFF' },
                    ]}
                    numberOfLines={1}
                  >
                    Instant Match (15–30m)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setBookingMode('scheduled')}
                  style={[
                    styles.modeTab,
                    bookingMode === 'scheduled' && styles.modeTabScheduledActive,
                  ]}
                >
                  <Calendar
                    size={13}
                    color={bookingMode === 'scheduled' ? '#FFFFFF' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.modeTabTxt,
                      bookingMode === 'scheduled' && { color: '#FFFFFF' },
                    ]}
                    numberOfLines={1}
                  >
                    Schedule for Later
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Unified Saved Address Picker & Contact Info Card */}
            <View style={styles.locationCard}>
              <View style={styles.locationTop}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} color="#FF6B00" />
                  <Text style={styles.microLabel}>SERVICE LOCATION</Text>
                </View>
                {savedAddresses.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setShowAddressPicker((v) => !v)}
                    style={styles.changeBtn}
                  >
                    <Text style={styles.changeBtnTxt}>
                      {showAddressPicker ? 'Done' : 'Change'}
                    </Text>
                    <ChevronDown
                      size={12}
                      color="#115E59"
                      style={showAddressPicker ? { transform: [{ rotate: '180deg' }] } : undefined}
                    />
                  </TouchableOpacity>
                ) : (
                  <View style={styles.autoBadge}>
                    <Text style={styles.autoBadgeTxt}>Auto-Fetched</Text>
                  </View>
                )}
              </View>

              {selectedAddrObj ? (
                <View style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <View style={styles.addrTypePill}>
                      <Text style={styles.addrTypePillTxt}>
                        {(selectedAddrObj.label || 'Saved').toUpperCase()}
                      </Text>
                    </View>
                    {selectedAddrObj.isDefault && (
                      <View style={styles.defaultPill}>
                        <Text style={styles.defaultPillTxt}>Default</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.locationValue}>
                    {[selectedAddrObj.line1, selectedAddrObj.line2, selectedAddrObj.city, selectedAddrObj.pincode]
                      .filter(Boolean)
                      .join(', ')}
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 4 }}>
                  <View style={styles.currentLocPill}>
                    <Text style={styles.currentLocPillTxt}>Current Location</Text>
                  </View>
                  <Text style={styles.locationValue}>
                    {selectedLocation?.label || 'Detecting address...'}
                  </Text>
                </View>
              )}

              {/* Live Technician Coverage Status for Selected Address */}
              {checkingServiceability ? (
                <Text style={styles.checkingTxt}>Checking technician coverage at this address...</Text>
              ) : isSelectedAddrServiceable === true ? (
                <View style={styles.availPill}>
                  <Check size={11} color="#047857" />
                  <Text style={styles.availPillTxt}>Technician Available Here</Text>
                </View>
              ) : isSelectedAddrServiceable === false ? (
                <View style={styles.unavailBox}>
                  <AlertCircle size={13} color="#D97706" style={{ marginTop: 1 }} />
                  <Text style={styles.unavailTxt}>
                    Service not available at this saved address — tap Change to pick another address.
                  </Text>
                </View>
              ) : null}

              {/* Expandable Saved Addresses List */}
              {showAddressPicker && savedAddresses.length > 0 && (
                <View style={styles.addrDropdown}>
                  {savedAddresses.map((addr, idx) => {
                    const active = selectedAddrObj?.id === addr.id;
                    return (
                      <TouchableOpacity
                        key={addr.id}
                        onPress={() => {
                          setSelectedAddrId(addr.id);
                          if (addr.mobile) {
                            setContactPhone(addr.mobile);
                            setWhatsappPhone(addr.mobile);
                          }
                          setShowAddressPicker(false);
                        }}
                        style={[
                          styles.addrRow,
                          active && styles.addrRowActive,
                          idx < savedAddresses.length && styles.addrRowBorder,
                        ]}
                      >
                        <MapPin
                          size={14}
                          color={active ? '#0F766E' : '#94A3B8'}
                          style={{ marginTop: 2 }}
                        />
                        <View style={{ flex: 1, gap: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                            <Text style={styles.addrRowTitle}>{addr.label || 'Address'}</Text>
                            {addr.isDefault && (
                              <Text style={styles.addrRowDefault}>Default</Text>
                            )}
                          </View>
                          <Text style={styles.addrRowSub} numberOfLines={2}>
                            {[addr.line1, addr.line2, addr.city, addr.pincode].filter(Boolean).join(', ')}
                          </Text>
                        </View>
                        {active && <Check size={15} color="#0F766E" />}
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedAddrId('__current__');
                      setShowAddressPicker(false);
                    }}
                    style={[styles.addrRow, !selectedAddrObj && styles.addrRowCurrentActive]}
                  >
                    <MapPin size={14} color="#2563EB" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.addrRowTitle, { color: '#1D4ED8' }]}>Use Current Location</Text>
                      <Text style={styles.addrRowSub} numberOfLines={1}>
                        {selectedLocation?.label || 'Header GPS location'}
                      </Text>
                    </View>
                    {!selectedAddrObj && <Check size={15} color="#2563EB" />}
                  </TouchableOpacity>
                </View>
              )}

              <TextInput
                value={addressDetails}
                onChangeText={setAddressDetails}
                placeholder="Floor / Gate / Landmark hint (Optional)"
                placeholderTextColor="#94A3B8"
                style={styles.input}
              />

              <View style={styles.phoneDivider} />

              <View style={styles.fieldGroup}>
                <View style={styles.fieldLabelRow}>
                  <Phone size={11} color="#94A3B8" />
                  <Text style={styles.microLabel}>CONTACT PHONE</Text>
                </View>
                <TextInput
                  value={contactPhone}
                  onChangeText={setContactPhone}
                  placeholder="+91 Mobile number"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  style={[styles.input, styles.phoneInput]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <View style={styles.fieldLabelRow}>
                  <MessageSquare size={11} color="#10B981" />
                  <Text style={styles.microLabel}>WHATSAPP NUMBER</Text>
                </View>
                <TextInput
                  value={whatsappPhone}
                  onChangeText={setWhatsappPhone}
                  placeholder="+91 WhatsApp updates"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  style={[styles.input, styles.phoneInput]}
                />
              </View>
            </View>

            {/* MODE 1: INSTANT DISPATCH */}
            {bookingMode === 'instant' && (
              <View style={styles.instantCard}>
                <View style={styles.instantTopRow}>
                  <View style={styles.instantIconSquare}>
                    <Text style={{ fontSize: 18 }}>⚡</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={styles.instantHeading}>Instant Match Active</Text>
                      <View style={styles.etaOrangePill}>
                        <Text style={styles.etaOrangeTxt}>15–30 MIN ETA</Text>
                      </View>
                    </View>
                    <Text style={styles.instantSub}>
                      Your request is broadcasted immediately to verified technicians with turn-by-turn live GPS tracking.
                    </Text>
                  </View>
                </View>
                <View style={styles.instantFooterRow}>
                  <Text style={styles.instantFooterLeft}>Guaranteed Technician Response</Text>
                  <View style={styles.dispatchPill}>
                    <Text style={styles.dispatchPillTxt}>Direct Field Dispatch</Text>
                  </View>
                </View>
              </View>
            )}

            {bookingMode === 'instant' && isShuttersDown && (
              <OperatingShuttersBanner
                status={operatingStatus}
                vertical="services"
                onPress={() => setOperatingModalOpen(true)}
              />
            )}

            {/* MODE 2: SCHEDULED BOOKING (Exact 3x2 Grid + Dropdown Time Controls + 1-Tap Auto-Fix) */}
            {bookingMode === 'scheduled' && (
              <View style={{ gap: 14 }}>
                {/* 1. Select Preferred Date — 3x2 Grid */}
                <View style={{ gap: 8 }}>
                  <View style={styles.stepTitleRow}>
                    <Calendar size={14} color="#0D9488" />
                    <Text style={styles.stepTitle}>1. SELECT PREFERRED DATE</Text>
                  </View>

                  <View style={styles.dateGrid}>
                    {dateOptions.map((opt, idx) => {
                      const isSelected = selectedDateIdx === idx;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => setSelectedDateIdx(idx)}
                          style={[
                            styles.dateCard,
                            isSelected && styles.dateCardActive,
                          ]}
                        >
                          <Text style={[styles.dateLabel, isSelected && { color: '#FFFFFF' }]}>
                            {opt.label}
                          </Text>
                          <Text
                            style={[
                              styles.dateSub,
                              isSelected && { color: '#CCFBF1', fontWeight: '700' },
                            ]}
                          >
                            {opt.subLabel}
                          </Text>
                          {opt.isFriday && isFridayBreakConfigured && (
                            <View
                              style={[
                                styles.friBadge,
                                isSelected && { backgroundColor: 'rgba(255,255,255,0.2)' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.friBadgeTxt,
                                  isSelected && { color: '#FFFFFF' },
                                ]}
                              >
                                🕌 Fri
                              </Text>
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 2. Select Arrival Time — Exact Website Dropdown + AM/PM Style */}
                <View style={{ gap: 10 }}>
                  <View style={styles.timeHeaderRow}>
                    <View style={styles.stepTitleRow}>
                      <Clock size={14} color="#0D9488" />
                      <Text style={styles.stepTitle}>2. SELECT ARRIVAL TIME</Text>
                    </View>
                    <View style={styles.selectedTimePill}>
                      <Text style={styles.selectedTimePillTxt}>{formattedSelectedTime}</Text>
                    </View>
                  </View>

                  <View style={styles.timePickerCard}>
                    {/* Hour Dropdown */}
                    <View style={styles.pickerCol}>
                      <Text style={styles.pickerLabel}>HOUR</Text>
                      <TouchableOpacity
                        onPress={() => setPickerOpen('hour')}
                        style={styles.selectBox}
                      >
                        <Text style={styles.selectVal}>{selectedHour}</Text>
                        <ChevronDown size={14} color="#475569" />
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.colon}>:</Text>

                    {/* Minute Dropdown */}
                    <View style={styles.pickerCol}>
                      <Text style={styles.pickerLabel}>MINUTE</Text>
                      <TouchableOpacity
                        onPress={() => setPickerOpen('minute')}
                        style={styles.selectBox}
                      >
                        <Text style={styles.selectVal}>{selectedMinute}</Text>
                        <ChevronDown size={14} color="#475569" />
                      </TouchableOpacity>
                    </View>

                    {/* AM / PM Segmented Control */}
                    <View style={styles.pickerCol}>
                      <Text style={styles.pickerLabel}>PERIOD</Text>
                      <View style={styles.periodTrack}>
                        {(['AM', 'PM'] as const).map((p) => {
                          const active = selectedPeriod === p;
                          return (
                            <TouchableOpacity
                              key={p}
                              onPress={() => setSelectedPeriod(p)}
                              style={[styles.periodBtn, active && styles.periodBtnActive]}
                            >
                              <Text style={[styles.periodTxt, active && { color: '#FFFFFF' }]}>
                                {p}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  </View>

                  {/* Quick Popular Times */}
                  <View style={{ gap: 6 }}>
                    <Text style={styles.popularLabel}>QUICK POPULAR TIMES</Text>
                    <View style={styles.presetWrap}>
                      {QUICK_TIME_PRESETS.map((preset) => {
                        const isActive = formattedSelectedTime === preset;
                        return (
                          <TouchableOpacity
                            key={preset}
                            onPress={() => handleSelectPreset(preset)}
                            style={[
                              styles.presetChip,
                              isActive && styles.presetChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.presetTxt,
                                isActive && { color: '#FFFFFF' },
                              ]}
                            >
                              {preset}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </View>

                {/* 3. Conflict Detection Banners with 1-Tap Auto-Fixes */}
                {fridayConflict.hasConflict && (
                  <View style={[styles.conflictCard, styles.conflictAmber]}>
                    <AlertCircle size={16} color="#D97706" style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.conflictTitle, { color: '#78350F' }]}>
                        🕌 Friday Prayer Break Window
                      </Text>
                      <Text style={[styles.conflictDesc, { color: '#92400E' }]}>
                        Doorstep technician services are paused between {fridayConflict.formattedStart} and {fridayConflict.formattedEnd} for Friday prayers. Please pick an arrival time before or after this window.
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          setSelectedHour('02');
                          setSelectedMinute('15');
                          setSelectedPeriod('PM');
                        }}
                        style={[styles.autoFixBtn, { backgroundColor: '#D97706' }]}
                      >
                        <Text style={styles.autoFixTxt}>⚡ Shift to 02:15 PM</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {midnightConflict.hasConflict && (
                  <View style={[styles.conflictCard, styles.conflictIndigo]}>
                    <AlertCircle size={16} color="#4F46E5" style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.conflictTitle, { color: '#312E81' }]}>
                        🔒 Overnight Operations Closed
                      </Text>
                      <Text style={[styles.conflictDesc, { color: '#3730A3' }]}>
                        Field technicians do not operate overnight between {midnightConflict.formattedStart} and {midnightConflict.formattedEnd}. Please select daytime hours (e.g. 08:00 AM to 08:00 PM).
                      </Text>
                      <TouchableOpacity
                        onPress={() => {
                          setSelectedHour('08');
                          setSelectedMinute('00');
                          setSelectedPeriod('AM');
                        }}
                        style={[styles.autoFixBtn, { backgroundColor: '#4F46E5' }]}
                      >
                        <Text style={styles.autoFixTxt}>⚡ Shift to 08:00 AM</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {pastConflict.hasConflict && (
                  <View style={[styles.conflictCard, styles.conflictRose]}>
                    <AlertCircle size={16} color="#E11D48" style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.conflictTitle, { color: '#881337' }]}>
                        Selected Time Unavailable
                      </Text>
                      <Text style={[styles.conflictDesc, { color: '#9F1239' }]}>
                        {pastConflict.reason}
                      </Text>
                      <TouchableOpacity
                        onPress={() => setBookingMode('instant')}
                        style={[styles.autoFixBtn, { backgroundColor: '#FF6B00' }]}
                      >
                        <Zap size={11} color="#FFFFFF" fill="#FFFFFF" />
                        <Text style={styles.autoFixTxt}>Switch to Instant Match (15–30m)</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* Appointment Summary Card */}
                {!hasScheduleConflict && (
                  <View style={styles.summaryCard}>
                    <View style={styles.summaryIconBox}>
                      <Sparkles size={17} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.summaryEyebrow}>SCHEDULED ROSTER APPOINTMENT</Text>
                      <Text style={styles.summaryMain} numberOfLines={1}>
                        {currentDateOption.label} ({currentDateOption.subLabel}) at {formattedSelectedTime}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <ShieldCheck size={12} color="#059669" />
                        <Text style={styles.summarySub}>
                          Technicians will review your preferred arrival time
                        </Text>
                      </View>
                    </View>
                  </View>
                )}
              </View>
            )}

            {/* Special Instructions / Notes */}
            <View style={{ gap: 4 }}>
              <Text style={styles.microLabel}>SPECIAL INSTRUCTIONS / PROBLEM NOTE (OPTIONAL)</Text>
              <TextInput
                value={specialNotes}
                onChangeText={setSpecialNotes}
                placeholder="e.g. AC leaking water from front vent, main MCB tripping, urgent tap leakage..."
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={2}
                textAlignVertical="top"
                style={[styles.input, { minHeight: 56 }]}
              />
            </View>
          </ScrollView>

          {/* Sticky Footer — Exact Website Match */}
          <View style={styles.footer}>
            <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>CANCEL</Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={isSelectedAddrServiceable === false || (bookingMode === 'scheduled' && hasScheduleConflict)}
              onPress={handleConfirm}
              style={[
                styles.confirmBtn,
                isSelectedAddrServiceable === false
                  ? styles.confirmDisabled
                  : bookingMode === 'instant'
                  ? styles.confirmInstant
                  : hasScheduleConflict
                  ? styles.confirmDisabled
                  : styles.confirmScheduled,
              ]}
            >
              {isSelectedAddrServiceable === false ? (
                <MapPin size={14} color="#FFFFFF" />
              ) : bookingMode === 'instant' ? (
                <Zap size={14} color="#FFFFFF" fill="#FFFFFF" />
              ) : (
                <Calendar size={14} color="#FFFFFF" />
              )}
              <Text style={styles.confirmTxt} numberOfLines={2}>
                {isSelectedAddrServiceable === false
                  ? 'SWITCH TO SERVICEABLE ADDRESS'
                  : bookingMode === 'instant'
                  ? `CONFIRM INSTANT DISPATCH (₹${price})`
                  : hasScheduleConflict
                  ? 'SELECT VALID DAYTIME HOUR'
                  : `CONFIRM SCHEDULED BOOKING (₹${price})`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Dropdown Selector Popup for Hour / Minute */}
      <Modal
        visible={pickerOpen !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setPickerOpen(null)}
          style={styles.dropdownBackdrop}
        >
          <View style={styles.dropdownCard}>
            <Text style={styles.dropdownTitle}>
              {pickerOpen === 'hour' ? 'Select Hour' : 'Select Minute'}
            </Text>
            <ScrollView style={{ maxHeight: 300 }}>
              {(pickerOpen === 'hour' ? HOUR_OPTIONS : MINUTE_OPTIONS).map((val) => {
                const isSelected =
                  pickerOpen === 'hour' ? selectedHour === val : selectedMinute === val;
                return (
                  <TouchableOpacity
                    key={val}
                    onPress={() => {
                      if (pickerOpen === 'hour') setSelectedHour(val);
                      else setSelectedMinute(val);
                      setPickerOpen(null);
                    }}
                    style={[styles.dropdownRow, isSelected && styles.dropdownRowActive]}
                  >
                    <Text
                      style={[
                        styles.dropdownRowTxt,
                        isSelected && { color: '#0F766E', fontWeight: '900' },
                      ]}
                    >
                      {val}
                    </Text>
                    {isSelected && <Check size={16} color="#0F766E" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <OperatingHoursModal
        visible={operatingModalOpen}
        onClose={() => setOperatingModalOpen(false)}
        status={operatingStatus}
        vertical="services"
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFBF5',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
    flexWrap: 'wrap',
  },
  eyebrowPill: {
    backgroundColor: '#FFEDD5',
    borderWidth: 1,
    borderColor: '#FED7AA',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
  },
  eyebrowTxt: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#FF6B00',
    letterSpacing: 0.5,
  },
  pricePill: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
  },
  pricePillTxt: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#047857',
  },
  title: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
    lineHeight: 21,
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(241,245,249,0.9)',
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 14,
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#F1F5F9',
    padding: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  modeTabInstantActive: {
    backgroundColor: '#FF6B00',
    elevation: 3,
    shadowColor: '#FF6B00',
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  modeTabScheduledActive: {
    backgroundColor: '#0F766E',
    elevation: 3,
    shadowColor: '#0F766E',
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  modeTabTxt: {
    fontSize: 11,
    fontWeight: '900',
    color: '#475569',
  },
  locationCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 13,
    gap: 8,
  },
  locationTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  microLabel: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  autoBadge: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  autoBadgeTxt: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#047857',
  },
  changeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 7,
  },
  changeBtnTxt: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#115E59',
  },
  addrTypePill: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  addrTypePillTxt: {
    fontSize: 9,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  defaultPill: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  defaultPillTxt: {
    fontSize: 9,
    fontWeight: '800',
    color: '#065F46',
  },
  currentLocPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  currentLocPillTxt: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  checkingTxt: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  availPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  availPillTxt: {
    fontSize: 10,
    fontWeight: '800',
    color: '#047857',
  },
  unavailBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  unavailTxt: {
    flex: 1,
    fontSize: 10.5,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 14.5,
  },
  addrDropdown: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    overflow: 'hidden',
  },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  addrRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  addrRowActive: {
    backgroundColor: '#F0FDFA',
  },
  addrRowCurrentActive: {
    backgroundColor: '#EFF6FF',
  },
  addrRowTitle: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#0F172A',
  },
  addrRowDefault: {
    fontSize: 9,
    fontWeight: '800',
    color: '#047857',
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  addrRowSub: {
    fontSize: 10.5,
    color: '#64748B',
    lineHeight: 14,
  },
  locationValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  phoneDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 2,
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  phoneInput: {
    fontWeight: '700',
  },
  instantCard: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 16,
    padding: 13,
    gap: 10,
  },
  instantTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  instantIconSquare: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FF6B00',
    alignItems: 'center',
    justifyContent: 'center',
  },
  instantHeading: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0F172A',
  },
  etaOrangePill: {
    backgroundColor: '#FF6B00',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  etaOrangeTxt: {
    fontSize: 9,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  instantSub: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 2,
    lineHeight: 16,
  },
  instantFooterRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#FED7AA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  instantFooterLeft: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7C2D12',
  },
  dispatchPill: {
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  dispatchPillTxt: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#047857',
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepTitle: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#1E293B',
    letterSpacing: 0.4,
  },
  dateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 8,
  },
  dateCard: {
    width: '31.5%',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dateCardActive: {
    backgroundColor: '#0F766E',
    borderColor: '#5EEAD4',
    borderWidth: 2,
    elevation: 4,
    shadowColor: '#0F766E',
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  dateLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
  },
  dateSub: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#64748B',
  },
  friBadge: {
    marginTop: 2,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  friBadgeTxt: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#047857',
  },
  timeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectedTimePill: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 7,
  },
  selectedTimePillTxt: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#115E59',
  },
  timePickerCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pickerCol: {
    alignItems: 'center',
    gap: 4,
  },
  pickerLabel: {
    fontSize: 9,
    fontWeight: '900',
    color: '#94A3B8',
    letterSpacing: 0.6,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minWidth: 66,
  },
  selectVal: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
  },
  colon: {
    fontSize: 20,
    fontWeight: '900',
    color: '#94A3B8',
    marginTop: 14,
  },
  periodTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 3,
    gap: 2,
  },
  periodBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
  },
  periodBtnActive: {
    backgroundColor: '#0F766E',
  },
  periodTxt: {
    fontSize: 12,
    fontWeight: '900',
    color: '#475569',
  },
  popularLabel: {
    fontSize: 10,
    fontWeight: '900',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  presetChipActive: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  presetTxt: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
  },
  conflictCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  conflictAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  conflictIndigo: {
    backgroundColor: '#EEF2FF',
    borderColor: '#A5B4FC',
  },
  conflictRose: {
    backgroundColor: '#FFF1F2',
    borderColor: '#FDA4AF',
  },
  conflictTitle: {
    fontSize: 12,
    fontWeight: '900',
  },
  conflictDesc: {
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15.5,
  },
  autoFixBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  autoFixTxt: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '900',
  },
  summaryCard: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#0F766E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryEyebrow: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#0F766E',
    letterSpacing: 0.4,
  },
  summaryMain: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#0F172A',
    marginTop: 1,
  },
  summarySub: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '600',
    flexShrink: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  cancelTxt: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#334155',
    letterSpacing: 0.4,
  },
  confirmBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  confirmInstant: {
    backgroundColor: '#FF6B00',
  },
  confirmScheduled: {
    backgroundColor: '#0F766E',
  },
  confirmDisabled: {
    backgroundColor: '#CBD5E1',
  },
  confirmTxt: {
    fontSize: 11,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.4,
    textAlign: 'center',
    flexShrink: 1,
  },
  dropdownBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  dropdownCard: {
    width: '100%',
    maxWidth: 260,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    overflow: 'hidden',
    elevation: 12,
  },
  dropdownTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownRowActive: {
    backgroundColor: '#F0FDFA',
  },
  dropdownRowTxt: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
  },
});
