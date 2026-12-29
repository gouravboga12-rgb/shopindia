import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { useProducts } from '../../hooks/useProducts';
import { CartDrawer } from '../common/CartDrawer';
import { LocationModal } from '../common/LocationModal';
import { 
  Search, Zap, Bell, ShoppingCart, User, 
  Sparkles, MapPin, ChevronDown, Package, LogOut, Briefcase, Heart, Wrench, ScanLine 
} from 'lucide-react';
import { EanScannerModal } from '../common/EanScannerModal';
import { cleanEanCode, lookupProductByEan, EAN_VARIANT_SESSION_KEY } from '../../lib/eanLookup';

export const DesktopHeader: React.FC = () => {
  const {
    currentVertical,
    setCurrentVertical,
    verticalAvailability,
    cart,
    navigateTo,
    location,
    searchQuery,
    setSearchQuery,
    getCartTotal,
    notifications
  } = useApp();

  const { isAuthenticated, profile, logout, wishlist, unread: customerUnread } = useCustomer();

  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);
  const [eanScannerOpen, setEanScannerOpen] = useState(false);
  const suggestionRef = useRef<HTMLDivElement>(null);
  const { products } = useProducts();
  const unreadNotificationsCount = isAuthenticated ? customerUnread : notifications.filter(n => !n.read).length;
  const wishlistCount = wishlist?.length || 0;

  // Handle outside click for search suggestions
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (suggestionRef.current && !suggestionRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Update autocomplete suggestions
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSuggestions([]);
      return;
    }

    const tokens = searchQuery
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[^a-z0-9\s]/g, '')
      .split(/\s+/)
      .filter(Boolean);

    const filtered = products
      .filter(p => {
        if (p.vertical !== currentVertical) return false;
        const variantEans = Array.isArray(p.variants) ? p.variants.map(v => v.ean).filter(Boolean) : [];
        const haystack = [
          p.title,
          p.category,
          p.brand,
          p.ean,
          ...variantEans,
          ...(p.tags || []),
          (p as any).vendor?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .replace(/[’‘`]/g, "'")
          .replace(/[^a-z0-9\s]/g, '');
        return tokens.length > 0 && tokens.every(tok => haystack.includes(tok));
      })
      .map(p => p.title)
      .slice(0, 5);

    setSuggestions(filtered);
  }, [searchQuery, currentVertical, products]);

  const handleEanResolved = async (rawCode: string) => {
    const { product, matchedVariantId, code } = await lookupProductByEan(rawCode, products);
    setShowSuggestions(false);
    if (product?.id) {
      if (matchedVariantId) {
        sessionStorage.setItem(EAN_VARIANT_SESSION_KEY, matchedVariantId);
      } else {
        sessionStorage.removeItem(EAN_VARIANT_SESSION_KEY);
      }
      if (product.vertical && product.vertical !== currentVertical) {
        setCurrentVertical(product.vertical);
      }
      navigateTo('detail', product.id);
      return;
    }
    setSearchQuery(code);
    navigateTo('search');
  };

  const handleSearchSubmit = async (query: string) => {
    const cleanedCode = cleanEanCode(query);
    if (/^\d{8,14}$/.test(cleanedCode)) {
      await handleEanResolved(cleanedCode);
      return;
    }
    setSearchQuery(query);
    setShowSuggestions(false);
    navigateTo('search');
  };

  const cartItemCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  // Design System vertical themes mapping (Apple / Linear style)
  const verticalThemes = {
    shop: {
      headerBg: 'bg-white/95 backdrop-blur-md border-b border-brand-border',
      textColor: 'text-brand-graphite',
      subTextColor: 'text-brand-slate',
      inputFocus: 'focus-within:border-brand-blue focus-within:ring-2 focus-within:ring-brand-blue/10',
      buttonBg: 'bg-brand-blue text-white hover:bg-blue-600',
      badgeColor: 'bg-brand-blue/10 text-brand-blue'
    },
    quick: {
      headerBg: 'bg-white/95 backdrop-blur-md border-b border-brand-border',
      textColor: 'text-brand-graphite',
      subTextColor: 'text-brand-slate',
      inputFocus: 'focus-within:border-brand-green focus-within:ring-2 focus-within:ring-brand-green/10',
      buttonBg: 'bg-brand-green text-white hover:bg-emerald-650',
      badgeColor: 'bg-brand-green/10 text-brand-green'
    },
    services: {
      headerBg: 'bg-brand-graphite/95 backdrop-blur-md border-b border-zinc-800',
      textColor: 'text-white',
      subTextColor: 'text-zinc-400',
      inputFocus: 'focus-within:border-services-gold focus-within:ring-2 focus-within:ring-services-gold/15',
      buttonBg: 'bg-services-gold text-brand-graphite hover:bg-services-gold/90',
      badgeColor: 'bg-services-gold/15 text-services-gold'
    }
  };

  const theme = verticalThemes[currentVertical];


  return (
    <header className="w-full flex flex-col sticky top-0 z-50 shadow-soft select-none theme-transition transition-all duration-300 bg-white text-brand-graphite border-b border-brand-border/60">
      {/* Top Vertical Selector Bar — Highlighted Platform Cards inspired by JioHotstar & Tadka */}
      <div className="w-full border-b flex flex-wrap md:flex-nowrap justify-between items-center px-4 md:px-6 lg:px-12 py-2 transition-colors duration-300 select-none bg-slate-50/80 border-slate-200/80 gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {/* Subtle guide label for customers */}
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 hidden xl:flex items-center gap-1.5 mr-1 select-none">
            <Sparkles size={12} className="text-amber-500 fill-amber-400" />
            <span>Switch Store:</span>
          </span>

          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-white border border-slate-200/90 shadow-xs">
            {/* 1. ShopIndia Tab (Uses exact /logo.png) */}
            {(() => {
              const available = verticalAvailability.shop;
              const isActive = currentVertical === 'shop';
              return (
                <button
                  key="shop"
                  onClick={() => setCurrentVertical('shop')}
                  className={`group relative flex flex-col items-center justify-center px-3 md:px-4 py-1 rounded-[12px] h-[38px] md:h-[42px] w-32 sm:w-36 md:w-40 lg:w-44 transition-all duration-300 cursor-pointer select-none focus:outline-none overflow-hidden ${
                    isActive
                      ? 'bg-[#1C1C1E] shadow-md shadow-slate-900/30 ring-2 ring-blue-500/50 scale-[1.02]'
                      : !available
                        ? 'bg-slate-50 hover:bg-slate-100 border border-slate-200/80 shadow-xs hover:scale-[1.01]'
                        : 'bg-white hover:bg-slate-50 border border-slate-200/90 hover:border-slate-300 shadow-xs hover:scale-[1.01]'
                  }`}
                  title={available ? 'ShopIndia — E-Commerce' : 'ShopIndia — Coming Soon in your area'}
                >
                  <img 
                    src="/logo.png" 
                    alt="ShopIndia" 
                    className={`w-auto max-w-[70%] object-contain select-none pointer-events-none transition-all ${
                      !available
                        ? isActive
                          ? 'h-[15px] mix-blend-screen'
                          : 'h-[15px] invert mix-blend-multiply opacity-60 grayscale'
                        : isActive
                          ? 'h-[20px] md:h-[22px] mix-blend-screen'
                          : 'h-[20px] md:h-[22px] invert mix-blend-multiply opacity-90'
                    }`}
                  />
                  {!available && (
                    <span className={`mt-0.5 px-2 py-[1px] rounded-full text-[9px] font-bold leading-tight ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-200/90 text-slate-600'
                    }`}>
                      Coming Soon
                    </span>
                  )}
                </button>
              );
            })()}

            {/* 2. Quick Commerce Tab (Exact format with Zap + Quick + Instant delivery) */}
            {(() => {
              const available = verticalAvailability.quick;
              const isActive = currentVertical === 'quick';
              return (
                <button
                  key="quick"
                  onClick={() => setCurrentVertical('quick')}
                  className={`group relative flex ${!available ? 'flex-col items-center justify-center gap-0.5' : 'items-center justify-center gap-1.5 md:gap-2'} px-2.5 md:px-3.5 py-1 rounded-[12px] h-[38px] md:h-[42px] w-32 sm:w-36 md:w-40 lg:w-44 transition-all duration-300 cursor-pointer select-none focus:outline-none ${
                    isActive
                      ? 'bg-gradient-to-r from-[#FF0055] via-[#FF5500] to-[#FFAA00] text-white shadow-lg shadow-orange-500/30 ring-2 ring-amber-300 scale-[1.02]'
                      : !available
                        ? 'bg-slate-50 hover:bg-slate-100 border border-slate-200/80 shadow-xs hover:scale-[1.01]'
                        : 'bg-gradient-to-r from-orange-50 to-amber-50 hover:from-orange-100 hover:to-amber-100 text-orange-950 border border-orange-200/90 hover:border-orange-300 shadow-xs hover:scale-[1.01]'
                  }`}
                  title={available ? 'Quick — Instant delivery' : 'Quick — Coming Soon in your area'}
                >
                  {!available ? (
                    <>
                      <div className={`flex items-center gap-1 ${isActive ? 'text-white' : 'text-slate-500'}`}>
                        <Zap size={12} className="fill-current" />
                        <span className="text-[11px] font-bold">Quick</span>
                      </div>
                      <span className={`px-2 py-[1px] rounded-full text-[9px] font-bold leading-tight ${
                        isActive ? 'bg-white/25 text-white' : 'bg-slate-200/90 text-slate-600'
                      }`}>
                        Coming Soon
                      </span>
                    </>
                  ) : (
                    <>
                      <div className={`w-5 h-5 md:w-6 md:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                        isActive ? 'bg-white text-orange-600 shadow-xs animate-pulse' : 'bg-orange-500 text-white shadow-xs'
                      }`}>
                        <Zap size={11} className="fill-current" />
                      </div>
                      <div className="flex flex-col text-left leading-none">
                        <span className={`text-[11px] md:text-xs font-black tracking-wide ${isActive ? 'text-white' : 'text-slate-900'}`}>
                          Quick
                        </span>
                        <span className={`text-[9px] md:text-[10px] mt-0.5 whitespace-nowrap font-medium ${isActive ? 'text-amber-100' : 'text-orange-700'}`}>
                          Instant delivery
                        </span>
                      </div>
                    </>
                  )}
                </button>
              );
            })()}

            {/* 3. Services Tab (Services logo & badge) */}
            {(() => {
              const available = verticalAvailability.services;
              const isActive = currentVertical === 'services';
              return (
                <button
                  key="services"
                  onClick={() => setCurrentVertical('services')}
                  className={`group relative flex ${!available ? 'flex-col items-center justify-center gap-0.5' : 'items-center justify-center gap-1.5 md:gap-2'} px-2.5 md:px-3.5 py-1 rounded-[12px] h-[38px] md:h-[42px] w-32 sm:w-36 md:w-40 lg:w-44 transition-all duration-300 cursor-pointer select-none focus:outline-none ${
                    isActive
                      ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 text-white shadow-lg shadow-teal-500/30 ring-2 ring-teal-300 scale-[1.02]'
                      : !available
                        ? 'bg-slate-50 hover:bg-slate-100 border border-slate-200/80 shadow-xs hover:scale-[1.01]'
                        : 'bg-gradient-to-r from-teal-50 to-emerald-50 hover:from-teal-100 hover:to-emerald-100 text-teal-950 border border-teal-200/90 hover:border-teal-300 shadow-xs hover:scale-[1.01]'
                  }`}
                  title={available ? 'Services — Doorstep Repairs & Maintenance' : 'Services — Coming Soon in your area'}
                >
                  {!available ? (
                    <>
                      <div className={`flex items-center gap-1 ${isActive ? 'text-white' : 'text-slate-500'}`}>
                        <Wrench size={12} />
                        <span className="text-[11px] font-bold">Services</span>
                      </div>
                      <span className={`px-2 py-[1px] rounded-full text-[9px] font-bold leading-tight ${
                        isActive ? 'bg-white/25 text-white' : 'bg-slate-200/90 text-slate-600'
                      }`}>
                        Coming Soon
                      </span>
                    </>
                  ) : (
                    <>
                      <div className={`w-5 h-5 md:w-6 md:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                        isActive ? 'bg-white text-teal-600 shadow-xs animate-pulse' : 'bg-teal-600 text-white shadow-xs'
                      }`}>
                        <Wrench size={11} className="fill-current" />
                      </div>
                      <div className="flex flex-col text-left leading-none">
                        <span className={`text-[11px] md:text-xs font-black tracking-wide ${isActive ? 'text-white' : 'text-slate-900'}`}>
                          Services
                        </span>
                        <span className={`text-[9px] md:text-[10px] mt-0.5 whitespace-nowrap font-medium ${isActive ? 'text-teal-100' : 'text-teal-700'}`}>
                          Home & Repairs
                        </span>
                      </div>
                    </>
                  )}
                </button>
              );
            })()}
          </div>
        </div>
        <button 
          onClick={() => setShowLocationModal(true)}
          className="flex items-center gap-1.5 text-xs font-bold py-1 px-2.5 rounded-lg hover:bg-slate-100/90 border border-transparent hover:border-brand-border/60 transition-all cursor-pointer select-none group shrink-0"
        >
          <MapPin size={13} className="text-brand-blue shrink-0 group-hover:animate-bounce" />
          <span className="text-brand-slate text-xs truncate max-w-[200px]">Delivering to: <strong className="text-brand-graphite">{location}</strong></span>
          <ChevronDown size={11} className="text-brand-slate shrink-0 ml-0.5 group-hover:text-brand-blue" />
        </button>
      </div>

      {/* Main Header Container */}
      <div className="w-full flex items-center justify-between px-4 md:px-6 lg:px-12 py-3.5 transition-colors duration-300 bg-transparent text-brand-graphite">
        <div className="flex items-center gap-6 w-full max-w-5xl">
          {/* Highlighted Prominent Search Bar */}
          <div ref={suggestionRef} className="relative w-full max-w-2xl">
            <div className={`flex w-full rounded-2xl items-center border-2 transition-all duration-200 bg-[#F1F3F6] hover:bg-white focus-within:bg-white shadow-[0_2px_8px_rgba(0,0,0,0.06)] focus-within:shadow-[0_4px_20px_rgba(40,116,240,0.15)] overflow-hidden pl-3.5 pr-1.5 py-1 ${
              currentVertical === 'quick'
                ? 'border-orange-300 hover:border-orange-500 focus-within:border-brand-orange focus-within:ring-4 focus-within:ring-orange-500/15'
                : currentVertical === 'services'
                ? 'border-amber-300 hover:border-amber-500 focus-within:border-amber-600 focus-within:ring-4 focus-within:ring-amber-500/15'
                : 'border-slate-300 hover:border-brand-blue focus-within:border-brand-blue focus-within:ring-4 focus-within:ring-brand-blue/15'
            }`}>
              <Search
                size={17}
                strokeWidth={2.5}
                className={`shrink-0 mr-2.5 transition-colors ${
                  currentVertical === 'quick' ? 'text-brand-orange' : currentVertical === 'services' ? 'text-amber-600' : 'text-brand-blue'
                }`}
              />
              <input
                type="text"
                placeholder={
                  currentVertical === 'quick'
                    ? "Search groceries, food, medicines or EAN..."
                    : currentVertical === 'services'
                    ? "Search for AC repair, deep cleaning, massage..."
                    : "Search products, brands, or enter EAN number..."
                }
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchSubmit(searchQuery);
                }}
                className="w-full py-2 text-xs bg-transparent focus:outline-none placeholder:text-slate-500 font-semibold text-slate-800 pr-2"
              />
              {currentVertical !== 'services' && (
                <button
                  type="button"
                  onClick={() => setEanScannerOpen(true)}
                  title="Scan or Enter EAN Barcode"
                  className="shrink-0 mr-1.5 px-2.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ScanLine size={14} className="text-slate-700" />
                  <span className="hidden md:inline">EAN</span>
                </button>
              )}
              <button
                onClick={() => handleSearchSubmit(searchQuery)}
                className={`shrink-0 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  currentVertical === 'quick'
                    ? 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white'
                    : currentVertical === 'services'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-brand-blue hover:bg-blue-600 text-white'
                }`}
              >
                <span>Search</span>
              </button>
            </div>

            {/* Auto-suggestions Dropdown */}
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-brand-border rounded-card shadow-elevated overflow-hidden text-brand-graphite z-50">
                {suggestions.map((item, idx) => (
                  <div
                    key={idx}
                    onClick={() => handleSearchSubmit(item)}
                    className="flex items-center gap-3.5 px-5 py-3 text-xs hover:bg-slate-50 cursor-pointer font-bold border-b border-brand-border last:border-0 transition-colors"
                  >
                    <Search size={13} className="text-brand-slate" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Menu Controls */}
        <div className="flex items-center gap-1.5 sm:gap-3 lg:gap-6 shrink-0 text-xs font-bold">
          {/* Notifications Button */}
          <button 
            onClick={() => navigateTo('notifications')}
            className="flex items-center gap-2 py-2 px-3 rounded-button transition-all hover:bg-slate-100 text-brand-graphite cursor-pointer"
          >
            <div className="relative">
              <Bell size={18} />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand-red px-1 text-[8px] font-black text-white font-numbers border border-white">
                  {unreadNotificationsCount}
                </span>
              )}
            </div>
            <span>Alerts</span>
          </button>

          {/* Wishlist Button */}
          <button 
            onClick={() => navigateTo('wishlist')}
            className="flex items-center gap-2 py-2 px-3 rounded-button transition-all hover:bg-slate-100 text-brand-graphite cursor-pointer"
            title="My Wishlist"
          >
            <div className="relative">
              <Heart size={18} className="text-red-500 fill-red-50" />
              {wishlistCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand-red px-1 text-[8px] font-black text-white font-numbers border border-white">
                  {wishlistCount}
                </span>
              )}
            </div>
            <span>Wishlist</span>
          </button>

          {/* Profile Dropdown */}
          <div
            className="relative"
            onMouseEnter={() => setShowProfileDropdown(true)}
            onMouseLeave={() => setShowProfileDropdown(false)}
          >
            <button
              onClick={() => navigateTo(isAuthenticated ? 'dashboard' : 'profile')}
              className={`flex items-center gap-2 py-2 px-4 rounded-button transition-all border border-brand-border/10 shadow-soft font-extrabold ${theme.buttonBg}`}
            >
              {isAuthenticated && profile ? (
                <>
                  <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-xs uppercase font-black tracking-widest">{profile.name?.charAt(0) || 'U'}</div>
                  <span>{profile.name?.split(' ')[0] || 'User'}</span>
                </>
              ) : (
                <>
                  <User size={15} />
                  <span>Sign In</span>
                </>
              )}
              <ChevronDown size={12} className={`transition-transform duration-200 ${showProfileDropdown ? 'rotate-180' : ''}`} />
            </button>

            {/* Profile Dropdown Menu */}
            {showProfileDropdown && (
              <div className="absolute right-0 top-full pt-2.5 w-60 z-50">
                <div className="bg-white text-brand-graphite border border-brand-border rounded-card shadow-elevated overflow-hidden flex flex-col font-bold text-xs">
                  
                  {isAuthenticated && profile ? (
                    <div className="p-4 border-b border-brand-border bg-slate-50/50 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-brand-blue/10 flex items-center justify-center text-brand-blue font-black uppercase">{profile.name?.charAt(0) || 'U'}</div>
                      <div className="flex flex-col leading-tight">
                        <span className="font-extrabold text-brand-graphite">{profile.name || 'User'}</span>
                        <span className="text-xs text-brand-slate font-medium">{profile.email}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 border-b border-brand-border bg-slate-50/50 flex flex-col items-start gap-2">
                      <span className="font-extrabold text-brand-graphite text-sm">Welcome</span>
                      <span className="text-xs text-brand-slate font-medium leading-tight">Sign in to access your orders, saved items, and settings.</span>
                      <button onClick={() => navigateTo('profile')} className="mt-1 w-full py-2 bg-brand-blue text-white rounded-button text-xs uppercase tracking-wider font-bold">Sign In / Register</button>
                    </div>
                  )}

                  <button
                    onClick={() => { navigateTo(isAuthenticated ? 'dashboard' : 'profile'); setShowProfileDropdown(false); }}
                    className="flex items-center gap-3.5 px-5 py-3 hover:bg-slate-50 transition-colors text-left"
                  >
                    <User size={15} className="text-brand-slate" /> My Profile
                  </button>
                  <button
                    onClick={() => { navigateTo('orders'); setShowProfileDropdown(false); }}
                    className="flex items-center gap-3.5 px-5 py-3 hover:bg-slate-50 transition-colors text-left"
                  >
                    <Package size={15} className="text-brand-slate" /> Orders & Tracking
                  </button>
                  <button
                    onClick={() => { setIsCartDrawerOpen(true); setShowProfileDropdown(false); }}
                    className="flex items-center gap-3.5 px-5 py-3 hover:bg-slate-50 transition-colors text-left border-b border-brand-border"
                  >
                    <ShoppingCart size={15} className="text-brand-slate" /> Active Cart
                  </button>
                  
                  {isAuthenticated && (
                    <button
                      onClick={() => { 
                        logout(); 
                        setShowProfileDropdown(false); 
                      }}
                      className="flex items-center gap-3.5 px-5 py-3 hover:bg-red-50 text-brand-red transition-colors text-left font-black"
                    >
                      <LogOut size={15} /> Logout
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => navigateTo('orders')}
            className="transition-colors flex items-center gap-2 hover:text-[#0066FF] text-brand-slate hover:text-brand-graphite"
          >
            <Briefcase size={15} />
            <span>Orders</span>
          </button>

          {/* Cart Button */}
          <button
            onClick={() => navigateTo('cart')}
            className="relative flex items-center gap-2 hover:opacity-85 transition-opacity text-brand-slate hover:text-brand-graphite"
          >
            <div className="relative">
              <ShoppingCart size={16} strokeWidth={2.5} />
              {cartItemCount > 0 && (
                <span className="absolute -top-2 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-orange px-1 text-[8.5px] font-black text-white">
                  {cartItemCount}
                </span>
              )}
            </div>
            <span>Cart</span>
            {cartItemCount > 0 && (
              <span className="text-xs font-black text-brand-graphite dark:text-white hidden lg:inline font-numbers">
                (₹{getCartTotal().toLocaleString('en-IN')})
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Cart Drawer */}
      <CartDrawer isOpen={isCartDrawerOpen} onClose={() => setIsCartDrawerOpen(false)} />

      {/* Location Modal */}
      <LocationModal isOpen={showLocationModal} onClose={() => setShowLocationModal(false)} />

      {/* EAN Barcode Scanner Modal */}
      <EanScannerModal
        isOpen={eanScannerOpen}
        onClose={() => setEanScannerOpen(false)}
        title="Scan or Enter EAN Barcode"
        subtitle="Scan any ShopIndia or Quick product barcode to jump straight to its details."
        initialValue={cleanEanCode(searchQuery)}
        onScanSuccess={(code) => {
          void handleEanResolved(code);
        }}
      />
    </header>
  );
};

