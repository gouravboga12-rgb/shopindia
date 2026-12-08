import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Bell, Upload, LogOut, CheckCircle2, Clock } from 'lucide-react-native';
import { API_BASE, api, getStoredToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRider } from '../../context/RiderContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';

const RADIUS_CHOICES = [5, 10, 15, 25, 40];

export const RiderProfileScreen: React.FC = () => {
  const { user, logout } = useAuth();
  const { profile, refreshData, locationGranted, requestLocationPrompt } = useRider();
  const { expoPushToken, sendTestPush, showInAppBanner } = useNotifications();

  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [upiId, setUpiId] = useState('');
  const [radius, setRadius] = useState(25);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setVehicleNumber(profile.vehicleNumber || '');
    setUpiId(profile.upiId || '');
    setRadius(profile.serviceRadiusKm || 25);
  }, [profile]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.put('/api/rider/profile', {
        name: name.trim(),
        phone: phone.trim(),
        vehicleNumber: vehicleNumber.trim(),
        upiId: upiId.trim(),
        serviceRadiusKm: radius,
      });
      await refreshData();
      showInAppBanner({ title: 'Profile Saved', body: 'Rider preferences updated.' });
    } catch (err: any) {
      Alert.alert('Save Error', err?.message || 'Unable to update rider profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (docType: 'aadhaar' | 'rc' | 'dl' | 'pan') => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (pick.canceled || !pick.assets?.[0]) return;

    setUploading(docType);
    try {
      const asset = pick.assets[0];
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
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      if (!res.ok) throw new Error('Upload failed');
      await refreshData();
      showInAppBanner({ title: `${docType.toUpperCase()} Uploaded`, body: 'Saved to KYC profile.' });
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Could not upload document.');
    } finally {
      setUploading(null);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Partner Profile & KYC</Text>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <LogOut size={15} color={COLORS.danger} />
          <Text style={styles.logoutText}>Switch</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          <View style={styles.rowGap}>
            {profile?.isApproved !== false ? (
              <CheckCircle2 size={18} color={COLORS.success} />
            ) : (
              <Clock size={18} color={COLORS.warning} />
            )}
            <Text style={styles.cardTitle}>
              {profile?.isApproved !== false ? 'KYC Approved & Active' : 'KYC Verification Pending'}
            </Text>
          </View>
          <Text style={styles.metaText}>{user?.email}</Text>
          <Text style={styles.metaText}>
            GPS Location: {locationGranted ? 'Granted ✓' : 'Not Granted (Tap below)'}
          </Text>
          {!locationGranted && (
            <TouchableOpacity onPress={requestLocationPrompt} style={styles.gpsBtn}>
              <Text style={styles.gpsBtnText}>Enable GPS Location Now</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Details & Vehicle</Text>
          <TextInput value={name} onChangeText={setName} placeholder="Full Name" style={styles.input} />
          <TextInput value={phone} onChangeText={setPhone} placeholder="Phone" keyboardType="phone-pad" style={styles.input} />
          <TextInput value={vehicleNumber} onChangeText={setVehicleNumber} placeholder="Vehicle Number" autoCapitalize="characters" style={styles.input} />
          <TextInput value={upiId} onChangeText={setUpiId} placeholder="Payout UPI ID" autoCapitalize="none" style={styles.input} />

          <Text style={styles.lbl}>Service Radius (km)</Text>
          <View style={styles.radiusRow}>
            {RADIUS_CHOICES.map((r) => (
              <TouchableOpacity
                key={r}
                onPress={() => setRadius(r)}
                style={[styles.radPill, radius === r && styles.radPillActive]}
              >
                <Text style={[styles.radText, radius === r && { color: COLORS.white }]}>{r} km</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity disabled={saving} onPress={handleSave} style={styles.saveBtn}>
            <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Profile'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>KYC Documents</Text>
          {(['aadhaar', 'rc', 'dl', 'pan'] as const).map((doc) => (
            <TouchableOpacity
              key={doc}
              onPress={() => handleUploadDoc(doc)}
              disabled={uploading !== null}
              style={styles.docRow}
            >
              <Upload size={15} color={COLORS.quickOrange} />
              <Text style={styles.docText}>
                {uploading === doc ? 'Uploading...' : `Upload / Update ${doc.toUpperCase()}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.rowGap}>
            <Bell size={16} color={COLORS.quickOrange} />
            <Text style={styles.cardTitle}>External Push Notifications</Text>
          </View>
          <Text style={styles.metaText}>
            Push Token: {expoPushToken ? 'Registered ✓' : 'Emulator / Pending'}
          </Text>
          <TouchableOpacity
            onPress={() => sendTestPush().catch((e) => Alert.alert('Push Info', e?.message || 'Test on phone.'))}
            style={[styles.saveBtn, { backgroundColor: COLORS.quickOrange }]}
          >
            <Text style={styles.saveBtnText}>Send Test Push</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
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
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  logoutText: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
  body: { padding: 14, gap: 12, paddingBottom: 30 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  metaText: { fontSize: 12, color: COLORS.slate },
  gpsBtn: {
    backgroundColor: COLORS.quickOrange,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  gpsBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  lbl: { fontSize: 12, fontWeight: '800', color: COLORS.graphite, marginTop: 4 },
  radiusRow: { flexDirection: 'row', gap: 8 },
  radPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  radPillActive: { backgroundColor: COLORS.quickOrange },
  radText: { fontSize: 11.5, fontWeight: '800', color: COLORS.graphite },
  saveBtn: {
    backgroundColor: COLORS.navy,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  saveBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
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
  },
  docText: { fontSize: 12.5, fontWeight: '700', color: COLORS.graphite },
});
