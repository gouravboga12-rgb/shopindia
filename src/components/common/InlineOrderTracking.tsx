import React, { useState, useEffect } from 'react';
import { getSocket } from '../../lib/socket';
import { api } from '../../lib/api';
import { RealWorldMap } from './RealWorldMap';
import { Bike, Wrench, Store, RefreshCw, CheckCircle2 } from 'lucide-react';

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
  };
}

interface InlineOrderTrackingProps {
  orderId: string;
  orderNumber?: string;
  orderStatus: string;
  vertical: 'quick' | 'services' | 'shop';
  initialOtp?: string | null;
  onOtpLoaded?: (otp: string) => void;
}

export const InlineOrderTracking: React.FC<InlineOrderTrackingProps> = ({
  orderId,
  orderStatus,
  vertical,
  initialOtp,
  onOtpLoaded,
}) => {
  const [data, setData] = useState<TrackingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [riderCoords, setRiderCoords] = useState<{ lat: number; lng: number; bearing: number; speed: number } | null>(null);
  const [liveStage, setLiveStage] = useState<string>('assigned');

  const isService = vertical === 'services';

  useEffect(() => {
    if (initialOtp && onOtpLoaded) {
      onOtpLoaded(initialOtp);
    }
  }, [initialOtp, onOtpLoaded]);

  const fetchTracking = async () => {
    try {
      const json = await api.get<TrackingData>(`/api/tracking/order/${orderId}`);
      setData(json);
      setLiveStage(json.status);
      setError(null);
      if (json.deliveryOtp && onOtpLoaded) {
        onOtpLoaded(json.deliveryOtp);
      }
      if (json.currentLocation) {
        setRiderCoords({
          lat: json.currentLocation.lat,
          lng: json.currentLocation.lng,
          bearing: json.currentLocation.bearing || 0,
          speed: json.currentLocation.speed || 0,
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Dispatch pending');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTracking();
  }, [orderId]);

  // Connect to live WebSocket room for telemetry
  useEffect(() => {
    if (!data?.deliveryId) return;

    // Do NOT connect to live telemetry if already delivered
    if (['delivered', 'completed'].includes(liveStage) || ['delivered', 'completed'].includes(orderStatus)) {
      return;
    }

    const socket = getSocket();
    socket.emit('join_delivery', { deliveryId: data.deliveryId });

    const handleLocationUpdate = (payload: { lat: number; lng: number; bearing?: number; speed?: number; stage?: string }) => {
      setRiderCoords({
        lat: payload.lat,
        lng: payload.lng,
        bearing: payload.bearing || 0,
        speed: payload.speed || 0,
      });
      if (payload.stage) {
        setLiveStage(payload.stage);
        if (['delivered', 'completed'].includes(payload.stage)) {
          socket.emit('leave_delivery', { deliveryId: data.deliveryId });
        }
      }
    };

    const handleStageChange = (payload: { stage: string }) => {
      if (payload.stage) {
        setLiveStage(payload.stage);
        if (['delivered', 'completed'].includes(payload.stage)) {
          socket.emit('leave_delivery', { deliveryId: data.deliveryId });
        }
      }
    };

    socket.on('delivery:location_update', handleLocationUpdate);
    socket.on('delivery:stage_changed', handleStageChange);

    return () => {
      socket.off('delivery:location_update', handleLocationUpdate);
      socket.off('delivery:stage_changed', handleStageChange);
      socket.emit('leave_delivery', { deliveryId: data.deliveryId });
    };
  }, [data?.deliveryId, liveStage, orderStatus]);

  const getStageDisplay = (stage: string) => {
    if (isService) {
      switch (stage) {
        case 'broadcasted':
          return { title: 'Assigning Certified Technician 👨‍🔧', color: 'text-amber-700 bg-amber-50' };
        case 'assigned':
        case 'arrived_pickup':
          return { title: 'Technician Confirmed & Preparing Tools 🧰', color: 'text-blue-700 bg-blue-50' };
        case 'picked_up':
          return { title: 'Technician En Route to Your Address 🛠️', color: 'text-emerald-700 bg-emerald-50' };
        case 'arrived_customer':
          return { title: 'Technician Arrived at Location 📍', color: 'text-purple-700 bg-purple-50' };
        case 'delivered':
        case 'completed':
          return { title: 'Service Completed Successfully! ✅', color: 'text-emerald-800 bg-emerald-100' };
        default:
          return { title: 'Service In Progress', color: 'text-slate-700 bg-slate-100' };
      }
    }
    switch (stage) {
      case 'broadcasted':
        return { title: 'Broadcasting to Nearby Riders 🛵', color: 'text-amber-700 bg-amber-50' };
      case 'assigned':
        return { title: 'Partner Heading to Store 🏪', color: 'text-blue-700 bg-blue-50' };
      case 'arrived_pickup':
        return { title: 'Partner at Store (Verifying & Packing) 📦', color: 'text-indigo-700 bg-indigo-50' };
      case 'picked_up':
        return { title: 'Partner On The Way to Customer ⚡', color: 'text-emerald-700 bg-emerald-50' };
      case 'arrived_customer':
        return { title: 'Partner Arrived at Customer Doorstep 🎉', color: 'text-purple-700 bg-purple-50' };
      case 'delivered':
        return { title: 'Delivered Successfully! ✅', color: 'text-emerald-800 bg-emerald-100' };
      default:
        return { title: 'In Transit', color: 'text-slate-700 bg-slate-100' };
    }
  };

  if (loading) {
    return (
      <div className="h-56 bg-slate-50 rounded-2xl border border-brand-border flex flex-col items-center justify-center p-4 text-center">
        <RefreshCw className="w-6 h-6 text-orange-500 animate-spin mb-2" />
        <p className="text-xs font-bold text-slate-700">Connecting to Live Radar...</p>
        <p className="text-[11px] text-slate-400 mt-0.5">Fetching telemetry & map waypoints</p>
      </div>
    );
  }

  // CRITICAL REQUIREMENT: Stop live tracking immediately once delivered or completed!
  const isDelivered =
    ['delivered', 'completed'].includes(liveStage) ||
    ['delivered', 'completed'].includes((orderStatus || '').toLowerCase());

  if (isDelivered) {
    return (
      <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-sm shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">
              {isService ? 'Service Completed Successfully' : 'Order Delivered Successfully'}
            </h4>
            <p className="text-xs text-emerald-700 font-medium mt-0.5">
              Live GPS tracking concluded • Telemetry disconnected
            </p>
          </div>
        </div>
        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-full shrink-0">
          Delivered
        </span>
      </div>
    );
  }

  // Show live map while partner has picked up items, OR immediately for assigned service technicians
  const isPickedUp =
    (isService && liveStage === 'assigned') ||
    ['picked_up', 'on_the_way', 'in_transit', 'arrived_customer'].includes(liveStage) ||
    ['shipped', 'on_the_way', 'in_transit'].includes((orderStatus || '').toLowerCase());

  // Show Store Preparation / Dispatch Standby card before rider picks up the order from the store
  if (!data || error || !isPickedUp) {
    const isAssigned = data && ['assigned', 'arrived_pickup'].includes(liveStage);
    return (
      <div className="h-56 bg-gradient-to-br from-amber-50/70 via-orange-50/40 to-slate-50 rounded-2xl border border-amber-200/80 p-5 flex flex-col justify-between shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="p-3 bg-amber-500 text-white rounded-2xl shadow-sm">
            {isService ? <Wrench className="w-5 h-5" /> : <Store className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                {isAssigned
                  ? liveStage === 'arrived_pickup' ? 'Partner at Store' : 'Partner Assigned'
                  : isService ? 'Technician Scheduled' : 'Store Packing Items'}
              </span>
              {data?.rider && (
                <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  {data.rider.avatar ? (
                    <img
                      src={data.rider.avatar}
                      alt={data.rider.name}
                      className="w-5 h-5 rounded-full object-cover border border-orange-200 shrink-0"
                    />
                  ) : isService ? (
                    <Wrench className="w-3 h-3 text-purple-600" />
                  ) : (
                    <Bike className="w-3 h-3 text-orange-600" />
                  )}
                  {data.rider.name}
                </span>
              )}
            </div>
            <h4 className="text-sm sm:text-base font-bold text-slate-900">
              {isAssigned
                ? liveStage === 'arrived_pickup'
                  ? `Partner ${data?.rider?.name || 'Gourav'} is at the store verifying and packing your items`
                  : `Partner ${data?.rider?.name || 'Gourav'} is heading to the store to collect your package`
                : isService
                ? 'Certified technician dispatch scheduled'
                : 'Merchant store is preparing your items'}
            </h4>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              📍 Live Street GPS map tracking will automatically activate the moment your {isService ? 'technician' : 'delivery partner'} picks up the order from the shop and starts traveling to your doorstep.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between pt-3 border-t border-amber-200/60 text-[11px] text-slate-500 font-medium">
          <span className="flex items-center gap-2 text-amber-800 font-semibold">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
            {isAssigned ? 'Awaiting Store Handover' : 'Preparing Order'}
          </span>
          <button
            onClick={() => fetchTracking()}
            className="text-amber-800 font-bold hover:underline flex items-center gap-1 text-[11px]"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
      </div>
    );
  }

  const stageInfo = getStageDisplay(liveStage);
  const cleanDropoffAddress =
    data.dropoff.address && data.dropoff.address.replace(/[,\s]/g, '').length > 0
      ? data.dropoff.address
      : 'Customer Doorstep';

  return (
    <div className="space-y-2.5">
      {/* Telemetry Stage & Partner Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border border-brand-border/70 bg-slate-50">
        <div className="flex items-center gap-2">
          <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${stageInfo.color}`}>
            {stageInfo.title}
          </span>
          {data.rider && (
            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
              {data.rider.avatar ? (
                <img
                  src={data.rider.avatar}
                  alt={data.rider.name}
                  className="w-5 h-5 rounded-full object-cover border border-orange-200 shrink-0"
                />
              ) : isService ? (
                <Wrench className="w-3 h-3 text-purple-600" />
              ) : (
                <Bike className="w-3 h-3 text-orange-600" />
              )}
              {data.rider.name}
            </span>
          )}
        </div>
        <div className="text-right">
          <span className="text-[11px] font-black text-emerald-700 font-mono">
            {data.distanceKm} km
          </span>
        </div>
      </div>

      {/* Embedded Swiggy / Zomato Style RealWorldMap */}
      <div className="relative isolate z-0 rounded-2xl overflow-hidden border border-brand-border shadow-sm">
        <RealWorldMap
          pickup={{
            name: data.pickup.name,
            address: data.pickup.address,
            lat: data.pickup.lat,
            lng: data.pickup.lng,
          }}
          dropoff={{
            name: data.dropoff.name,
            address: cleanDropoffAddress,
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
          height="220px"
          darkMode={false}
          viewerRole="customer"
        />
      </div>
    </div>
  );
};
