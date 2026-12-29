import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Barcode, Camera, Image as ImageIcon, Search, X } from 'lucide-react-native';
import { api } from '../api/client';
import { COLORS } from '../constants/theme';
import { pickImageWithFallback } from '../utils/imagePicker';
import type { Product } from '../types';

interface Props {
  visible: boolean;
  products: Product[];
  onClose: () => void;
  onProductFound: (product: Product, matchedVariantId?: string | null) => void;
  onFallbackSearch: (code: string) => void;
}

function cleanEan(raw?: string | null): string {
  return String(raw || '').trim().replace(/[\s-]+/g, '').toUpperCase().slice(0, 32);
}

export const EanScannerModal: React.FC<Props> = ({
  visible,
  products,
  onClose,
  onProductFound,
  onFallbackSearch,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setErrorMsg(null);
      setLoading(false);
    }
  }, [visible]);

  const lookupCode = async (raw: string) => {
    const code = cleanEan(raw);
    if (!code) {
      setErrorMsg('Please enter or scan a valid EAN barcode number.');
      return;
    }

    setErrorMsg(null);
    // 1. Check local in-memory products first across ShopIndia & Quick
    for (const p of products) {
      if (cleanEan(p.ean) === code) {
        onProductFound(p, null);
        onClose();
        return;
      }
      if (Array.isArray(p.variants)) {
        const mv = p.variants.find((v) => cleanEan(v.ean) === code);
        if (mv) {
          onProductFound(p, mv.id);
          onClose();
          return;
        }
      }
    }

    // 2. Fallback to live backend EAN lookup
    setLoading(true);
    try {
      const res = await api.get<{ product?: Product; matchedVariantId?: string | null }>(
        `/api/products/ean/${encodeURIComponent(code)}`
      );
      if (res?.product?.id) {
        onProductFound(res.product, res.matchedVariantId || null);
        onClose();
        return;
      }
      setErrorMsg(`No active product found for EAN "${code}".`);
      onFallbackSearch(code);
    } catch (err: any) {
      setErrorMsg(err?.message || `No active product found for EAN "${code}".`);
    } finally {
      setLoading(false);
    }
  };

  const handleScanImage = async (source: 'camera' | 'gallery') => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const asset = await pickImageWithFallback(source, {
        quality: 0.75,
        base64: true,
      });
      if (!asset) {
        setLoading(false);
        return;
      }
      if (!asset.base64) {
        setErrorMsg('Unable to read image data. Please try another photo or enter EAN manually.');
        setLoading(false);
        return;
      }
      const res = await api.post<{
        ean?: string | null;
        found?: boolean;
        product?: Product | null;
        matchedVariantId?: string | null;
      }>('/api/products/decode-barcode', {
        base64: asset.base64,
        lookup: true,
      });

      if (!res?.ean) {
        setErrorMsg('No clear barcode detected. Hold camera steady over the barcode or type the EAN number below.');
        setLoading(false);
        return;
      }

      setManualCode(res.ean);
      if (res.product?.id) {
        onProductFound(res.product, res.matchedVariantId || null);
        onClose();
        return;
      }

      await lookupCode(res.ean);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to scan barcode. Please type the EAN number manually.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBox}>
                <Barcode size={20} color={COLORS.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Scan or Enter EAN</Text>
                <Text style={styles.subtitle}>
                  Find ShopIndia &amp; Quick products instantly by barcode
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.slate} />
            </TouchableOpacity>
          </View>

          <View style={styles.scanRow}>
            <TouchableOpacity
              disabled={loading}
              onPress={() => handleScanImage('camera')}
              style={[styles.scanBtnPrimary, loading && { opacity: 0.6 }]}
            >
              <Camera size={16} color={COLORS.white} />
              <Text style={styles.scanBtnPrimaryText}>Camera Scan</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={loading}
              onPress={() => handleScanImage('gallery')}
              style={[styles.scanBtnSecondary, loading && { opacity: 0.6 }]}
            >
              <ImageIcon size={16} color={COLORS.graphite} />
              <Text style={styles.scanBtnSecondaryText}>Barcode Photo</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Or Enter EAN Number Manually</Text>
          <View style={styles.inputRow}>
            <TextInput
              value={manualCode}
              onChangeText={(t) => {
                setErrorMsg(null);
                setManualCode(t);
              }}
              keyboardType="number-pad"
              placeholder="e.g. 8901058000123"
              placeholderTextColor={COLORS.slate}
              style={styles.input}
              returnKeyType="search"
              onSubmitEditing={() => lookupCode(manualCode)}
            />
            <TouchableOpacity
              disabled={loading || !cleanEan(manualCode)}
              onPress={() => lookupCode(manualCode)}
              style={[
                styles.lookupBtn,
                (loading || !cleanEan(manualCode)) && { opacity: 0.5 },
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color={COLORS.white} />
              ) : (
                <>
                  <Search size={14} color={COLORS.white} />
                  <Text style={styles.lookupBtnText}>Find</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.shopBlue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '900',
    color: COLORS.graphite,
  },
  subtitle: {
    fontSize: 11.5,
    color: COLORS.slate,
    marginTop: 1,
  },
  closeBtn: {
    padding: 4,
  },
  scanRow: {
    flexDirection: 'row',
    gap: 10,
  },
  scanBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.graphite,
    paddingVertical: 11,
    borderRadius: 12,
  },
  scanBtnPrimaryText: {
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '800',
  },
  scanBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 11,
    borderRadius: 12,
  },
  scanBtnSecondaryText: {
    color: COLORS.graphite,
    fontSize: 12.5,
    fontWeight: '800',
  },
  label: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.slate,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 2,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.graphite,
    backgroundColor: '#F8FAFC',
  },
  lookupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.shopBlue,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  lookupBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
  },
  errorText: {
    fontSize: 12,
    color: COLORS.danger,
    fontWeight: '700',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});
