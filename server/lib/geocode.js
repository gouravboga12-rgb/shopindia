'use strict';

const https = require('https');

function fetchJson(url, options = {}, timeoutMs = 3500) {
  return new Promise((resolve) => {
    let resolved = false;
    const req = https.get(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        if (resolved) return;
        resolved = true;
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve(null);
        }
      });
    });

    req.on('error', () => {
      if (resolved) return;
      resolved = true;
      resolve(null);
    });

    req.setTimeout(timeoutMs, () => {
      if (resolved) return;
      resolved = true;
      req.destroy();
      resolve(null);
    });
  });
}

function cleanQuerySegment(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/\b(H\.?\s*No\.?|House\s*No\.?|Flat\s*No\.?|Plot\s*No\.?|Door\s*No\.?)\s*[#:\-]?\s*[A-Za-z0-9\-\/]+,?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function querySingleGeocode(query) {
  if (!query || query.trim().length < 3) return null;
  const trimmed = query.trim();

  // 1. Try Mapbox forward geocoding first if configured
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (token) {
    const mbUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(trimmed)}.json?access_token=${token}&country=in&limit=1`;
    const mb = await fetchJson(mbUrl);
    const center = mb?.features?.[0]?.center;
    if (Array.isArray(center) && center.length >= 2) {
      const lng = parseFloat(center[0]);
      const lat = parseFloat(center[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) > 0.1 && Math.abs(lng) > 0.1) {
        return { lat, lng, source: 'mapbox' };
      }
    }
  }

  // 2. Fallback to OpenStreetMap Nominatim
  const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&countrycodes=in&format=json&limit=1`;
  const nom = await fetchJson(nomUrl, {
    headers: { 'User-Agent': 'ShopIndia-Geocoder/1.0' },
  });
  if (Array.isArray(nom) && nom[0]?.lat && nom[0]?.lon) {
    const lat = parseFloat(nom[0].lat);
    const lng = parseFloat(nom[0].lon);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) > 0.1 && Math.abs(lng) > 0.1) {
      return { lat, lng, source: 'nominatim' };
    }
  }

  return null;
}

/**
 * Forward-geocode an Indian delivery address cleanly (full address -> locality/street -> pincode).
 * Returns { lat, lng, source } or null.
 */
async function geocodeIndianAddress({
  addressLine,
  line1,
  line2,
  landmark,
  city,
  state,
  pincode,
} = {}) {
  const cleanPin = pincode ? String(pincode).replace(/\D/g, '').slice(0, 6) : '';
  const candidates = [];

  const fullParts = [addressLine, line1, line2, landmark, city, state, cleanPin, 'India']
    .filter((p) => typeof p === 'string' && p.trim().length > 0 && p.trim() !== ',');
  if (fullParts.length > 0) {
    candidates.push(fullParts.join(', '));
  }

  const strippedLine1 = cleanQuerySegment(line1 || addressLine || '');
  const streetParts = [strippedLine1, line2, city, state, cleanPin, 'India']
    .filter((p) => typeof p === 'string' && p.trim().length > 0 && p.trim() !== ',');
  if (streetParts.length > 0) {
    const q = streetParts.join(', ');
    if (!candidates.includes(q)) candidates.push(q);
  }

  if (cleanPin && cleanPin.length === 6) {
    const cityPin = [city, cleanPin, 'India'].filter(Boolean).join(', ');
    if (!candidates.includes(cityPin)) candidates.push(cityPin);
    const pinOnly = `${cleanPin}, India`;
    if (!candidates.includes(pinOnly)) candidates.push(pinOnly);
  } else if (city) {
    const cityOnly = [city, state, 'India'].filter(Boolean).join(', ');
    if (!candidates.includes(cityOnly)) candidates.push(cityOnly);
  }

  for (const q of candidates) {
    const hit = await querySingleGeocode(q);
    if (hit) return hit;
  }
  return null;
}

function isFakeOffsetCoords(pickupLat, pickupLng, dropoffLat, dropoffLng) {
  if (dropoffLat == null || dropoffLng == null) return true;
  if (pickupLat == null || pickupLng == null) return false;
  return (
    Math.abs(Number(dropoffLat) - (Number(pickupLat) + 0.015)) < 1e-6 &&
    Math.abs(Number(dropoffLng) - (Number(pickupLng) - 0.008)) < 1e-6
  );
}

/**
 * Repair missing or fake (+0.015/-0.008) delivery dropoff coordinates once using order coords or geocoding.
 * Persists repaired coordinates on the Delivery row so repeated tracking reads cost zero external lookups.
 */
async function resolveVerifiedDropoffCoords(delivery, prismaClient) {
  if (!delivery) return { lat: null, lng: null };
  const pLat = delivery.pickupLat ?? delivery.order?.vendor?.lat ?? null;
  const pLng = delivery.pickupLng ?? delivery.order?.vendor?.lng ?? null;

  if (!isFakeOffsetCoords(pLat, pLng, delivery.dropoffLat, delivery.dropoffLng)) {
    return { lat: delivery.dropoffLat, lng: delivery.dropoffLng };
  }

  let lat = null;
  let lng = null;

  const ordLat = delivery.order?.deliveryLat;
  const ordLng = delivery.order?.deliveryLng;
  if (ordLat != null && ordLng != null && !isFakeOffsetCoords(pLat, pLng, ordLat, ordLng)) {
    lat = ordLat;
    lng = ordLng;
  } else {
    const geo = await geocodeIndianAddress({
      addressLine: delivery.dropoffAddress,
      line1: delivery.order?.deliveryLine1,
      line2: delivery.order?.deliveryLine2,
      city: delivery.order?.deliveryCity,
      state: delivery.order?.deliveryState,
      pincode: delivery.order?.deliveryPincode,
    }).catch(() => null);
    if (geo) {
      lat = geo.lat;
      lng = geo.lng;
    }
  }

  if (lat != null && lng != null && prismaClient && delivery.id) {
    prismaClient.delivery
      .update({
        where: { id: delivery.id },
        data: { dropoffLat: lat, dropoffLng: lng },
      })
      .catch(() => {});
  }

  return { lat, lng };
}

module.exports = {
  fetchJson,
  geocodeIndianAddress,
  isFakeOffsetCoords,
  resolveVerifiedDropoffCoords,
};
