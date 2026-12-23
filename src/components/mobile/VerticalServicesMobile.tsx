import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { useCustomer } from '../../context/CustomerContext';
import { useProducts } from '../../hooks/useProducts';
import { useCategories } from '../../hooks/useCategories';
import {
  Star, Heart, Calendar, Home, Wrench,
  Clock, Bell, MapPin
} from 'lucide-react';
import { TimeSlotWheelPickerModal, type SlotConfirmationData } from '../common/TimeSlotWheelPickerModal';
import { requireCustomerAuth } from '../../lib/customerAuth';
import type { Product } from '../../data/types';
import { HeroSkeleton, CategoryStripSkeleton, ProductGridSkeleton, ScrollRevealCard, useTransitionSkeleton } from '../common/Skeleton';

type ServiceSubVertical = 'home' | 'vehicle';

const HOME_CATEGORIES = [
  'All',
  'AC Repair & Service',
  'Electrician & Home Wiring',
  'Plumber & Sanitary Care',
  'Deep House Cleaning & Pest',
  'Appliance Maintenance',
  'Salon & Grooming at Home',
  'Carpentry & Woodwork',
  'Painting & Waterproofing',
];

const VEHICLE_CATEGORIES = [
  'All',
  'Periodic Car/Bike Service',
  'Doorstep Foam Wash & Spa',
  'Emergency Roadside Towing (24x7)',
  'Battery Jumpstart & Check',
  'Brakes, Tyres & Wheel Balancing',
];

