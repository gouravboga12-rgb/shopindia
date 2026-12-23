import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { detectCurrentLocationWithMapbox } from '../../lib/mapbox';
import { Store, Eye, EyeOff, Loader2, MapPin, Navigation, Upload, CheckCircle2, ShieldCheck, ArrowLeft, ArrowRight, Camera, Search } from 'lucide-react';
import { ForgotPasswordModal } from '../../components/auth/ForgotPasswordModal';

export const VendorLogin: React.FC<{ initialRegister?: boolean }> = ({ initialRegister = false }) => {
  const { login } = useAuth();
  const [isRegister, setIsRegister] = useState(initialRegister);
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  // Form states
  const [email, setEmail] = useState(initialRegister ? '' : 'vendor@demo.in');
  const [password, setPassword] = useState(initialRegister ? '' : 'Vendor@1234');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [supportsQuick] = useState<boolean>(true);
  const [category, setCategory] = useState<string>('grocery');
  const [detectingGps, setDetectingGps] = useState(false);
  const [addressQuery, setAddressQuery] = useState('');
  const [addressResults, setAddressResults] = useState<any[]>([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const skipNextSearchRef = useRef(false);

  // KYC Document states
  const [aadhaarUrl, setAadhaarUrl] = useState('');
  const [aadhaarUploading, setAadhaarUploading] = useState(false);
  const [aadhaarFileName, setAadhaarFileName] = useState('');

  const [businessProofUrl, setBusinessProofUrl] = useState('');
  const [businessProofUploading, setBusinessProofUploading] = useState(false);
  const [businessProofFileName, setBusinessProofFileName] = useState('');

  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [profilePhotoUploading, setProfilePhotoUploading] = useState(false);
  const [profilePhotoFileName, setProfilePhotoFileName] = useState('');

  // Email OTP Verification states
  const [emailOtp, setEmailOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState('');

  const handleUploadDoc = async (file: File, docType: 'aadhaar' | 'business_proof' | 'profile_photo') => {
    if (docType === 'profile_photo' && !file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPG, PNG, WebP) for your profile photo.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('docType', docType);

    if (docType === 'aadhaar') {
      setAadhaarUploading(true);
      setAadhaarFileName(file.name);
    } else if (docType === 'business_proof') {
      setBusinessProofUploading(true);
      setBusinessProofFileName(file.name);
    } else {
      setProfilePhotoUploading(true);
      setProfilePhotoFileName(file.name);
    }

    try {
      const res = await fetch('/api/vendor/auth/upload-doc', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      if (docType === 'aadhaar') {
        setAadhaarUrl(data.url);
      } else if (docType === 'business_proof') {
        setBusinessProofUrl(data.url);
      } else {
        setProfilePhotoUrl(data.url);
      }
    } catch (err: any) {
      const label = docType === 'aadhaar' ? 'Aadhaar' : docType === 'business_proof' ? 'Business Proof' : 'Profile Photo';
      setError(`Failed to upload ${label}: ${err.message}`);
      if (docType === 'aadhaar') setAadhaarFileName('');
      else if (docType === 'business_proof') setBusinessProofFileName('');
      else setProfilePhotoFileName('');
    } finally {
      if (docType === 'aadhaar') setAadhaarUploading(false);
      else if (docType === 'business_proof') setBusinessProofUploading(false);
      else setProfilePhotoUploading(false);
    }
  };

  const handleDetectGps = async () => {
    setError('');
    setDetectingGps(true);
    try {
      const geo = await detectCurrentLocationWithMapbox();
      const roundedLat = Math.round(geo.latitude * 1000000) / 1000000;
      const roundedLng = Math.round(geo.longitude * 1000000) / 1000000;
      setLat(roundedLat);
      setLng(roundedLng);
      const roadPart = [geo.houseNumber, geo.road].filter(Boolean).join(' ');
      const areaParts = [geo.colony, geo.neighborhood, geo.village, geo.mandal].filter(Boolean);
      const detectedStreet = [roadPart, ...areaParts].filter(Boolean).join(', ') || geo.line1 || '';
      if (detectedStreet) setStreet(detectedStreet);
      if (geo.city || geo.district) setCity(geo.city || geo.district || '');
      if (geo.state) setState(geo.state);
      if (geo.pincode) setPincode(geo.pincode);
    } catch (err: any) {
      setError(err?.message || 'Unable to detect location. Please enter your city and pincode manually.');
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSearchAddress = (queryText: string) => {
    setAddressQuery(queryText);
    if (queryText.trim().length < 3) {
      setAddressResults([]);
      setSearchingAddress(false);
    }
  };

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }
    const q = addressQuery.trim();
    if (q.length < 3) {
      setAddressResults([]);
      setSearchingAddress(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingAddress(true);
      try {
        const res: any = await api.get(
          `/api/tracking/search-address?q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        if (!cancelled) {
          setAddressResults(Array.isArray(res?.results) ? res.results : []);
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') {
          setAddressResults([]);
        }
      } finally {
        if (!cancelled) setSearchingAddress(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressQuery]);

  const handleSelectSearchAddress = (item: any) => {
    if (item.latitude != null) setLat(Math.round(Number(item.latitude) * 1000000) / 1000000);
    if (item.longitude != null) setLng(Math.round(Number(item.longitude) * 1000000) / 1000000);
    const streetText = [item.line1, item.line2].filter(Boolean).join(', ') || item.formattedAddress || '';
    if (streetText) setStreet(streetText);
    if (item.city || item.district) setCity(item.city || item.district || '');
    if (item.state) setState(item.state);
    if (item.pincode) setPincode(item.pincode);
    skipNextSearchRef.current = true;
    setAddressResults([]);
    setAddressQuery(item.formattedAddress || streetText);
    setError('');
  };

  const validateStepOne = (): boolean => {
    if (!name.trim()) {
      setError('Please enter your full name.');
      return false;
    }
    if (!phone.trim() || phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit phone number.');
      return false;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return false;
    }
    if (!password.trim() || password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return false;
    }
    if (!businessName.trim()) {
      setError('Please enter your Business / Store Name.');
      return false;
    }
    return true;
  };

  const handleSendVendorOtp = async () => {
    setError('');
    setSuccess('');
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid Email Address first.');
      return;
    }
    setOtpSending(true);
    try {
      const res = await api.post<any>('/api/vendor/auth/send-otp', { email: email.trim(), name: name.trim() });
      setOtpSent(true);
      setOtpVerified(false);
      setVerificationToken('');
      setSuccess(res.devOtp ? `OTP sent to ${email.trim()} (Dev OTP: ${res.devOtp})` : `6-digit verification OTP sent to ${email.trim()}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to send verification OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyVendorOtp = async () => {
    setError('');
    if (emailOtp.trim().length !== 6) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await api.post<any>('/api/vendor/auth/verify-otp', { email: email.trim(), otp: emailOtp.trim() });
      setOtpVerified(true);
      setVerificationToken(res.verificationToken || '');
      setSuccess('Email verified! You can now continue.');
    } catch (err: any) {
      setError(err.message || 'Invalid OTP code.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleNextStep = () => {
    setError('');
    setSuccess('');
    if (!validateStepOne()) return;
    if (!otpVerified) {
      setError('Please verify your Email Address with the 6-digit OTP before continuing.');
      return;
    }
    setRegisterStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (isRegister && registerStep === 1) {
      handleNextStep();
      return;
    }

    setLoading(true);

    try {
      if (isRegister) {
        if (!street.trim() || !city.trim() || !/^\d{6}$/.test(pincode.trim())) {
          setError('Please provide your store street address, city, and a valid 6-digit pincode.');
          setLoading(false);
          return;
        }
        if (!aadhaarUrl) {
          setError('Aadhaar Card document upload is mandatory for verification.');
          setLoading(false);
          return;
        }

        // FR-02.1 Vendor registration with store location & KYC docs
        const res = await api.post<any>('/api/vendor/auth/register', {
          name, email, phone, password, businessName, gstNumber, panNumber,
          street, city, state, pincode, lat, lng,
          deliveryRadiusKm: 6, // Max 6 km radius in background
          supportsQuick, category,
          aadhaarUrl, businessProofUrl,
          profilePhotoUrl: profilePhotoUrl || undefined,
          otp: emailOtp.trim() || undefined,
          verificationToken: verificationToken || undefined,
        });
        setSuccess(res.message || 'Registration submitted! Please wait for admin approval.');
        setRegisterStep(1);
        setIsRegister(false);
      } else {
        // Vendor Login
        const res = await api.post<{ token: string; user: any }>('/api/vendor/auth/login', { email, password });
        login(res.token, res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-lg">
        {/* Header */}
        <div className="text-center mb-6 sm:mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-500 text-white shadow-lg mb-3 sm:mb-4">
            <Store className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 font-heading">ShopIndia Vendor Portal</h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-1">Manage your store, products, and orders</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl p-5 sm:p-8 border border-gray-100">
          <div className="flex border-b border-gray-200 mb-6">
            <button
              type="button"
              onClick={() => {
                setIsRegister(false);
                setRegisterStep(1);
                setError('');
                setSuccess('');
                if (!email && !password) {
                  setEmail('vendor@demo.in');
                  setPassword('Vendor@1234');
                }
              }}
              className={`flex-1 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-all cursor-pointer ${
                !isRegister ? 'border-emerald-500 text-emerald-600' : 'border-transparent text-gray-400 hover:text-gray-600'
              }`}
            >
              Vendor Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRegister(true);
                setRegisterStep(1);
                setError('');
                setSuccess('');
                if (email === 'vendor@demo.in') {
                  setEmail('');
                  setPassword('');
                }
              }}
              className={`flex-1 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-all cursor-pointer ${
                isRegister ? 'border-emerald-500 text-emerald-600' : 'border-transparent text-gray-400 hover:text-gray-600'
              }`}
            >
              Register as Vendor
            </button>
          </div>

          {isRegister && (
            <div className="mb-5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-gray-500">
                <span>Step {registerStep} of 2</span>
                <span className="text-emerald-600">
                  {registerStep === 1 ? 'Account & Business Details' : 'Store Location & KYC'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setError(''); setRegisterStep(1); }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left flex items-center gap-2 ${
                    registerStep === 1
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800 shadow-2xs'
                      : 'bg-emerald-50/40 border-emerald-200 text-emerald-700'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="truncate">Account &amp; Store</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextStep}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left flex items-center gap-2 ${
                    registerStep === 2
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800 shadow-2xs'
                      : 'bg-gray-50 border-gray-200 text-gray-500 hover:border-gray-300'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                      registerStep === 2 ? 'bg-emerald-600 text-white' : 'bg-gray-300 text-gray-700'
                    }`}
                  >
                    2
                  </span>
                  <span className="truncate">Location &amp; KYC</span>
                </button>
              </div>
            </div>
          )}

          {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs sm:text-sm">{error}</div>}
          {success && <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs sm:text-sm">{success}</div>}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && registerStep === 1 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Your Name *</label>
                    <input required value={name} onChange={e => setName(e.target.value)} placeholder="Full name" className="w-full px-3 py-2.5 border rounded-xl text-base sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">Phone *</label>
                    <input required value={phone} onChange={e => setPhone(e.target.value)} placeholder="10-digit mobile" className="w-full px-3 py-2.5 border rounded-xl text-base sm:text-sm" />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">Email Address *</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={e => {
                        setEmail(e.target.value);
                        setOtpSent(false);
                        setOtpVerified(false);
                        setVerificationToken('');
                      }}
                      placeholder="store@example.com"
                      className="flex-1 min-w-0 px-4 py-2.5 border rounded-xl text-base sm:text-sm"
                    />
                    <button
                      type="button"
                      disabled={otpSending || otpVerified}
                      onClick={handleSendVendorOtp}
                      className={`px-3 py-2.5 sm:py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer shrink-0 ${
                        otpVerified
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : 'bg-gray-900 hover:bg-gray-800 text-white'
                      }`}
                    >
                      {otpVerified ? '✓ Verified' : otpSending ? 'Sending...' : otpSent ? 'Resend OTP' : 'Send OTP'}
                    </button>
                  </div>
                  {otpSent && !otpVerified && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={emailOtp}
                        onChange={e => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit email OTP"
                        className="flex-1 min-w-0 px-3 py-2 border border-emerald-300 rounded-xl text-sm font-mono font-bold tracking-widest"
                      />
                      <button
                        type="button"
                        disabled={otpVerifying}
                        onClick={handleVerifyVendorOtp}
                        className="px-4 py-2.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        {otpVerifying ? 'Checking...' : 'Verify OTP'}
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Create Password *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full px-4 py-2.5 pr-10 border rounded-xl text-base sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Business / Store Name *</label>
                  <input required value={businessName} onChange={e => setBusinessName(e.target.value)} placeholder="e.g. Sri Sai Electronics" className="w-full px-4 py-2.5 border rounded-xl text-base sm:text-sm" />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Primary Store Category *</label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full px-3 py-2.5 border rounded-xl text-base sm:text-sm bg-white"
                  >
                    <option value="grocery">Grocery &amp; Essentials (Quick Store)</option>
                    <option value="electronics">Electronics &amp; Retail (ShopIndia)</option>
                    <option value="eyewear">Eyewear &amp; Optical (Services Store)</option>
                    <option value="food">Restaurant &amp; Food Express</option>
                    <option value="pharmacy">Pharmacy &amp; Wellness</option>
                    <option value="services">Home &amp; Technician Services</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">GST Number</label>
                    <input value={gstNumber} onChange={e => setGstNumber(e.target.value)} placeholder="Optional" className="w-full px-3 py-2.5 border rounded-xl text-base sm:text-sm uppercase" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 mb-1">PAN Number</label>
                    <input value={panNumber} onChange={e => setPanNumber(e.target.value)} placeholder="Optional" className="w-full px-3 py-2.5 border rounded-xl text-base sm:text-sm uppercase" />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full py-3 bg-[#10B981] text-white rounded-xl font-semibold text-sm hover:bg-[#059669] flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer"
                >
                  <span>Next: Location &amp; KYC</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}

            {isRegister && registerStep === 2 && (
              <>
                {/* Physical Store Location & GPS Section */}
                <div className="p-3.5 bg-gray-50 border border-gray-200/80 rounded-2xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                      Physical Store Location
                    </span>
                    <button
                      type="button"
                      onClick={handleDetectGps}
                      disabled={detectingGps}
                      className="text-[11px] font-bold text-emerald-700 bg-emerald-100/80 hover:bg-emerald-200/80 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Navigation className={`w-3 h-3 ${detectingGps ? 'animate-spin' : ''}`} />
                      <span>{detectingGps ? 'Locating...' : 'Auto-Detect GPS'}</span>
                    </button>
                  </div>

                  <div className="relative">
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">Search Store Address / Area</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={addressQuery}
                        onChange={e => handleSearchAddress(e.target.value)}
                        placeholder="Search area, street, landmark, or pincode..."
                        className="w-full pl-8 pr-8 py-2 border rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-400"
                      />
                      {searchingAddress && (
                        <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                    {addressResults.length > 0 && (
                      <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg max-h-48 overflow-y-auto divide-y divide-gray-100">
                        {addressResults.map((item, idx) => (
                          <button
                            key={`${item.latitude}-${item.longitude}-${idx}`}
                            type="button"
                            onClick={() => handleSelectSearchAddress(item)}
                            className="w-full text-left px-3 py-2 hover:bg-emerald-50 transition-colors cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-gray-800 truncate">
                              {item.area || item.line1 || item.city || item.formattedAddress}
                            </div>
                            <div className="text-[10.5px] text-gray-500 truncate">
                              {item.formattedAddress || [item.city, item.state, item.pincode].filter(Boolean).join(', ')}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">Store / Building Address *</label>
                    <input
                      required
                      value={street}
                      onChange={e => setStreet(e.target.value)}
                      placeholder="Shop #, Street name, Landmark..."
                      className="w-full px-3 py-2 border rounded-xl text-xs bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">City / Town *</label>
                      <input
                        required
                        value={city}
                        onChange={e => setCity(e.target.value)}
                        placeholder="e.g. Hyderabad"
                        className="w-full px-3 py-2 border rounded-xl text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">State</label>
                      <input
                        value={state}
                        onChange={e => setState(e.target.value)}
                        placeholder="e.g. Telangana"
                        className="w-full px-3 py-2 border rounded-xl text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">Pincode *</label>
                      <input
                        required
                        value={pincode}
                        onChange={e => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="e.g. 500081"
                        className="w-full px-3 py-2 border rounded-xl text-xs bg-white font-mono"
                      />
                    </div>
                  </div>

                  {lat != null && lng != null && (
                    <div className="text-[10.5px] font-mono text-emerald-700 bg-emerald-50 px-2 py-1 rounded border border-emerald-200 flex items-center justify-between">
                      <span>Store GPS: {lat.toFixed(4)}°N, {lng.toFixed(4)}°E</span>
                      <span className="font-bold">✓ Geo-Pinned</span>
                    </div>
                  )}
                </div>

                {/* KYC & Business Documents Upload Section */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      KYC &amp; Business Verification Documents
                    </span>
                  </div>

                  {/* 1. Vendor Profile / Store Photo (Optional) */}
                  <div className="p-3 bg-white rounded-xl border border-gray-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Profile / Store Photo</span>
                        <span className="text-gray-400 font-normal">(Optional)</span>
                      </label>
                      {profilePhotoUrl && (
                        <span className="text-[10.5px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-gray-500">
                      Clear photo of store owner or storefront for Admin &amp; Regional verification
                    </p>
                    <div className="flex items-center gap-3 pt-1">
                      {profilePhotoUrl ? (
                        <img
                          src={profilePhotoUrl}
                          alt="Vendor profile preview"
                          className="w-12 h-12 rounded-xl object-cover border border-emerald-200 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-gray-100 border border-dashed border-gray-300 flex items-center justify-center text-gray-400 shrink-0">
                          <Camera className="w-5 h-5" />
                        </div>
                      )}
                      <div className="flex flex-col gap-1 min-w-0">
                        <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold transition-colors w-fit">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{profilePhotoUploading ? 'Uploading...' : profilePhotoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={profilePhotoUploading}
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) handleUploadDoc(file, 'profile_photo');
                            }}
                          />
                        </label>
                        <span className="text-[11px] text-gray-500 truncate max-w-[200px]">
                          {profilePhotoFileName || (profilePhotoUrl ? 'Photo Attached' : 'JPG, PNG, WebP (Optional)')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Aadhaar Card (Mandatory) */}
                  <div className="p-3 bg-white rounded-xl border border-gray-200 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-gray-800 flex items-center gap-1">
                        Aadhaar Card <span className="text-red-500">* (Mandatory)</span>
                      </label>
                      {aadhaarUrl && (
                        <span className="text-[10.5px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-gray-500">
                      Upload front &amp; back scan or clear photo of Aadhaar Card (PDF, JPG, PNG)
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold transition-colors shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{aadhaarUploading ? 'Uploading...' : aadhaarUrl ? 'Change File' : 'Select File'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={aadhaarUploading}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'aadhaar');
                          }}
                        />
                      </label>
                      <span className="text-xs text-gray-600 truncate min-w-0 max-w-full sm:max-w-[200px]">
                        {aadhaarFileName || (aadhaarUrl ? 'Aadhaar Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>

                  {/* 2. Business Proof / Registration (Optional) */}
                  <div className="p-3 bg-white rounded-xl border border-gray-200 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-gray-800 flex items-center gap-1">
                        Business Registration / Proof <span className="text-gray-400 font-normal">(Optional)</span>
                      </label>
                      {businessProofUrl && (
                        <span className="text-[10.5px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-gray-500">
                      Shop establishment certificate, Trade License, FSSAI, or GST certificate
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold transition-colors shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{businessProofUploading ? 'Uploading...' : businessProofUrl ? 'Change File' : 'Select File'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={businessProofUploading}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'business_proof');
                          }}
                        />
                      </label>
                      <span className="text-xs text-gray-600 truncate min-w-0 max-w-full sm:max-w-[200px]">
                        {businessProofFileName || (businessProofUrl ? 'Document Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => { setError(''); setRegisterStep(1); }}
                    className="px-4 shrink-0 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-semibold text-sm flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <button
                    type="submit"
                    disabled={loading || aadhaarUploading || businessProofUploading || profilePhotoUploading}
                    className="flex-1 py-3 bg-[#10B981] text-white rounded-xl font-semibold text-sm hover:bg-[#059669] flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit Application'}
                  </button>
                </div>
              </>
            )}

            {!isRegister && (
              <>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Email Address *</label>
                  <input type="email" required value={email} onChange={e => setEmail(e.target.value)} className="w-full px-4 py-2.5 border rounded-xl text-base sm:text-sm" />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-gray-700">Password *</label>
                    <button
                      type="button"
                      onClick={() => setShowForgot(true)}
                      className="text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      className="w-full px-4 py-2.5 pr-10 border rounded-xl text-base sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 bg-[#10B981] text-white rounded-xl font-semibold text-sm hover:bg-[#059669] flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-60"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Vendor Sign In'}
                </button>
              </>
            )}
          </form>
        </div>
      </div>

      <ForgotPasswordModal
        isOpen={showForgot}
        onClose={() => setShowForgot(false)}
        initialEmail={email}
      />
    </div>
  );
};
