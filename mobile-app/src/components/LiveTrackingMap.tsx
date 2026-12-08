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

  // Initial static HTML for WebView (only rebuilt if pickup/dropoff IDs or viewerRole change;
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
    @keyframes ping { 75%, 100% { transform: scale(1.7); opacity: 0; } }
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

    var storeIcon = L.divIcon({
      className: '',
      html: '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">' +
            '<div style="background:#ea580c;color:#fff;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;font-size:14px;box-shadow:0 3px 10px rgba(0,0,0,0.4);">🏪</div>' +
            '<span style="background:rgba(15,23,42,0.9);color:#fdba74;font-size:9px;font-weight:800;padding:1px 6px;border-radius:5px;margin-top:2px;white-space:nowrap;">' + pickupName + '</span></div>',
      iconSize: [30, 44], iconAnchor: [0, 0]
    });

    var custIcon = L.divIcon({
      className: '',
      html: '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">' +
            '<div style="background:#10b981;color:#fff;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;font-size:14px;box-shadow:0 3px 10px rgba(0,0,0,0.4);">📍</div>' +
            '<span style="background:rgba(15,23,42,0.9);color:#6ee7b7;font-size:9px;font-weight:800;padding:1px 6px;border-radius:5px;margin-top:2px;white-space:nowrap;">' + dropName + '</span></div>',
      iconSize: [30, 44], iconAnchor: [0, 0]
    });

    var bikeHtml = function(hd) {
      return '<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">' +
             '<div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">' +
             '<div style="position:absolute;inset:0;border-radius:50%;background:rgba(249,115,22,0.25);animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;"></div>' +
             '<div class="bike-rot" style="position:relative;width:38px;height:38px;border-radius:50%;background:#0f172a;border:2px solid #f97316;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(249,115,22,0.55);transform:rotate(' + hd + 'deg);transition:transform 0.35s ease;">' +
             '<svg width="22" height="26" viewBox="0 0 24 32" fill="none">' +
             '<rect x="10" y="2" width="4" height="6" rx="2" fill="#1e293b" stroke="#cbd5e1" stroke-width="1"/>' +
             '<path d="M5 9L19 9" stroke="#f8fafc" stroke-width="2.6" stroke-linecap="round"/>' +
             '<circle cx="5" cy="9" r="1.5" fill="#f97316"/><circle cx="19" cy="9" r="1.5" fill="#f97316"/>' +
             '<path d="M9 6L15 6L16 14L8 14Z" fill="#f97316"/>' +
             '<ellipse cx="12" cy="11" rx="2.8" ry="1.8" fill="#fde047"/>' +
             '<rect x="8.5" y="14" width="7" height="9" rx="3" fill="#0f2c59" stroke="#fff" stroke-width="1.2"/>' +
             '<rect x="10" y="23" width="4" height="6" rx="2" fill="#1e293b" stroke="#cbd5e1" stroke-width="1"/>' +
             '</svg></div></div>' +
             '<span style="background:#0f172a;color:#fdba74;font-size:9px;font-weight:900;padding:1px 7px;border-radius:99px;margin-top:2px;border:1px solid #f97316;white-space:nowrap;">' + riderName + ' • LIVE</span></div>';
    };

    if (viewerRole !== 'customer') {
      L.marker([pLat, pLng], { icon: storeIcon }).addTo(map);
    }
    L.marker([dLat, dLng], { icon: custIcon }).addTo(map);
    var riderMarker = L.marker([rLat, rLng], { icon: L.divIcon({ className: '', html: bikeHtml(${heading}), iconSize: [44, 60], iconAnchor: [0, 0] }), zIndexOffset: 1000 }).addTo(map);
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
          routeLine = L.polyline(pts, { color: '#3b82f6', weight: 4.5, opacity: 0.88 }).addTo(map);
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
            LIVE GPS {speed > 0 ? `• ${speed} km/h` : ''}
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