export const VerticalServicesMobile: React.FC = () => {
  const { addToCart, navigateTo, userCoords, addNotification, location } = useApp();
  const { products, loading: productsLoading } = useProducts();
  const { categories: apiCategories } = useCategories();

  const [activeSubVertical, setActiveSubVertical] = useState<ServiceSubVertical>('home');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [bookingService, setBookingService] = useState<Product | null>(null);
  const showSkeleton = useTransitionSkeleton(`services-mobile-${activeSubVertical}`, 220) || (productsLoading && products.length === 0);
  const [selectedDate, setSelectedDate] = useState('Tomorrow');
  const [selectedTime, setSelectedTime] = useState('10:00 AM');
  const [notifiedLeadIds, setNotifiedLeadIds] = useState<Record<string, boolean>>({});
  const locationKey = [
    String(userCoords?.city || '').trim().toLowerCase(),
    String(userCoords?.pincode || '').trim(),
    userCoords?.lat != null ? Number(userCoords.lat).toFixed(3) : '',
    userCoords?.lng != null ? Number(userCoords.lng).toFixed(3) : '',
    String(location || '').trim().toLowerCase(),
  ].join('|');
  const { wishlist, toggleWishlist: customerToggleWishlist } = useCustomer();

  const services = products.filter((p) => {
    if (p.vertical !== 'services') return false;
    const isVehicle = p.subVertical === 'vehicle_service' || p.serviceType === 'vehicle' ||
      p.category?.toLowerCase().includes('vehicle') || p.category?.toLowerCase().includes('car') || p.category?.toLowerCase().includes('bike') ||
      p.title?.toLowerCase().includes('car') || p.title?.toLowerCase().includes('bike') || p.title?.toLowerCase().includes('towing') || p.title?.toLowerCase().includes('mechanic');

    return activeSubVertical === 'vehicle' ? isVehicle : !isVehicle;
  });

  // Dynamically derive live category aisles from Admin API + Products
  const activeCategories = useMemo(() => {
    const fromApi = apiCategories
      .filter((c) => {
        if (c.isActive === false) return false;
        const v = (c.vertical || '').toLowerCase();
        if (activeSubVertical === 'home') return v === 'services_home' || v === 'services';
        if (activeSubVertical === 'vehicle') return v === 'services_vehicle';
        return v === 'services';
      })
      .map((c) => c.name);

    const fromProds = services.map((p) => p.category).filter(Boolean);
    const fallback = activeSubVertical === 'home' ? HOME_CATEGORIES : VEHICLE_CATEGORIES;

    const merged = Array.from(new Set([...fromApi, ...fromProds, ...fallback.slice(1)]))
      .filter((cat) => cat !== 'Electrician & Plumber' && cat !== 'Carpentry & Painting');
    return ['All', ...merged];
  }, [apiCategories, activeSubVertical, services]);

  const currentServices = !selectedCategory || selectedCategory === 'All'
    ? services
    : services.filter((p) => {
      if (p.category === selectedCategory || (p.tags && p.tags.includes(selectedCategory))) return true;
      const catLower = (p.category || '').toLowerCase();
      const titleLower = (p.title || '').toLowerCase();
      const selLower = selectedCategory.toLowerCase();

      if (selLower.includes('electrician') && (catLower.includes('electric') || titleLower.includes('electric') || titleLower.includes('wiring'))) return true;
      if (selLower.includes('plumber') && (catLower.includes('plumb') || titleLower.includes('plumb') || titleLower.includes('pipe') || titleLower.includes('leak') || titleLower.includes('tap'))) return true;
      if (selLower.includes('ac') && (catLower.includes('ac') || titleLower.includes('ac') || titleLower.includes('cooling'))) return true;
      if (selLower.includes('cleaning') && (catLower.includes('clean') || titleLower.includes('clean') || titleLower.includes('pest'))) return true;
      if (selLower.includes('carpentry') && (catLower.includes('carpent') || titleLower.includes('carpent') || titleLower.includes('wood') || titleLower.includes('furniture'))) return true;
      if (selLower.includes('painting') && (catLower.includes('paint') || titleLower.includes('paint'))) return true;
      if (selLower.includes('salon') && (catLower.includes('salon') || titleLower.includes('salon') || titleLower.includes('groom') || titleLower.includes('hair'))) return true;
      if (selLower.includes('appliance') && (catLower.includes('appliance') || titleLower.includes('appliance') || titleLower.includes('machine') || titleLower.includes('refrigerator'))) return true;

      return false;
    });

  const handleBookClick = (service: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!requireCustomerAuth('book a service appointment')) return;
    setBookingService(service);
    setSelectedDate('Tomorrow');
    const slots = service.serviceSlots && service.serviceSlots.length > 0
      ? service.serviceSlots
      : ['08:00 AM', '10:00 AM', '01:00 PM', '04:00 PM', '06:00 PM'];
    setSelectedTime(slots[0] || '10:00 AM');
  };


  const confirmBooking = (slotData?: SlotConfirmationData) => {
    if (!requireCustomerAuth('book a service appointment')) return;
    if (!bookingService) return;

    const isInstant = slotData?.mode === 'instant';
    const dateStr = isInstant ? 'Today' : (slotData?.date || selectedDate);
    const timeStr = isInstant ? 'Instant Match (15–30 Min ETA)' : (slotData?.time || selectedTime);
    const formattedSlot = isInstant
      ? '⚡ Instant Match (15–30 Min ETA)'
      : `${dateStr} at ${timeStr}`;

    const bookingDetails: Product = {
      ...bookingService,
      deliveryTime: formattedSlot,
      specs: {
        ...bookingService.specs,
        'Scheduled Slot': formattedSlot,
        'Booking Mode': isInstant ? 'instant' : 'scheduled',
        'Selected Address ID': slotData?.selectedAddressId || '',
        'Address Details': slotData?.addressDetails || '',
        'Customer Phone': slotData?.contactPhone || '',
        'Customer WhatsApp': slotData?.whatsappPhone || '',
        'Special Notes': slotData?.notes || '',
        'Service Vertical': activeSubVertical === 'home' ? 'Home Services' : 'Vehicle Services',
        'Technician': 'Certified Professional Assigned',
      },
    };
    addToCart(bookingDetails);
    setBookingService(null);
    navigateTo('cart');
  };

  const handleNotifyMe = async (service: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    const notifyKey = `${locationKey}::${service.id}`;
    if (notifiedLeadIds[notifyKey]) return;

    try {
      const rawBase = import.meta.env.VITE_API_URL || '';
      const base = rawBase.replace(/\/api\/?$/, '').replace(/\/$/, '');
      await fetch(`${base}/api/products/demand-lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceName: service.title,
          category: service.category,
          locality: location || userCoords?.city,
          pincode: userCoords?.pincode,
          city: userCoords?.city,
          lat: userCoords?.lat,
          lng: userCoords?.lng,
        }),
      });

      setNotifiedLeadIds((prev) => ({ ...prev, [notifyKey]: true }));

      addNotification({
        type: 'service',
        title: 'Demand Request Registered 🔔',
        message: `We've noted your request for "${service.title}" in ${location || userCoords?.city || 'your area'}. We will notify you when service coverage begins!`,
        icon: Bell,
        color: 'text-blue-600',
        bg: 'bg-blue-50',
      });
    } catch (err) {
      console.error('Failed to register demand lead:', err);
    }
  };

  const toggleWishlist = (productId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    customerToggleWishlist(productId);
  };

  if (showSkeleton) {
    return (
      <div className="w-full flex flex-col gap-4 py-4 px-3 bg-[#FAF9F6] min-h-screen pb-32">
        <CategoryStripSkeleton count={4} />
        <HeroSkeleton heightClass="h-[150px]" />
        <ProductGridSkeleton count={4} colsClass="grid-cols-2 gap-3" />
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-3 py-3 px-3 bg-[#FAF9F6] min-h-screen text-slate-800 font-sans pb-32">
      {/* 1. Mobile Sub-Vertical Switcher */}
      <div className="flex items-center gap-1.5 p-1 bg-white rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => {
            setActiveSubVertical('home');
            setSelectedCategory('');
          }}
          className={`flex-1 py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${activeSubVertical === 'home'
            ? 'bg-amber-600 text-white shadow-md'
            : 'text-slate-600 bg-slate-50'
            }`}
        >
          <Home className="w-3.5 h-3.5" />
          <span>Home Services</span>
        </button>

        <button
          onClick={() => {
            setActiveSubVertical('vehicle');
            setSelectedCategory('');
          }}
          className={`flex-1 py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${activeSubVertical === 'vehicle'
            ? 'bg-blue-700 text-white shadow-md'
            : 'text-slate-600 bg-slate-50'
            }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Vehicle Care</span>
        </button>
      </div>

      {/* 2. Horizontal Categories */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
        {activeCategories.map((cat) => {
          const isSelected = selectedCategory === cat || (!selectedCategory && cat === 'All');
          return (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat === 'All' ? '' : cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${isSelected
                ? activeSubVertical === 'home'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-blue-700 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200'
                }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* 4. Services List Cards */}
      <div className="space-y-3">
        {currentServices.map((service, idx) => {
          const discount = service.originalPrice > service.price
            ? Math.round(((service.originalPrice - service.price) / service.originalPrice) * 100)
            : 0;

          return (
            <ScrollRevealCard
              key={service.id}
              index={idx}
              cols={1}
              className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-2.5 relative"
            >
              <div
                onClick={() => navigateTo('detail', service.id)}
                className="flex flex-col gap-2.5 relative cursor-pointer"
              >
                {discount > 0 && (
                  <span className="absolute top-2 left-2 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded shadow-sm z-10">
                    {discount}% OFF
                  </span>
                )}

                <button
                  onClick={(e) => toggleWishlist(service.id, e)}
                  className="absolute top-3 right-3 p-1.5 rounded-full bg-white/90 text-slate-400 hover:text-red-500 shadow-sm z-10"
                >
                  <Heart size={13} className={wishlist.includes(service.id) ? 'fill-red-500 text-red-500' : ''} />
                </button>

                <div className="flex gap-3">
                  {/* Image */}
                  <div className="w-24 h-24 rounded-xl bg-slate-100 overflow-hidden shrink-0 relative">
                    <img
                      src={service.image || (activeSubVertical === 'vehicle' ? 'https://images.unsplash.com/photo-1487754180451-c456f719a1fc?w=300&auto=format&fit=crop&q=60' : 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=300&auto=format&fit=crop&q=60')}
                      alt={service.title}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = activeSubVertical === 'vehicle'
                          ? 'https://images.unsplash.com/photo-1487754180451-c456f719a1fc?w=300&auto=format&fit=crop&q=60'
                          : 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=300&auto=format&fit=crop&q=60';
                      }}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute bottom-1 left-1 bg-black/60 text-white text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                      <span>{service.rating || 4.8}</span>
                    </div>
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2 mb-1">
                        {service.title}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-semibold mb-1">
                        <Clock size={11} className="text-amber-600" />
                        <span>{service.durationEstimate || '45-90 min'}</span>
                      </div>

                      {service.isServiceAvailable === false && (
                        <div className="flex items-center gap-1 text-[9.5px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 mt-0.5">
                          <MapPin size={10} className="text-amber-600 shrink-0" />
                          <span>Not Available in Your Locality Yet</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-1">
                      <div>
                        <span className="text-sm font-black text-slate-900">₹{service.price}</span>
                        {service.originalPrice > service.price && (
                          <span className="text-[10px] text-slate-400 line-through block">₹{service.originalPrice}</span>
                        )}
                      </div>

                      {service.isServiceAvailable === false ? (() => {
                        const isNotified = Boolean(notifiedLeadIds[`${locationKey}::${service.id}`]);
                        return (
                        <button
                          onClick={(e) => handleNotifyMe(service, e)}
                          className={`px-2.5 py-1 text-[10.5px] font-black rounded-xl shadow-xs flex items-center gap-1 ${isNotified
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                            : 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white'
                            }`}
                        >
                          <Bell size={10} className={isNotified ? 'fill-emerald-600' : ''} />
                          <span>{isNotified ? 'Notified ✓' : 'Notify Me'}</span>
                        </button>
                        );
                      })() : (
                        <button
                          onClick={(e) => handleBookClick(service, e)}
                          className={`px-3 py-1.5 text-xs font-black rounded-xl text-white shadow-sm flex items-center gap-1 ${activeSubVertical === 'home'
                            ? 'bg-amber-600 hover:bg-amber-700'
                            : 'bg-blue-600 hover:bg-blue-700'
                            }`}
                        >
                          <Calendar size={11} />
                          <span>Book Slot</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </ScrollRevealCard>
          );
        })}
      </div>

      {/* Slot Booking Dialog (Wheel/Roller Picker matching reference) */}
      <TimeSlotWheelPickerModal
        isOpen={!!bookingService}
        onClose={() => setBookingService(null)}
        serviceId={bookingService?.id}
        serviceTitle={bookingService?.title || ''}
        price={bookingService?.price || 0}
        supportedBookingModes={
          bookingService?.tags?.includes('instant_only')
            ? 'instant'
            : bookingService?.tags?.includes('scheduled_only')
              ? 'scheduled'
              : 'both'
        }
        onConfirm={confirmBooking}
      />
    </div>
  );
};
