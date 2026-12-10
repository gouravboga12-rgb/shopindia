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
  const [darkMode, setDarkMode] = useState(false);
  const interactionRef = useRef(onInteractionChange);
  interactionRef.current = onInteractionChange;

  const pLat = pickup.lat && !isNaN(pickup.lat) ? pickup.lat : 17.3732;
  const pLng = pickup.lng && !isNaN(pickup.lng) ? pickup.lng : 78.5385;
  const hasDropoff = Boolean(dropoff.lat && dropoff.lng && !isNaN(dropoff.lat) && !isNaN(dropoff.lng));
  const dLat = hasDropoff ? (dropoff.lat as number) : pLat;
  const dLng = hasDropoff ? (dropoff.lng as number) : pLng;

  const rLat = rider?.lat && !isNaN(rider.lat) ? rider.lat : pLat;
  const rLng = rider?.lng && !isNaN(rider.lng) ? rider.lng : pLng;
  const heading = rider?.bearing || 0;
  const speed = Math.max(0, Math.round(rider?.speed || 0));
  const latestCoordsRef = useRef({ rLat, rLng, heading, currentStage });
  latestCoordsRef.current = { rLat, rLng, heading, currentStage };

  const targetLat = currentStage === 'assigned' && viewerRole !== 'customer' ? pLat : dLat;
  const targetLng = currentStage === 'assigned' && viewerRole !== 'customer' ? pLng : dLng;
  const distKm = calcDistanceKm(rLat, rLng, targetLat, targetLng);
  const etaMin = Math.max(1, Math.round((distKm / 22) * 60));

  // Initial static HTML for WebView (only rebuilt if pickup/dropoff or viewerRole change;
  // live GPS pings glide the bike smoothly at 60 FPS via requestAnimationFrame lerp + shortest-arc bearing rotation)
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
    var animLat = rLat, animLng = rLng;
    var currentAngle = ${Math.round(heading)};
    var animRafId = null;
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
    }).setView([rLat, rLng], 15);
    var tileStreet = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
    var tileSat = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    var tileLabels = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';
    var tileLayer = L.tileLayer(tileStreet, { maxZoom: 19 }).addTo(map);
    var labelLayer = null;

    window.setMapTheme = function(useSatellite) {
      map.removeLayer(tileLayer);
      if (labelLayer) {
        map.removeLayer(labelLayer);
        labelLayer = null;
      }
      if (useSatellite) {
        tileLayer = L.tileLayer(tileSat, { maxZoom: 19 }).addTo(map);
        labelLayer = L.tileLayer(tileLabels, { maxZoom: 19 }).addTo(map);
      } else {
        tileLayer = L.tileLayer(tileStreet, { maxZoom: 19 }).addTo(map);
      }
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

    // Single 56x56 2D Top-Down Food Delivery Bike/Scooter Rider Avatar (0 deg = North/Up, centered at [28,28])
    var bikeHtml = function(hd) {
      return '<div style="position:relative;width:56px;height:56px;display:flex;align-items:center;justify-content:center;pointer-events:auto;">' +
             '<div class="bike-rot" style="width:56px;height:56px;display:flex;align-items:center;justify-content:center;transform:rotate(' + hd + 'deg);transition:transform 0.4s cubic-bezier(0.22,1,0.36,1);will-change:transform;filter:drop-shadow(0 4px 6px rgba(0,0,0,0.45));">' +
             '<svg width="52" height="52" viewBox="0 0 64 64" fill="none">' +
             '<defs><linearGradient id="hlGlow" x1="32" y1="0" x2="32" y2="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fef08a" stop-opacity="0"/><stop offset="1" stop-color="#fde047" stop-opacity="0.7"/></linearGradient>' +
             '<linearGradient id="bagGrad" x1="22" y1="36" x2="42" y2="52" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f97316"/><stop offset="1" stop-color="#dc2626"/></linearGradient></defs>' +
             // Ground shadow ellipse
             '<ellipse cx="32" cy="34" rx="14" ry="23" fill="#000000" fill-opacity="0.22"/>' +
             // Headlight glow beam facing North
             '<polygon points="22,0 42,0 36,14 28,14" fill="url(#hlGlow)"/>' +
             // Front wheel + dual front forks & mudguard
             '<rect x="28.5" y="5" width="7" height="11" rx="3.5" fill="#1e293b" stroke="#64748b" stroke-width="1"/>' +
             '<line x1="27" y1="10" x2="27" y2="17" stroke="#cbd5e1" stroke-width="1.8" stroke-linecap="round"/>' +
             '<line x1="37" y1="10" x2="37" y2="17" stroke="#cbd5e1" stroke-width="1.8" stroke-linecap="round"/>' +
             // Front headlight cowl
             '<path d="M26 14C26 11.2 38 11.2 38 14L37 18.5L27 18.5Z" fill="#0f2c59" stroke="#e2e8f0" stroke-width="1"/>' +
             '<ellipse cx="32" cy="12.5" rx="3.5" ry="1.8" fill="#fef08a"/>' +
             // Side mirrors (left & right)
             '<path d="M19 16.5L13.5 13.5" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round"/>' +
             '<ellipse cx="12.5" cy="13" rx="2.6" ry="1.4" transform="rotate(-25 12.5 13)" fill="#0f172a" stroke="#e2e8f0" stroke-width="0.9"/>' +
             '<path d="M45 16.5L50.5 13.5" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round"/>' +
             '<ellipse cx="51.5" cy="13" rx="2.6" ry="1.4" transform="rotate(25 51.5 13)" fill="#0f172a" stroke="#e2e8f0" stroke-width="0.9"/>' +
             // Curved handlebars & rubber grips
             '<path d="M16 18.5Q32 14.5 48 18.5" stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round"/>' +
             '<rect x="14" y="17" width="5.5" height="3" rx="1.5" transform="rotate(-12 14 17)" fill="#0f172a"/>' +
             '<rect x="44.5" y="15.8" width="5.5" height="3" rx="1.5" transform="rotate(12 44.5 15.8)" fill="#0f172a"/>' +
             // Sleek bike chassis / scooter floorboard & fairing
             '<path d="M23.5 18.5L40.5 18.5L42 36L22 36Z" fill="#ea580c" stroke="#fed7aa" stroke-width="0.9"/>' +
             '<rect x="25" y="20" width="14" height="14" rx="5" fill="#1e293b" fill-opacity="0.35"/>' +
             // Rider shoulders & arms gripping handlebars
             '<path d="M17.5 19.2L24 27.5M46.5 19.2L40 27.5" stroke="#1e293b" stroke-width="3.6" stroke-linecap="round"/>' +
             '<path d="M21.5 29C21.5 24 42.5 24 42.5 29" stroke="#0f2c59" stroke-width="6.5" stroke-linecap="round"/>' +
             // Rider Helmet + North-facing dark visor
             '<circle cx="32" cy="26.5" r="7.2" fill="#ffffff" stroke="#0f2c59" stroke-width="1.6"/>' +
             '<path d="M26.2 23.2Q32 19.8 37.8 23.2Q36.5 21 32 21Q27.5 21 26.2 23.2Z" fill="#0f172a"/>' +
             '<path d="M26.8 24Q32 21.5 37.2 24" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round"/>' +
             // Rear insulated Food Delivery Thermal Bag with white border & fork/spoon emblem
             '<rect x="21" y="34.5" width="22" height="15.5" rx="3.5" fill="url(#bagGrad)" stroke="#ffffff" stroke-width="1.7"/>' +
             '<line x1="22" y1="38.5" x2="42" y2="38.5" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.65"/>' +
             // Fork & Spoon emblem on delivery bag
             '<path d="M29.5 40.5V47M28 40.5V43.2C28 43.9 29.5 44.3 29.5 44.3C29.5 44.3 31 43.9 31 43.2V40.5" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>' +
             '<path d="M35 43.8V47M35 40.5C36.2 40.5 36.8 41.5 36.8 42.4C36.8 43.4 36 44 35 44C34 44 33.2 43.4 33.2 42.4C33.2 41.5 33.8 40.5 35 40.5Z" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round"/>' +
             // Rear mudguard, red taillight & rear tire at bottom (South)
             '<rect x="28.8" y="50" width="6.4" height="9" rx="3" fill="#1e293b" stroke="#64748b" stroke-width="1"/>' +
             '<rect x="27" y="50" width="10" height="2.4" rx="1.2" fill="#ef4444" stroke="#ffffff" stroke-width="0.6"/>' +
             '</svg></div>' +
             '<span style="position:absolute;top:56px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fdba74;font-size:9px;font-weight:900;padding:1.5px 7px;border-radius:99px;border:1px solid #f97316;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);">' + riderName + ' • LIVE</span></div>';
    };

    if (viewerRole !== 'customer' || curStage === 'assigned' || curStage === 'arrived_pickup') {
      L.marker([pLat, pLng], { icon: storeIcon }).addTo(map);
    }
    if (${hasDropoff ? 'true' : 'false'}) {
      L.marker([dLat, dLng], { icon: custIcon }).addTo(map);
    }
    var riderMarker = L.marker([rLat, rLng], {
      icon: L.divIcon({ className: '', html: bikeHtml(currentAngle), iconSize: [56, 56], iconAnchor: [28, 28] }),
      zIndexOffset: 1000
    }).addTo(map);
    var routeLine = null;
    var lastRouted = null;

    function computeBearing(lat1, lng1, lat2, lng2) {
      var toRad = Math.PI / 180;
      var phi1 = lat1 * toRad, phi2 = lat2 * toRad;
      var dLam = (lng2 - lng1) * toRad;
      var y = Math.sin(dLam) * Math.cos(phi2);
      var x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
      return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    }

    function approxMeters(lat1, lng1, lat2, lng2) {
      return Math.hypot((lat2 - lat1) * 111320, (lng2 - lng1) * 111320 * Math.cos(lat1 * Math.PI / 180));
    }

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
          ? [[animLat, animLng], [dLat, dLng]]
          : [[animLat, animLng], [pLat, pLng], [dLat, dLng]];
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

      var distMoved = approxMeters(animLat, animLng, lat, lng);
      var targetBearing = currentAngle;
      if (distMoved > 2.5) {
        targetBearing = computeBearing(animLat, animLng, lat, lng);
      } else if (typeof hd === 'number' && !isNaN(hd) && hd > 0) {
        targetBearing = hd;
      }

      // Shortest-arc rotation (never spin 350deg backward across North 0/360)
      var deltaAngle = ((targetBearing - currentAngle + 540) % 360) - 180;
      currentAngle += deltaAngle;
      var el = riderMarker.getElement();
      if (el) {
        var rot = el.querySelector('.bike-rot');
        if (rot) rot.style.transform = 'rotate(' + Math.round(currentAngle) + 'deg)';
      }

      // 60 FPS Linear Interpolation (lerp) via requestAnimationFrame
      if (animRafId) cancelAnimationFrame(animRafId);
      if (distMoved > 500 || distMoved < 0.2) {
        animLat = lat;
        animLng = lng;
        riderMarker.setLatLng([lat, lng]);
      } else {
        var startLat = animLat, startLng = animLng;
        var startTime = performance.now();
        var durationMs = 1400;
        var step = function(now) {
          var t = Math.min(1, (now - startTime) / durationMs);
          animLat = startLat + (lat - startLat) * t;
          animLng = startLng + (lng - startLng) * t;
          riderMarker.setLatLng([animLat, animLng]);
          if (t < 1) {
            animRafId = requestAnimationFrame(step);
          } else {
            animRafId = null;
          }
        };
        animRafId = requestAnimationFrame(step);
      }

      var movedFar = !lastRouted || approxMeters(lastRouted.lat, lastRouted.lng, lat, lng) > 100;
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
        onLoadEnd={() => {
          const cur = latestCoordsRef.current;
          webRef.current?.injectJavaScript(
            `window.updateRider && window.updateRider(${cur.rLat}, ${cur.rLng}, ${Math.round(cur.heading)}, ${JSON.stringify(cur.currentStage)}); true;`
          );
        }}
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
