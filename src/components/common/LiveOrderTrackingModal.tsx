import React, { useState, useEffect } from 'react';
import { getSocket } from '../../lib/socket';
import { api } from '../../lib/api';
import {
  X,
  Bike,
  Store,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { RealWorldMap } from './RealWorldMap';

interface TrackingData {
  deliveryId: string;
  orderId: string;
  orderNumber?: string;
  status: string;
  distanceKm: number;
  deliveryOtp?: string;
  pickup: {
    name: string;
    address: string;
    phone?: string;
    lat: number;
    lng: number;
  };
  dropoff: {
    name: string;
    address: string;
    phone?: string;
    lat: number;
    lng: number;
  };
  rider?: {
    id: string;
    name: string;
    phone?: string;
    avatar?: string | null;
    vehicleType: string;
    vehicleNumber?: string;
    rating: number;
  } | null;
  currentLocation: {
    lat: number;
    lng: number;
    bearing: number;
    speed: number;
    updatedAt: string;
  } | null;
}

interface LiveOrderTrackingModalProps {
  orderId: string;
  onClose: () => void;
  viewerRole?: 'customer' | 'vendor';
  onOrderDelivered?: () => void;
}

export const LiveOrderTrackingModal: React.FC<LiveOrderTrackingModalProps> = ({
  orderId,
  onClose,
  viewerRole = 'customer',
  onOrderDelivered,
}) => {
  const [data, setData] = useState<TrackingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [riderCoords, setRiderCoords] = useState<{ lat: number; lng: number; bearing: number; speed: number } | null>(null);
  const [liveStage, setLiveStage] = useState<string>('assigned');
  const [autoCloseCountdown, setAutoCloseCountdown] = useState<number | null>(null);

  const isDelivered = liveStage === 'delivered' || data?.status === 'delivered';

  // Handle auto-close countdown when order is delivered
  useEffect(() => {
    if (isDelivered) {
      if (onOrderDelivered) {
        onOrderDelivered();
      }
      if (autoCloseCountdown === null) {
        setAutoCloseCountdown(4);
      }
    }
  }, [isDelivered, autoCloseCountdown, onOrderDelivered]);

  useEffect(() => {
    if (autoCloseCountdown === null) return;
    if (autoCloseCountdown <= 0) {
      onClose();
      return;
    }
    const timer = setTimeout(() => {
      setAutoCloseCountdown(prev => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [autoCloseCountdown, onClose]);

  // Initial fetch of tracking info
  useEffect(() => {
    let isMounted = true;
    const fetchTracking = async () => {
      try {
        setLoading(true);
        const json = await api.get<TrackingData>(`/api/tracking/order/${orderId}`);
        if (isMounted) {
          setData(json);
          setLiveStage(json.status);
          if (json.currentLocation && json.currentLocation.lat != null) {
            setRiderCoords({
              lat: json.currentLocation.lat,
              lng: json.currentLocation.lng,
              bearing: json.currentLocation.bearing || 0,
              speed: json.currentLocation.speed || 0,
            });
          } else {
            setRiderCoords(null);
          }
        }
      } catch (err: unknown) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Tracking unavailable');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchTracking();
    return () => { isMounted = false; };
  }, [orderId]);

  // Connect to live WebSocket room for real-time rider GPS pings
  useEffect(() => {
    if (!data?.deliveryId) return;

    const socket = getSocket();
    socket.emit('join_delivery', { deliveryId: data.deliveryId });
    socket.emit('join_order', { orderId });

    // Rider coordinate update (every ~3s from rider phone or background REST push)
    const handleLocationUpdate = (payload: { lat: number; lng?: number; lon?: number; bearing?: number; heading?: number; speed?: number; stage?: string }) => {
      setRiderCoords({
        lat: payload.lat,
        lng: payload.lng ?? payload.lon ?? 0,
        bearing: payload.bearing ?? payload.heading ?? 0,
        speed: payload.speed || 0,
      });
      if (payload.stage) {
        setLiveStage(payload.stage);
      }
    };

    // Stage change update (picked_up, arrived, delivered)
    const handleStageChange = (payload: { stage: string }) => {
      if (payload.stage) {
        setLiveStage(payload.stage);
      }
    };

    socket.on('delivery:location_update', handleLocationUpdate);
    socket.on('captain_location_changed', handleLocationUpdate);
    socket.on('delivery:stage_changed', handleStageChange);

    return () => {
      socket.off('delivery:location_update', handleLocationUpdate);
      socket.off('captain_location_changed', handleLocationUpdate);
      socket.off('delivery:stage_changed', handleStageChange);
      socket.emit('leave_delivery', { deliveryId: data.deliveryId });
      socket.emit('leave_order', { orderId });
    };
  }, [data?.deliveryId, orderId]);

  const getStageTitle = (stage: string) => {
    switch (stage) {
      case 'broadcasted': return 'Searching for Nearby Partner 🛵';
      case 'assigned': return 'Partner Heading to Store 🏪';
      case 'arrived_pickup': return 'Partner at Store (Packing Items) 📦';
      case 'picked_up': return 'Partner On The Way to Customer ⚡';
      case 'arrived_customer': return 'Partner Arrived at Customer Doorstep 🎉';
      case 'delivered': return 'Delivered Successfully! ✅';
      default: return 'In Transit';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-100">
        
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90 sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold shadow-md ${
              isDelivered
                ? 'bg-gradient-to-tr from-emerald-500 to-green-600 text-white shadow-emerald-500/20'
                : 'bg-gradient-to-tr from-orange-500 to-amber-500 text-slate-950 shadow-orange-500/20'
            }`}>
              {isDelivered ? <CheckCircle2 className="w-5 h-5" /> : <Bike className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-white text-sm sm:text-base">
                  {isDelivered ? 'Delivery Completed' : 'Live Dispatch Radar'}
                </h3>
                {isDelivered ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-[10px] font-bold">
                    Delivered
                  </span>
                ) : (
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                )}
              </div>
              <p className="text-[11px] font-mono text-slate-400">
                Order #{data?.orderNumber || orderId.slice(0, 8)} {isDelivered ? '• Completed' : ''}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <div className="w-10 h-10 mx-auto border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-slate-400 font-medium">Connecting to live tracking gateway...</p>
            </div>
          ) : error || !data ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-300">{error || 'Order tracking not found.'}</p>
              <p className="text-xs text-slate-500">
                Live radar tracking is active for Quick-Commerce orders with an assigned delivery partner.
              </p>
            </div>
          ) : (
            <>
              {/* Delivered Celebratory Banner with Auto-Close Notice */}
              {isDelivered && (
                <div className="bg-gradient-to-r from-emerald-950/80 via-emerald-900/60 to-slate-900 border border-emerald-500/40 rounded-2xl p-4 shadow-lg flex items-center justify-between gap-3 animate-in fade-in">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-xl shrink-0">
                      <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                    </div>
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-white">Delivered Successfully! 🎉</h4>
                      <p className="text-xs text-emerald-300/90 mt-0.5">
                        Order verified via customer OTP. Live GPS tracking has concluded.
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[11px] font-mono text-emerald-300 font-bold bg-slate-900/90 px-3 py-1.5 rounded-xl border border-emerald-500/40 block">
                      Auto-closing in {autoCloseCountdown ?? 0}s
                    </span>
                  </div>
                </div>
              )}

              {/* Trip Stage Banner */}
              <div className="bg-gradient-to-r from-slate-850 via-slate-800 to-slate-850 border border-slate-700/60 rounded-2xl p-4 shadow-md">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-orange-400 font-mono">
                      Current Status
                    </span>
                    <h4 className="text-sm sm:text-base font-black text-white mt-0.5">
                      {getStageTitle(liveStage)}
                    </h4>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400">Est. Distance</span>
                    <p className="text-base font-bold text-emerald-400">{data.distanceKm} km</p>
                  </div>
                </div>
              </div>

              {/* Real World Interactive Street Map (Customer sees map once partner picks up; Vendor sees immediately on accept) */}
              {viewerRole === 'customer' && ['broadcasted', 'assigned', 'arrived_pickup', 'placed', 'confirmed', 'packed'].includes(liveStage) ? (
                <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-6 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center mx-auto text-orange-400">
                    <Bike className="w-6 h-6 animate-pulse" />
                  </div>
                  <h4 className="text-sm font-black text-white">
                    {liveStage === 'broadcasted' ? 'Awaiting Captain Dispatch' : 'Partner Heading to Store for Pickup'}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Live turn-by-turn bike tracking will appear automatically as soon as your partner picks up the order and heads toward your doorstep.
                  </p>
                </div>
              ) : (
                <RealWorldMap
                  pickup={{
                    name: data.pickup.name,
                    address: data.pickup.address,
                    lat: data.pickup.lat,
                    lng: data.pickup.lng,
                  }}
                  dropoff={{
                    name: data.dropoff.name,
                    address: data.dropoff.address && data.dropoff.address.replace(/[,\s]/g, '').length > 0 ? data.dropoff.address : 'Customer Doorstep',
                    lat: data.dropoff.lat,
                    lng: data.dropoff.lng,
                }}
                rider={{
                  lat: riderCoords?.lat,
                  lng: riderCoords?.lng,
                  bearing: riderCoords?.bearing,
                  speed: riderCoords?.speed,
                  name: data.rider?.name,
                  vehicleType: data.rider?.vehicleType,
                }}
                currentStage={liveStage}
                height="260px"
                darkMode={true}
                viewerRole={viewerRole}
              />
              )}

              {/* Customer 4-Digit Verification OTP (Displayed for Customer) */}
              {viewerRole === 'customer' && data.deliveryOtp && (
                <div className="p-4 bg-gradient-to-r from-amber-950/60 to-orange-950/60 border border-amber-500/40 rounded-2xl flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-amber-500/10 rounded-xl text-amber-400 border border-amber-500/30">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider block">
                        Customer Delivery OTP
                      </span>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Share this 4-digit code with the partner upon arrival
                      </p>
                    </div>
                  </div>
                  <div className="font-mono text-2xl font-black text-amber-300 bg-slate-900 px-3.5 py-1.5 rounded-xl border border-amber-500/50 shadow-inner tracking-widest">
                    {data.deliveryOtp}
                  </div>
                </div>
              )}

              {/* Assigned Rider Info Card */}
              {data.rider ? (
                <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {data.rider.avatar ? (
                      <img
                        src={data.rider.avatar}
                        alt={data.rider.name}
                        className="w-12 h-12 rounded-full object-cover border-2 border-amber-400/70 shadow-md shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-500 to-orange-600 flex items-center justify-center font-bold text-white text-lg shadow-md shrink-0">
                        {data.rider.name[0].toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <h5 className="font-bold text-white text-sm">{data.rider.name}</h5>
                        <span className="flex items-center gap-0.5 text-[11px] font-semibold text-amber-400 bg-amber-950/80 px-1.5 py-0.5 rounded border border-amber-500/30">
                          <Star className="w-3 h-3 fill-amber-400" />
                          {data.rider.rating.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {data.rider.vehicleType.toUpperCase()} {data.rider.vehicleNumber ? `• ${data.rider.vehicleNumber}` : ''}
                      </p>
                      <span className="text-[10px] font-medium text-emerald-400 flex items-center gap-1 mt-0.5">
                        <ShieldCheck className="w-3 h-3" /> ShopIndia Verified Partner
                      </span>
                    </div>
                  </div>

                  {data.rider.phone && (
                    <a
                      href={`tel:${data.rider.phone}`}
                      className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-md transition-all shrink-0 cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call Partner</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="p-4 bg-slate-800/40 border border-slate-700/60 rounded-2xl text-center text-xs text-slate-400">
                  Searching for nearest available delivery partner in your area...
                </div>
              )}

              {/* Destination Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-slate-850/60 border border-slate-800 p-3 rounded-xl space-y-1">
                  <span className="text-[10px] font-semibold text-orange-400 flex items-center gap-1">
                    <Store className="w-3.5 h-3.5" /> Pickup Store
                  </span>
                  <p className="font-bold text-white truncate">{data.pickup.name}</p>
                  <p className="text-slate-400 text-[11px] line-clamp-1">{data.pickup.address}</p>
                </div>
                <div className="bg-slate-850/60 border border-slate-800 p-3 rounded-xl space-y-1">
                  <span className="text-[10px] font-semibold text-emerald-400 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> Delivery Address
                  </span>
                  <p className="font-bold text-white truncate">{data.dropoff.name}</p>
                  <p className="text-slate-400 text-[11px] line-clamp-1">{data.dropoff.address}</p>
                </div>
              </div>

            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between">
          {isDelivered ? (
            <span className="text-xs text-emerald-400 font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Live tracking completed • Auto-closing in {autoCloseCountdown ?? 0}s
            </span>
          ) : (
            <span className="text-xs text-slate-400 font-mono">Live GPS Stream Active</span>
          )}
          <button
            onClick={onClose}
            className={`px-4 py-2 font-bold text-xs rounded-xl transition-all cursor-pointer ${
              isDelivered
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            {isDelivered ? 'Close Radar (Done)' : 'Close Radar'}
          </button>
        </div>

      </div>
    </div>
  );
};
