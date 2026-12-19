import React, { useState, useEffect } from 'react';
import { 
  MapPin, Navigation, Search, Check, X, 
  AlertCircle, History, Trash2, Home, Briefcase, Loader2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { detectCurrentLocationWithMapbox, searchAddressesMapbox, type GeocodedAddress, type LocationSource } from '../../lib/mapbox';

export interface DetectedLocation {
  formatted: string;
  city?: string;
  pincode?: string;
  lat?: number;
  lng?: number;
  isApproximate?: boolean;
  source?: LocationSource;
}

export const detectCurrentLocation = async (): Promise<DetectedLocation> => {
  const geo = await detectCurrentLocationWithMapbox();
  const area = geo.area || geo.colony || geo.neighborhood || geo.road || '';
  const city = geo.city || geo.district || 'Bengaluru';
  const state = geo.state || '';
  const postcode = geo.pincode || '';

  const parts = [area, city, postcode].filter(Boolean);
  const formatted = parts.length > 0 ? parts.join(', ') : [city, state].filter(Boolean).join(', ') || geo.fullAddress;

  return {
    formatted: `📍 ${formatted}`,
    city,
    pincode: postcode,
    lat: geo.latitude,
    lng: geo.longitude,
    isApproximate: Boolean(geo.isApproximate),
    source: geo.source,
  };
};

export interface PopularCityConfig {
  name: string;
  lat: number;
  lng: number;
  city: string;
  state: string;
  pincode: string;
}

export const POPULAR_CITIES: PopularCityConfig[] = [
  { name: 'Bengaluru, Karnataka', lat: 12.9716, lng: 77.5946, city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  { name: 'Mumbai, Maharashtra', lat: 19.0760, lng: 72.8777, city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
  { name: 'Delhi NCR, New Delhi', lat: 28.6139, lng: 77.2090, city: 'New Delhi', state: 'Delhi', pincode: '110001' },
  { name: 'Hyderabad, Telangana', lat: 17.3850, lng: 78.4867, city: 'Hyderabad', state: 'Telangana', pincode: '500001' },
  { name: 'Chennai, Tamil Nadu', lat: 13.0827, lng: 80.2707, city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
  { name: 'Pune, Maharashtra', lat: 18.5204, lng: 73.8567, city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  { name: 'Kolkata, West Bengal', lat: 22.5726, lng: 88.3639, city: 'Kolkata', state: 'West Bengal', pincode: '700001' },
  { name: 'Ahmedabad, Gujarat', lat: 23.0225, lng: 72.5714, city: 'Ahmedabad', state: 'Gujarat', pincode: '380001' },
  { name: 'Jaipur, Rajasthan', lat: 26.9124, lng: 75.7873, city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
  { name: 'Kochi, Kerala', lat: 9.9312, lng: 76.2673, city: 'Kochi', state: 'Kerala', pincode: '682001' }
];

export const LocationModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { location, setLocation, userCoords, navigateTo } = useApp();
  const { addresses, setDefaultAddress, isAuthenticated } = useCustomer();
  const [manualInput, setManualInput] = useState(location.replace(/^📍\s*/, ''));
  const [searchResults, setSearchResults] = useState<GeocodedAddress[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setShowSuggestions(false);
      setSearchResults([]);
      return;
    }
    const q = manualInput.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const currentClean = location.replace(/^📍\s*/, '').trim();
    if (q === currentClean && !showSuggestions) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const results = await searchAddressesMapbox(q);
        if (!cancelled) {
          setSearchResults(Array.isArray(results) ? results : []);
          setShowSuggestions(true);
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [manualInput, isOpen, location, showSuggestions]);

  const applyGeocodedSuggestion = (geo: GeocodedAddress) => {
    const area = geo.area || geo.colony || geo.neighborhood || geo.road || '';
    const city = geo.city || geo.district || '';
    const pin = geo.pincode || '';
    const formatted = [area, city, pin].filter(Boolean).join(', ') || geo.formattedAddress || geo.fullAddress;
    setLocation(formatted, {
      lat: geo.latitude ?? null,
      lng: geo.longitude ?? null,
      city: city || undefined,
      pincode: pin || undefined,
    });
    setManualInput(formatted);
    setShowSuggestions(false);
    setSearchResults([]);
    saveToRecent(formatted);
    onClose();
  };
  const [recentLocations, setRecentLocations] = useState<string[]>(() => {
    if (!isAuthenticated) return [];
    try {
      const stored = localStorage.getItem('shopindia_recent_locations');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const saveToRecent = (loc: string) => {
    if (!isAuthenticated) return;
    const clean = loc.trim();
    if (!clean) return;
    const updated = [clean, ...recentLocations.filter(item => item !== clean)].slice(0, 4);
    setRecentLocations(updated);
    localStorage.setItem('shopindia_recent_locations', JSON.stringify(updated));
  };

  const handleUseGPS = async () => {
    setIsDetecting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const loc = await detectCurrentLocation();
      setLocation(loc.formatted, {
        lat: loc.lat ?? null,
        lng: loc.lng ?? null,
        city: loc.city,
        pincode: loc.pincode
      });
      setManualInput(loc.formatted.replace(/^📍\s*/, ''));
      saveToRecent(loc.formatted);
      setSuccessMsg(
        loc.isApproximate
          ? 'Approximate area detected via network! You can refine your city/area anytime.'
          : 'Live location captured successfully!'
      );
      setTimeout(() => {
        onClose();
      }, loc.isApproximate ? 1100 : 700);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not fetch live location.');
    } finally {
      setIsDetecting(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualInput.trim();
    if (!clean) return;
    setErrorMsg(null);
    if (searchResults.length > 0) {
      applyGeocodedSuggestion(searchResults[0]);
      return;
    }
    setIsSearching(true);
    try {
      const results = await searchAddressesMapbox(clean);
      if (Array.isArray(results) && results.length > 0) {
        applyGeocodedSuggestion(results[0]);
        return;
      }
    } catch {
      // fall back to popular city match
    } finally {
      setIsSearching(false);
    }
    const found = POPULAR_CITIES.find(c =>
      c.name.toLowerCase().includes(clean.toLowerCase()) ||
      c.city.toLowerCase().includes(clean.toLowerCase())
    );
    if (found) {
      setLocation(clean, { lat: found.lat, lng: found.lng, city: found.city, pincode: found.pincode });
      saveToRecent(clean);
      onClose();
      return;
    }
    setErrorMsg('No matching area found. Please pick a suggestion from the list or use GPS.');
  };

  const handleSelectCity = (cityConfig: PopularCityConfig | string) => {
    if (typeof cityConfig === 'string') {
      const found = POPULAR_CITIES.find(c => 
        c.name.toLowerCase() === cityConfig.toLowerCase() || 
        c.city.toLowerCase() === cityConfig.toLowerCase()
      );
      if (found) {
        setLocation(found.name, { lat: found.lat, lng: found.lng, city: found.city, pincode: found.pincode });
        saveToRecent(found.name);
      } else {
        setLocation(cityConfig);
        saveToRecent(cityConfig);
      }
    } else {
      setLocation(cityConfig.name, { lat: cityConfig.lat, lng: cityConfig.lng, city: cityConfig.city, pincode: cityConfig.pincode });
      saveToRecent(cityConfig.name);
    }
    onClose();
  };

  const handleClearHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentLocations([]);
    localStorage.removeItem('shopindia_recent_locations');
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs select-none text-left font-sans">
          <div className="absolute inset-0" onClick={onClose} />

          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white rounded-3xl w-full max-w-lg p-6 shadow-elevated border border-brand-border relative z-10 text-brand-graphite overflow-hidden"
          >
            {/* Header */}
            <div className="flex justify-between items-center border-b border-brand-border pb-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-blue-50 text-brand-blue flex items-center justify-center shadow-xs">
                  <MapPin size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-brand-graphite font-heading">Choose Your Location</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Delivering orders & services to your doorstep</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 font-bold transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {/* Saved Delivery Addresses from User Account */}
            {isAuthenticated && addresses.length > 0 && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 font-heading">
                    Your Saved Addresses ({addresses.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigateTo('dashboard');
                    }}
                    className="text-[10.5px] text-brand-blue hover:underline font-bold cursor-pointer"
                  >
                    + Manage in Dashboard
                  </button>
                </div>

                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {addresses.map((addr) => {
                    const formatted = [addr.line1, addr.line2, addr.city, addr.pincode].filter(Boolean).join(', ');
                    const isSelected = (addr.line1 && location.includes(addr.line1)) || (addr.pincode && userCoords?.pincode === addr.pincode);

                    return (
                      <div
                        key={addr.id}
                        onClick={() => {
                          setLocation(formatted, {
                            lat: addr.latitude ?? null,
                            lng: addr.longitude ?? null,
                            city: addr.city,
                            pincode: addr.pincode
                          });
                          setDefaultAddress(addr.id);
                          localStorage.setItem('shopindia_active_address_id', addr.id);
                          saveToRecent(formatted);
                          onClose();
                        }}
                        className={`p-2.5 rounded-2xl border flex items-center justify-between cursor-pointer transition-all ${
                          isSelected
                            ? 'border-brand-blue bg-blue-50/50 text-brand-graphite shadow-2xs'
                            : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                            {addr.type === 'home' ? <Home size={13} /> : addr.type === 'work' ? <Briefcase size={13} /> : <MapPin size={13} />}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-black text-brand-graphite">{addr.label || 'Saved Address'}</span>
                              {addr.isDefault && (
                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                  Default
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate max-w-[280px]">
                              {addr.line1}, {addr.city} - {addr.pincode}
                            </p>
                          </div>
                        </div>

                        {isSelected ? (
                          <Check size={16} className="text-brand-blue font-bold shrink-0 ml-2" />
                        ) : (
                          <span className="text-[10px] font-bold text-brand-blue bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded-lg shrink-0 ml-2 transition-colors">
                            Deliver Here
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live GPS Detection Button */}
            <div className="mb-4">
              <button
                onClick={handleUseGPS}
                disabled={isDetecting}
                className="w-full p-3.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 disabled:opacity-75 text-white rounded-2xl font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer font-heading"
              >
                {isDetecting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Detecting GPS Location in Real Time...</span>
                  </>
                ) : (
                  <>
                    <Navigation size={15} className="animate-pulse" />
                    <span>Detect My Live GPS Location</span>
                  </>
                )}
              </button>

              {successMsg && (
                <div className="mt-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs font-bold flex items-center gap-1.5">
                  <Check size={14} className="shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div className="mt-2 p-2.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-medium flex items-center gap-1.5">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Divider */}
            <div className="flex items-center gap-3 my-3">
              <div className="h-[1px] bg-slate-200 flex-1" />
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-heading">OR ENTER MANUALLY</span>
              <div className="h-[1px] bg-slate-200 flex-1" />
            </div>

            {/* Manual Search / Input Form with Live Area Autocomplete */}
            <form onSubmit={handleManualSubmit} className="mb-4 relative">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search area, colony, city, or 6-digit pincode..."
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    setShowSuggestions(true);
                    setErrorMsg(null);
                  }}
                  onFocus={() => {
                    if (manualInput.trim().length >= 2) setShowSuggestions(true);
                  }}
                  className="w-full pl-10 pr-24 py-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-brand-blue rounded-2xl text-xs font-semibold text-brand-graphite focus:outline-none transition-all"
                />
                {isSearching ? (
                  <Loader2 size={15} className="absolute left-3.5 top-3.5 text-brand-blue animate-spin" />
                ) : (
                  <Search size={15} className="absolute left-3.5 top-3.5 text-slate-400" />
                )}
                <button
                  type="submit"
                  disabled={!manualInput.trim() || isSearching}
                  className="absolute right-1.5 top-1.5 px-4 py-2 bg-brand-blue disabled:bg-slate-300 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider font-heading hover:bg-blue-600 transition-all cursor-pointer"
                >
                  Apply
                </button>
              </div>
              {showSuggestions && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-lg max-h-56 overflow-y-auto z-30 divide-y divide-slate-100">
                  {searchResults.map((geo, idx) => {
                    const primary = geo.area || geo.colony || geo.neighborhood || geo.road || geo.city || geo.formattedAddress;
                    const secondary = [geo.city, geo.state, geo.pincode].filter(Boolean).join(', ');
                    return (
                      <button
                        key={`${geo.latitude}-${geo.longitude}-${idx}`}
                        type="button"
                        onClick={() => applyGeocodedSuggestion(geo)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 transition-colors flex items-start gap-2.5 cursor-pointer"
                      >
                        <MapPin size={14} className="text-brand-blue shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-brand-graphite truncate">{primary}</p>
                          <p className="text-[11px] text-slate-500 truncate">{secondary || geo.fullAddress}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </form>

            {/* Recent Locations (Only if user has set/searched before) */}
            {recentLocations.length > 0 && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-heading">
                    Recently Used Locations
                  </span>
                  <button 
                    onClick={handleClearHistory}
                    className="text-[10px] text-slate-400 hover:text-red-500 font-bold flex items-center gap-0.5 cursor-pointer"
                  >
                    <Trash2 size={10} />
                    <span>Clear</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {recentLocations.map((loc) => {
                    const isCurrent = location === loc;
                    return (
                      <div
                        key={loc}
                        onClick={() => handleSelectCity(loc)}
                        className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                          isCurrent
                            ? 'border-brand-blue bg-blue-50/40 text-brand-blue shadow-xs'
                            : 'border-slate-100 hover:border-slate-300 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                            <History size={13} />
                          </div>
                          <span className="text-xs font-bold truncate max-w-[320px] block">{loc}</span>
                        </div>
                        {isCurrent && <Check size={14} className="text-brand-blue font-bold shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Popular Cities Quick Select */}
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-heading block mb-1.5">
                Popular Cities
              </span>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_CITIES.map((city) => (
                  <button
                    key={city.name}
                    onClick={() => handleSelectCity(city)}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer"
                  >
                    {city.city || city.name.split(',')[0]}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
