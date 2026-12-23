import React, { useEffect, useState, useRef } from 'react';
import { api } from '../../lib/api';
import { useVendor } from '../context/VendorContext';
import { detectCurrentLocationWithMapbox } from '../../lib/mapbox';
import {
  Store, MapPin, Navigation, Landmark, ShieldCheck,
  Save, AlertTriangle, CheckCircle2, RefreshCw, Zap,
  Compass, Clock, Building2, Phone, Mail, FileText, Power,
  Upload, ExternalLink, Search, Camera, Trash2
} from 'lucide-react';

interface VendorDoc {
  id: string;
  name: string;
  url: string;
  uploadedAt: string;
}

interface VendorSettingsData {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  phone: string;
  street: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string;
  gstNumber: string | null;
  panNumber: string | null;
  walletBalance: number;
  commissionRate: number;
  accountHolder: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  bankName: string | null;
  upiId: string | null;
  lat: number | null;
  lng: number | null;
  deliveryRadiusKm: number | null;
  supportsQuick: boolean;
  description: string | null;
  category: string | null;
  logo?: string | null;
  isActive: boolean;
  isOnline: boolean;
  documents?: VendorDoc[];
}

export const VendorSettings: React.FC = () => {
  const { refreshVendor } = useVendor();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addressQuery, setAddressQuery] = useState('');
  const [addressResults, setAddressResults] = useState<any[]>([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const skipNextSearchRef = useRef(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);

  const [activeTab, setActiveTab] = useState<'store' | 'location' | 'banking'>('store');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [form, setForm] = useState<VendorSettingsData>({
    id: '',
    businessName: '',
    contactName: '',
    email: '',
    phone: '',
    street: '',
    city: '',
    state: '',
    pincode: '',
    country: 'India',
    gstNumber: '',
    panNumber: '',
    walletBalance: 0,
    commissionRate: 10,
    accountHolder: '',
    accountNumber: '',
    ifsc: '',
    bankName: '',
    upiId: '',
    lat: null,
    lng: null,
    deliveryRadiusKm: 5,
    supportsQuick: true,
    description: '',
    category: '',
    logo: null,
    isActive: true,
    isOnline: true,
  });

  const loadSettings = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res: any = await api.get('/api/vendor/settings');
      if (res?.settings) {
        setForm(prev => ({
          ...prev,
          ...res.settings,
          deliveryRadiusKm: Math.min(6, res.settings.deliveryRadiusKm || 5),
          supportsQuick: res.settings.supportsQuick ?? true,
          isOnline: res.settings.isOnline !== false,
        }));
      }
    } catch (err: any) {
      console.error('Failed to load vendor settings:', err);
      setErrorMsg(err.message || 'Failed to load store settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleDetectGps = async () => {
    setDetectingGps(true);
    setErrorMsg(null);
    try {
      const geo = await detectCurrentLocationWithMapbox();
      const roundedLat = Math.round(geo.latitude * 1000000) / 1000000;
      const roundedLng = Math.round(geo.longitude * 1000000) / 1000000;
      const roadPart = [geo.houseNumber, geo.road].filter(Boolean).join(' ');
      const areaParts = [geo.colony, geo.neighborhood, geo.village, geo.mandal].filter(Boolean);
      const detectedStreet = [roadPart, ...areaParts].filter(Boolean).join(', ') || geo.line1 || '';
      const detectedCity = geo.city || geo.district || '';
      const detectedState = geo.state || '';
      const detectedPincode = geo.pincode || '';

      setForm(prev => ({
        ...prev,
        lat: roundedLat,
        lng: roundedLng,
        street: detectedStreet || prev.street || '',
        city: detectedCity || prev.city || '',
        state: detectedState || prev.state || '',
        pincode: detectedPincode || prev.pincode || '',
      }));

      setSuccessMsg(
        geo.isApproximate
          ? 'Approximate store area detected via network! Please refine exact address using "Search Store Address / Area" below.'
          : 'GPS coordinates and address detected successfully! You can refine the address fields below.'
      );
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Unable to detect location. Click the lock/location icon in your browser address bar to allow access, OR use "Search Store Address / Area" below.'
      );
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
    const roundedLat = item.latitude ? Math.round(Number(item.latitude) * 1000000) / 1000000 : form.lat;
    const roundedLng = item.longitude ? Math.round(Number(item.longitude) * 1000000) / 1000000 : form.lng;
    const streetText = [item.line1, item.line2].filter(Boolean).join(', ') || item.formattedAddress || '';

    setForm(prev => ({
      ...prev,
      lat: roundedLat,
      lng: roundedLng,
      street: streetText || prev.street || '',
      city: item.city || item.district || prev.city || '',
      state: item.state || prev.state || '',
      pincode: item.pincode || prev.pincode || '',
    }));
    skipNextSearchRef.current = true;
    setAddressResults([]);
    setAddressQuery(item.formattedAddress || streetText);
    setErrorMsg(null);
    setSuccessMsg('Store coordinates & address filled from search! Click "Save Settings" to apply.');
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const handleUploadDoc = async (file: File, name: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('docType', name.includes('Aadhaar') ? 'aadhaar' : 'business_proof');
    setUploadingDoc(true);
    setErrorMsg(null);
    try {
      const data: any = await api.post('/api/vendor/settings/upload-doc', fd);
      await api.post('/api/vendor/settings/documents', { name, url: data.url });
      const refreshed = await api.get<{ settings: VendorSettingsData }>('/api/vendor/settings');
      if (refreshed?.settings) setForm(refreshed.settings);
      setSuccessMsg(`${name} updated successfully!`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setErrorMsg(`Failed to upload ${name}: ${err.message}`);
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleProfilePhotoUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid image file (JPG, PNG, WebP).');
      return;
    }
    setUploadingPhoto(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('docType', 'profile_photo');
      const uploadRes: any = await api.post('/api/vendor/settings/upload-doc', formData);
      if (!uploadRes?.url) throw new Error('Photo upload failed');

      const saveRes: any = await api.put('/api/vendor/settings', { logo: uploadRes.url });
      if (saveRes?.settings) {
        setForm(prev => ({ ...prev, ...saveRes.settings }));
      } else {
        setForm(prev => ({ ...prev, logo: uploadRes.url }));
      }
      await refreshVendor();
      setSuccessMsg('Vendor profile photo updated successfully!');
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(`Failed to upload profile photo: ${err.message}`);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemoveProfilePhoto = async () => {
    setUploadingPhoto(true);
    setErrorMsg(null);
    try {
      const saveRes: any = await api.put('/api/vendor/settings', { logo: '' });
      if (saveRes?.settings) {
        setForm(prev => ({ ...prev, ...saveRes.settings }));
      } else {
        setForm(prev => ({ ...prev, logo: null }));
      }
      await refreshVendor();
      setSuccessMsg('Profile photo removed.');
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to remove profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res: any = await api.put('/api/vendor/settings', { ...form, logo: form.logo ?? null });
      if (res?.success) {
        setSuccessMsg('Store settings and location successfully saved!');
        if (res.settings) {
          setForm(prev => ({ ...prev, ...res.settings }));
        }
        await refreshVendor();
        setTimeout(() => setSuccessMsg(null), 4000);
      }
    } catch (err: any) {
      console.error('Failed to update vendor settings:', err);
      setErrorMsg(err.message || 'Failed to update store settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <RefreshCw className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
        <p className="text-sm font-medium text-gray-500">Loading store settings & GPS profile...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-heading flex items-center gap-2">
            <Store className="w-6 h-6 text-emerald-600" />
            Store Settings & GPS Location
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage your store's storefront visibility, GPS address & coordinates, and audited payout details.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition-all disabled:opacity-50 cursor-pointer"
        >
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving Changes...' : 'Save Settings'}
        </button>
      </div>

      {/* Alerts */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-3 text-sm">
          <AlertTriangle className="w-5 h-5 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-3 sm:flex border-b border-gray-200 sm:gap-6">
        <button
          type="button"
          onClick={() => setActiveTab('store')}
          className={`justify-center sm:justify-start pb-3 px-1 sm:px-0 text-xs sm:text-sm font-semibold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer min-w-0 ${
            activeTab === 'store'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span className="sm:hidden truncate">Profile</span>
          <span className="hidden sm:inline">Store Profile &amp; Hours</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('location')}
          className={`justify-center sm:justify-start pb-3 px-1 sm:px-0 text-xs sm:text-sm font-semibold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer min-w-0 ${
            activeTab === 'location'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          <Compass className="w-4 h-4 shrink-0" />
          <span className="sm:hidden truncate">Location</span>
          <span className="hidden sm:inline">Store Location &amp; GPS</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('banking')}
          className={`justify-center sm:justify-start pb-3 px-1 sm:px-0 text-xs sm:text-sm font-semibold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer min-w-0 ${
            activeTab === 'banking'
              ? 'border-emerald-600 text-emerald-700'
              : 'border-transparent text-gray-500 hover:text-gray-900'
          }`}
        >
          <Landmark className="w-4 h-4 shrink-0" />
          <span className="sm:hidden truncate">Bank/UPI</span>
          <span className="hidden sm:inline">Bank &amp; UPI Payouts</span>
        </button>
      </div>

      {/* Form Content */}
      <form onSubmit={handleSave} className="space-y-6">
        {/* TAB 1: STORE PROFILE */}
        {activeTab === 'store' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Store className="w-4 h-4 text-emerald-600" />
                Storefront Information
              </h3>

              {/* Profile / Store Photo Editor */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4">
                {form.logo ? (
                  <img
                    src={form.logo}
                    alt={form.businessName || 'Vendor profile photo'}
                    className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-200 shadow-xs shrink-0 bg-white"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-dashed border-emerald-300 flex items-center justify-center text-emerald-600 shrink-0">
                    <Camera className="w-6 h-6" />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div>
                    <p className="text-xs font-bold text-gray-800">Profile / Store Photo</p>
                    <p className="text-[11px] text-gray-500">Visible in Admin &amp; Regional portals and your vendor sidebar.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors shadow-2xs">
                      {uploadingPhoto ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>{uploadingPhoto ? 'Uploading...' : form.logo ? 'Change Photo' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingPhoto}
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) handleProfilePhotoUpload(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {form.logo && (
                      <button
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={handleRemoveProfilePhoto}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-red-50 text-red-600 border border-red-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Business / Store Name *</label>
                <input
                  type="text"
                  required
                  value={form.businessName || ''}
                  onChange={e => setForm({ ...form, businessName: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Contact Person Name</label>
                <input
                  type="text"
                  value={form.contactName || ''}
                  onChange={e => setForm({ ...form, contactName: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Primary Store Category</label>
                <select
                  value={form.category || 'Retail & Electronics'}
                  onChange={e => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  <option value="Retail & Electronics">Retail & Electronics (Pan-India)</option>
                  <option value="Grocery & Supermarket">Grocery & Supermarket (Quick Commerce)</option>
                  <option value="Cloud Kitchen & Food">Cloud Kitchen & Food (Quick Commerce)</option>
                  <option value="Pharmacy & Health">Pharmacy & Health (Quick Commerce)</option>
                  <option value="Home & Appliances Services">Home & Appliances Services</option>
                  <option value="Vehicle & Roadside Services">Vehicle & Roadside Services</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Store Description</label>
                <textarea
                  rows={3}
                  value={form.description || ''}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  placeholder="Tell customers about your store, specialty products, or service quality..."
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gray-100 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                Store Status & Visibility
              </h3>

              <div className="p-4 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-gray-900">Accepting Online Orders</h4>
                  <p className="text-xs text-gray-500">Toggle whether your products are actively visible on the storefront.</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={e => setForm({ ...form, isActive: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              {/* Store Operating Status (Online / Offline) Toggle */}
              <div className="p-4 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                    <Power className={`w-4 h-4 shrink-0 ${form.isOnline ? 'text-emerald-500' : 'text-amber-500'}`} />
                    Store Operating Status (Online / Offline)
                  </h4>
                  <p className="text-xs text-gray-500">
                    {form.isOnline
                      ? 'Store is ONLINE. You are actively receiving orders and bookings.'
                      : 'Store is OFFLINE. New customer orders and bookings are paused.'}
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={form.isOnline}
                    onChange={e => setForm({ ...form, isOnline: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              <div className="p-4 rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-amber-500 fill-amber-500 shrink-0" />
                    Quick-Commerce Fulfillment
                  </h4>
                  <p className="text-xs text-gray-500">Enables your items in 10-minute instant delivery within your radius.</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={form.supportsQuick}
                    onChange={e => setForm({ ...form, supportsQuick: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-gray-400" />
                    Support Phone
                  </label>
                  <input
                    type="text"
                    value={form.phone || ''}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-gray-400" />
                    Email Address
                  </label>
                  <input
                    type="email"
                    disabled
                    value={form.email || ''}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-gray-400" />
                    GST Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 36AAAAA0000A1Z5"
                    value={form.gstNumber || ''}
                    onChange={e => setForm({ ...form, gstNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm uppercase focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-gray-400" />
                    PAN Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ABCDE1234F"
                    value={form.panNumber || ''}
                    onChange={e => setForm({ ...form, panNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm uppercase focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* KYC & Verification Documents Section */}
              <div className="pt-4 border-t border-gray-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    KYC & Business Verification Documents
                  </span>
                  {uploadingDoc && (
                    <span className="text-xs text-emerald-600 font-semibold animate-pulse flex items-center gap-1">
                      <RefreshCw className="w-3 h-3 animate-spin" /> Uploading document...
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Aadhaar Card */}
                  {(() => {
                    const aadhaarDoc = form.documents?.find(d => d.name.toLowerCase().includes('aadhaar'));
                    return (
                      <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-800">Aadhaar Card</span>
                          {aadhaarDoc ? (
                            <span className="text-[10.5px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Verified / Attached
                            </span>
                          ) : (
                            <span className="text-[10.5px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                              Missing
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-gray-500">Government identity verification document</p>
                        <div className="flex items-center gap-2 pt-1">
                          {aadhaarDoc?.url && (
                            <a
                              href={aadhaarDoc.url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 bg-white border border-gray-200 hover:border-emerald-500 text-gray-700 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3 text-emerald-600" /> View
                            </a>
                          )}
                          <label className="cursor-pointer px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors">
                            <Upload className="w-3 h-3" />
                            <span>{aadhaarDoc ? 'Re-upload' : 'Upload Aadhaar'}</span>
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              className="hidden"
                              disabled={uploadingDoc}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) handleUploadDoc(file, 'Aadhaar Card');
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Business Proof */}
                  {(() => {
                    const bizDoc = form.documents?.find(d => !d.name.toLowerCase().includes('aadhaar'));
                    return (
                      <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-800">Business Registration Proof</span>
                          {bizDoc ? (
                            <span className="text-[10.5px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Attached
                            </span>
                          ) : (
                            <span className="text-[10.5px] font-semibold text-gray-400 bg-gray-200/80 px-2 py-0.5 rounded-full">
                              Optional
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-gray-500">Shop establishment, Trade License, FSSAI, or GST</p>
                        <div className="flex items-center gap-2 pt-1">
                          {bizDoc?.url && (
                            <a
                              href={bizDoc.url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 bg-white border border-gray-200 hover:border-emerald-500 text-gray-700 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3 text-emerald-600" /> View
                            </a>
                          )}
                          <label className="cursor-pointer px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors">
                            <Upload className="w-3 h-3" />
                            <span>{bizDoc ? 'Re-upload' : 'Upload Proof'}</span>
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              className="hidden"
                              disabled={uploadingDoc}
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) handleUploadDoc(file, 'Business Registration Proof');
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MAPBOX GPS & QUICK COMMERCE RADIUS */}
        {activeTab === 'location' && (
          <div className="space-y-6">
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gray-100 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <MapPin className="w-5 h-5 text-emerald-600" />
                    Physical Store Address & GPS Coordinates
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Accurate GPS coordinates determine whether nearby customers see your store on the 10-minute Quick Commerce portal.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDetectGps}
                  disabled={detectingGps}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-xs border border-emerald-200 transition-all cursor-pointer"
                >
                  <Navigation className={`w-3.5 h-3.5 ${detectingGps ? 'animate-spin' : ''}`} />
                  {detectingGps ? 'Detecting via GPS...' : 'Auto-Detect Current GPS'}
                </button>
              </div>

              {/* Address Search Fallback (Works even when browser GPS is denied or on Desktop) */}
              <div className="relative">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Search Store Address / Area (Recommended if GPS is blocked)
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={addressQuery}
                    onChange={e => handleSearchAddress(e.target.value)}
                    placeholder="Type shop area, road, landmark, or city (e.g. Uppal, Hyderabad)..."
                    className="w-full pl-10 pr-10 py-2.5 border border-emerald-200 bg-emerald-50/30 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:bg-white focus:outline-none"
                  />
                  {searchingAddress && (
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-600 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {addressResults.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-gray-100">
                    {addressResults.map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectSearchAddress(item)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 transition-colors flex items-start gap-2 cursor-pointer"
                      >
                        <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-gray-900 truncate">{item.formattedAddress}</div>
                          <div className="text-[10.5px] text-gray-500 font-mono">
                            {item.city ? `${item.city} • ` : ''}{item.pincode ? `PIN ${item.pincode} • ` : ''}
                            {Number(item.latitude).toFixed(4)}, {Number(item.longitude).toFixed(4)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Coordinates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-gray-50 border border-gray-100">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Latitude (°N)</label>
                  <input
                    type="number"
                    step="0.000001"
                    placeholder="e.g. 17.247200"
                    value={form.lat != null ? form.lat : ''}
                    onChange={e => setForm({ ...form, lat: e.target.value ? parseFloat(e.target.value) : null })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Longitude (°E)</label>
                  <input
                    type="number"
                    step="0.000001"
                    placeholder="e.g. 80.151400"
                    value={form.lng != null ? form.lng : ''}
                    onChange={e => setForm({ ...form, lng: e.target.value ? parseFloat(e.target.value) : null })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Street Address */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-gray-700 mb-1">Road / Street / Colony Address</label>
                  <input
                    type="text"
                    placeholder="Shop No., Building Name, Street / Colony..."
                    value={form.street || ''}
                    onChange={e => setForm({ ...form, street: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">City / District *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Khammam, Hyderabad, Warangal..."
                    value={form.city || ''}
                    onChange={e => setForm({ ...form, city: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Postal Pincode *</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    placeholder="e.g. 507001"
                    value={form.pincode || ''}
                    onChange={e => setForm({ ...form, pincode: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">State *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Telangana"
                    value={form.state || ''}
                    onChange={e => setForm({ ...form, state: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Country</label>
                  <input
                    type="text"
                    disabled
                    value={form.country || 'India'}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500 cursor-not-allowed"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: BANK & UPI PAYOUTS */}
        {activeTab === 'banking' && (
          <div className="space-y-6">
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-gray-100 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
                <div>
                  <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <Landmark className="w-5 h-5 text-emerald-600 shrink-0" />
                    Bank Account & Fast UPI Payout Details
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Your earnings will be remitted to this account via IMPS/NEFT or instant UPI transfer upon settlement.
                  </p>
                </div>

                <div className="self-start sm:self-auto shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Audited & Protected
                </div>
              </div>

              {/* UPI ID (NEW Feature) */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 space-y-2">
                <label className="block text-xs font-extrabold text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-emerald-600" />
                  Instant UPI ID for Direct Settlement (Recommended)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. yourstore@okaxis, shopindia@ybl, merchant@upi"
                    value={form.upiId || ''}
                    onChange={e => setForm({ ...form, upiId: e.target.value.toLowerCase() })}
                    className="flex-1 px-3 py-2.5 bg-white border border-emerald-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
                <p className="text-[11px] text-emerald-700">
                  Providing a verified UPI ID enables 24/7 instant payouts directly to your business account without waiting for banking batch clearance.
                </p>
              </div>

              {/* Traditional Bank Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Bank Name</label>
                  <input
                    type="text"
                    placeholder="e.g. State Bank of India, HDFC Bank, ICICI..."
                    value={form.bankName || ''}
                    onChange={e => setForm({ ...form, bankName: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Account Holder Name</label>
                  <input
                    type="text"
                    placeholder="As registered in the bank passbook..."
                    value={form.accountHolder || ''}
                    onChange={e => setForm({ ...form, accountHolder: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Bank Account Number</label>
                  <input
                    type="text"
                    placeholder="e.g. 50100234891234"
                    value={form.accountNumber || ''}
                    onChange={e => setForm({ ...form, accountNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">IFSC Code</label>
                  <input
                    type="text"
                    maxLength={11}
                    placeholder="e.g. SBIN0001234"
                    value={form.ifsc || ''}
                    onChange={e => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono uppercase focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Security Audit Notice */}
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Security Compliance Notice:</span> Every change made to banking or UPI details is cryptographically logged in our audit registry (`SettingsAuditLog`) with timestamp and user footprint to prevent unauthorized financial rerouting.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Save Action */}
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};
