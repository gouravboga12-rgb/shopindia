import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import {
  Bike,
  ShieldCheck,
  MapPin,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Check,
  Upload,
  Camera,
  User,
  ArrowLeft,
  ArrowRight,
  Trash2,
} from 'lucide-react';
import { detectCurrentLocationWithMapbox, type GeocodedAddress } from '../../lib/mapbox';
import { ForgotPasswordModal } from '../../components/auth/ForgotPasswordModal';
import {
  PARTNER_SKILLS,
  PARTNER_TYPES,
  type PartnerType,
} from '../../data/partnerSkills';

interface RiderLoginProps {
  initialRegister?: boolean;
  initialPartnerType?: PartnerType;
}

export const RiderLogin: React.FC<RiderLoginProps> = ({
  initialRegister = false,
  initialPartnerType = 'delivery',
}) => {
  const { login } = useAuth();
  const [isRegister, setIsRegister] = useState(initialRegister);
  const [registerStep, setRegisterStep] = useState<1 | 2>(1);
  const [emailOtp, setEmailOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [detectedDetails, setDetectedDetails] = useState<GeocodedAddress | null>(null);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  // Form states
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    name: '',
    phone: '',
    partnerType: initialPartnerType,
    skills: [] as string[],
    experienceYears: 1,
    vehicleType: 'bike',
    vehicleNumber: '',
    licenseNumber: '',
    licenseUrl: '',
    aadhaarNumber: '',
    aadhaarUrl: '',
    panNumber: '',
    panUrl: '',
    rcUrl: '',
    photoUrl: '',
    address: '',
    currentLat: undefined as number | undefined,
    currentLng: undefined as number | undefined,
    serviceRadiusKm: 25,
  });

  const [uploadingDoc, setUploadingDoc] = useState<{ [key: string]: boolean }>({});
  const [docFileNames, setDocFileNames] = useState<{ [key: string]: string }>({});

  const handleUploadDoc = async (file: File, docType: 'rc' | 'aadhaar' | 'pan' | 'license' | 'profile_photo') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('docType', docType);
    setUploadingDoc(prev => ({ ...prev, [docType]: true }));
    setDocFileNames(prev => ({ ...prev, [docType]: file.name }));
    setError(null);

    try {
      const res = await fetch('/api/rider/auth/upload-doc', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      const urlKey =
        docType === 'rc'
          ? 'rcUrl'
          : docType === 'aadhaar'
          ? 'aadhaarUrl'
          : docType === 'pan'
          ? 'panUrl'
          : docType === 'profile_photo'
          ? 'photoUrl'
          : 'licenseUrl';
      setFormData(prev => ({ ...prev, [urlKey]: data.url }));
    } catch (err: any) {
      setError(`Failed to upload ${docType.replace('_', ' ').toUpperCase()}: ${err.message}`);
      setDocFileNames(prev => ({ ...prev, [docType]: '' }));
    } finally {
      setUploadingDoc(prev => ({ ...prev, [docType]: false }));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handlePartnerTypeSelect = (type: PartnerType) => {
    setFormData((prev) => ({
      ...prev,
      partnerType: type,
    }));
  };

  const toggleSkill = (skillId: string) => {
    setFormData((prev) => {
      const exists = prev.skills.includes(skillId);
      const nextSkills = exists
        ? prev.skills.filter((s) => s !== skillId)
        : [...prev.skills, skillId];
      return { ...prev, skills: nextSkills };
    });
  };

  const [dynamicCategories, setDynamicCategories] = useState<Array<{ id: string; name: string; vertical?: string }>>([]);

  useEffect(() => {
    let active = true;
    api.get<any>('/api/categories?vertical=services&activeOnly=true')
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res?.categories || [];
        setDynamicCategories(list);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const homeSkills = useMemo(() => {
    if (dynamicCategories.length > 0) {
      return dynamicCategories
        .filter((c) => {
          const v = String(c.vertical || '').toLowerCase();
          const n = String(c.name || '').toLowerCase();
          return (
            v !== 'services_vehicle' &&
            !n.includes('car') &&
            !n.includes('bike') &&
            !n.includes('vehicle') &&
            !n.includes('towing') &&
            !n.includes('battery')
          );
        })
        .map((c) => ({ id: c.id, name: c.name, icon: '🛠️' }));
    }
    return PARTNER_SKILLS.filter((s) => s.category === 'home');
  }, [dynamicCategories]);

  const vehicleSkills = useMemo(() => {
    if (dynamicCategories.length > 0) {
      return dynamicCategories
        .filter((c) => {
          const v = String(c.vertical || '').toLowerCase();
          const n = String(c.name || '').toLowerCase();
          return (
            v === 'services_vehicle' ||
            n.includes('car') ||
            n.includes('bike') ||
            n.includes('vehicle') ||
            n.includes('towing') ||
            n.includes('battery')
          );
        })
        .map((c) => ({ id: c.id, name: c.name, icon: '🚗' }));
    }
    return PARTNER_SKILLS.filter((s) => s.category === 'vehicle');
  }, [dynamicCategories]);

  const handleSelectAllCategory = (category: 'home' | 'vehicle') => {
    const categorySkills = (category === 'home' ? homeSkills : vehicleSkills).map((s) => s.id);
    setFormData((prev) => {
      const allSelected = categorySkills.length > 0 && categorySkills.every((id) => prev.skills.includes(id));
      let nextSkills: string[];
      if (allSelected) {
        nextSkills = prev.skills.filter((id) => !categorySkills.includes(id));
      } else {
        nextSkills = Array.from(new Set([...prev.skills, ...categorySkills]));
      }
      return { ...prev, skills: nextSkills };
    });
  };

  const handleDetectLocation = async () => {
    setIsDetectingLocation(true);
    setError(null);
    try {
      const geocoded = await detectCurrentLocationWithMapbox();
      setDetectedDetails(geocoded);

      setFormData((prev) => ({
        ...prev,
        address: geocoded.fullAddress,
        currentLat: geocoded.latitude,
        currentLng: geocoded.longitude,
      }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not detect your GPS location.');
    } finally {
      setIsDetectingLocation(false);
    }
  };

  const validateStepOne = (): string | null => {
    if (
      (formData.partnerType === 'service' || formData.partnerType === 'both') &&
      formData.skills.length === 0
    ) {
      return 'Please select at least one service skill to register as a service partner.';
    }
    if (!formData.name.trim()) return 'Please enter your full legal name.';
    if (formData.phone.replace(/\D/g, '').length < 10) {
      return 'Please enter a valid 10-digit WhatsApp mobile number.';
    }
    if (!formData.email.trim() || !/@/.test(formData.email)) {
      return 'Please enter a valid email address.';
    }
    if (!otpVerified) {
      return 'Please verify your email address via 6-digit OTP before continuing.';
    }
    if (!formData.password || formData.password.length < 6) {
      return 'Please create a password of at least 6 characters.';
    }
    return null;
  };

  const handleNextStep = () => {
    setError(null);
    const stepErr = validateStepOne();
    if (stepErr) {
      setError(stepErr);
      return;
    }
    setRegisterStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (isRegister && registerStep === 1) {
      handleNextStep();
      return;
    }

    setLoading(true);

    try {
      if (isRegister) {
        const stepErr = validateStepOne();
        if (stepErr) {
          setRegisterStep(1);
          throw new Error(stepErr);
        }

        // Vehicle RC is mandatory for delivery or vehicle partners
        if (!formData.rcUrl) {
          throw new Error('Vehicle RC (Registration Certificate) document upload is mandatory.');
        }

        // Aadhaar Card is mandatory
        if (!formData.aadhaarUrl) {
          throw new Error('Aadhaar Card document upload is mandatory for identity verification.');
        }

        const res = await fetch('/api/rider/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            otp: emailOtp.trim() || undefined,
            verificationToken: verificationToken || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Registration failed');

        setSuccessMsg('Registration submitted! You can now log into your dashboard to start receiving dispatches.');
        setTimeout(() => {
          setIsRegister(false);
          setRegisterStep(1);
          setSuccessMsg(null);
        }, 2000);
      } else {
        // Login
        const res = await fetch('/api/rider/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: formData.email,
            password: formData.password,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Login failed');

        login(data.token, data.user);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-8 text-slate-800">
      <div className="w-full max-w-xl bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
        
        {/* Glow Accent */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-1 bg-gradient-to-r from-orange-500 to-amber-500 rounded-full blur-sm" />

        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto mb-3 bg-gradient-to-tr from-orange-500 to-amber-500 rounded-2xl flex items-center justify-center text-white shadow-md shadow-orange-500/20">
            <Bike className="w-7 h-7" />
          </div>
          <h2 className="text-2xl font-black tracking-tight text-slate-900">
            {isRegister ? 'Partner Onboarding (Delivery & Services)' : 'Partner Dispatch Portal'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {isRegister
              ? 'Join ShopIndia as a Quick-Commerce Delivery or Doorstep Service Partner'
              : 'Sign in to access your radar feed, active bookings, and wallet earnings'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {isRegister && (
          <div className="mb-5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span>Step {registerStep} of 2</span>
              <span className="text-orange-600">
                {registerStep === 1 ? 'Role, Account & Location' : 'Photo, Vehicle & KYC'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRegisterStep(1);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left flex items-center gap-2 ${
                  registerStep === 1
                    ? 'bg-orange-50 border-orange-400 text-orange-900 shadow-2xs'
                    : 'bg-orange-50/40 border-orange-200 text-orange-700'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="truncate">Role &amp; Account</span>
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer text-left flex items-center gap-2 ${
                  registerStep === 2
                    ? 'bg-orange-50 border-orange-400 text-orange-900 shadow-2xs'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                    registerStep === 2 ? 'bg-orange-500 text-white' : 'bg-slate-300 text-slate-700'
                  }`}
                >
                  2
                </span>
                <span className="truncate">Photo &amp; KYC</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
          {/* STEP 1: Partner Specialization, Skills, Account & Base Location */}
          {isRegister && registerStep === 1 && (
            <div className="space-y-2 pb-2">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                1. Choose Partner Specialization
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PARTNER_TYPES.map((type) => {
                  const isSelected = formData.partnerType === type.id;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => handlePartnerTypeSelect(type.id)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer relative flex flex-col justify-between ${
                        isSelected
                          ? 'bg-orange-50 border-orange-500 text-slate-900 shadow-2xs'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-orange-200'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xl">{type.icon}</span>
                          {isSelected && (
                            <span className="w-4 h-4 rounded-full bg-orange-500 text-white flex items-center justify-center text-[10px] font-black">
                              ✓
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-xs text-slate-900 leading-tight">{type.label}</div>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1 leading-snug">{type.sublabel}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Multi-Select Service Skills (When service or both is selected) */}
          {isRegister && registerStep === 1 && (formData.partnerType === 'service' || formData.partnerType === 'both') && (
            <div className="space-y-4 p-4 bg-orange-50/40 border border-orange-200 rounded-2xl animate-in fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div>
                  <label className="text-xs font-bold text-orange-700 flex items-center gap-1.5 uppercase tracking-wider">
                    <Sparkles className="w-3.5 h-3.5" />
                    2. Select Your Service Skills (Multiple Allowed)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Pick all services you can professionally deliver at customers&apos; doorsteps
                  </p>
                </div>
                <span className="self-start sm:self-auto text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  {formData.skills.length} Selected
                </span>
              </div>

              {/* Home Services Group */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">🏠 Home & Appliance Services</span>
                  <button
                    type="button"
                    onClick={() => handleSelectAllCategory('home')}
                    className="text-[11px] text-orange-600 hover:underline font-bold cursor-pointer"
                  >
                    Toggle All
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {homeSkills.map((skill) => {
                    const isChecked = formData.skills.includes(skill.id);
                    return (
                      <button
                        key={skill.id}
                        type="button"
                        onClick={() => toggleSkill(skill.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isChecked
                            ? 'bg-orange-50 border-orange-500 text-orange-950 font-bold shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-base">{skill.icon}</span>
                          <span className="line-clamp-1">{skill.name}</span>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                            isChecked
                              ? 'bg-orange-500 border-orange-500 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Vehicle Services Group */}
              <div className="space-y-2 pt-2 border-t border-orange-200/60">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">🚗 Vehicle Care & Roadside Assistance</span>
                  <button
                    type="button"
                    onClick={() => handleSelectAllCategory('vehicle')}
                    className="text-[11px] text-orange-600 hover:underline font-bold cursor-pointer"
                  >
                    Toggle All
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {vehicleSkills.map((skill) => {
                    const isChecked = formData.skills.includes(skill.id);
                    return (
                      <button
                        key={skill.id}
                        type="button"
                        onClick={() => toggleSkill(skill.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isChecked
                            ? 'bg-orange-50 border-orange-500 text-orange-950 font-bold shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-base">{skill.icon}</span>
                          <span className="line-clamp-1">{skill.name}</span>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                            isChecked
                              ? 'bg-orange-500 border-orange-500 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Experience Years */}
              <div className="pt-2 border-t border-orange-200/60">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Professional Experience
                </label>
                <select
                  name="experienceYears"
                  value={formData.experienceYears}
                  onChange={handleChange}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-orange-500 cursor-pointer"
                >
                  <option value={1}>1 Year of Field Experience</option>
                  <option value={2}>2 Years of Experience</option>
                  <option value={3}>3 - 5 Years (Experienced Technician)</option>
                  <option value={6}>6 - 10 Years (Senior Specialist)</option>
                  <option value={11}>10+ Years (Master Technician)</option>
                </select>
              </div>
            </div>
          )}

          {isRegister && registerStep === 1 && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Legal Name</label>
                <input
                  type="text"
                  name="name"
                  required
                  autoComplete="off"
                  placeholder="e.g. Ramesh Kumar"
                  value={formData.name}
                  onChange={handleChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Phone (WhatsApp)</label>
                <input
                  type="tel"
                  name="phone"
                  required
                  autoComplete="off"
                  placeholder="+91 98765 43210"
                  value={formData.phone}
                  onChange={handleChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                />
              </div>
            </>
          )}

          {/* Email */}
          {(!isRegister || registerStep === 1) && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
              <div className="flex gap-2">
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  placeholder="rider@shopindia.com"
                  value={formData.email}
                  onChange={(e) => {
                    handleChange(e);
                    if (isRegister) {
                      setOtpSent(false);
                      setOtpVerified(false);
                      setVerificationToken('');
                    }
                  }}
                  className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                />
                {isRegister && (
                  <button
                    type="button"
                    disabled={otpSending || otpVerified}
                    onClick={async () => {
                      setError(null);
                      setSuccessMsg(null);
                      if (!formData.email.trim() || !/@/.test(formData.email)) {
                        setError('Enter a valid email address first.');
                        return;
                      }
                      setOtpSending(true);
                      try {
                        const r = await fetch('/api/rider/auth/send-otp', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ email: formData.email.trim(), name: formData.name.trim() }),
                        });
                        const d = await r.json();
                        if (!r.ok) throw new Error(d.error || 'Failed to send OTP');
                        setOtpSent(true);
                        setSuccessMsg(d.devOtp ? `OTP sent (Dev OTP: ${d.devOtp})` : `6-digit OTP sent to ${formData.email.trim()}`);
                      } catch (err: any) {
                        setError(err.message || 'Failed to send OTP');
                      } finally {
                        setOtpSending(false);
                      }
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                      otpVerified
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    {otpVerified ? '✓ Verified' : otpSending ? 'Sending...' : otpSent ? 'Resend OTP' : 'Send OTP'}
                  </button>
                )}
              </div>
              {isRegister && otpSent && !otpVerified && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit email OTP"
                    className="flex-1 bg-white border border-orange-300 rounded-xl px-3.5 py-2 text-sm font-mono font-bold tracking-widest"
                  />
                  <button
                    type="button"
                    disabled={otpVerifying}
                    onClick={async () => {
                      setError(null);
                      if (emailOtp.trim().length !== 6) {
                        setError('Enter the 6-digit OTP code.');
                        return;
                      }
                      setOtpVerifying(true);
                      try {
                        const r = await fetch('/api/rider/auth/verify-otp', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ email: formData.email.trim(), otp: emailOtp.trim() }),
                        });
                        const d = await r.json();
                        if (!r.ok) throw new Error(d.error || 'Invalid OTP');
                        setOtpVerified(true);
                        setVerificationToken(d.verificationToken || '');
                        setSuccessMsg('Email verified! Complete Step 1 to proceed.');
                      } catch (err: any) {
                        setError(err.message || 'Invalid OTP');
                      } finally {
                        setOtpVerifying(false);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {otpVerifying ? 'Checking...' : 'Verify OTP'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Password */}
          {(!isRegister || registerStep === 1) && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">Password</label>
                {!isRegister && (
                  <button
                    type="button"
                    onClick={() => setShowForgotPassword(true)}
                    className="text-xs text-orange-600 hover:text-orange-700 hover:underline font-bold cursor-pointer transition-colors"
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  required
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={handleChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white pr-10 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {/* Step 1 Location & Service Radius */}
          {isRegister && registerStep === 1 && (
            <div className="pt-2 space-y-4 border-t border-slate-200">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs font-semibold text-slate-700">Base Station / Address</label>
                  <button
                    type="button"
                    onClick={handleDetectLocation}
                    disabled={isDetectingLocation}
                    className="text-[11px] text-orange-600 hover:text-orange-700 flex items-center gap-1 font-bold disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    <MapPin className={`w-3.5 h-3.5 ${isDetectingLocation ? 'animate-bounce' : ''}`} />
                    <span>{isDetectingLocation ? 'Detecting Location...' : 'Auto-Detect Location (GPS)'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  name="address"
                  placeholder="Road No, Colony/Village, Mandal, District/City, State, Pincode"
                  value={formData.address}
                  onChange={handleChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                />

                {/* Structured Breakdown Card if location detected */}
                {detectedDetails && (
                  <div className="mt-2.5 p-3.5 bg-orange-50/70 border border-orange-200 rounded-xl text-xs space-y-2 animate-in fade-in">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-orange-800 flex items-center gap-1.5 text-[11px]">
                        <MapPin className="w-3.5 h-3.5 text-orange-600" /> Detected Address Details
                      </span>
                      <span className="text-[9px] text-emerald-800 font-bold bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-200">
                        GPS Verified
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-700 pt-1 border-t border-orange-200/60">
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">Road / Street</span>
                        <strong className="text-slate-900 text-[11px]">{detectedDetails.road || 'N/A'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">Colony / Village</span>
                        <strong className="text-slate-900 text-[11px]">
                          {detectedDetails.colony || detectedDetails.village || detectedDetails.neighborhood || 'N/A'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">Mandal</span>
                        <strong className="text-slate-900 text-[11px]">{detectedDetails.mandal || 'N/A'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">District / City</span>
                        <strong className="text-slate-900 text-[11px]">
                          {detectedDetails.district || detectedDetails.city || 'N/A'}
                          {detectedDetails.city && detectedDetails.district && detectedDetails.city !== detectedDetails.district
                            ? ` (${detectedDetails.city})`
                            : ''}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">State</span>
                        <strong className="text-slate-900 text-[11px]">{detectedDetails.state || 'N/A'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px] uppercase font-semibold">PIN Code & Country</span>
                        <strong className="text-orange-700 font-mono text-[11px]">{detectedDetails.pincode || 'N/A'}</strong>
                        <span className="text-slate-500 ml-1">({detectedDetails.country || 'India'})</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Service Radius Slider */}
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Operating Radius</span>
                  <span className="text-orange-600 font-bold">{formData.serviceRadiusKm} km</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="100"
                  step="5"
                  name="serviceRadiusKm"
                  value={formData.serviceRadiusKm}
                  onChange={handleChange}
                  className="w-full accent-orange-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>10 km (Local)</span>
                  <span>50 km (Citywide)</span>
                  <span>100 km (Regional)</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleNextStep}
                className="w-full mt-2 py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm rounded-xl shadow-xs transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Continue to Photo, Vehicle &amp; KYC</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* STEP 2: Profile Photo, Vehicle & KYC Documents */}
          {isRegister && registerStep === 2 && (
            <div className="pt-2 space-y-4 border-t border-slate-200 animate-in fade-in">
              {/* Partner Profile Photo Upload Card */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-full bg-white border-2 border-orange-200 flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                  {formData.photoUrl ? (
                    <img src={formData.photoUrl} alt="Partner Photo" className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-7 h-7 text-slate-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      Partner Profile Photo <span className="text-slate-400 font-normal">(Optional)</span>
                    </span>
                    {formData.photoUrl && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Ready
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">
                    Clear face selfie shown on Admin review, Vendor pickup &amp; Customer tracking
                  </p>
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-xs font-bold transition-colors">
                      <Camera className="w-3.5 h-3.5" />
                      <span>
                        {uploadingDoc['profile_photo']
                          ? 'Uploading...'
                          : formData.photoUrl
                          ? 'Change Photo'
                          : 'Upload Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingDoc['profile_photo']}
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadDoc(file, 'profile_photo');
                        }}
                      />
                    </label>
                    {formData.photoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormData(prev => ({ ...prev, photoUrl: '' }));
                          setDocFileNames(prev => ({ ...prev, profile_photo: '' }));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-600 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  3. Vehicle & Documents (KYC)
                </span>
                {formData.partnerType === 'service' && (
                  <span className="text-[10px] text-slate-500 italic">Vehicle Optional for Technicians</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle Type</label>
                  <select
                    name="vehicleType"
                    value={formData.vehicleType}
                    onChange={handleChange}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                  >
                    <option value="bike">Motorcycle (Bike)</option>
                    <option value="scooter">Electric Scooter</option>
                    <option value="van">Delivery Van</option>
                    <option value="cycle">Bicycle</option>
                    {formData.partnerType === 'service' && <option value="none">No Vehicle / Public Transit</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vehicle Number {formData.partnerType === 'service' ? '(Optional)' : ''}
                  </label>
                  <input
                    type="text"
                    name="vehicleNumber"
                    placeholder="TS 09 AB 1234"
                    value={formData.vehicleNumber}
                    onChange={handleChange}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Driving License (DL) Number {formData.partnerType === 'service' ? '(Optional)' : ''}
                </label>
                <input
                  type="text"
                  name="licenseNumber"
                  placeholder="TS0920230004567"
                  value={formData.licenseNumber}
                  onChange={handleChange}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Aadhaar Number</label>
                  <input
                    type="text"
                    name="aadhaarNumber"
                    placeholder="12-digit UID"
                    value={formData.aadhaarNumber}
                    onChange={handleChange}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PAN Number</label>
                  <input
                    type="text"
                    name="panNumber"
                    placeholder="ABCDE1234F"
                    value={formData.panNumber}
                    onChange={handleChange}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {/* KYC Document Uploads Grid */}
              <div className="p-3.5 bg-orange-50/50 border border-orange-200/80 rounded-2xl space-y-3">
                <span className="text-xs font-bold text-orange-900 uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-orange-600" />
                  Mandatory KYC & Verification Documents
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* 1. Vehicle RC (Mandatory) */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800">
                        Vehicle RC <span className="text-red-500">* (Mandatory)</span>
                      </label>
                      {formData.rcUrl && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500">Registration Certificate of your delivery vehicle</p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingDoc['rc'] ? 'Uploading...' : formData.rcUrl ? 'Change' : 'Upload RC'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={uploadingDoc['rc']}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'rc');
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-slate-600 truncate max-w-[140px]">
                        {docFileNames['rc'] || (formData.rcUrl ? 'RC Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>

                  {/* 2. Aadhaar Card (Mandatory) */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800">
                        Aadhaar Card <span className="text-red-500">* (Mandatory)</span>
                      </label>
                      {formData.aadhaarUrl && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500">Clear photo or scan of front & back Aadhaar</p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingDoc['aadhaar'] ? 'Uploading...' : formData.aadhaarUrl ? 'Change' : 'Upload Aadhaar'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={uploadingDoc['aadhaar']}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'aadhaar');
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-slate-600 truncate max-w-[140px]">
                        {docFileNames['aadhaar'] || (formData.aadhaarUrl ? 'Aadhaar Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>

                  {/* 3. PAN Card (Optional) */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800">
                        PAN Card <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      {formData.panUrl && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500">PAN card copy for direct tax compliance</p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingDoc['pan'] ? 'Uploading...' : formData.panUrl ? 'Change' : 'Upload PAN'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={uploadingDoc['pan']}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'pan');
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-slate-600 truncate max-w-[140px]">
                        {docFileNames['pan'] || (formData.panUrl ? 'PAN Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>

                  {/* 4. Driving License (Optional) */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800">
                        Driving License <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      {formData.licenseUrl && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Uploaded
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-500">Valid motor vehicle driving license</p>
                    <div className="flex items-center gap-2 pt-1">
                      <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingDoc['license'] ? 'Uploading...' : formData.licenseUrl ? 'Change' : 'Upload DL'}</span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          disabled={uploadingDoc['license']}
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) handleUploadDoc(file, 'license');
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-slate-600 truncate max-w-[140px]">
                        {docFileNames['license'] || (formData.licenseUrl ? 'DL Attached' : 'No file chosen')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {(!isRegister || registerStep === 2) && (
            <div className={isRegister ? 'flex items-center gap-2.5 pt-2' : ''}>
              {isRegister && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setRegisterStep(1);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <ShieldCheck className="w-5 h-5" />
                    <span>
                      {isRegister
                        ? formData.partnerType === 'service'
                          ? 'Submit Service Professional Application'
                          : formData.partnerType === 'both'
                          ? 'Submit All-Rounder Application'
                          : 'Submit Delivery Partner Application'
                        : 'Sign In as Fleet Partner'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </form>

        {/* Toggle Login / Register */}
        <div className="mt-6 text-center text-xs text-slate-500">
          {isRegister ? (
            <p>
              Already an approved partner?{' '}
              <button
                type="button"
                onClick={() => {
                  setIsRegister(false);
                  setRegisterStep(1);
                  setError(null);
                }}
                className="text-orange-600 hover:underline font-bold cursor-pointer"
              >
                Sign In
              </button>
            </p>
          ) : (
            <p>
              New delivery or service professional?{' '}
              <button
                type="button"
                onClick={() => {
                  setIsRegister(true);
                  setRegisterStep(1);
                  setError(null);
                }}
                className="text-orange-600 hover:underline font-bold cursor-pointer"
              >
                Apply & Register (KYC)
              </button>
            </p>
          )}
        </div>
      </div>

      {/* Rider OTP Password Reset Modal */}
      <ForgotPasswordModal
        isOpen={showForgotPassword}
        onClose={() => setShowForgotPassword(false)}
        initialEmail={formData.email}
        portalType="rider"
        themeColor="orange"
        title="Delivery Partner Password Reset"
        roleBadge="Delivery Partner"
      />
    </div>
  );
};
