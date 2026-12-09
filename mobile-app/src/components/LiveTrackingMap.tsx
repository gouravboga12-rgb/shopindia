import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { Navigation, Layers, Crosshair } from 'lucide-react-native';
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
  onInteractionChange?: (interacting: boolean) => void;
}

function calcDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.max(0.1, R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export const LiveTrackingMap: React.FC<LiveTrackingMapProps> = ({
  pickup,
  dropoff,
  rider,
  currentStage = 'picked_up',
  viewerRole = 'customer',
  height = 240,
  onOpenNavigation,
  onInteractionChange,
}) => {
  const webRef = useRef<WebView | null>(null);
  const [darkMode, setDarkMode] = useState(true);
  const interactionRef = useRef(onInteractionChange);
  interactionRef.current = onInteractionChange;

  const pLat = pickup.lat && !isNaN(pickup.lat) ? pickup.lat : 17.3732;
  const pLng = pickup.lng && !isNaN(pickup.lng) ? pickup.lng : 78.5385;
  const dLat = dropoff.lat && !isNaN(dropoff.lat) ? dropoff.lat : 17.3912;
  const dLng = dropoff.lng && !isNaN(dropoff.lng) ? dropoff.lng : 78.5285;

  const rLat = rider?.lat && !isNaN(rider.lat) ? rider.lat : (pLat + dLat) / 2;
  const rLng = rider?.lng && !isNaN(rider.lng) ? rider.lng : (pLng + dLng) / 2;
  const heading = rider?.bearing || 0;
  const speed = Math.max(0, Math.round(rider?.speed || 0));

  const targetLat = currentStage === 'assigned' && viewerRole !== 'customer' ? pLat : dLat;
  const targetLng = currentStage === 'assigned' && viewerRole !== 'customer' ? pLng : dLng;
  const distKm = calcDistanceKm(rLat, rLng, targetLat, targetLng);
  const etaMin = Math.max(1, Math.round((distKm / 22) * 60));

  // Initial static HTML for WebView (only rebuilt if pickup/dropoff or viewerRole change;
  // live 3s GPS pings move/rotate the bike smoothly via injectJavaScript without reloading)
  const initialHtml = useMemo(() => {
    const safePickupName = JSON.stringify(pickup.name || 'Store');
    const safeDropName = JSON.stringify(dropoff.name || 'Customer');
    const safeRiderName = JSON.stringify((rider?.name || 'Partner').split(' ')[0]);
    const safeRole = JSON.stringify(viewerRole);
    const safeStage = JSON.stringify(currentStage);

    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #0f172a; overflow: hidden; touch-action: none; -webkit-user-select: none; user-select: none; }
    .leaflet-control-attribution { display: none !important; }
    @keyframes ping { 75%, 100% { transform: scale(1.75); opacity: 0; } }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var pLat = ${pLat}, pLng = ${pLng};
    var dLat = ${dLat}, dLng = ${dLng};
    var rLat = ${rLat}, rLng = ${rLng};
    var curRLat = rLat, curRLng = rLng;
    var curStage = ${safeStage};
    var viewerRole = ${safeRole};
    var pickupName = ${safePickupName};
    var dropName = ${safeDropName};
    var riderName = ${safeRiderName};

    var map = L.map('map', {
      zoomControl: false,
      attributionControl: false,
      touchZoom: true,
      doubleClickZoom: true,
      dragging: true,
      bounceAtZoomLimits: true,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
    }).setView([rLat, rLng], 14);
    var tileDark = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
    var tileLight = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
    var tileLayer = L.tileLayer(tileDark, { maxZoom: 19 }).addTo(map);

    window.setMapTheme = function(isDark) {
      map.removeLayer(tileLayer);
      tileLayer = L.tileLayer(isDark ? tileDark : tileLight, { maxZoom: 19 }).addTo(map);
    };

    var storeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1-5h16l1 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg>';
    var storeIcon = L.divIcon({
      className: '',
      html: '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">' +
            '<div style="background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(234,88,12,0.5);">' + storeSvg + '</div>' +
            '<div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #fff;margin-top:-1px;"></div>' +
            '<span style="background:rgba(15,23,42,0.92);color:#fdba74;font-size:9px;font-weight:800;padding:2px 7px;border-radius:6px;margin-top:2px;white-space:nowrap;border:1px solid rgba(253,186,116,0.35);">' + pickupName + '</span></div>',
      iconSize: [36, 52], iconAnchor: [0, 0]
    });

    var homeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>';
    var custIcon = L.divIcon({
      className: '',
      html: '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">' +
            '<div style="position:relative;display:flex;align-items:center;justify-content:center;">' +
            '<div style="position:absolute;width:42px;height:42px;border-radius:50%;background:rgba(16,185,129,0.22);animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></div>' +
            '<div style="position:relative;background:linear-gradient(135deg,#10b981,#059669);color:#fff;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 4px 12px rgba(16,185,129,0.5);">' + homeSvg + '</div></div>' +
            '<div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #fff;margin-top:-1px;"></div>' +
            '<span style="background:rgba(15,23,42,0.92);color:#6ee7b7;font-size:9px;font-weight:800;padding:2px 7px;border-radius:6px;margin-top:2px;white-space:nowrap;border:1px solid rgba(110,231,183,0.35);">' + dropName + '</span></div>',
      iconSize: [36, 52], iconAnchor: [0, 0]
    });

    // Top-down illustrated Delivery Rider-on-Bike Avatar (rotates smoothly with live heading)
    var bikeHtml = function(hd) {
      return '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">' +
             '<div style="position:relative;width:54px;height:54px;display:flex;align-items:center;justify-content:center;">' +
             '<div style="position:absolute;inset:2px;border-radius:50%;background:rgba(249,115,22,0.28);animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;"></div>' +
             '<div class="bike-rot" style="position:relative;width:46px;height:46px;border-radius:50%;background:rgba(15,23,42,0.9);border:2px solid #f97316;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(249,115,22,0.65);transform:rotate(' + hd + 'deg);transition:transform 0.35s ease;">' +
             '<svg width="34" height="38" viewBox="0 0 36 44" fill="none">' +
             '<defs><linearGradient id="beam" x1="18" y1="0" x2="18" y2="11" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fef08a" stop-opacity="0"/><stop offset="1" stop-color="#fde047" stop-opacity="0.6"/></linearGradient></defs>' +
             '<polygon points="10,1 26,1 21,11 15,11" fill="url(#beam)"/>' +
             '<rect x="15.5" y="4" width="5" height="7" rx="2.5" fill="#1e293b" stroke="#94a3b8" stroke-width="1"/>' +
             '<ellipse cx="18" cy="11.5" rx="3.4" ry="2.2" fill="#f97316"/>' +
             '<ellipse cx="18" cy="10.2" rx="2.2" ry="1.2" fill="#fef08a"/>' +
             '<path d="M8 14.5Q18 12 28 14.5" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round"/>' +
             '<circle cx="7.5" cy="14.5" r="1.7" fill="#334155" stroke="#cbd5e1" stroke-width="0.9"/>' +
             '<circle cx="28.5" cy="14.5" r="1.7" fill="#334155" stroke="#cbd5e1" stroke-width="0.9"/>' +
             '<path d="M12.5 14L23.5 14L24.5 24.5L11.5 24.5Z" fill="#ea580c"/>' +
             '<path d="M11 21.5C11 17.5 25 17.5 25 21.5" stroke="#0f2c59" stroke-width="3.4" stroke-linecap="round"/>' +
             '<path d="M10.5 15.5L13.5 19.5M25.5 15.5L22.5 19.5" stroke="#1e293b" stroke-width="2.3" stroke-linecap="round"/>' +
             '<circle cx="18" cy="19" r="5" fill="#0f2c59" stroke="#ffffff" stroke-width="1.4"/>' +
             '<path d="M14.2 17.2Q18 14.8 21.8 17.2" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>' +
             '<rect x="12" y="25" width="12" height="9" rx="2.5" fill="#f97316" stroke="#ffffff" stroke-width="1.3"/>' +
             '<rect x="14.5" y="27.5" width="7" height="4" rx="1" fill="#ffffff" fill-opacity="0.9"/>' +
             '<rect x="15.5" y="34.5" width="5" height="6.5" rx="2.5" fill="#1e293b" stroke="#94a3b8" stroke-width="1"/>' +
             '<rect x="16.5" y="39.5" width="3" height="1.5" rx="0.7" fill="#ef4444"/>' +
             '</svg></div></div>' +
             '<span style="background:#0f172a;color:#fdba74;font-size:9px;font-weight:900;padding:2px 8px;border-radius:99px;margin-top:1px;border:1px solid #f97316;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.4);">' + riderName + ' • LIVE</span></div>';
    };

    if (viewerRole !== 'customer') {
      L.marker([pLat, pLng], { icon: storeIcon }).addTo(map);
    }
    L.marker([dLat, dLng], { icon: custIcon }).addTo(map);
    var riderMarker = L.marker([rLat, rLng], { icon: L.divIcon({ className: '', html: bikeHtml(${heading}), iconSize: [54, 70], iconAnchor: [0, 0] }), zIndexOffset: 1000 }).addTo(map);
    var routeLine = null;
    var lastRouted = null;

    function drawRoute(lat, lng, st) {
      var targetLat = (viewerRole !== 'customer' && st === 'assigned') ? pLat : dLat;
      var targetLng = (viewerRole !== 'customer' && st === 'assigned') ? pLng : dLng;
      fetch('https://router.project-osrm.org/route/v1/driving/' + lng + ',' + lat + ';' + targetLng + ',' + targetLat + '?overview=full&geometries=geojson')
        .then(function(r) { return r.json(); })
        .then(function(json) {
          var coords = json && json.routes && json.routes[0] && json.routes[0].geometry && json.routes[0].geometry.coordinates;
          var pts = (coords && coords.length > 1) ? coords.map(function(c) { return [c[1], c[0]]; }) : [[lat, lng], [targetLat, targetLng]];
          if (routeLine) map.removeLayer(routeLine);
          routeLine = L.polyline(pts, { color: '#3b82f6', weight: 4.5, opacity: 0.9 }).addTo(map);
        })
        .catch(function() {
          if (routeLine) map.removeLayer(routeLine);
          routeLine = L.polyline([[lat, lng], [targetLat, targetLng]], { color: '#3b82f6', weight: 4, dashArray: '6,6' }).addTo(map);
        });
    }

    drawRoute(rLat, rLng, curStage);
    try {
      var fitPts = viewerRole === 'customer' ? [[rLat, rLng], [dLat, dLng]] : [[rLat, rLng], [pLat, pLng], [dLat, dLng]];
      map.fitBounds(L.latLngBounds(fitPts), { padding: [40, 40], maxZoom: 16 });
    } catch (e) {}

    window.recenterMap = function() {
      try {
        var fitPts = viewerRole === 'customer'
          ? [[curRLat, curRLng], [dLat, dLng]]
          : [[curRLat, curRLng], [pLat, pLng], [dLat, dLng]];
        map.fitBounds(L.latLngBounds(fitPts), { padding: [40, 40], maxZoom: 16, animate: true });
      } catch (e) {}
    };

    var mapEl = document.getElementById('map');
    function notifyTouch(active) {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(active ? 'map_touch_start' : 'map_touch_end');
      }
    }
    mapEl.addEventListener('touchstart', function() { notifyTouch(true); }, { passive: true });
    mapEl.addEventListener('touchend', function(e) {
      if (!e.touches || e.touches.length === 0) notifyTouch(false);
    }, { passive: true });
    mapEl.addEventListener('touchcancel', function() { notifyTouch(false); }, { passive: true });

    window.updateRider = function(lat, lng, hd, st) {
      if (!lat || !lng) return;
      curRLat = lat;
      curRLng = lng;
      riderMarker.setLatLng([lat, lng]);
      var el = riderMarker.getElement();
      if (el) {
        var rot = el.querySelector('.bike-rot');
        if (rot) rot.style.transform = 'rotate(' + (hd || 0) + 'deg)';
      }
      var movedFar = !lastRouted || Math.hypot((lat - lastRouted.lat) * 111320, (lng - lastRouted.lng) * 111320) > 100;
      if (movedFar || st !== curStage) {
        curStage = st || curStage;
        lastRouted = { lat: lat, lng: lng };
        drawRoute(lat, lng, curStage);
      }
    };
  </script>
</body>
</html>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pLat, pLng, dLat, dLng, viewerRole, pickup.name, dropoff.name]);

  useEffect(() => {
    webRef.current?.injectJavaScript(
      `window.updateRider && window.updateRider(${rLat}, ${rLng}, ${Math.round(heading)}, ${JSON.stringify(currentStage)}); true;`
    );
  }, [rLat, rLng, heading, currentStage]);

  useEffect(() => {
    return () => {
      interactionRef.current?.(false);
    };
  }, []);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    webRef.current?.injectJavaScript(`window.setMapTheme && window.setMapTheme(${next}); true;`);
  };

  const recenterMap = () => {
    webRef.current?.injectJavaScript('window.recenterMap && window.recenterMap(); true;');
  };

  return (
    <View
      style={[styles.container, { height }]}
      onTouchEnd={() => onInteractionChange?.(false)}
      onTouchCancel={() => onInteractionChange?.(false)}
    >
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: initialHtml }}
        style={StyleSheet.absoluteFillObject}
        scrollEnabled={false}
        nestedScrollEnabled
        javaScriptEnabled
        domStorageEnabled
        onMessage={(ev) => {
          const msg = ev.nativeEvent.data;
          if (msg === 'map_touch_start') onInteractionChange?.(true);
          else if (msg === 'map_touch_end') onInteractionChange?.(false);
        }}
      />

      {/* Top HUD Bar */}
      <View style={styles.hudTop}>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>
            LIVE • {distKm.toFixed(1)} km • ~{etaMin} min{speed > 0 ? ` • ${speed} km/h` : ''}
          </Text>
        </View>

        <View style={styles.hudActions}>
          <TouchableOpacity onPress={toggleTheme} style={styles.hudIconBtn}>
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

      {/* Bottom-right Re-center button */}
      <TouchableOpacity
        onPress={recenterMap}
        accessibilityLabel="Re-center map"
        style={styles.recenterBtn}
      >
        <Crosshair size={16} color={COLORS.navy} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#0F172A',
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
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(249,115,22,0.5)',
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
  recenterBtn: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    backgroundColor: 'rgba(255,255,255,0.92)',
    padding: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(15,23,42,0.12)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 4,
  },
});
