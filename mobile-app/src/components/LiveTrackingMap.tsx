import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import Svg, { Rect, Path, Circle, Ellipse } from 'react-native-svg';
import { Navigation, Layers } from 'lucide-react-native';
import { COLORS } from '../constants/theme';

interface PointCoord {
  name: string;
  address?: string;
  lat: number;
  lng: number;
}

interface RiderCoord {
  lat?: number;
  lng?: number;
  bearing?: number;
  speed?: number;
  name?: string;
}

interface LiveTrackingMapProps {
  pickup: PointCoord;
  dropoff: PointCoord;
  rider?: RiderCoord | null;
  currentStage?: string;
  viewerRole?: 'customer' | 'rider' | 'vendor';
  height?: number;
  onOpenNavigation?: () => void;
}

/**
 * Top-down bird's-eye motorcycle SVG avatar facing North (0 deg),
 * so Marker rotation={heading} turns cleanly like Rapido / Zomato live tracking.
 */
const TopDownBikeMarker: React.FC<{ heading: number }> = ({ heading }) => (
  <View style={styles.bikeMarkerWrap}>
    <View
      style={[
        styles.bikeCircle,
        { transform: [{ rotate: `${Math.round(heading || 0)}deg` }] },
      ]}
    >
      <Svg width={26} height={30} viewBox="0 0 24 32">
        {/* Front Wheel */}
        <Rect x={10} y={1.5} width={4} height={6} rx={2} fill="#1E293B" stroke="#E2E8F0" strokeWidth={1} />
        {/* Handlebars & Grips */}
        <Path d="M4.5 9L19.5 9" stroke="#F8FAFC" strokeWidth={2.6} strokeLinecap="round" />
        <Circle cx={4.5} cy={9} r={1.6} fill="#F97316" />
        <Circle cx={19.5} cy={9} r={1.6} fill="#F97316" />
        {/* Front Fairing & Headlight */}
        <Path d="M9 6L15 6L16 14L8 14Z" fill="#F97316" />
        <Ellipse cx={12} cy={10.5} rx={2.8} ry={1.8} fill="#FDE047" />
        {/* Rider / Seat Body */}
        <Rect x={8.5} y={14} width={7} height={9.5} rx={3} fill="#0F2C59" stroke="#FFFFFF" strokeWidth={1.2} />
        {/* Rear Wheel */}
        <Rect x={10} y={23.5} width={4} height={6} rx={2} fill="#1E293B" stroke="#E2E8F0" strokeWidth={1} />
      </Svg>
    </View>
  </View>
);

