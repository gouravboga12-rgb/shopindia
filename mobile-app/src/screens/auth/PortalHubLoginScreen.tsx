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
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import {
  ShoppingBag,
  Bike,
  Eye,
  EyeOff,
  ArrowRight,
  ChevronLeft,
  ShieldCheck,
  Upload,
  CheckCircle2,
  Camera,
  Navigation,
  Zap,
  Headphones,
} from 'lucide-react-native';
import { api } from '../../api/client';
import { resolveImageUrl } from '../../components/ProductDetailModal';
import { useAuth } from '../../context/AuthContext';
import { COLORS, PORTAL_META } from '../../constants/theme';
import type { AppVariant, PortalRole } from '../../types';

const PORTAL_CARDS: Array<{
  role: PortalRole;
  icon: React.ComponentType<any>;
}> = [
    { role: 'customer', icon: ShoppingBag },
    { role: 'rider', icon: Bike },
  ];

const PARTNER_TYPES: Array<{ id: 'delivery' | 'service' | 'both'; label: string; sublabel: string }> = [
  { id: 'delivery', label: 'Quick & Product Delivery', sublabel: 'Deliver groceries, food, pharmacy & local packages' },
  { id: 'service', label: 'Doorstep Services Tech', sublabel: 'Electrician, plumber, AC repair, cleaning & vehicle care' },
  { id: 'both', label: 'Both (Delivery + Services)', sublabel: 'Maximum earnings: accept both deliveries & service jobs' },
];

const HOME_SERVICE_SKILLS = [
  { id: 'electrician', label: 'Electrician & Wiring' },
  { id: 'plumbing', label: 'Plumbing & Pipework' },
  { id: 'ac_service', label: 'AC Repair & Servicing' },
  { id: 'cleaning', label: 'Home & Deep Cleaning' },
  { id: 'appliance_repair', label: 'Appliance Repair' },
  { id: 'carpentry', label: 'Carpentry & Woodwork' },
  { id: 'painting', label: 'Home Painting' },
  { id: 'pest_control', label: 'Pest Control' },
  { id: 'salon_spa', label: 'Salon & Grooming' },
];

const VEHICLE_SERVICE_SKILLS = [
  { id: 'car_wash', label: 'Doorstep Car Wash' },
  { id: 'car_service', label: 'Car Periodic Service' },
  { id: 'bike_service', label: 'Bike Repair & Service' },
  { id: 'puncture_towing', label: 'Puncture & Towing' },
  { id: 'battery_jumpstart', label: 'Battery Jumpstart' },
];

const SERVICE_RADIUS_OPTIONS = [10, 15, 25, 40, 60, 80, 100];

const VEHICLE_TYPES: Array<{ id: 'bike' | 'scooter' | 'cycle' | 'van'; label: string }> = [
  { id: 'bike', label: 'Bike' },
  { id: 'scooter', label: 'Scooter' },
  { id: 'cycle', label: 'Cycle' },
  { id: 'van', label: 'Van' },
];

