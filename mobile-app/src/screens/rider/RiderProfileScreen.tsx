import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
  PanResponder,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import { pickImageWithFallback } from '../../utils/imagePicker';
import {
  User,
  Bike,
  ShieldCheck,
  CreditCard,
  Wrench,
  Upload,
  LogOut,
  CheckCircle2,
  Clock,
  Navigation,
  MapPin,
  Phone,
  Mail,
  Save,
  Check,
  Camera,
  Bell,
  Eye,
  Trash2,
  X,
  Pencil,
} from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { SwipeableNotificationRow } from '../../components/SwipeableNotificationRow';
import { isValidPhone } from '../../utils/phone';
import { COLORS } from '../../constants/theme';

const RadiusRangeSlider: React.FC<{
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}> = ({ value, min = 5, max = 100, step = 5, onChange, onDragStart, onDragEnd }) => {
  const trackRef = useRef<View>(null);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);

  const clampAndStep = (ratio: number) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    const raw = min + clamped * (max - min);
    const stepped = Math.round(raw / step) * step;
    return Math.max(min, Math.min(max, stepped));
  };

  const updateFromPageX = (pageX: number) => {
    if (trackWidthRef.current <= 0) return;
    const ratio = (pageX - trackPageXRef.current) / trackWidthRef.current;
    onChange(clampAndStep(ratio));
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          onDragStart?.();
          const px = evt.nativeEvent.pageX;
          trackRef.current?.measureInWindow((x, _y, width) => {
            if (width > 0) {
              trackPageXRef.current = x;
              trackWidthRef.current = width;
              updateFromPageX(px);
            }
          });
        },
        onPanResponderMove: (evt) => {
          updateFromPageX(evt.nativeEvent.pageX);
        },
        onPanResponderRelease: () => {
          onDragEnd?.();
        },
        onPanResponderTerminate: () => {
          onDragEnd?.();
        },
      }),
    [min, max, step, onChange, onDragStart, onDragEnd]
  );

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  return (
    <View style={{ marginTop: 4, marginBottom: 6 }}>
      <View
        ref={trackRef}
        onLayout={(e) => {
          trackWidthRef.current = e.nativeEvent.layout.width;
          trackRef.current?.measureInWindow((x, _y, width) => {
            if (width > 0) {
              trackPageXRef.current = x;
              trackWidthRef.current = width;
            }
          });
        }}
        style={{ height: 34, justifyContent: 'center', position: 'relative' }}
        {...panResponder.panHandlers}
      >
        <View style={{ height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: COLORS.quickOrange, width: `${pct}%` }} />
        </View>
        <View
          style={{
            position: 'absolute',
            left: `${pct}%`,
            marginLeft: -12,
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: COLORS.white,
            borderWidth: 3,
            borderColor: COLORS.quickOrange,
            elevation: 3,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.2,
            shadowRadius: 2,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
        <Text style={{ fontSize: 10.5, fontWeight: '600', color: COLORS.slate }}>5 km (Local)</Text>
        <Text style={{ fontSize: 10.5, fontWeight: '600', color: COLORS.slate }}>50 km (Citywide)</Text>
        <Text style={{ fontSize: 10.5, fontWeight: '600', color: COLORS.slate }}>100 km (Regional)</Text>
      </View>
    </View>
  );
};

type ProfileTab = 'identity' | 'vehicle' | 'kyc' | 'bank' | 'skills' | 'alerts';
type EditableSection = 'identity' | 'vehicle' | 'kyc' | 'bank' | 'skills';

const VEHICLE_TYPES = ['bike', 'scooter', 'cycle', 'van'] as const;
const PARTNER_TYPES = [
  { id: 'delivery', label: 'Delivery Partner', sub: 'Quick & Local Orders' },
  { id: 'service', label: 'Service Technician', sub: 'Home & Auto Repairs' },
  { id: 'both', label: 'All-Rounder', sub: 'Delivery + Services' },
] as const;

const FALLBACK_SKILLS = [
  { id: 'electrician', name: 'Electrician & Wiring' },
  { id: 'plumbing', name: 'Plumber & Sanitary' },
  { id: 'ac_service', name: 'AC Repair & Servicing' },
  { id: 'cleaning', name: 'Deep Cleaning & Pest' },
  { id: 'appliance_repair', name: 'Appliance Repair' },
  { id: 'carpentry', name: 'Carpentry & Locks' },
  { id: 'vehicle_care', name: 'Vehicle Periodic Care' },
  { id: 'vehicle_breakdown', name: 'Roadside Towing (24x7)' },
];

export const RiderProfileScreen: React.FC = () => {
  const route = useRoute<any>();
  const { user, logout, updateAuthUser } = useAuth();
  const { profile, currentCoords, refreshData, syncGpsLocation, locationGranted, requestLocationPrompt } =
    useRider();
  const {
    notifications,
    serverNotifications,
    unreadCount,
    markAllRead,
    deleteNotification,
    clearAllNotifications,
    refreshNotifications,
    showInAppBanner,
  } = useNotifications();

  const [activeTab, setActiveTab] = useState<ProfileTab>(
    route.params?.initialTab || 'identity'
  );
  const [previewDoc, setPreviewDoc] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    if (route.params?.initialTab) {
      setActiveTab(route.params.initialTab);
      if (route.params.initialTab === 'alerts') refreshNotifications();
    }
  }, [route.params?.initialTab, refreshNotifications]);

  // 1. Identity & Contact
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [photoUrl, setPhotoUrl] = useState(user?.photoUrl || user?.avatar || '');
  const [address, setAddress] = useState('');
  const [gpsDetecting, setGpsDetecting] = useState(false);

  // 2. Vehicle Details
  const [vehicleType, setVehicleType] = useState<string>('scooter');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [rcUrl, setRcUrl] = useState('');

  // 3. KYC Documents
  const [licenseNumber, setLicenseNumber] = useState('');
  const [licenseUrl, setLicenseUrl] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarUrl, setAadhaarUrl] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [panUrl, setPanUrl] = useState('');

  // 4. Bank & UPI
  const [upiId, setUpiId] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [bankName, setBankName] = useState('');

  // 5. Skills & Radius
  const [partnerType, setPartnerType] = useState<'delivery' | 'service' | 'both'>('delivery');
  const [radius, setRadius] = useState(25);
  const [experienceYears, setExperienceYears] = useState('1');
  const [skills, setSkills] = useState<string[]>([]);
  const [dynamicSkills, setDynamicSkills] = useState<Array<{ id: string; name: string }>>([]);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [editingSection, setEditingSection] = useState<EditableSection | null>(null);
  const [sliderDragging, setSliderDragging] = useState(false);

  useEffect(() => {
    api
      .get<any>('/api/categories?vertical=services&activeOnly=true')
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.categories || [];
        if (list.length > 0) {
          setDynamicSkills(list.map((c: any) => ({ id: c.id, name: c.name })));
        }
      })
      .catch(() => {});
  }, []);

  const syncFormFromProfile = useCallback(() => {
    if (user) {
      setName(user.name || '');
      setPhone(user.phone || '');
      setPhotoUrl(user.photoUrl || user.avatar || '');
    }
    if (!profile) return;
    setPhotoUrl(profile.photoUrl || user?.photoUrl || user?.avatar || '');
    setAddress(profile.address || '');
    setVehicleType(profile.vehicleType || 'scooter');
    setVehicleNumber(profile.vehicleNumber || '');
    setRcUrl(profile.rcUrl || '');

    setLicenseNumber(profile.licenseNumber || '');
    setLicenseUrl(profile.licenseUrl || '');
    setAadhaarNumber(profile.aadhaarNumber || '');
    setAadhaarUrl(profile.aadhaarUrl || '');
    setPanNumber(profile.panNumber || '');
    setPanUrl(profile.panUrl || '');

    setUpiId(profile.upiId || '');
    setAccountHolder(profile.accountHolder || '');
    setAccountNumber(profile.accountNumber || '');
    setIfsc(profile.ifsc || '');
    setBankName(profile.bankName || '');

    setPartnerType(profile.partnerType || 'delivery');
    setRadius(profile.serviceRadiusKm || 25);
    setExperienceYears(String(profile.experienceYears || 1));
    setSkills(Array.isArray(profile.skills) ? profile.skills : []);
  }, [profile, user]);

  useEffect(() => {
    if (!editingSection) {
      syncFormFromProfile();
    }
  }, [editingSection, syncFormFromProfile]);

  const handleAutoDetectAddress = async () => {
    setGpsDetecting(true);
    try {
      const gpsRes = await syncGpsLocation();
      if (!gpsRes.success) {
        Alert.alert('GPS Required', gpsRes.error || 'Enable phone GPS to detect base address.');
        return;
      }
      const lat = gpsRes.lat ?? currentCoords?.lat;
      const lng = gpsRes.lng ?? currentCoords?.lng;
      if (lat && lng) {
        const rev = await api
          .get<any>(`/api/tracking/reverse-geocode?lat=${lat}&lng=${lng}`)
          .catch(() => null);
        if (rev?.formattedAddress) {
          setAddress(rev.formattedAddress);
        }
      }
      showInAppBanner({ title: 'GPS Synchronized', body: 'Base station location updated.' });
    } finally {
      setGpsDetecting(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Required', 'Full name cannot be empty.');
      return;
    }
    if (phone.trim() && !isValidPhone(phone.trim())) {
      Alert.alert('Invalid Phone Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setSaving(true);
    try {
      const kycLocked = Boolean(
        profile && (profile.isApproved || profile.aadhaarUrl || profile.rcUrl)
      );
      const payload: Record<string, any> = {
        name: name.trim(),
        phone: phone.trim(),
        photoUrl: photoUrl || undefined,
        address: address.trim(),
        upiId: upiId.trim(),
        accountHolder: accountHolder.trim(),
        accountNumber: accountNumber.trim(),
        ifsc: ifsc.trim().toUpperCase(),
        bankName: bankName.trim(),
        partnerType,
        serviceRadiusKm: radius,
        experienceYears: parseInt(experienceYears, 10) || 1,
        skills,
      };
      if (!kycLocked) {
        payload.vehicleType = vehicleType;
        payload.vehicleNumber = vehicleNumber.trim().toUpperCase();
        payload.rcUrl = rcUrl;
        payload.licenseNumber = licenseNumber.trim().toUpperCase();
        payload.licenseUrl = licenseUrl;
        payload.aadhaarNumber = aadhaarNumber.trim();
        payload.aadhaarUrl = aadhaarUrl;
        payload.panNumber = panNumber.trim().toUpperCase();
        payload.panUrl = panUrl;
      }
      await api.patch('/api/rider/profile', payload);
      await updateAuthUser({
        name: name.trim(),
        phone: phone.trim(),
        photoUrl: photoUrl || undefined,
      });
      await refreshData();
      setEditingSection(null);
      showInAppBanner({
        title: 'Profile & KYC Saved',
        body: 'All partner details updated cleanly.',
      });
    } catch (err: any) {
      Alert.alert('Save Error', err?.message || 'Unable to update rider profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (docType: 'aadhaar' | 'rc' | 'license' | 'pan' | 'profile_photo') => {
    setUploading(docType);
    try {
      const asset = await pickImageWithFallback('gallery', {
        allowsEditing: false,
        quality: 0.45,
        base64: true,
      });
      if (!asset) return;
      let json: any = null;

      if (asset.base64) {
        json = await api.post<any>('/api/rider/profile/upload-doc', {
          docType,
          imageBase64: asset.base64,
          fileName: asset.fileName || `${docType}_${Date.now()}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
        });
      } else {
        const token = await getStoredToken();
        const form = new FormData();
        form.append('docType', docType);
        form.append('document', {
          uri: asset.uri,
          name: asset.fileName || `${docType}_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        } as any);

        const res = await fetch(`${API_BASE}/api/rider/profile/upload-doc`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: form,
        });
        json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Upload failed');
      }

      if (!json?.url) throw new Error(json?.error || 'Upload failed');

      if (docType === 'rc') setRcUrl(json.url);
      if (docType === 'license') setLicenseUrl(json.url);
      if (docType === 'aadhaar') setAadhaarUrl(json.url);
      if (docType === 'pan') setPanUrl(json.url);
      if (docType === 'profile_photo') {
        setPhotoUrl(json.url);
        await updateAuthUser({ photoUrl: json.url, avatar: json.url });
      }

      await refreshData();
      showInAppBanner({
        title: docType === 'profile_photo' ? 'Profile Photo Updated' : `${docType.toUpperCase()} Uploaded`,
        body:
          docType === 'profile_photo'
            ? 'Your rider profile photo has been updated.'
            : 'Document saved to your KYC profile.',
      });
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Could not upload file.');
    } finally {
      setUploading(null);
    }
  };

  const toggleSkill = (id: string) => {
    setSkills((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  };

  const TABS: Array<{ id: ProfileTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'identity', label: 'Identity & Contact', icon: User },
    { id: 'vehicle', label: 'Vehicle Details', icon: Bike },
    { id: 'kyc', label: 'KYC Documents', icon: ShieldCheck },
    { id: 'bank', label: 'Bank & UPI', icon: CreditCard },
    { id: 'skills', label: 'Skills & Radius', icon: Wrench },
    { id: 'alerts', label: `Alerts (${unreadCount})`, icon: Bell },
  ];

  const allRiderAlerts = [...notifications, ...serverNotifications];

  const skillOptions = dynamicSkills.length > 0 ? dynamicSkills : FALLBACK_SKILLS;

  const isKycLocked = Boolean(profile?.isApproved || profile?.aadhaarUrl || profile?.rcUrl);

  const renderSectionHeader = (title: string, section: EditableSection) => {
    const isEditing = editingSection === section;
    const locked = isKycLocked && (section === 'vehicle' || section === 'kyc');
    return (
      <View style={styles.sectionHeadRow}>
        <Text style={[styles.cardTitle, { flex: 1, marginBottom: 0 }]}>{title}</Text>
        {locked ? (
          <View style={[styles.cancelEditBtn, { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }]}>
            <Text style={[styles.cancelEditTxt, { color: '#92400E', fontWeight: '800' }]}>🔒 KYC Locked</Text>
          </View>
        ) : isEditing ? (
          <TouchableOpacity
            onPress={() => {
              syncFormFromProfile();
              setEditingSection(null);
            }}
            style={styles.cancelEditBtn}
          >
            <X size={13} color={COLORS.slate} />
            <Text style={styles.cancelEditTxt}>Cancel</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={() => setEditingSection(section)} style={styles.editSectionBtn}>
            <Pencil size={12} color={COLORS.quickOrange} />
            <Text style={styles.editSectionTxt}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderViewRow = (label: string, val?: string | null) => (
    <View style={styles.viewRow}>
      <Text style={styles.viewLabel}>{label}</Text>
      <Text style={styles.viewValue}>{val && String(val).trim() ? val : 'Not set'}</Text>
    </View>
  );

  const renderSaveFooter = () => (
    <View style={styles.editFooterRow}>
      <TouchableOpacity
        onPress={() => {
          syncFormFromProfile();
          setEditingSection(null);
        }}
        style={styles.cancelFooterBtn}
      >
        <Text style={styles.cancelFooterTxt}>Cancel</Text>
      </TouchableOpacity>
      <TouchableOpacity disabled={saving} onPress={handleSave} style={[styles.saveBtn, { flex: 1 }]}>
        {saving ? (
          <ActivityIndicator color={COLORS.white} />
        ) : (
          <>
            <Save size={15} color={COLORS.white} />
            <Text style={styles.saveBtnText}>Save Changes</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );

  const renderDocViewRow = (label: string, docUrl: string, previewTitle: string) => (
    <View style={styles.viewRow}>
      <Text style={styles.viewLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
        <Text style={[styles.viewValue, { color: docUrl ? COLORS.success : COLORS.slate }]}>
          {docUrl ? 'Uploaded ✓' : 'Not uploaded'}
        </Text>
        {docUrl ? (
          <TouchableOpacity
            onPress={() => setPreviewDoc({ title: previewTitle, url: docUrl })}
            style={styles.viewPreviewPill}
          >
            <Eye size={13} color={COLORS.shopBlue} />
            <Text style={styles.viewPreviewTxt}>View</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Partner Profile & KYC</Text>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <LogOut size={14} color={COLORS.danger} />
          <Text style={styles.logoutText}>Switch</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body} scrollEnabled={!sliderDragging}>
        {/* Header Profile Summary Card Matching Website RiderProfile.tsx */}
        <View style={styles.summaryCard}>
          <TouchableOpacity
            onPress={() => handleUploadDoc('profile_photo')}
            disabled={uploading === 'profile_photo'}
            style={styles.avatarCircle}
          >
            {photoUrl ? (
              <Image source={{ uri: resolveImageUrl(photoUrl) }} style={styles.avatarPhoto} />
            ) : (
              <Text style={styles.avatarInitial}>
                {name ? name.charAt(0).toUpperCase() : 'R'}
              </Text>
            )}
            <View style={styles.camBadge}>
              {uploading === 'profile_photo' ? (
                <ActivityIndicator size={10} color={COLORS.white} />
              ) : (
                <Camera size={11} color={COLORS.white} />
              )}
            </View>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.summaryName} numberOfLines={1}>
              {name || 'Partner Profile'}
            </Text>
            <View style={styles.badgeRow}>
              {profile?.isApproved !== false ? (
                <View style={styles.badgeOk}>
                  <CheckCircle2 size={11} color={COLORS.success} />
                  <Text style={styles.badgeOkText}>KYC Verified</Text>
                </View>
              ) : (
                <View style={styles.badgeWarn}>
                  <Clock size={11} color={COLORS.warning} />
                  <Text style={styles.badgeWarnText}>KYC Under Review</Text>
                </View>
              )}
              <View style={styles.badgeVehicle}>
                <Text style={styles.badgeVehicleText}>
                  {vehicleType.toUpperCase()} • {vehicleNumber || 'PLATE PENDING'}
                </Text>
              </View>
            </View>
            <View style={styles.metaLine}>
              <Mail size={11} color={COLORS.slate} />
              <Text style={styles.metaTxt} numberOfLines={1}>
                {user?.email}
              </Text>
            </View>
            {phone ? (
              <View style={styles.metaLine}>
                <Phone size={11} color={COLORS.slate} />
                <Text style={styles.metaTxt}>{phone}</Text>
              </View>
            ) : null}
            <View style={styles.metaLine}>
              <MapPin size={11} color={COLORS.slate} />
              <Text style={styles.metaTxt} numberOfLines={1}>
                {address || 'No base address configured'}
              </Text>
            </View>
          </View>
        </View>

        {!locationGranted && (
          <TouchableOpacity onPress={() => requestLocationPrompt(false)} style={styles.gpsAlert}>
            <Navigation size={15} color="#B45309" />
            <Text style={styles.gpsAlertTxt}>
              Phone GPS is off or denied — tap here to enable live location sharing.
            </Text>
          </TouchableOpacity>
        )}

        {/* 5 Website Profile Section Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={styles.tabRow}
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => {
                  setActiveTab(t.id);
                  setEditingSection(null);
                  if (t.id === 'alerts') refreshNotifications();
                }}
                style={[styles.tabPill, active && styles.tabPillActive]}
              >
                <Icon size={14} color={active ? COLORS.white : COLORS.slate} />
                <Text style={[styles.tabTxt, active && { color: COLORS.white }]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* TAB 1: IDENTITY & CONTACT */}
        {activeTab === 'identity' && (
          <View style={styles.card}>
            {renderSectionHeader('Rider Personal Identity & Contact', 'identity')}

            <View style={styles.photoUploadCard}>
              <View style={styles.photoThumbBox}>
                {photoUrl ? (
                  <Image source={{ uri: resolveImageUrl(photoUrl) }} style={styles.photoThumbImg} />
                ) : (
                  <Text style={styles.avatarInitial}>
                    {name ? name.charAt(0).toUpperCase() : 'R'}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLbl}>Partner Profile Photo</Text>
                <Text style={styles.metaTxt}>
                  Visible to Admin & Regional Admin for verification
                </Text>
              </View>
              {editingSection === 'identity' && (
                <TouchableOpacity
                  onPress={() => handleUploadDoc('profile_photo')}
                  disabled={uploading === 'profile_photo'}
                  style={styles.photoUploadBtn}
                >
                  {uploading === 'profile_photo' ? (
                    <ActivityIndicator size="small" color={COLORS.white} />
                  ) : (
                    <>
                      <Camera size={14} color={COLORS.white} />
                      <Text style={styles.photoUploadBtnTxt}>
                        {photoUrl ? 'Change' : 'Upload'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>

            {editingSection === 'identity' ? (
              <>
                <Text style={styles.fieldLbl}>Full Name (As per Aadhaar/DL)</Text>
                <TextInput value={name} onChangeText={setName} placeholder="Full Name" style={styles.input} />

                <Text style={styles.fieldLbl}>Contact Phone Number</Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="10-digit mobile"
                  keyboardType="phone-pad"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>Registered Email</Text>
                <TextInput
                  value={user?.email || ''}
                  editable={false}
                  style={[styles.input, { color: COLORS.slate, backgroundColor: '#F1F5F9' }]}
                />

                <View style={styles.addrHeadRow}>
                  <Text style={styles.fieldLbl}>Operational Base Address</Text>
                  <TouchableOpacity
                    disabled={gpsDetecting}
                    onPress={handleAutoDetectAddress}
                    style={styles.detectBtn}
                  >
                    {gpsDetecting ? (
                      <ActivityIndicator size="small" color={COLORS.quickOrange} />
                    ) : (
                      <>
                        <Navigation size={12} color={COLORS.quickOrange} />
                        <Text style={styles.detectBtnTxt}>Detect GPS</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
                <TextInput
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Street, Area, City"
                  multiline
                  style={[styles.input, { minHeight: 62, textAlignVertical: 'top' }]}
                />
                {renderSaveFooter()}
              </>
            ) : (
              <View style={styles.viewGroup}>
                {renderViewRow('Full Name', name)}
                {renderViewRow('Contact Phone Number', phone)}
                {renderViewRow('Registered Email', user?.email)}
                {renderViewRow('Operational Base Address', address)}
              </View>
            )}
          </View>
        )}

        {/* TAB 2: VEHICLE DETAILS */}
        {activeTab === 'vehicle' && (
          <View style={styles.card}>
            {renderSectionHeader('Vehicle Registration Details', 'vehicle')}
            {editingSection === 'vehicle' ? (
              <>
                <Text style={styles.fieldLbl}>Vehicle Type</Text>
                <View style={styles.chipRow}>
                  {VEHICLE_TYPES.map((vt) => (
                    <TouchableOpacity
                      key={vt}
                      onPress={() => setVehicleType(vt)}
                      style={[styles.chip, vehicleType === vt && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, vehicleType === vt && { color: COLORS.white }]}>
                        {vt.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.fieldLbl}>Registration Plate Number</Text>
                <TextInput
                  value={vehicleNumber}
                  onChangeText={setVehicleNumber}
                  placeholder="e.g. TS09AB1234"
                  autoCapitalize="characters"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>Vehicle RC Document</Text>
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => handleUploadDoc('rc')}
                    disabled={uploading !== null}
                    style={[styles.docRow, { flex: 1 }]}
                  >
                    <Upload size={15} color={COLORS.quickOrange} />
                    <Text style={styles.docText}>
                      {uploading === 'rc'
                        ? 'Uploading RC...'
                        : rcUrl
                        ? 'Update Vehicle RC (Uploaded ✓)'
                        : 'Upload Vehicle RC Photo'}
                    </Text>
                  </TouchableOpacity>
                  {rcUrl ? (
                    <>
                      <TouchableOpacity
                        onPress={() => setPreviewDoc({ title: 'Vehicle RC Document', url: rcUrl })}
                        style={styles.docActBtn}
                      >
                        <Eye size={15} color={COLORS.shopBlue} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setRcUrl('')} style={styles.docActBtn}>
                        <Trash2 size={15} color={COLORS.danger} />
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>
                {renderSaveFooter()}
              </>
            ) : (
              <View style={styles.viewGroup}>
                {renderViewRow('Vehicle Type', vehicleType ? vehicleType.toUpperCase() : '')}
                {renderViewRow('Registration Plate Number', vehicleNumber)}
                {renderDocViewRow('Vehicle RC Document', rcUrl, 'Vehicle RC Document')}
              </View>
            )}
          </View>
        )}

        {/* TAB 3: KYC DOCUMENTS (Editable via Edit toggle — No Lock) */}
        {activeTab === 'kyc' && (
          <View style={styles.card}>
            {renderSectionHeader('KYC Verification Documents', 'kyc')}
            {editingSection === 'kyc' ? (
              <>
                <Text style={styles.fieldLbl}>Driving License Number</Text>
                <TextInput
                  value={licenseNumber}
                  onChangeText={setLicenseNumber}
                  placeholder="Driving License Number"
                  autoCapitalize="characters"
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => handleUploadDoc('license')}
                    disabled={uploading !== null}
                    style={[styles.docRow, { flex: 1 }]}
                  >
                    <Upload size={15} color={COLORS.quickOrange} />
                    <Text style={styles.docText}>
                      {uploading === 'license'
                        ? 'Uploading DL...'
                        : licenseUrl
                        ? 'Update Driving License (Uploaded ✓)'
                        : 'Upload Driving License Photo'}
                    </Text>
                  </TouchableOpacity>
                  {licenseUrl ? (
                    <>
                      <TouchableOpacity
                        onPress={() => setPreviewDoc({ title: 'Driving License', url: licenseUrl })}
                        style={styles.docActBtn}
                      >
                        <Eye size={15} color={COLORS.shopBlue} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setLicenseUrl('')} style={styles.docActBtn}>
                        <Trash2 size={15} color={COLORS.danger} />
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>

                <Text style={styles.fieldLbl}>Aadhaar Number</Text>
                <TextInput
                  value={aadhaarNumber}
                  onChangeText={setAadhaarNumber}
                  placeholder="12-digit Aadhaar"
                  keyboardType="number-pad"
                  maxLength={12}
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => handleUploadDoc('aadhaar')}
                    disabled={uploading !== null}
                    style={[styles.docRow, { flex: 1 }]}
                  >
                    <Upload size={15} color={COLORS.quickOrange} />
                    <Text style={styles.docText}>
                      {uploading === 'aadhaar'
                        ? 'Uploading Aadhaar...'
                        : aadhaarUrl
                        ? 'Update Aadhaar Card (Uploaded ✓)'
                        : 'Upload Aadhaar Photo'}
                    </Text>
                  </TouchableOpacity>
                  {aadhaarUrl ? (
                    <>
                      <TouchableOpacity
                        onPress={() => setPreviewDoc({ title: 'Aadhaar Card', url: aadhaarUrl })}
                        style={styles.docActBtn}
                      >
                        <Eye size={15} color={COLORS.shopBlue} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setAadhaarUrl('')} style={styles.docActBtn}>
                        <Trash2 size={15} color={COLORS.danger} />
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>

                <Text style={styles.fieldLbl}>PAN Number</Text>
                <TextInput
                  value={panNumber}
                  onChangeText={setPanNumber}
                  placeholder="ABCDE1234F"
                  autoCapitalize="characters"
                  maxLength={10}
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                  <TouchableOpacity
                    onPress={() => handleUploadDoc('pan')}
                    disabled={uploading !== null}
                    style={[styles.docRow, { flex: 1 }]}
                  >
                    <Upload size={15} color={COLORS.quickOrange} />
                    <Text style={styles.docText}>
                      {uploading === 'pan'
                        ? 'Uploading PAN...'
                        : panUrl
                        ? 'Update PAN Card (Uploaded ✓)'
                        : 'Upload PAN Card Photo'}
                    </Text>
                  </TouchableOpacity>
                  {panUrl ? (
                    <>
                      <TouchableOpacity
                        onPress={() => setPreviewDoc({ title: 'PAN Card', url: panUrl })}
                        style={styles.docActBtn}
                      >
                        <Eye size={15} color={COLORS.shopBlue} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setPanUrl('')} style={styles.docActBtn}>
                        <Trash2 size={15} color={COLORS.danger} />
                      </TouchableOpacity>
                    </>
                  ) : null}
                </View>
                {renderSaveFooter()}
              </>
            ) : (
              <View style={styles.viewGroup}>
                {renderViewRow('Driving License Number', licenseNumber)}
                {renderDocViewRow('Driving License Document', licenseUrl, 'Driving License')}
                {renderViewRow('Aadhaar Number', aadhaarNumber)}
                {renderDocViewRow('Aadhaar Card Document', aadhaarUrl, 'Aadhaar Card')}
                {renderViewRow('PAN Number', panNumber)}
                {renderDocViewRow('PAN Card Document', panUrl, 'PAN Card')}
              </View>
            )}
          </View>
        )}

        {/* TAB 4: BANK & UPI */}
        {activeTab === 'bank' && (
          <View style={styles.card}>
            {renderSectionHeader('Payout Bank Account & UPI', 'bank')}
            {editingSection === 'bank' ? (
              <>
                <Text style={styles.fieldLbl}>Verified UPI ID (Instant Settlements)</Text>
                <TextInput
                  value={upiId}
                  onChangeText={setUpiId}
                  placeholder="name@okicici"
                  autoCapitalize="none"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>Account Holder Name</Text>
                <TextInput
                  value={accountHolder}
                  onChangeText={setAccountHolder}
                  placeholder="Name on Bank Account"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>Bank Account Number</Text>
                <TextInput
                  value={accountNumber}
                  onChangeText={setAccountNumber}
                  placeholder="Account Number"
                  keyboardType="number-pad"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>IFSC Code</Text>
                <TextInput
                  value={ifsc}
                  onChangeText={setIfsc}
                  placeholder="e.g. HDFC0001234"
                  autoCapitalize="characters"
                  style={styles.input}
                />

                <Text style={styles.fieldLbl}>Bank Name</Text>
                <TextInput
                  value={bankName}
                  onChangeText={setBankName}
                  placeholder="Bank & Branch Name"
                  style={styles.input}
                />
                {renderSaveFooter()}
              </>
            ) : (
              <View style={styles.viewGroup}>
                {renderViewRow('Verified UPI ID', upiId)}
                {renderViewRow('Account Holder Name', accountHolder)}
                {renderViewRow('Bank Account Number', accountNumber)}
                {renderViewRow('IFSC Code', ifsc)}
                {renderViewRow('Bank Name', bankName)}
              </View>
            )}
          </View>
        )}

        {/* TAB 5: SKILLS & RADIUS */}
        {activeTab === 'skills' && (
          <View style={styles.card}>
            {renderSectionHeader('Partner Role, Radius & Skills', 'skills')}
            {editingSection === 'skills' ? (
              <>
                <Text style={styles.fieldLbl}>Partner Mode</Text>
                <View style={{ gap: 8 }}>
                  {PARTNER_TYPES.map((pt) => {
                    const active = partnerType === pt.id;
                    return (
                      <TouchableOpacity
                        key={pt.id}
                        onPress={() => setPartnerType(pt.id)}
                        style={[styles.roleRow, active && styles.roleRowActive]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.roleTitle}>{pt.label}</Text>
                          <Text style={styles.roleSub}>{pt.sub}</Text>
                        </View>
                        {active && <Check size={16} color={COLORS.quickOrange} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, marginBottom: 4 }}>
                  <Text style={[styles.fieldLbl, { marginTop: 0, marginBottom: 0 }]}>Operating Service Radius</Text>
                  <Text style={{ fontSize: 13, fontWeight: '900', color: COLORS.quickOrange, backgroundColor: '#FFF7ED', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' }}>
                    {radius} km
                  </Text>
                </View>
                <RadiusRangeSlider
                  value={radius}
                  min={5}
                  max={100}
                  step={5}
                  onChange={setRadius}
                  onDragStart={() => setSliderDragging(true)}
                  onDragEnd={() => setSliderDragging(false)}
                />

                <Text style={styles.fieldLbl}>Experience (Years)</Text>
                <TextInput
                  value={experienceYears}
                  onChangeText={setExperienceYears}
                  keyboardType="number-pad"
                  placeholder="1"
                  style={styles.input}
                />

                {(partnerType === 'service' || partnerType === 'both') && (
                  <>
                    <Text style={styles.fieldLbl}>Service Skills (Select applicable)</Text>
                    <View style={styles.skillWrap}>
                      {skillOptions.map((sk) => {
                        const checked = skills.includes(sk.id) || skills.includes(sk.name);
                        return (
                          <TouchableOpacity
                            key={sk.id}
                            onPress={() => toggleSkill(sk.id)}
                            style={[styles.skillPill, checked && styles.skillPillActive]}
                          >
                            <Text style={[styles.skillTxt, checked && { color: COLORS.quickOrange }]}>
                              {checked ? '✓ ' : ''}
                              {sk.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </>
                )}
                {renderSaveFooter()}
              </>
            ) : (
              <View style={styles.viewGroup}>
                {renderViewRow(
                  'Partner Mode',
                  PARTNER_TYPES.find((pt) => pt.id === partnerType)?.label || partnerType
                )}
                {renderViewRow('Service Radius', `${radius} km`)}
                {renderViewRow('Experience', `${experienceYears || '1'} yr(s)`)}
                {(partnerType === 'service' || partnerType === 'both') &&
                  renderViewRow(
                    'Selected Service Skills',
                    skills.length > 0
                      ? skills
                          .map((sid) => skillOptions.find((o) => o.id === sid || o.name === sid)?.name || sid)
                          .join(', ')
                      : 'None selected'
                  )}
              </View>
            )}
          </View>
        )}

        {activeTab === 'alerts' && (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <Text style={styles.cardTitle}>Partner Alerts ({unreadCount})</Text>
              {allRiderAlerts.length > 0 && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <TouchableOpacity onPress={markAllRead}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.quickOrange }}>Mark all read</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert('Clear All Notifications?', 'Remove all alerts from your Rider notifications list?', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Clear All', style: 'destructive', onPress: () => clearAllNotifications() },
                      ])
                    }
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.danger }}>Clear All</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
            {allRiderAlerts.length === 0 ? (
              <Text style={{ fontSize: 12.5, color: COLORS.slate, paddingVertical: 10 }}>
                No alerts yet. Dispatch, KYC, handover, and payout updates appear here.
              </Text>
            ) : (
              allRiderAlerts.slice(0, 30).map((n: any, idx: number) => {
                const alertId = String(n.id || '');
                const timeTxt = n.createdAt || n.timestamp
                  ? new Date(n.createdAt || n.timestamp).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';
                return (
                  <SwipeableNotificationRow
                    key={alertId || `ra-${idx}`}
                    title={n.title || 'Partner Update'}
                    body={n.body || n.message || ''}
                    timeText={timeTxt}
                    isUnread={n.isRead === false || n.read === false}
                    accentColor={COLORS.quickOrange}
                    onDelete={() => alertId && deleteNotification(alertId)}
                  />
                );
              })
            )}
          </View>
        )}

        {/* Section-specific edit controls save inside each card */}
      </ScrollView>

      {/* Document Image Preview Modal */}
      <Modal
        visible={Boolean(previewDoc)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewDoc(null)}
      >
        <View style={styles.previewBackdrop}>
          <View style={styles.previewCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.cardTitle}>{previewDoc?.title || 'Document Preview'}</Text>
              <TouchableOpacity onPress={() => setPreviewDoc(null)}>
                <X size={20} color={COLORS.graphite} />
              </TouchableOpacity>
            </View>
            {previewDoc?.url ? (
              <Image
                source={{ uri: resolveImageUrl(previewDoc.url) }}
                style={styles.previewImg}
                resizeMode="contain"
              />
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 17, fontWeight: '900', color: COLORS.graphite },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  logoutText: { fontSize: 11.5, fontWeight: '800', color: COLORS.danger },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: COLORS.quickOrange,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  avatarPhoto: {
    width: 58,
    height: 58,
    borderRadius: 18,
  },
  camBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  avatarInitial: { color: COLORS.white, fontSize: 22, fontWeight: '900' },
  summaryName: { fontSize: 16, fontWeight: '900', color: COLORS.graphite },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 4 },
  badgeOk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  badgeOkText: { fontSize: 10, fontWeight: '800', color: COLORS.success },
  badgeWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  badgeWarnText: { fontSize: 10, fontWeight: '800', color: '#B45309' },
  badgeVehicle: {
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  badgeVehicleText: { fontSize: 10, fontWeight: '800', color: COLORS.quickOrange },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  metaTxt: { fontSize: 11.5, color: COLORS.slate, flex: 1 },
  gpsAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  gpsAlertTxt: { flex: 1, fontSize: 11.5, fontWeight: '700', color: '#92400E' },
  tabRow: { gap: 8, paddingVertical: 4, alignItems: 'center' },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 38,
    borderRadius: 14,
  },
  tabPillActive: { backgroundColor: COLORS.quickOrange, borderColor: COLORS.quickOrange },
  tabTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.slate, lineHeight: 16, includeFontPadding: false },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 6,
  },
  cardTitle: { fontSize: 14.5, fontWeight: '900', color: COLORS.graphite, marginBottom: 4 },
  fieldLbl: { fontSize: 11.5, fontWeight: '800', color: COLORS.slate, marginTop: 6 },
  addrHeadRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  detectBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2 },
  detectBtnTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.quickOrange },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: COLORS.graphite,
  },
  chipRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  chip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  chipActive: { backgroundColor: COLORS.navy },
  chipTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderStyle: 'dashed',
    borderRadius: 10,
    padding: 11,
    backgroundColor: '#F8FAFC',
    marginTop: 4,
  },
  docText: { fontSize: 12, fontWeight: '700', color: COLORS.graphite },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 10,
    backgroundColor: '#F8FAFC',
  },
  roleRowActive: { borderColor: COLORS.quickOrange, backgroundColor: '#FFF7ED' },
  roleTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.graphite },
  roleSub: { fontSize: 11, color: COLORS.slate },
  skillWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  skillPill: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  skillPillActive: { borderColor: COLORS.quickOrange, backgroundColor: '#FFF7ED' },
  skillTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.graphite },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.quickOrange,
    borderRadius: 14,
    paddingVertical: 14,
  },
  saveBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '900' },
  docActBtn: {
    padding: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginTop: 4,
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.8)',
    justifyContent: 'center',
    padding: 20,
  },
  previewCard: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 16,
    gap: 10,
  },
  previewImg: {
    width: '100%',
    height: 360,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
  },
  photoUploadCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 14,
    padding: 12,
    marginBottom: 4,
  },
  photoThumbBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.quickOrange,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoThumbImg: { width: '100%', height: '100%' },
  photoUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.quickOrange,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  photoUploadBtnTxt: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  editSectionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#FED7AA',
    backgroundColor: '#FFF7ED',
  },
  editSectionTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.quickOrange },
  cancelEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    backgroundColor: '#F1F5F9',
  },
  cancelEditTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  viewGroup: { gap: 8, marginTop: 2 },
  viewRow: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 2,
  },
  viewLabel: { fontSize: 10.5, fontWeight: '800', color: COLORS.slate, textTransform: 'uppercase' },
  viewValue: { fontSize: 13, fontWeight: '700', color: COLORS.graphite },
  viewPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
  },
  viewPreviewTxt: { fontSize: 11, fontWeight: '800', color: COLORS.shopBlue },
  editFooterRow: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'center' },
  cancelFooterBtn: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  cancelFooterTxt: { fontSize: 13, fontWeight: '800', color: COLORS.slate },
});