export const LiveTrackingMap: React.FC<LiveTrackingMapProps> = ({
  pickup,
  dropoff,
  rider,
  currentStage = 'picked_up',
  viewerRole = 'customer',
  height = 240,
  onOpenNavigation,
}) => {
  const mapRef = useRef<MapView | null>(null);
  const [routeCoords, setRouteCoords] = useState<Array<{ latitude: number; longitude: number }>>([]);
  const [mapType, setMapType] = useState<'standard' | 'satellite'>('standard');
  const lastRouteOrigin = useRef<{ lat: number; lng: number; stage: string } | null>(null);
  const hasFitted = useRef<string | null>(null);

  const pLat = pickup.lat && !isNaN(pickup.lat) ? pickup.lat : 17.3732;
  const pLng = pickup.lng && !isNaN(pickup.lng) ? pickup.lng : 78.5385;
  const dLat = dropoff.lat && !isNaN(dropoff.lat) ? dropoff.lat : 17.3912;
  const dLng = dropoff.lng && !isNaN(dropoff.lng) ? dropoff.lng : 78.5285;

  const rLat = rider?.lat && !isNaN(rider.lat) ? rider.lat : (pLat + dLat) / 2;
  const rLng = rider?.lng && !isNaN(rider.lng) ? rider.lng : (pLng + dLng) / 2;
  const heading = rider?.bearing || 0;
  const speed = Math.max(0, Math.round(rider?.speed || 0));

  useEffect(() => {
    const prev = lastRouteOrigin.current;
    const distMoved = prev
      ? Math.hypot((rLat - prev.lat) * 111320, (rLng - prev.lng) * 111320 * Math.cos((rLat * Math.PI) / 180))
      : Infinity;

    if (prev && prev.stage === currentStage && distMoved < 100) return;
    lastRouteOrigin.current = { lat: rLat, lng: rLng, stage: currentStage };

    const targetLat = viewerRole !== 'customer' && currentStage === 'assigned' ? pLat : dLat;
    const targetLng = viewerRole !== 'customer' && currentStage === 'assigned' ? pLng : dLng;

    let cancelled = false;
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${rLng},${rLat};${targetLng},${targetLat}?overview=full&geometries=geojson`
    )
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        const coords = json?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 1) {
          setRouteCoords(
            coords.map(([lng, lat]: [number, number]) => ({
              latitude: lat,
              longitude: lng,
            }))
          );
        } else {
          setRouteCoords([
            { latitude: rLat, longitude: rLng },
            { latitude: targetLat, longitude: targetLng },
          ]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRouteCoords([
            { latitude: rLat, longitude: rLng },
            { latitude: targetLat, longitude: targetLng },
          ]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [rLat, rLng, pLat, pLng, dLat, dLng, currentStage, viewerRole]);

  useEffect(() => {
    const fitKey = `${viewerRole}-${currentStage}`;
    if (!mapRef.current || hasFitted.current === fitKey) return;
    hasFitted.current = fitKey;

    const coords =
      viewerRole === 'customer'
        ? [
            { latitude: rLat, longitude: rLng },
            { latitude: dLat, longitude: dLng },
          ]
        : [
            { latitude: rLat, longitude: rLng },
            { latitude: pLat, longitude: pLng },
            { latitude: dLat, longitude: dLng },
          ];

    setTimeout(() => {
      mapRef.current?.fitToCoordinates(coords, {
        edgePadding: { top: 48, right: 48, bottom: 48, left: 48 },
        animated: true,
      });
    }, 250);
  }, [viewerRole, currentStage, rLat, rLng, pLat, pLng, dLat, dLng]);

  return (
    <View style={[styles.container, { height }]}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFillObject}
        mapType={mapType}
        initialRegion={{
          latitude: rLat,
          longitude: rLng,
          latitudeDelta: 0.025,
          longitudeDelta: 0.025,
        }}
        showsCompass={false}
        toolbarEnabled={false}
      >
        {viewerRole !== 'customer' && (
          <Marker
            coordinate={{ latitude: pLat, longitude: pLng }}
            title={pickup.name || 'Pickup Store'}
            description={pickup.address}
            pinColor="#EA580C"
          />
        )}

        <Marker
          coordinate={{ latitude: dLat, longitude: dLng }}
          title={dropoff.name || 'Customer Doorstep'}
          description={dropoff.address}
          pinColor="#10B981"
        />

        <Marker
          coordinate={{ latitude: rLat, longitude: rLng }}
          title={rider?.name || 'Delivery Partner'}
          flat
          anchor={{ x: 0.5, y: 0.5 }}
          zIndex={99}
        >
          <TopDownBikeMarker heading={heading} />
        </Marker>

        {routeCoords.length > 1 && (
          <Polyline
            coordinates={routeCoords}
            strokeColor="#2563EB"
            strokeWidth={4}
          />
        )}
      </MapView>

      {/* Top HUD Bar */}
      <View style={styles.hudTop}>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>
            LIVE GPS {speed > 0 ? `• ${speed} km/h` : ''}
          </Text>
        </View>

        <View style={styles.hudActions}>
          <TouchableOpacity
            onPress={() => setMapType((prev) => (prev === 'standard' ? 'satellite' : 'standard'))}
            style={styles.hudIconBtn}
          >
            <Layers size={14} color={COLORS.navy} />
          </TouchableOpacity>
          {onOpenNavigation && (
            <TouchableOpacity onPress={onOpenNavigation} style={styles.navPill}>
              <Navigation size={13} color={COLORS.white} />
              <Text style={styles.navPillText}>Google Maps</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#E2E8F0',
  },
  bikeMarkerWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bikeCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  hudTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  liveText: { color: COLORS.white, fontSize: 10.5, fontWeight: '800' },
  hudActions: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  hudIconBtn: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    padding: 7,
    borderRadius: 10,
  },
  navPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.shopBlue,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  navPillText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
});