export const PortalHubLoginScreen: React.FC = () => {
  const {
    login,
    sendCustomerSignupOtp,
    verifyCustomerSignupOtp,
    uploadRiderDoc,
    registerRider,
    loginWithGoogle,
    signupWithGoogle,
    continueAsGuest,
  } = useAuth();

  const extra = (Constants.expoConfig?.extra || {}) as Record<string, string | undefined>;
  const appVariant = (extra.appVariant as AppVariant) || 'combined';
  const isLockedVariant = appVariant === 'customer' || appVariant === 'rider';

  const [selectedPortal, setSelectedPortal] = useState<PortalRole | null>(
    isLockedVariant ? appVariant : null
  );
  const [showCustomerWelcome, setShowCustomerWelcome] = useState<boolean>(
    appVariant === 'customer'
  );
  const [isCustomerSignup, setIsCustomerSignup] = useState(false);
  const [isRiderSignup, setIsRiderSignup] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Rider registration state (2-step onboarding matching website)
  const [riderSignupStep, setRiderSignupStep] = useState<1 | 2>(1);
  const [partnerType, setPartnerType] = useState<'delivery' | 'service' | 'both'>('delivery');
  const [vehicleType, setVehicleType] = useState<'bike' | 'scooter' | 'cycle' | 'van'>('bike');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [address, setAddress] = useState('');
  const [serviceRadiusKm, setServiceRadiusKm] = useState<number>(25);
  const [riderSkills, setRiderSkills] = useState<string[]>([]);
  const [experienceYears, setExperienceYears] = useState('1');
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [detectedCoords, setDetectedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [aadhaarUrl, setAadhaarUrl] = useState('');
  const [rcUrl, setRcUrl] = useState('');
  const [licenseUrl, setLicenseUrl] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState<'aadhaar' | 'rc' | 'dl' | 'photo' | null>(null);
  const [riderOtp, setRiderOtp] = useState('');
  const [riderOtpSent, setRiderOtpSent] = useState(false);
  const [riderOtpSending, setRiderOtpSending] = useState(false);
  const [riderOtpVerifying, setRiderOtpVerifying] = useState(false);
  const [riderOtpVerified, setRiderOtpVerified] = useState(false);
  const [riderVerificationToken, setRiderVerificationToken] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [pendingGoogleSignup, setPendingGoogleSignup] = useState<{
    credential: string;
    email: string;
    name: string;
  } | null>(null);
  const [googleName, setGoogleName] = useState('');
  const [googlePhone, setGooglePhone] = useState('');
  const [forgotMode, setForgotMode] = useState<'none' | 'request' | 'verify'>('none');
  const [customerSignupStep, setCustomerSignupStep] = useState<'form' | 'otp'>('form');
  const [signupOtp, setSignupOtp] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const webClientId = extra.googleWebClientId || '';

  useEffect(() => {
    if (!webClientId) return;
    GoogleSignin.configure({
      webClientId,
      offlineAccess: false,
    });
  }, [webClientId]);

  const handleGooglePress = async () => {
    setError(null);
    if (!webClientId) {
      setError('Google Client ID is not configured in mobile-app/app.json.');
      return;
    }
    setGoogleLoading(true);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      // Clear cached selection so Android native account chooser lists all Gmail accounts on device
      await GoogleSignin.signOut().catch(() => {});
      const response = await GoogleSignin.signIn();
      if (!isSuccessResponse(response)) {
        return;
      }
      const idToken = response.data.idToken || '';
      if (!idToken) {
        setError('Google sign-in did not return an ID token. Check Google OAuth settings.');
        return;
      }
      const result = await loginWithGoogle(idToken);
      if (result.status === 'needs_signup') {
        setPendingGoogleSignup({
          credential: idToken,
          email: result.email || response.data.user?.email || '',
          name: result.name || response.data.user?.name || '',
        });
        setGoogleName(result.name || response.data.user?.name || '');
        setGooglePhone('');
      }
    } catch (err: any) {
      if (isErrorWithCode(err)) {
        if (err.code === statusCodes.SIGN_IN_CANCELLED) return;
        if (err.code === statusCodes.IN_PROGRESS) {
          setError('Google Sign-In is already in progress.');
          return;
        }
        if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
          setError('Google Play Services is required and unavailable on this device.');
          return;
        }
      }
      setError(err?.message || 'Google authentication failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleRequestResetOtp = async () => {
    if (!selectedPortal) return;
    setError(null);
    setSuccessNotice(null);
    if (!email.trim()) {
      setError('Enter your registered email address first.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint =
        selectedPortal === 'rider'
          ? '/api/rider/auth/forgot-password'
          : '/api/customer/forgot-password';
      const res = await api.post<any>(endpoint, { email: email.trim() });
      setForgotMode('verify');
      setSuccessNotice(res?.message || 'OTP sent to your email.');
    } catch (err: any) {
      setError(err?.message || 'Unable to send password reset OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmResetPassword = async () => {
    if (!selectedPortal) return;
    setError(null);
    setSuccessNotice(null);
    if (!resetOtp.trim() || newResetPassword.length < 6) {
      setError('Enter the 6-digit OTP and a new password (min 6 characters).');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint =
        selectedPortal === 'rider'
          ? '/api/rider/auth/reset-password'
          : '/api/customer/reset-password';
      await api.post(endpoint, {
        email: email.trim(),
        otp: resetOtp.trim(),
        newPassword: newResetPassword,
      });
      setForgotMode('none');
      setResetOtp('');
      setNewResetPassword('');
      setSuccessNotice('Password updated! You can now sign in with your new password.');
    } catch (err: any) {
      setError(err?.message || 'Password reset failed.');
    } finally {
      setSubmitting(false);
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

  const launchRiderDocPicker = async (docType: 'aadhaar' | 'rc' | 'dl' | 'photo', source: 'camera' | 'gallery') => {
    setError(null);
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setError('Camera permission is required to take a photo.');
        return;
      }
    }

    const pickerOpts: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.35,
      base64: true,
    };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(pickerOpts)
        : await ImagePicker.launchImageLibraryAsync(pickerOpts);
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    setUploadingDoc(docType);
    try {
      const url = await uploadRiderDoc(
        {
          uri: asset.uri,
          name: asset.fileName || `${docType}_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
          base64: asset.base64 || undefined,
        },
        docType
      );
      if (docType === 'aadhaar') setAadhaarUrl(url);
      if (docType === 'rc') setRcUrl(url);
      if (docType === 'dl') setLicenseUrl(url);
      if (docType === 'photo') setPhotoUrl(url);
    } catch (err: any) {
      const msg = err?.message || `Failed to upload ${docType.toUpperCase()} file.`;
      setError(msg);
      Alert.alert('Upload Failed', msg);
    } finally {
      setUploadingDoc(null);
    }
  };

  const handlePickRiderDoc = (docType: 'aadhaar' | 'rc' | 'dl' | 'photo') => {
    Alert.alert('Upload Document', 'Choose how you want to upload:', [
      { text: 'Take Photo (Camera)', onPress: () => void launchRiderDocPicker(docType, 'camera') },
      { text: 'Choose from Gallery', onPress: () => void launchRiderDocPicker(docType, 'gallery') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleNextRiderStep = () => {
    setError(null);
    if (!name.trim() || !phone.trim() || !email.trim() || !password) {
      setError('Enter Full Name, Phone Number, Email, and Password to continue.');
      return;
    }
    if (!riderOtpVerified) {
      setError('Please verify your email address with the 6-digit OTP before continuing.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setRiderSignupStep(2);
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
        if (customerSignupStep === 'form') {
          if (!name.trim() || !phone.trim()) {
            setError('Please enter your full name and phone number.');
            setSubmitting(false);
            return;
          }
          if (password.length < 6) {
            setError('Password must be at least 6 characters.');
            setSubmitting(false);
            return;
          }
          const res = await sendCustomerSignupOtp({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
          });
          setSignupOtp('');
          setCustomerSignupStep('otp');
          setSuccessNotice(
            res.devOtp
              ? `Verification OTP sent to ${email.trim()} (Dev OTP: ${res.devOtp})`
              : `6-digit verification OTP sent to ${email.trim()}. Check your inbox.`
          );
        } else {
          if (signupOtp.trim().length !== 6) {
            setError('Enter the 6-digit verification OTP sent to your email.');
            setSubmitting(false);
            return;
          }
          await verifyCustomerSignupOtp({
            email: email.trim().toLowerCase(),
            otp: signupOtp.trim(),
            phone: phone.trim(),
          });
        }
      } else if (selectedPortal === 'rider' && isRiderSignup) {
        if (!name.trim() || !phone.trim()) {
          setError('Please enter your full name and phone number.');
          setSubmitting(false);
          return;
        }
        if (!aadhaarUrl || !rcUrl) {
          setError('Aadhaar Card and Vehicle RC document uploads are mandatory.');
          setSubmitting(false);
          return;
        }
        await registerRider({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          partnerType,
          vehicleType,
          vehicleNumber: vehicleNumber.trim() || undefined,
          licenseNumber: licenseNumber.trim() || undefined,
          aadhaarNumber: aadhaarNumber.trim() || undefined,
          address: address.trim() || undefined,
          photoUrl: photoUrl || undefined,
          aadhaarUrl,
          rcUrl,
          licenseUrl: licenseUrl || undefined,
          skills: riderSkills.length > 0 ? riderSkills : undefined,
          experienceYears: parseInt(experienceYears, 10) || 1,
          serviceRadiusKm,
          currentLat: detectedCoords?.lat,
          currentLng: detectedCoords?.lng,
          otp: riderOtp.trim() || undefined,
          verificationToken: riderVerificationToken || undefined,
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

  if (selectedPortal === 'customer' && showCustomerWelcome) {
    return (
      <SafeAreaView style={styles.welcomeSafe}>
        <ScrollView
          contentContainerStyle={styles.welcomeScroll}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          {!isLockedVariant && (
            <TouchableOpacity
              onPress={() => {
                setShowCustomerWelcome(false);
                setSelectedPortal(null);
              }}
              style={styles.welcomeSwitchPortalBtn}
            >
              <ChevronLeft size={16} color="#FDE68A" />
              <Text style={styles.welcomeSwitchPortalText}>Switch Portal</Text>
            </TouchableOpacity>
          )}

          <View style={styles.welcomeLogoWrap}>
            <Image
              source={require('../../../assets/icon.png')}
              style={styles.welcomeLogoImg}
              resizeMode="contain"
            />
          </View>

          <Text style={styles.welcomeHeadlineWhite}>Har Zaroorat,</Text>
          <Text style={styles.welcomeHeadlineAmber}>Ab Aapke Paas.</Text>
          <View style={styles.welcomeUnderline} />

          <Text style={styles.welcomeTagline}>
            Shopping  •  Quick Commerce  •  Services
          </Text>

          <View style={styles.welcomeHeroWrap}>
            <Image
              source={require('../../../assets/welcome-cart.jpg')}
              style={styles.welcomeHeroImg}
              resizeMode="contain"
            />
          </View>

          <View style={styles.welcomeTrustRow}>
            <View style={styles.welcomeTrustItem}>
              <View style={styles.welcomeTrustIcon}>
                <Zap size={18} color="#F59E0B" />
              </View>
              <Text style={styles.welcomeTrustLabel}>10–30 Min{'\n'}Delivery</Text>
            </View>
            <View style={styles.welcomeTrustItem}>
              <View style={styles.welcomeTrustIcon}>
                <ShieldCheck size={18} color="#F59E0B" />
              </View>
              <Text style={styles.welcomeTrustLabel}>Secure &{'\n'}Reliable</Text>
            </View>
            <View style={styles.welcomeTrustItem}>
              <View style={styles.welcomeTrustIcon}>
                <Headphones size={18} color="#F59E0B" />
              </View>
              <Text style={styles.welcomeTrustLabel}>24×7{'\n'}Support</Text>
            </View>
          </View>

          <View style={styles.welcomeCtaGroup}>
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => {
                setShowCustomerWelcome(false);
                setIsCustomerSignup(false);
                setCustomerSignupStep('form');
                setForgotMode('none');
                setPendingGoogleSignup(null);
                setError(null);
                setSuccessNotice(null);
              }}
              style={styles.welcomePrimaryBtn}
            >
              <Text style={styles.welcomePrimaryText}>Get Started</Text>
              <ArrowRight size={18} color="#111827" />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setShowCustomerWelcome(false);
                setIsCustomerSignup(true);
                setCustomerSignupStep('form');
                setForgotMode('none');
                setPendingGoogleSignup(null);
                setError(null);
                setSuccessNotice(null);
              }}
              style={styles.welcomeSecondaryBtn}
            >
              <Text style={styles.welcomeSecondaryText}>Sign Up</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {/* Brand Header */}
          <View style={styles.header}>
            <View style={styles.logoFrame}>
              <Image
                source={
                  appVariant === 'rider'
                    ? require('../../../assets/rider-icon.png')
                    : require('../../../assets/icon.png')
                }
                style={styles.logoImage}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.brandSubtitle}>
              {appVariant === 'rider'
                ? 'ShopIndia Rider • Delivery & Service Partners'
                : 'E-Commerce • 10-Min Quick • Doorstep Services'}
            </Text>
          </View>

          {!selectedPortal ? (
            /* 2-Portal Role Selector Hub */
            <View style={styles.hubSection}>
              <Text style={styles.sectionTitle}>Choose Your Portal to Sign In</Text>
              <Text style={styles.sectionSub}>
                Select Customer Storefront or Rider / Technician Partner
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
                        setShowCustomerWelcome(role === 'customer');
                        setIsCustomerSignup(false);
                        setIsRiderSignup(false);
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
              {selectedPortal === 'customer' ? (
                <TouchableOpacity
                  onPress={() => {
                    setShowCustomerWelcome(true);
                    setIsCustomerSignup(false);
                    setForgotMode('none');
                    setPendingGoogleSignup(null);
                    setError(null);
                    setSuccessNotice(null);
                  }}
                  style={styles.backBtn}
                >
                  <ChevronLeft size={16} color={COLORS.navy} />
                  <Text style={styles.backBtnText}>Back to Welcome</Text>
                </TouchableOpacity>
              ) : !isLockedVariant && (
                <TouchableOpacity
                  onPress={() => {
                    setSelectedPortal(null);
                    setIsCustomerSignup(false);
                    setIsRiderSignup(false);
                    setForgotMode('none');
                    setPendingGoogleSignup(null);
                    setError(null);
                    setSuccessNotice(null);
                  }}
                  style={styles.backBtn}
                >
                  <ChevronLeft size={16} color={COLORS.navy} />
                  <Text style={styles.backBtnText}>Switch Portal</Text>
                </TouchableOpacity>
              )}

              <View style={[styles.badgePill, { backgroundColor: activeMeta?.bgTint }]}>
                <Text style={[styles.badgePillText, { color: activeMeta?.accent }]}>
                  {activeMeta?.title}
                </Text>
              </View>

              <Text style={styles.formTitle}>
                {forgotMode !== 'none'
                  ? 'Reset Password'
                  : selectedPortal === 'customer' && isCustomerSignup
                    ? 'Create Customer Account'
                    : selectedPortal === 'rider' && isRiderSignup
                      ? 'Register as Rider / Technician'
                      : `Sign In to ${activeMeta?.title}`}
              </Text>
              <Text style={styles.formSub}>{activeMeta?.subtitle}</Text>

              {error && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}

              {successNotice && (
                <View style={styles.googleEmailBanner}>
                  <Text style={styles.googleEmailValue}>{successNotice}</Text>
                </View>
              )}

              {forgotMode !== 'none' ? (
                <View>
                  <Text style={styles.label}>Registered Email Address</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="name@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    style={styles.input}
                  />

                  {forgotMode === 'verify' && (
                    <>
                      <Text style={styles.label}>6-Digit Email OTP</Text>
                      <TextInput
                        value={resetOtp}
                        onChangeText={setResetOtp}
                        placeholder="Enter 6-digit OTP"
                        keyboardType="number-pad"
                        maxLength={6}
                        style={styles.input}
                      />
                      <Text style={styles.label}>New Password</Text>
                      <TextInput
                        value={newResetPassword}
                        onChangeText={setNewResetPassword}
                        placeholder="Minimum 6 characters"
                        secureTextEntry
                        style={styles.input}
                      />
                    </>
                  )}

                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={submitting}
                    onPress={forgotMode === 'request' ? handleRequestResetOtp : handleConfirmResetPassword}
                    style={[
                      styles.submitBtn,
                      { backgroundColor: activeMeta?.accent || COLORS.navy },
                      submitting && styles.disabledBtn,
                    ]}
                  >
                    {submitting ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.submitBtnText}>
                        {forgotMode === 'request' ? 'Send Reset OTP' : 'Reset Password'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setForgotMode('none');
                      setError(null);
                      setSuccessNotice(null);
                    }}
                    style={styles.switchModeBtn}
                  >
                    <Text style={styles.switchModeText}>Back to Sign In</Text>
                  </TouchableOpacity>
                </View>
              ) : selectedPortal === 'customer' && pendingGoogleSignup ? (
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
                  {selectedPortal === 'rider' && isRiderSignup && (
                    <View style={styles.wizardStepsRow}>
                      <View
                        style={[
                          styles.wizardStepPill,
                          riderSignupStep === 1 && styles.wizardStepActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.wizardStepTxt,
                            riderSignupStep === 1 && styles.wizardStepTxtActive,
                          ]}
                        >
                          1. Role & Account
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.wizardStepPill,
                          riderSignupStep === 2 && styles.wizardStepActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.wizardStepTxt,
                            riderSignupStep === 2 && styles.wizardStepTxtActive,
                          ]}
                        >
                          2. Photo, Vehicle & KYC
                        </Text>
                      </View>
                    </View>
                  )}

                  {((selectedPortal === 'customer' && isCustomerSignup) ||
                    (selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 1)) && (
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

                  {selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 1 && (
                    <>
                      <Text style={styles.label}>1. Choose Partner Specialization</Text>
                      <View style={{ gap: 8, marginTop: 6 }}>
                        {PARTNER_TYPES.map((item) => {
                          const active = partnerType === item.id;
                          return (
                            <TouchableOpacity
                              key={item.id}
                              onPress={() => setPartnerType(item.id)}
                              style={[
                                styles.choicePill,
                                { alignItems: 'flex-start', paddingVertical: 10, paddingHorizontal: 12 },
                                active && styles.choicePillActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.choicePillText,
                                  { fontWeight: '800', fontSize: 12.5 },
                                  active && styles.choicePillTextActive,
                                ]}
                              >
                                {item.label}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 11,
                                  marginTop: 2,
                                  color: active ? COLORS.quickOrange : COLORS.slate,
                                }}
                              >
                                {item.sublabel}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      {(partnerType === 'service' || partnerType === 'both') && (
                        <>
                          <Text style={styles.label}>2. Select Your Service Skills ({riderSkills.length} Selected)</Text>
                          <Text style={[styles.photoHint, { marginTop: 4 }]}>Home & Appliance Services</Text>
                          <View style={[styles.pillRow, { flexWrap: 'wrap' }]}>
                            {HOME_SERVICE_SKILLS.map((sk) => {
                              const active = riderSkills.includes(sk.id);
                              return (
                                <TouchableOpacity
                                  key={sk.id}
                                  onPress={() =>
                                    setRiderSkills((prev) =>
                                      prev.includes(sk.id) ? prev.filter((x) => x !== sk.id) : [...prev, sk.id]
                                    )
                                  }
                                  style={[styles.choicePill, active && styles.choicePillActive]}
                                >
                                  <Text style={[styles.choicePillText, active && styles.choicePillTextActive]}>
                                    {sk.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>

                          <Text style={[styles.photoHint, { marginTop: 8 }]}>Vehicle Care & Roadside Assistance</Text>
                          <View style={[styles.pillRow, { flexWrap: 'wrap' }]}>
                            {VEHICLE_SERVICE_SKILLS.map((sk) => {
                              const active = riderSkills.includes(sk.id);
                              return (
                                <TouchableOpacity
                                  key={sk.id}
                                  onPress={() =>
                                    setRiderSkills((prev) =>
                                      prev.includes(sk.id) ? prev.filter((x) => x !== sk.id) : [...prev, sk.id]
                                    )
                                  }
                                  style={[styles.choicePill, active && styles.choicePillActive]}
                                >
                                  <Text style={[styles.choicePillText, active && styles.choicePillTextActive]}>
                                    {sk.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>

                          <Text style={styles.label}>Experience (Years)</Text>
                          <View style={[styles.pillRow, { flexWrap: 'wrap' }]}>
                            {[
                              { val: '1', label: '1 Yr' },
                              { val: '2', label: '2 Yrs' },
                              { val: '3', label: '3-5 Yrs' },
                              { val: '6', label: '6-10 Yrs' },
                              { val: '11', label: '10+ Yrs' },
                            ].map((opt) => (
                              <TouchableOpacity
                                key={opt.val}
                                onPress={() => setExperienceYears(opt.val)}
                                style={[styles.choicePill, experienceYears === opt.val && styles.choicePillActive]}
                              >
                                <Text
                                  style={[
                                    styles.choicePillText,
                                    experienceYears === opt.val && styles.choicePillTextActive,
                                  ]}
                                >
                                  {opt.label}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </>
                      )}

                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                        <Text style={[styles.label, { marginTop: 0 }]}>Base Station / Address</Text>
                        <TouchableOpacity
                          disabled={detectingLoc}
                          onPress={async () => {
                            setDetectingLoc(true);
                            try {
                              const p = await Location.requestForegroundPermissionsAsync();
                              if (p.granted) {
                                const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                                setDetectedCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                                const rev = await Location.reverseGeocodeAsync(pos.coords);
                                if (rev?.[0]) {
                                  const r = rev[0];
                                  setAddress(
                                    [r.name, r.street, r.district || r.subregion, r.city, r.region, r.postalCode]
                                      .filter(Boolean)
                                      .join(', ')
                                  );
                                }
                              }
                            } catch {}
                            setDetectingLoc(false);
                          }}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                          <Navigation size={12} color={COLORS.quickOrange} />
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.quickOrange }}>
                            {detectingLoc ? 'Detecting...' : 'Auto-Detect GPS'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <TextInput
                        value={address}
                        onChangeText={setAddress}
                        placeholder="Area, city, pincode"
                        style={styles.input}
                      />

                      <Text style={styles.label}>Operating Service Radius ({serviceRadiusKm} km)</Text>
                      <View style={[styles.pillRow, { flexWrap: 'wrap' }]}>
                        {SERVICE_RADIUS_OPTIONS.map((r) => (
                          <TouchableOpacity
                            key={r}
                            onPress={() => setServiceRadiusKm(r)}
                            style={[styles.choicePill, serviceRadiusKm === r && styles.choicePillActive]}
                          >
                            <Text style={[styles.choicePillText, serviceRadiusKm === r && styles.choicePillTextActive]}>
                              {r} km
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </>
                  )}

                  {selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 2 && (
                    <>
                      <View style={styles.riderPhotoRow}>
                        <TouchableOpacity
                          onPress={() => handlePickRiderDoc('photo')}
                          disabled={uploadingDoc !== null}
                          style={styles.riderPhotoBtn}
                        >
                          {uploadingDoc === 'photo' ? (
                            <ActivityIndicator size="small" color={COLORS.quickOrange} />
                          ) : photoUrl ? (
                            <Image
                              source={{ uri: resolveImageUrl(photoUrl) }}
                              style={styles.riderPhotoPreview}
                            />
                          ) : (
                            <Camera size={22} color={COLORS.quickOrange} />
                          )}
                        </TouchableOpacity>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.label}>Partner Profile Photo (Optional)</Text>
                          <Text style={styles.photoHint}>
                            {uploadingDoc === 'photo'
                              ? 'Uploading profile photo...'
                              : photoUrl
                              ? 'Profile photo uploaded ✓'
                              : 'Tap icon to upload clear selfie/photo'}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.label}>Vehicle Type</Text>
                      <View style={styles.pillRow}>
                        {VEHICLE_TYPES.map((item) => (
                          <TouchableOpacity
                            key={item.id}
                            onPress={() => setVehicleType(item.id)}
                            style={[
                              styles.choicePill,
                              vehicleType === item.id && styles.choicePillActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.choicePillText,
                                vehicleType === item.id && styles.choicePillTextActive,
                              ]}
                            >
                              {item.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>

                      <Text style={styles.label}>Vehicle Registration Number</Text>
                      <TextInput
                        value={vehicleNumber}
                        onChangeText={setVehicleNumber}
                        placeholder="e.g. TS09AB1234"
                        autoCapitalize="characters"
                        style={styles.input}
                      />

                      <Text style={styles.label}>Aadhaar Number</Text>
                      <TextInput
                        value={aadhaarNumber}
                        onChangeText={setAadhaarNumber}
                        placeholder="12-digit Aadhaar number"
                        keyboardType="number-pad"
                        style={styles.input}
                      />

                      <Text style={styles.label}>Driving License Number</Text>
                      <TextInput
                        value={licenseNumber}
                        onChangeText={setLicenseNumber}
                        placeholder="DL Number"
                        autoCapitalize="characters"
                        style={styles.input}
                      />

                      <Text style={styles.label}>KYC Documents</Text>
                      <View style={styles.docList}>
                        <TouchableOpacity
                          onPress={() => handlePickRiderDoc('aadhaar')}
                          disabled={uploadingDoc !== null}
                          style={[styles.docBtn, aadhaarUrl ? styles.docBtnDone : null]}
                        >
                          {uploadingDoc === 'aadhaar' ? (
                            <ActivityIndicator size="small" color={COLORS.quickOrange} />
                          ) : aadhaarUrl ? (
                            <CheckCircle2 size={16} color={COLORS.success} />
                          ) : (
                            <Upload size={16} color={COLORS.quickOrange} />
                          )}
                          <Text style={styles.docBtnText}>
                            {aadhaarUrl ? 'Aadhaar Uploaded ✓' : 'Upload Aadhaar Card *'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handlePickRiderDoc('rc')}
                          disabled={uploadingDoc !== null}
                          style={[styles.docBtn, rcUrl ? styles.docBtnDone : null]}
                        >
                          {uploadingDoc === 'rc' ? (
                            <ActivityIndicator size="small" color={COLORS.quickOrange} />
                          ) : rcUrl ? (
                            <CheckCircle2 size={16} color={COLORS.success} />
                          ) : (
                            <Upload size={16} color={COLORS.quickOrange} />
                          )}
                          <Text style={styles.docBtnText}>
                            {rcUrl ? 'Vehicle RC Uploaded ✓' : 'Upload Vehicle RC *'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => handlePickRiderDoc('dl')}
                          disabled={uploadingDoc !== null}
                          style={[styles.docBtn, licenseUrl ? styles.docBtnDone : null]}
                        >
                          {uploadingDoc === 'dl' ? (
                            <ActivityIndicator size="small" color={COLORS.quickOrange} />
                          ) : licenseUrl ? (
                            <CheckCircle2 size={16} color={COLORS.success} />
                          ) : (
                            <Upload size={16} color={COLORS.slate} />
                          )}
                          <Text style={styles.docBtnText}>
                            {licenseUrl ? 'Driving License Uploaded ✓' : 'Upload Driving License (Optional)'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  )}

                  {!(selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 2) && (
                    <>
                      <Text style={styles.label}>Email Address</Text>
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <TextInput
                          value={email}
                          onChangeText={(txt) => {
                            setEmail(txt);
                            if (selectedPortal === 'rider' && isRiderSignup) {
                              setRiderOtpSent(false);
                              setRiderOtpVerified(false);
                              setRiderVerificationToken('');
                            }
                          }}
                          placeholder="name@example.com"
                          autoCapitalize="none"
                          keyboardType="email-address"
                          style={[styles.input, { flex: 1, marginTop: 0 }]}
                        />
                        {selectedPortal === 'rider' && isRiderSignup && (
                          <TouchableOpacity
                            disabled={riderOtpSending || riderOtpVerified}
                            onPress={async () => {
                              setError(null);
                              setSuccessNotice(null);
                              if (!email.trim() || !/@/.test(email.trim())) {
                                setError('Enter a valid email address first.');
                                return;
                              }
                              setRiderOtpSending(true);
                              try {
                                const res = await api.post<any>('/api/rider/auth/send-otp', {
                                  email: email.trim(),
                                  name: name.trim(),
                                });
                                setRiderOtpSent(true);
                                setSuccessNotice(
                                  res.devOtp
                                    ? `OTP sent (Dev OTP: ${res.devOtp})`
                                    : `6-digit OTP sent to ${email.trim()}`
                                );
                              } catch (err: any) {
                                setError(err?.message || 'Failed to send OTP.');
                              } finally {
                                setRiderOtpSending(false);
                              }
                            }}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 11,
                              borderRadius: 12,
                              backgroundColor: riderOtpVerified ? '#D1FAE5' : '#0F172A',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11.5,
                                fontWeight: '800',
                                color: riderOtpVerified ? '#065F46' : '#FFFFFF',
                              }}
                            >
                              {riderOtpVerified ? '✓ Verified' : riderOtpSending ? 'Sending...' : riderOtpSent ? 'Resend' : 'Send OTP'}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      {selectedPortal === 'rider' && isRiderSignup && riderOtpSent && !riderOtpVerified && (
                        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 8 }}>
                          <TextInput
                            value={riderOtp}
                            onChangeText={(t) => setRiderOtp(t.replace(/\D/g, '').slice(0, 6))}
                            placeholder="6-digit Email OTP"
                            keyboardType="number-pad"
                            maxLength={6}
                            style={[styles.input, { flex: 1, marginTop: 0, letterSpacing: 4, fontWeight: '800' }]}
                          />
                          <TouchableOpacity
                            disabled={riderOtpVerifying}
                            onPress={async () => {
                              setError(null);
                              if (riderOtp.trim().length !== 6) {
                                setError('Enter the 6-digit OTP.');
                                return;
                              }
                              setRiderOtpVerifying(true);
                              try {
                                const res = await api.post<any>('/api/rider/auth/verify-otp', {
                                  email: email.trim(),
                                  otp: riderOtp.trim(),
                                });
                                setRiderOtpVerified(true);
                                setRiderVerificationToken(res.verificationToken || '');
                                setSuccessNotice('Email verified! Tap Next to upload KYC documents.');
                              } catch (err: any) {
                                setError(err?.message || 'Invalid OTP.');
                              } finally {
                                setRiderOtpVerifying(false);
                              }
                            }}
                            style={{
                              paddingHorizontal: 14,
                              paddingVertical: 11,
                              borderRadius: 12,
                              backgroundColor: COLORS.quickOrange,
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>
                              {riderOtpVerifying ? 'Checking...' : 'Verify'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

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
                    </>
                  )}

                  {selectedPortal === 'customer' && isCustomerSignup && customerSignupStep === 'otp' && (
                    <>
                      <Text style={styles.label}>6-Digit Email Verification OTP</Text>
                      <TextInput
                        value={signupOtp}
                        onChangeText={setSignupOtp}
                        placeholder="Enter 6-digit OTP"
                        keyboardType="number-pad"
                        maxLength={6}
                        style={styles.input}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          setCustomerSignupStep('form');
                          setSuccessNotice(null);
                          setError(null);
                        }}
                        style={{ alignSelf: 'flex-start', marginTop: 6 }}
                      >
                        <Text style={styles.switchModeText}>← Edit details / Resend OTP</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  {!isCustomerSignup && !isRiderSignup && (
                    <TouchableOpacity
                      onPress={() => {
                        setForgotMode('request');
                        setError(null);
                        setSuccessNotice(null);
                      }}
                      style={{ alignSelf: 'flex-end', marginTop: 8 }}
                    >
                      <Text style={styles.switchModeText}>Forgot Password?</Text>
                    </TouchableOpacity>
                  )}

                  {selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 1 ? (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={handleNextRiderStep}
                      style={[styles.submitBtn, { backgroundColor: activeMeta?.accent || COLORS.navy }]}
                    >
                      <Text style={styles.submitBtnText}>Next Step: Vehicle & KYC →</Text>
                    </TouchableOpacity>
                  ) : selectedPortal === 'rider' && isRiderSignup && riderSignupStep === 2 ? (
                    <View style={styles.stepActionsRow}>
                      <TouchableOpacity
                        onPress={() => {
                          setRiderSignupStep(1);
                          setError(null);
                        }}
                        style={styles.stepBackBtn}
                      >
                        <Text style={styles.stepBackTxt}>← Back</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={submitting || uploadingDoc !== null}
                        onPress={handleSubmit}
                        style={[
                          styles.submitBtn,
                          {
                            flex: 1,
                            marginTop: 0,
                            backgroundColor: activeMeta?.accent || COLORS.navy,
                          },
                          (submitting || uploadingDoc !== null) && styles.disabledBtn,
                        ]}
                      >
                        {submitting ? (
                          <ActivityIndicator color={COLORS.white} />
                        ) : (
                          <Text style={styles.submitBtnText}>Create Rider Account</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  ) : (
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
                          {selectedPortal === 'customer' && isCustomerSignup
                            ? customerSignupStep === 'otp'
                              ? 'Verify OTP & Create Account'
                              : 'Send Verification OTP'
                            : 'Sign In'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  )}

                  {selectedPortal === 'rider' && (
                    <TouchableOpacity
                      onPress={() => {
                        setIsRiderSignup((prev) => !prev);
                        setRiderSignupStep(1);
                        setError(null);
                      }}
                      style={styles.switchModeBtn}
                    >
                      <Text style={[styles.switchModeText, { color: COLORS.quickOrange }]}>
                        {isRiderSignup
                          ? 'Already registered? Rider Sign In'
                          : 'New Rider or Technician? Register Here'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {selectedPortal === 'customer' && (
                    <>
                      <View style={styles.orDividerRow}>
                        <View style={styles.orDividerLine} />
                        <Text style={styles.orDividerText}>OR</Text>
                        <View style={styles.orDividerLine} />
                      </View>

                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={googleLoading || submitting}
                        onPress={handleGooglePress}
                        style={[
                          styles.googleBtn,
                          (googleLoading || submitting) && styles.disabledBtn,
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
                          setCustomerSignupStep('form');
                          setSignupOtp('');
                          setSuccessNotice(null);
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
  welcomeSafe: { flex: 1, backgroundColor: '#0D0A06' },
  welcomeScroll: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 28,
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0D0A06',
  },
  welcomeSwitchPortalBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  welcomeSwitchPortalText: { color: '#FDE68A', fontSize: 12, fontWeight: '700' },
  welcomeLogoWrap: { width: 170, height: 68, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  welcomeLogoImg: { width: 165, height: 62 },
  welcomeHeadlineWhite: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 4,
    letterSpacing: 0.2,
  },
  welcomeHeadlineAmber: {
    color: '#F59E0B',
    fontSize: 27,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  welcomeUnderline: {
    width: 110,
    height: 3.5,
    borderRadius: 999,
    backgroundColor: '#EA580C',
    marginTop: 8,
    marginBottom: 12,
  },
  welcomeTagline: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  welcomeHeroWrap: {
    width: '100%',
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
  },
  welcomeHeroImg: { width: '92%', height: '100%', borderRadius: 20 },
  welcomeTrustRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    paddingVertical: 8,
    marginBottom: 10,
  },
  welcomeTrustItem: { alignItems: 'center', flex: 1, gap: 6 },
  welcomeTrustIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeTrustLabel: {
    color: '#F3F4F6',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 15,
  },
  welcomeCtaGroup: { width: '100%', gap: 12, marginTop: 4 },
  welcomePrimaryBtn: {
    width: '100%',
    height: 52,
    borderRadius: 999,
    backgroundColor: '#F59E0B',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  welcomePrimaryText: { color: '#111827', fontSize: 16, fontWeight: '800' },
  welcomeSecondaryBtn: {
    width: '100%',
    height: 50,
    borderRadius: 999,
    borderWidth: 1.4,
    borderColor: 'rgba(255,255,255,0.48)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeSecondaryText: { color: '#FFFFFF', fontSize: 15.5, fontWeight: '700' },
  safe: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  container: { padding: 20, paddingBottom: 40 },
  header: {
    backgroundColor: '#000000',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    marginBottom: 22,
  },
  logoFrame: {
    width: 150,
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  logoImage: {
    width: 148,
    height: 64,
  },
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
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  choicePill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  choicePillActive: {
    backgroundColor: '#FFF7ED',
    borderColor: COLORS.quickOrange,
  },
  choicePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.slate,
  },
  choicePillTextActive: {
    color: COLORS.quickOrange,
  },
  docList: { gap: 8 },
  docBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: '#F8FAFC',
  },
  docBtnDone: {
    borderStyle: 'solid',
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  docBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.graphite,
  },
  wizardStepsRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  wizardStepPill: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  wizardStepActive: {
    backgroundColor: '#FFF7ED',
    borderColor: COLORS.quickOrange,
  },
  wizardStepTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.slate },
  wizardStepTxtActive: { color: COLORS.quickOrange, fontWeight: '900' },
  riderPhotoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 14,
    padding: 10,
    marginBottom: 4,
  },
  riderPhotoBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.quickOrange,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  riderPhotoPreview: { width: 56, height: 56 },
  photoHint: { fontSize: 11, color: COLORS.slate, fontWeight: '600' },
  stepActionsRow: { flexDirection: 'row', gap: 10, marginTop: 18, alignItems: 'center' },
  stepBackBtn: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8FAFC',
  },
  stepBackTxt: { fontSize: 13.5, fontWeight: '800', color: COLORS.graphite },
  securityNote: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  securityText: { fontSize: 11, color: COLORS.slate, fontWeight: '600' },
});
