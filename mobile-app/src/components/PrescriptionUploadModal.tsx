import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  X,
  FileText,
  Camera,
  Image as ImageIcon,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react-native';
import { API_BASE } from '../api/client';
import { pickImageWithFallback } from '../utils/imagePicker';
import { COLORS } from '../constants/theme';
import { normalizeImageUri } from './SafeImage';

export interface PrescriptionUploadResult {
  url: string;
  patientName: string;
  patientAge: string;
}

interface Props {
  visible: boolean;
  productName?: string;
  isRequired?: boolean;
  initialUrl?: string;
  initialPatientName?: string;
  initialPatientAge?: string;
  onClose: () => void;
  onConfirm: (data: PrescriptionUploadResult) => void;
  onSkipOptional?: () => void;
}

export const PrescriptionUploadModal: React.FC<Props> = ({
  visible,
  productName,
  isRequired = true,
  initialUrl = '',
  initialPatientName = '',
  initialPatientAge = '',
  onClose,
  onConfirm,
  onSkipOptional,
}) => {
  const [rxUrl, setRxUrl] = useState(initialUrl);
  const [previewUri, setPreviewUri] = useState(initialUrl ? normalizeImageUri(initialUrl) : '');
  const [patientName, setPatientName] = useState(initialPatientName);
  const [patientAge, setPatientAge] = useState(initialPatientAge);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setRxUrl(initialUrl || '');
    setPreviewUri(initialUrl ? normalizeImageUri(initialUrl) : '');
    setPatientName(initialPatientName || '');
    setPatientAge(initialPatientAge || '');
    setUploading(false);
  }, [visible, initialUrl, initialPatientName, initialPatientAge]);

  const handlePickAndUpload = async (source: 'camera' | 'gallery') => {
    setUploading(true);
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
      setPreviewUri(asset.uri || normalizeImageUri(json.url));
    } catch (err: any) {
      Alert.alert(
        'Upload Failed',
        err?.message || 'Unable to upload prescription. Please try again.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = () => {
    if (!rxUrl) {
      Alert.alert(
        'Prescription Required',
        'Please take a photo or choose your doctor prescription image first.'
      );
      return;
    }
    onConfirm({
      url: rxUrl,
      patientName: patientName.trim(),
      patientAge: patientAge.trim(),
    });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <SafeAreaView style={styles.sheet} edges={['bottom']}>
          <View style={styles.header}>
            <View style={{ flex: 1, gap: 4 }}>
              <View style={styles.badgeRow}>
                <View style={styles.titleIcon}>
                  <FileText size={14} color={COLORS.shopBlue} />
                </View>
                <Text style={styles.title}>Doctor Prescription (Rx)</Text>
                <View style={[styles.reqPill, isRequired ? styles.reqPillMand : styles.reqPillOpt]}>
                  <Text
                    style={[
                      styles.reqPillText,
                      { color: isRequired ? '#B91C1C' : '#1D4ED8' },
                    ]}
                  >
                    {isRequired ? 'Mandatory' : 'Optional'}
                  </Text>
                </View>
              </View>
              {productName ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  For: {productName}
                </Text>
              ) : (
                <Text style={styles.subtitle}>
                  Upload once — automatically attached to your pharmacy order
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <X size={18} color={COLORS.slate} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={styles.infoNote}>
              <ShieldCheck size={14} color={COLORS.quickGreen} />
              <Text style={styles.infoNoteText}>
                Verified pharmacists review your prescription securely before dispatch.
              </Text>
            </View>

            {/* Camera + Gallery Upload Buttons */}
            <View style={styles.uploadRow}>
              <TouchableOpacity
                disabled={uploading}
                onPress={() => handlePickAndUpload('camera')}
                style={[styles.uploadBtn, styles.cameraBtn]}
              >
                <Camera size={18} color={COLORS.white} />
                <Text style={styles.cameraBtnText}>Take Photo</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={uploading}
                onPress={() => handlePickAndUpload('gallery')}
                style={[styles.uploadBtn, styles.galleryBtn]}
              >
                <ImageIcon size={18} color={COLORS.shopBlue} />
                <Text style={styles.galleryBtnText}>Choose Gallery</Text>
              </TouchableOpacity>
            </View>

            {uploading && (
              <View style={styles.uploadingBox}>
                <ActivityIndicator size="small" color={COLORS.shopBlue} />
                <Text style={styles.uploadingText}>Uploading prescription securely...</Text>
              </View>
            )}

            {!uploading && rxUrl ? (
              <View style={styles.previewCard}>
                {previewUri ? (
                  <Image source={{ uri: previewUri }} style={styles.previewImg} resizeMode="cover" />
                ) : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <CheckCircle2 size={15} color={COLORS.quickGreen} />
                    <Text style={styles.attachedTitle}>Prescription Attached</Text>
                  </View>
                  <Text style={styles.attachedSub}>
                    Tap Take Photo or Choose Gallery above to replace
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Optional Patient Info */}
            <View style={styles.fieldsBox}>
              <Text style={styles.fieldLabel}>Patient Details (Optional)</Text>
              <View style={styles.fieldsRow}>
                <TextInput
                  value={patientName}
                  onChangeText={setPatientName}
                  placeholder="Patient Name"
                  placeholderTextColor={COLORS.slate}
                  style={[styles.input, { flex: 1.5 }]}
                />
                <TextInput
                  value={patientAge}
                  onChangeText={(t) => setPatientAge(t.replace(/\D/g, '').slice(0, 3))}
                  placeholder="Age"
                  placeholderTextColor={COLORS.slate}
                  keyboardType="number-pad"
                  maxLength={3}
                  style={[styles.input, { flex: 0.7 }]}
                />
              </View>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            {!isRequired && onSkipOptional ? (
              <TouchableOpacity onPress={onSkipOptional} style={styles.skipBtn}>
                <Text style={styles.skipBtnText}>Skip (Optional)</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              disabled={!rxUrl || uploading}
              onPress={handleConfirm}
              style={[
                styles.confirmBtn,
                (!rxUrl || uploading) && styles.confirmBtnDisabled,
              ]}
            >
              <Text style={styles.confirmBtnText}>Attach Prescription & Continue</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  titleIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15.5,
    fontWeight: '900',
    color: COLORS.graphite,
  },
  reqPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  reqPillMand: {
    backgroundColor: '#FEE2E2',
  },
  reqPillOpt: {
    backgroundColor: '#DBEAFE',
  },
  reqPillText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.slate,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 12,
  },
  infoNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  infoNoteText: {
    flex: 1,
    fontSize: 11.5,
    color: '#065F46',
    fontWeight: '600',
  },
  uploadRow: {
    flexDirection: 'row',
    gap: 10,
  },
  uploadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  cameraBtn: {
    backgroundColor: COLORS.shopBlue,
  },
  cameraBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
  galleryBtn: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#93C5FD',
  },
  galleryBtnText: {
    color: COLORS.shopBlue,
    fontSize: 13,
    fontWeight: '800',
  },
  uploadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  uploadingText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.shopBlue,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 12,
    padding: 10,
  },
  previewImg: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  attachedTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#166534',
  },
  attachedSub: {
    fontSize: 11,
    color: '#15803D',
  },
  fieldsBox: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.graphite,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: COLORS.graphite,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8,
  },
  skipBtn: {
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
  },
  skipBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.slate,
  },
  confirmBtn: {
    backgroundColor: COLORS.quickGreen,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmBtnDisabled: {
    opacity: 0.45,
  },
  confirmBtnText: {
    color: COLORS.white,
    fontSize: 13.5,
    fontWeight: '900',
  },
});
