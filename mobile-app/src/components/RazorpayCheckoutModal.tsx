import React, { useMemo, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Lock, X } from 'lucide-react-native';
import { COLORS } from '../constants/theme';

export interface RazorpaySuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutModalProps {
  visible: boolean;
  keyId: string;
  razorpayOrderId: string;
  amount: number; // in paise
  currency?: string;
  description: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  themeColor?: string;
  onSuccess: (payload: RazorpaySuccessPayload) => void;
  onDismiss: () => void;
  onError?: (message: string) => void;
}

export const RazorpayCheckoutModal: React.FC<RazorpayCheckoutModalProps> = ({
  visible,
  keyId,
  razorpayOrderId,
  amount,
  currency = 'INR',
  description,
  prefill,
  themeColor = '#2563EB',
  onSuccess,
  onDismiss,
  onError,
}) => {
  const handledRef = useRef(false);

  const html = useMemo(() => {
    if (!visible || !razorpayOrderId || !keyId) return '';
    handledRef.current = false;

    const options = {
      key: keyId,
      amount: Math.round(amount),
      currency,
      name: 'ShopIndia',
      description,
      order_id: razorpayOrderId,
      prefill: {
        name: prefill?.name || 'ShopIndia Customer',
        email: prefill?.email || 'customer@shopindia.co.in',
        contact: prefill?.contact || '',
      },
      theme: {
        color: themeColor,
      },
    };

    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    body { margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #f8fafc; color: #0f172a; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 90vh; text-align: center; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; padding: 22px; max-width: 320px; width: 100%; box-shadow: 0 8px 24px rgba(15,23,42,0.06); }
    .btn { margin-top: 14px; background: ${themeColor}; color: #fff; border: none; border-radius: 12px; padding: 12px 18px; font-weight: 800; font-size: 14px; width: 100%; }
  </style>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
</head>
<body>
  <div class="card">
    <div style="font-size:15px;font-weight:800;margin-bottom:6px;">Initializing Razorpay Gateway</div>
    <div style="font-size:12px;color:#64748b;" id="status">Opening secure payment sheet...</div>
    <button class="btn" id="retryBtn" style="display:none;" onclick="launchCheckout()">Retry Opening Payment</button>
  </div>
  <script>
    var cfg = ${JSON.stringify(options)};
    function postMsg(obj) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(obj));
      }
    }
    var attempts = 0;
    function launchCheckout() {
      if (typeof window.Razorpay !== 'function') {
        attempts++;
        if (attempts < 25) {
          setTimeout(launchCheckout, 250);
          return;
        }
        document.getElementById('status').innerText = 'Unable to load Razorpay SDK. Check your internet connection.';
        document.getElementById('retryBtn').style.display = 'block';
        return;
      }
      try {
        var rzp = new window.Razorpay({
          key: cfg.key,
          amount: cfg.amount,
          currency: cfg.currency,
          name: cfg.name,
          description: cfg.description,
          order_id: cfg.order_id,
          prefill: cfg.prefill,
          theme: cfg.theme,
          handler: function(response) {
            postMsg({
              type: 'success',
              payload: {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              }
            });
          },
          modal: {
            ondismiss: function() {
              postMsg({ type: 'dismiss' });
            }
          }
        });
        rzp.on('payment.failed', function(resp) {
          var desc = (resp && resp.error && (resp.error.description || resp.error.reason)) || 'Payment failed or cancelled.';
          postMsg({ type: 'error', message: desc });
        });
        rzp.open();
      } catch (e) {
        postMsg({ type: 'error', message: e && e.message ? e.message : 'Payment initialization error' });
      }
    }
    window.addEventListener('load', launchCheckout);
    setTimeout(launchCheckout, 300);
  </script>
</body>
</html>`;
  }, [visible, razorpayOrderId, keyId, amount, currency, description, prefill, themeColor]);

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onDismiss}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <View style={styles.titleRow}>
            <Lock size={16} color={COLORS.quickGreen} />
            <Text style={styles.titleText}>Secure Razorpay Payment</Text>
          </View>
          <TouchableOpacity onPress={onDismiss} style={styles.closeBtn}>
            <X size={18} color={COLORS.graphite} />
          </TouchableOpacity>
        </View>

        {html ? (
          <WebView
            originWhitelist={['*']}
            source={{ html, baseUrl: 'https://shopindia.co.in' }}
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            sharedCookiesEnabled
            mixedContentMode="always"
            startInLoadingState
            renderLoading={() => (
              <View style={styles.loaderOverlay}>
                <ActivityIndicator size="large" color={COLORS.shopBlue} />
                <Text style={styles.loaderText}>Connecting to Razorpay...</Text>
              </View>
            )}
            onShouldStartLoadWithRequest={(req) => {
              const url = String(req.url || '');
              const lower = url.toLowerCase();
              if (
                lower.startsWith('upi://') ||
                lower.startsWith('tez://') ||
                lower.startsWith('phonepe://') ||
                lower.startsWith('paytmmp://') ||
                lower.startsWith('gpay://') ||
                lower.startsWith('bhim://') ||
                lower.startsWith('intent://')
              ) {
                Linking.openURL(url).catch(() => {});
                return false;
              }
              return true;
            }}
            onMessage={(ev) => {
              if (handledRef.current) return;
              try {
                const msg = JSON.parse(ev.nativeEvent.data);
                if (msg.type === 'success' && msg.payload?.razorpay_payment_id) {
                  handledRef.current = true;
                  onSuccess(msg.payload);
                } else if (msg.type === 'dismiss') {
                  handledRef.current = true;
                  onDismiss();
                } else if (msg.type === 'error') {
                  handledRef.current = true;
                  if (onError) onError(msg.message || 'Payment failed.');
                  else onDismiss();
                }
              } catch {
                // Ignore malformed WebView message
              }
            }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.white },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loaderText: { fontSize: 13, fontWeight: '700', color: COLORS.slate },
});
