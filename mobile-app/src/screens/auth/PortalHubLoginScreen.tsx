import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import Constants from 'expo-constants';
import {
  ShoppingBag,
  Store,
  Bike,
  Globe2,
  Eye,
  EyeOff,
  ArrowRight,
  ChevronLeft,
  ShieldCheck,
} from 'lucide-react-native';
import { useAuth } from '../../context/AuthContext';
import { COLORS, PORTAL_META } from '../../constants/theme';
import type { PortalRole } from '../../types';

WebBrowser.maybeCompleteAuthSession();

const PORTAL_CARDS: Array<{
  role: PortalRole;
  icon: React.ComponentType<any>;
}> = [
  { role: 'customer', icon: ShoppingBag },
  { role: 'vendor', icon: Store },
  { role: 'rider', icon: Bike },
  { role: 'regional_admin', icon: Globe2 },
];

export const PortalHubLoginScreen: React.FC = () => {
  const { login, registerCustomer, loginWithGoogle, signupWithGoogle, continueAsGuest } = useAuth();
  const [selectedPortal, setSelectedPortal] = useState<PortalRole | null>(null);
  const [isCustomerSignup, setIsCustomerSignup] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [pendingGoogleSignup, setPendingGoogleSignup] = useState<{
    credential: string;
    email: string;
    name: string;
  } | null>(null);
  const [googleName, setGoogleName] = useState('');
  const [googlePhone, setGooglePhone] = useState('');
  const [error, setError] = useState<string | null>(null);

  const extra = (Constants.expoConfig?.extra || {}) as Record<string, string | undefined>;
  const webClientId = extra.googleWebClientId || '';
  const androidClientId = extra.googleAndroidClientId || '';
  const expoClientId = extra.googleExpoClientId || webClientId;

  const [googleRequest, googleResponse, promptGoogleAsync] = Google.useIdTokenAuthRequest({
    clientId: expoClientId || undefined,
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || undefined,
  });

  useEffect(() => {
    if (!googleResponse) return;
    if (googleResponse.type === 'success') {
      const idToken =
        googleResponse.params?.id_token || googleResponse.authentication?.idToken || '';
      if (!idToken) {
        setError('Google sign-in did not return an ID token. Verify your Google Client IDs in app.json.');
        setGoogleLoading(false);
        return;
      }
      (async () => {
        try {
          const result = await loginWithGoogle(idToken);
          if (result.status === 'needs_signup') {
            setPendingGoogleSignup({
              credential: idToken,
              email: result.email,
              name: result.name,
            });
            setGoogleName(result.name || '');
            setGooglePhone('');
          }
        } catch (err: any) {
          setError(err?.message || 'Google authentication failed.');
        } finally {
          setGoogleLoading(false);
        }
      })();
    } else if (googleResponse.type === 'error') {
      setError(googleResponse.error?.message || 'Google sign-in failed.');
      setGoogleLoading(false);
    } else if (googleResponse.type === 'dismiss' || googleResponse.type === 'cancel') {
      setGoogleLoading(false);
    }
  }, [googleResponse, loginWithGoogle]);

  const handleGooglePress = async () => {
    setError(null);
    if (!webClientId && !androidClientId) {
      setError('Google Client ID is not configured in mobile-app/app.json.');
      return;
    }
    setGoogleLoading(true);
    try {
      await promptGoogleAsync();
    } catch (err: any) {
      setError(err?.message || 'Could not open Google sign-in.');
      setGoogleLoading(false);
    }
  };

  const handleCompleteGoogleSignup = async () => {
    if (!pendingGoogleSignup) return;
    setError(null);
    if (!googlePhone.trim() || googlePhone.trim().length < 10) {
      setError('Please enter a valid 10-digit mobile number to complete sign up.');
      return;
    }
    setSubmitting(true);
    try {
      await signupWithGoogle({
        credential: pendingGoogleSignup.credential,
        phone: googlePhone.trim(),
        name: googleName.trim() || pendingGoogleSignup.name,
      });
      setPendingGoogleSignup(null);
    } catch (err: any) {
      setError(err?.message || 'Could not complete Google sign up.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (!selectedPortal) return;
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      if (selectedPortal === 'customer' && isCustomerSignup) {
        if (!name.trim() || !phone.trim()) {
          setError('Please enter your full name and phone number.');
          setSubmitting(false);
          return;
        }
        await registerCustomer({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
        });
      } else {
        await login(selectedPortal, email.trim(), password);
      }
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeMeta = selectedPortal ? PORTAL_META[selectedPortal] : null;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {/* Brand Header */}
          <View style={styles.header}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoText}>SI</Text>
            </View>
            <Text style={styles.brandTitle}>ShopIndia</Text>
            <Text style={styles.brandSubtitle}>
              E-Commerce • 10-Min Quick • Doorstep Services
            </Text>
          </View>

          {!selectedPortal ? (
            /* 4-Portal Role Selector Hub */
            <View style={styles.hubSection}>
              <Text style={styles.sectionTitle}>Choose Your Portal to Sign In</Text>
              <Text style={styles.sectionSub}>
                Select Customer, Vendor, Rider/Technician, or Regional Admin
              </Text>

              <View style={styles.cardsGrid}>
                {PORTAL_CARDS.map(({ role, icon: Icon }) => {
                  const meta = PORTAL_META[role];
                  return (
                    <TouchableOpacity
                      key={role}
                      activeOpacity={0.85}
                      onPress={() => {
                        setSelectedPortal(role);
                        setIsCustomerSignup(false);
                        setPendingGoogleSignup(null);
                        setError(null);
                      }}
                      style={[styles.portalCard, { borderColor: `${meta.accent}35` }]}
                    >
                      <View style={[styles.portalIconBox, { backgroundColor: meta.bgTint }]}>
                        <Icon size={22} color={meta.accent} />
                      </View>
                      <View style={styles.portalCardText}>
                        <Text style={styles.portalTitle}>{meta.title}</Text>
                        <Text style={styles.portalSub}>{meta.subtitle}</Text>
                      </View>
                      <ArrowRight size={18} color={meta.accent} />
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={continueAsGuest}
                style={styles.guestBtn}
              >
                <Text style={styles.guestBtnText}>Browse Storefront as Guest →</Text>
              </TouchableOpacity>
            </View>
          ) : (
            /* Selected Portal Login / Signup Form */
            <View style={styles.formCard}>
              <TouchableOpacity
                onPress={() => {
                  setSelectedPortal(null);
                  setPendingGoogleSignup(null);
                  setError(null);
                }}
                style={styles.backBtn}
              >
                <ChevronLeft size={16} color={COLORS.navy} />
                <Text style={styles.backBtnText}>Switch Portal</Text>
              </TouchableOpacity>

              <View style={[styles.badgePill, { backgroundColor: activeMeta?.bgTint }]}>
                <Text style={[styles.badgePillText, { color: activeMeta?.accent }]}>
                  {activeMeta?.title}
                </Text>
              </View>

              <Text style={styles.formTitle}>
                {selectedPortal === 'customer' && isCustomerSignup
                  ? 'Create Customer Account'
                  : `Sign In to ${activeMeta?.title}`}
              </Text>
              <Text style={styles.formSub}>{activeMeta?.subtitle}</Text>

              {error && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}

              {selectedPortal === 'customer' && pendingGoogleSignup ? (
                <View>
                  <View style={styles.googleEmailBanner}>
                    <Text style={styles.googleEmailLabel}>Verified Google Account</Text>
                    <Text style={styles.googleEmailValue}>{pendingGoogleSignup.email}</Text>
                  </View>

                  <Text style={styles.label}>Full Name</Text>
                  <TextInput
                    value={googleName}
                    onChangeText={setGoogleName}
                    placeholder="Enter your name"
                    style={styles.input}
                  />

                  <Text style={styles.label}>Mobile Number (Required)</Text>
                  <TextInput
                    value={googlePhone}
                    onChangeText={setGooglePhone}
                    placeholder="10-digit mobile number"
                    keyboardType="phone-pad"
                    style={styles.input}
                  />

                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={submitting}
                    onPress={handleCompleteGoogleSignup}
                    style={[
                      styles.submitBtn,
                      { backgroundColor: activeMeta?.accent || COLORS.navy },
                      submitting && styles.disabledBtn,
                    ]}
                  >
                    {submitting ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.submitBtnText}>Complete Sign Up & Continue</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setPendingGoogleSignup(null);
                      setError(null);
                    }}
                    style={styles.switchModeBtn}
                  >
                    <Text style={styles.switchModeText}>Back to Customer Login</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  {selectedPortal === 'customer' && isCustomerSignup && (
                    <>
                      <Text style={styles.label}>Full Name</Text>
                      <TextInput
                        value={name}
                        onChangeText={setName}
                        placeholder="Enter your name"
                        style={styles.input}
                      />
                      <Text style={styles.label}>Phone Number</Text>
                      <TextInput
                        value={phone}
                        onChangeText={setPhone}
                        placeholder="10-digit mobile number"
                        keyboardType="phone-pad"
                        style={styles.input}
                      />
                    </>
                  )}

                  <Text style={styles.label}>Email Address</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="name@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    style={styles.input}
                  />

                  <Text style={styles.label}>Password</Text>
                  <View style={styles.passwordWrap}>
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Enter password"
                      secureTextEntry={!showPassword}
                      style={styles.passwordInput}
                    />
                    <TouchableOpacity
                      onPress={() => setShowPassword((prev) => !prev)}
                      style={styles.eyeBtn}
                    >
                      {showPassword ? (
                        <EyeOff size={18} color={COLORS.slate} />
                      ) : (
                        <Eye size={18} color={COLORS.slate} />
                      )}
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={submitting || googleLoading}
                    onPress={handleSubmit}
                    style={[
                      styles.submitBtn,
                      { backgroundColor: activeMeta?.accent || COLORS.navy },
                      (submitting || googleLoading) && styles.disabledBtn,
                    ]}
                  >
                    {submitting ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.submitBtnText}>
                        {selectedPortal === 'customer' && isCustomerSignup ? 'Create Account' : 'Sign In'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  {selectedPortal === 'customer' && (
                    <>
                      <View style={styles.orDividerRow}>
                        <View style={styles.orDividerLine} />
                        <Text style={styles.orDividerText}>OR</Text>
                        <View style={styles.orDividerLine} />
                      </View>

                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={!googleRequest || googleLoading || submitting}
                        onPress={handleGooglePress}
                        style={[
                          styles.googleBtn,
                          (!googleRequest || googleLoading || submitting) && styles.disabledBtn,
                        ]}
                      >
                        {googleLoading ? (
                          <ActivityIndicator color={COLORS.navy} />
                        ) : (
                          <View style={styles.googleBtnInner}>
                            <View style={styles.googleGBadge}>
                              <Text style={styles.googleGText}>G</Text>
                            </View>
                            <Text style={styles.googleBtnText}>Continue with Google</Text>
                          </View>
                        )}
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => {
                          setIsCustomerSignup((prev) => !prev);
                          setError(null);
                        }}
                        style={styles.switchModeBtn}
                      >
                        <Text style={styles.switchModeText}>
                          {isCustomerSignup
                            ? 'Already have an account? Sign In'
                            : 'New to ShopIndia? Create Customer Account'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </>
              )}

              <View style={styles.securityNote}>
                <ShieldCheck size={14} color={COLORS.success} />
                <Text style={styles.securityText}>
                  Rate-limited & encrypted authentication
                </Text>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  container: { padding: 20, paddingBottom: 40 },
  header: {
    backgroundColor: COLORS.navy,
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    marginBottom: 22,
  },
  logoBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  logoText: { color: COLORS.white, fontSize: 20, fontWeight: '900' },
  brandTitle: { color: COLORS.white, fontSize: 22, fontWeight: '900' },
  brandSubtitle: { color: 'rgba(255,255,255,0.78)', fontSize: 12, marginTop: 4, textAlign: 'center' },
  hubSection: { gap: 12 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: COLORS.graphite },
  sectionSub: { fontSize: 12.5, color: COLORS.slate, marginBottom: 6 },
  cardsGrid: { gap: 12 },
  portalCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  portalIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalCardText: { flex: 1 },
  portalTitle: { fontSize: 15, fontWeight: '800', color: COLORS.graphite },
  portalSub: { fontSize: 11.5, color: COLORS.slate, marginTop: 2 },
  guestBtn: {
    marginTop: 8,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    alignItems: 'center',
  },
  guestBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  formCard: {
    backgroundColor: COLORS.card,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 14 },
  backBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  badgePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginBottom: 8,
  },
  badgePillText: { fontSize: 11, fontWeight: '800' },
  formTitle: { fontSize: 19, fontWeight: '800', color: COLORS.graphite },
  formSub: { fontSize: 12, color: COLORS.slate, marginTop: 2, marginBottom: 16 },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  errorText: { color: COLORS.danger, fontSize: 12, fontWeight: '600' },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.graphite, marginBottom: 6, marginTop: 10 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.graphite,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.graphite,
  },
  eyeBtn: { paddingHorizontal: 12 },
  submitBtn: {
    marginTop: 18,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.6 },
  submitBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  orDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 12,
    gap: 10,
  },
  orDividerLine: { flex: 1, height: 1, backgroundColor: COLORS.border },
  orDividerText: { fontSize: 11, fontWeight: '700', color: COLORS.slate },
  googleBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  googleBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  googleGBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  googleGText: { fontSize: 13, fontWeight: '900', color: '#4285F4' },
  googleBtnText: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  googleEmailBanner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
  },
  googleEmailLabel: { fontSize: 11, fontWeight: '700', color: COLORS.shopBlue },
  googleEmailValue: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy, marginTop: 2 },
  switchModeBtn: { marginTop: 14, alignItems: 'center' },
  switchModeText: { fontSize: 12.5, fontWeight: '700', color: COLORS.shopBlue },
  securityNote: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  securityText: { fontSize: 11, color: COLORS.slate, fontWeight: '600' },
});
