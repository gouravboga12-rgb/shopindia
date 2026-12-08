import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Trash2, Plus, Minus, Tag, MapPin, CheckCircle2, ShoppingBag } from 'lucide-react-native';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationContext';
import { COLORS } from '../../constants/theme';
import { resolveImageUrl } from '../../components/ProductDetailModal';

export const CustomerCartScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { isAuthenticated, isGuest, user, logout } = useAuth();
  const { items, subtotal, selectedLocation, updateQty, removeFromCart, clearCart } = useCart();
  const { showInAppBanner } = useNotifications();

  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [fullName, setFullName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState(selectedLocation.city || 'Hyderabad');
  const [pincode, setPincode] = useState(selectedLocation.pincode || '500060');
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'upi_doorstep'>('cod');

  const [quote, setQuote] = useState<any>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || isGuest) return;
    api
      .get<{ addresses: any[] }>('/api/customer/addresses')
      .then((res) => {
        const list = res?.addresses || [];
        setAddresses(list);
        if (list.length > 0) {
          const def = list.find((a) => a.isDefault) || list[0];
          setSelectedAddressId(def.id);
          setFullName(def.fullName || user?.name || '');
          setPhone(def.mobile || user?.phone || '');
          setAddressLine([def.line1, def.line2, def.landmark].filter(Boolean).join(', '));
          setCity(def.city || 'Hyderabad');
          setPincode(def.pincode || '500060');
        }
      })
      .catch(() => {});
  }, [isAuthenticated, isGuest, user]);

  const fetchQuote = useCallback(async () => {
    const cleanPin = pincode.replace(/\D/g, '');
    if (items.length === 0 || cleanPin.length !== 6) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    try {
      const res = await api.post<any>('/api/orders/quote', {
        items: items.map((it) => ({
          productId: it.product.id,
          quantity: it.quantity,
          deliveryTime: it.product.deliveryTime,
        })),
        addressId: selectedAddressId || undefined,
        deliveryPincode: cleanPin,
        latitude: selectedLocation.lat,
        longitude: selectedLocation.lng,
        couponCode: couponCode.trim() || undefined,
        location: { city, pincode: cleanPin, address: addressLine },
      });
      setQuote(res);
    } catch {
      setQuote(null);
    } finally {
      setQuoting(false);
    }
  }, [items, pincode, selectedAddressId, selectedLocation, couponCode, city, addressLine]);

  useEffect(() => {
    fetchQuote();
  }, [fetchQuote]);

  const handleSelectSavedAddress = (addr: any) => {
    setSelectedAddressId(addr.id);
    setFullName(addr.fullName || fullName);
    setPhone(addr.mobile || phone);
    setAddressLine([addr.line1, addr.line2, addr.landmark].filter(Boolean).join(', '));
    setCity(addr.city || city);
    setPincode(addr.pincode || pincode);
  };

  const handlePlaceOrder = async () => {
    if (items.length === 0) return;

    if (isGuest || !isAuthenticated) {
      Alert.alert(
        'Sign In Required',
        'Please sign in with your Customer account or Google to complete checkout.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Go to Login', onPress: () => logout() },
        ]
      );
      return;
    }

    const cleanPin = pincode.replace(/\D/g, '');
    if (cleanPin.length !== 6 || !addressLine.trim() || !phone.trim()) {
      Alert.alert('Missing Details', 'Enter your delivery address, phone number, and 6-digit pincode.');
      return;
    }

    setPlacing(true);
    try {
      const vertical = items[0]?.product?.vertical || 'shop';
      const res = await api.post<any>('/api/orders', {
        items: items.map((it) => ({
          productId: it.product.id,
          quantity: it.quantity,
          deliveryTime: it.product.deliveryTime,
        })),
        vertical,
        paymentMethod: paymentMethod === 'upi_doorstep' ? 'cod' : 'cod',
        addressId: selectedAddressId || undefined,
        deliveryPincode: cleanPin,
        latitude: selectedLocation.lat,
        longitude: selectedLocation.lng,
        couponCode: couponCode.trim() || undefined,
        location: {
          name: fullName.trim() || user?.name,
          phone: phone.trim(),
          address: addressLine.trim(),
          city: city.trim() || 'Hyderabad',
          pincode: cleanPin,
        },
      });

      clearCart();
      const orderNum = res?.order?.orderNumber || res?.orders?.[0]?.orderNumber || '';
      showInAppBanner({
        title: 'Order Placed Successfully!',
        body: orderNum ? `Order #${orderNum} is confirmed.` : 'Your order is confirmed.',
        type: 'order',
      });
      navigation.navigate('Orders');
    } catch (err: any) {
      Alert.alert('Order Failed', err?.message || 'Unable to place order. Please verify details.');
    } finally {
      setPlacing(false);
    }
  };

  const grandTotal = quote?.total ?? quote?.grandTotal ?? subtotal;
  const deliveryFee = quote?.deliveryFee ?? 0;
  const discountAmt = quote?.discount ?? 0;

  if (items.length === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Your Cart</Text>
        </View>
        <View style={styles.emptyBox}>
          <ShoppingBag size={44} color={COLORS.slate} />
          <Text style={styles.emptyTitle}>Your Cart is Empty</Text>
          <Text style={styles.emptySub}>
            Explore ShopIndia, Quick 10-Min groceries, or Doorstep Services.
          </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.shopNowBtn}>
            <Text style={styles.shopNowText}>Browse Storefront</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Cart & Checkout ({items.length})</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Cart Items */}
        {items.map(({ product, quantity }) => (
          <View key={product.id} style={styles.itemCard}>
            <Image
              source={{ uri: resolveImageUrl(product.image) }}
              style={styles.itemImg}
              resizeMode="contain"
            />
            <View style={styles.itemInfo}>
              <Text style={styles.itemTitle} numberOfLines={2}>
                {product.title}
              </Text>
              <Text style={styles.itemMeta}>{product.vertical.toUpperCase()}</Text>
              <Text style={styles.itemPrice}>
                ₹{(Number(product.price || 0) * quantity).toLocaleString('en-IN')}
              </Text>
            </View>
            <View style={styles.itemControls}>
              <View style={styles.stepper}>
                <TouchableOpacity onPress={() => updateQty(product.id, quantity - 1)}>
                  <Minus size={14} color={COLORS.navy} />
                </TouchableOpacity>
                <Text style={styles.qtyVal}>{quantity}</Text>
                <TouchableOpacity onPress={() => updateQty(product.id, quantity + 1)}>
                  <Plus size={14} color={COLORS.navy} />
                </TouchableOpacity>
              </View>
              <TouchableOpacity onPress={() => removeFromCart(product.id)} style={styles.delBtn}>
                <Trash2 size={15} color={COLORS.danger} />
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {/* Delivery Address */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <MapPin size={16} color={COLORS.navy} />
            <Text style={styles.sectionTitle}>Delivery Address</Text>
          </View>

          {addresses.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              {addresses.map((addr) => {
                const active = selectedAddressId === addr.id;
                return (
                  <TouchableOpacity
                    key={addr.id}
                    onPress={() => handleSelectSavedAddress(addr)}
                    style={[styles.savedChip, active && styles.savedChipActive]}
                  >
                    <Text style={[styles.savedLabel, active && { color: COLORS.navy }]}>
                      {addr.label || 'Home'} • {addr.pincode}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Receiver Full Name"
            style={styles.input}
          />
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="10-digit Mobile Number"
            keyboardType="phone-pad"
            style={styles.input}
          />
          <TextInput
            value={addressLine}
            onChangeText={(t) => {
              setSelectedAddressId(null);
              setAddressLine(t);
            }}
            placeholder="House / Flat No, Street, Landmark"
            style={styles.input}
          />
          <View style={styles.rowInputs}>
            <TextInput
              value={city}
              onChangeText={setCity}
              placeholder="City"
              style={[styles.input, { flex: 1 }]}
            />
            <TextInput
              value={pincode}
              onChangeText={setPincode}
              placeholder="Pincode"
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.input, { width: 110 }]}
            />
          </View>
        </View>

        {/* Coupon & Payment */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Tag size={16} color={COLORS.quickOrange} />
            <Text style={styles.sectionTitle}>Promo Code & Payment</Text>
          </View>
          <View style={styles.rowInputs}>
            <TextInput
              value={couponCode}
              onChangeText={setCouponCode}
              placeholder="Enter coupon code (optional)"
              autoCapitalize="characters"
              style={[styles.input, { flex: 1, marginTop: 0 }]}
            />
            <TouchableOpacity onPress={fetchQuote} style={styles.applyBtn}>
              <Text style={styles.applyText}>Apply</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.payRow}>
            <TouchableOpacity
              onPress={() => setPaymentMethod('cod')}
              style={[styles.payOption, paymentMethod === 'cod' && styles.payOptionActive]}
            >
              <CheckCircle2
                size={16}
                color={paymentMethod === 'cod' ? COLORS.navy : COLORS.slate}
              />
              <Text style={styles.payText}>Cash on Delivery</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPaymentMethod('upi_doorstep')}
              style={[
                styles.payOption,
                paymentMethod === 'upi_doorstep' && styles.payOptionActive,
              ]}
            >
              <CheckCircle2
                size={16}
                color={paymentMethod === 'upi_doorstep' ? COLORS.navy : COLORS.slate}
              />
              <Text style={styles.payText}>Doorstep UPI / QR</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Price Summary */}
        <View style={styles.sectionCard}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Item Subtotal</Text>
            <Text style={styles.summaryVal}>₹{subtotal.toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Delivery & Handling</Text>
            <Text style={styles.summaryVal}>
              {quoting ? '...' : deliveryFee > 0 ? `₹${deliveryFee}` : 'FREE'}
            </Text>
          </View>
          {discountAmt > 0 && (
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: COLORS.quickGreen }]}>Discount</Text>
              <Text style={[styles.summaryVal, { color: COLORS.quickGreen }]}>
                -₹{discountAmt}
              </Text>
            </View>
          )}
          <View style={[styles.summaryRow, styles.totalRow]}>
            <Text style={styles.totalLabel}>Total Payable</Text>
            <Text style={styles.totalVal}>₹{Number(grandTotal).toLocaleString('en-IN')}</Text>
          </View>

          <TouchableOpacity
            disabled={placing}
            onPress={handlePlaceOrder}
            style={[styles.placeBtn, placing && { opacity: 0.6 }]}
          >
            {placing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <Text style={styles.placeBtnText}>
                {isGuest ? 'Sign In & Place Order' : 'Confirm & Place Order'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { fontSize: 18, fontWeight: '900', color: COLORS.graphite },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: COLORS.graphite, marginTop: 12 },
  emptySub: { fontSize: 13, color: COLORS.slate, textAlign: 'center', marginTop: 6 },
  shopNowBtn: {
    marginTop: 18,
    backgroundColor: COLORS.navy,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  shopNowText: { color: COLORS.white, fontWeight: '800', fontSize: 14 },
  body: { padding: 14, gap: 12, paddingBottom: 32 },
  itemCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  itemImg: { width: 64, height: 64, borderRadius: 10, backgroundColor: '#F8FAFC' },
  itemInfo: { flex: 1 },
  itemTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.graphite },
  itemMeta: { fontSize: 10, fontWeight: '800', color: COLORS.slate, marginTop: 2 },
  itemPrice: { fontSize: 15, fontWeight: '900', color: COLORS.navy, marginTop: 4 },
  itemControls: { alignItems: 'flex-end', gap: 8 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.navy,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  qtyVal: { fontSize: 13, fontWeight: '900', color: COLORS.navy },
  delBtn: { padding: 4 },
  sectionCard: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.graphite },
  savedChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    marginRight: 8,
  },
  savedChipActive: { borderColor: COLORS.navy, backgroundColor: '#EFF6FF' },
  savedLabel: { fontSize: 12, fontWeight: '700', color: COLORS.slate },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    marginTop: 8,
  },
  rowInputs: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 },
  applyBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
  },
  applyText: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
  payRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  payOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#F8FAFC',
  },
  payOptionActive: { borderColor: COLORS.navy, backgroundColor: '#EFF6FF' },
  payText: { fontSize: 12, fontWeight: '700', color: COLORS.graphite },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  summaryLabel: { fontSize: 13, color: COLORS.slate, fontWeight: '600' },
  summaryVal: { fontSize: 13.5, color: COLORS.graphite, fontWeight: '700' },
  totalRow: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginTop: 4 },
  totalLabel: { fontSize: 15, fontWeight: '900', color: COLORS.graphite },
  totalVal: { fontSize: 17, fontWeight: '900', color: COLORS.navy },
  placeBtn: {
    marginTop: 14,
    backgroundColor: COLORS.navy,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  placeBtnText: { color: COLORS.white, fontSize: 15, fontWeight: '900' },
});

