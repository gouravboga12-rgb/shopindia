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
    // Strip Indian house/door/flat/floor prefixes and numeric door identifiers (e.g. 1-5-1041/2, #12, Flat 302)
    .replace(/\b(H\.?\s*No\.?|House\s*No\.?|Flat\s*No\.?|Flat|Plot\s*No\.?|Plot|Door\s*No\.?|D\.?\s*No\.?|Room\s*No\.?|Shop\s*No\.?|Apt\.?|Apartment)\s*[#:\-]?\s*[A-Za-z0-9\-\/]+,?/gi, ' ')
    .replace(/\b\d+\s*-\s*\d+(?:[-\/]\d+[A-Za-z]?)?,?/g, ' ')
    .replace(/(^|[\s,])#\s*[A-Za-z0-9\-\/]+,?/g, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)?\s*Floor\b,?/gi, ' ')
    // Strip informal landmark preposition keywords without deleting the colony/area name in comma-less addresses
    .replace(/\b(Near|Opp\.?|Opposite|Behind|Beside|Next\s+to|In\s+front\s+of|Above|Below)\s+(?:to\s+|of\s+)?/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

async function querySingleGeocode(query, proximity = null, expectedPin = '') {
  if (!query || query.trim().length < 3) return null;
  const trimmed = query.trim();
  const isPinQuery = /^\d{6},?\s*india$/i.test(trimmed) || (expectedPin && trimmed.startsWith(expectedPin));

  const matchesExpectedPin = (label) => {
    if (!expectedPin || isPinQuery || !label) return true;
    const foundPins = String(label).match(/\b[1-9]\d{5}\b/g);
    if (!foundPins || foundPins.length === 0) return true;
    return foundPins.includes(expectedPin);
  };

  // 1. Try Mapbox forward geocoding first if configured
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (token) {
    const proxParam = proximity ? `&proximity=${proximity.lng},${proximity.lat}` : '';
    const mbUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(trimmed)}.json?access_token=${token}&country=in&limit=1${proxParam}`;
    const mb = await fetchJson(mbUrl);
    const feat = mb?.features?.[0];
    const center = feat?.center;
    if (Array.isArray(center) && center.length >= 2) {
      const lng = parseFloat(center[0]);
      const lat = parseFloat(center[1]);
      const mbPostcode = Array.isArray(feat?.context)
        ? feat.context.find((c) => String(c?.id || '').startsWith('postcode.'))?.text
        : null;
      const pinOk =
        !expectedPin ||
        isPinQuery ||
        (mbPostcode ? String(mbPostcode).trim() === expectedPin : matchesExpectedPin(feat?.place_name));
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Math.abs(lat) > 0.1 &&
        Math.abs(lng) > 0.1 &&
        pinOk
      ) {
        const placeType = Array.isArray(feat?.place_type) ? feat.place_type[0] : '';
        return { lat, lng, source: 'mapbox', placeType, relevance: Number(feat?.relevance ?? 1) };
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
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) > 0.1 &&
      Math.abs(lng) > 0.1 &&
      matchesExpectedPin(nom[0]?.display_name)
    ) {
      return { lat, lng, source: 'nominatim', placeType: nom[0]?.type || '', relevance: 0.9 };
    }
  }

  // 3. Fallback to Open-Source Komoot Photon (OSM-based, handles Indian locality combinations well)
  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}&limit=1`;
  const photon = await fetchJson(photonUrl, {
    headers: { 'User-Agent': 'ShopIndia-Geocoder/1.0' },
  });
  const pFeat = photon?.features?.[0];
  const pCoords = pFeat?.geometry?.coordinates;
  if (Array.isArray(pCoords) && pCoords.length >= 2) {
    const lng = parseFloat(pCoords[0]);
    const lat = parseFloat(pCoords[1]);
    const country = String(pFeat?.properties?.countrycode || 'IN').toUpperCase();
    const pPin = String(pFeat?.properties?.postcode || '');
    if (
      country === 'IN' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) > 0.1 &&
      Math.abs(lng) > 0.1 &&
      (!expectedPin || !pPin || pPin === expectedPin)
    ) {
      return { lat, lng, source: 'photon', placeType: pFeat?.properties?.osm_value || '', relevance: 0.85 };
    }
  }

  return null;
}

/**
 * Forward-geocode an Indian delivery address cleanly (full address -> cleaned street/colony -> locality -> pincode).
 * Returns { lat, lng, source, precision: 'street' | 'locality' | 'pincode' } or null.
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
  const seen = new Set();
  const pushCandidate = (q, precision) => {
    const trimmed = String(q || '').replace(/\s+/g, ' ').trim();
    if (!trimmed || trimmed.length < 3 || seen.has(trimmed)) return;
    seen.add(trimmed);
    candidates.push({ q: trimmed, precision });
  };

  const fullParts = [addressLine, line1, line2, landmark, city, state, cleanPin, 'India']
    .filter((p) => typeof p === 'string' && p.trim().length > 0 && p.trim() !== ',');
  if (fullParts.length > 0) {
    pushCandidate(fullParts.join(', '), 'street');
  }

  const strippedLine1 = cleanQuerySegment(line1 || addressLine || '');
  const streetParts = [strippedLine1, line2, city, state, cleanPin, 'India']
    .filter((p) => typeof p === 'string' && p.trim().length > 0 && p.trim() !== ',');
  if (streetParts.length > 0) {
    pushCandidate(streetParts.join(', '), strippedLine1 ? 'street' : 'locality');
  }

  // Also try last comma-separated colony/locality segment of line1 (common in Indian addresses: "Flat, Building, Colony")
  const rawSegments = String(line1 || addressLine || '')
    .split(',')
    .map((s) => cleanQuerySegment(s))
    .filter((s) => s.length >= 3);
  if (rawSegments.length >= 2) {
    const tailLocality = rawSegments.slice(-2).join(', ');
    const locParts = [tailLocality, line2, city, state, cleanPin, 'India'].filter(Boolean);
    pushCandidate(locParts.join(', '), 'locality');
  } else if (rawSegments.length === 1 && line2) {
    pushCandidate([line2, city, state, cleanPin, 'India'].filter(Boolean).join(', '), 'locality');
  }

  // For comma-less Indian addresses (e.g. "Naveena school hastinapuram central"), try the trailing 2-3 words as locality
  if (strippedLine1 && !String(line1 || addressLine || '').includes(',')) {
    const words = strippedLine1.split(/\s+/).filter(Boolean);
    if (words.length >= 3) {
      pushCandidate([words.slice(-2).join(' '), line2, city, state, cleanPin, 'India'].filter(Boolean).join(', '), 'locality');
    }
    if (words.length >= 4) {
      pushCandidate([words.slice(-3).join(' '), line2, city, state, cleanPin, 'India'].filter(Boolean).join(', '), 'locality');
    }
  }

  if (cleanPin && cleanPin.length === 6) {
    const cityPin = [city, cleanPin, 'India'].filter(Boolean).join(', ');
    pushCandidate(cityPin, 'pincode');
    pushCandidate(`${cleanPin}, India`, 'pincode');
  } else if (city) {
    const cityOnly = [city, state, 'India'].filter(Boolean).join(', ');
    pushCandidate(cityOnly, 'pincode');
  }

  const pinAnchor = cleanPin.length === 6 ? await querySingleGeocode(`${cleanPin}, India`) : null;

  for (const cand of candidates) {
    const hit = await querySingleGeocode(cand.q, pinAnchor, cleanPin);
    if (hit) {
      // If we got a street/locality hit that is > 15km from the pincode anchor, reject the hallucination
      if (cand.precision !== 'pincode' && pinAnchor) {
        const dLat = ((hit.lat - pinAnchor.lat) * Math.PI) / 180;
        const dLon = ((hit.lng - pinAnchor.lng) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((pinAnchor.lat * Math.PI) / 180) *
            Math.cos((hit.lat * Math.PI) / 180) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
        const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        if (distKm > 15) continue;
      }

      const effectivePrecision =
        hit.placeType === 'postcode' || hit.placeType === 'place' || hit.placeType === 'city'
          ? 'pincode'
          : cand.precision;
      return {
        lat: hit.lat,
        lng: hit.lng,
        source: hit.source,
        precision: effectivePrecision,
      };
    }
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
 * Persists repaired coordinates on the Delivery row only when precision is street/locality (never coarse pincode centroids).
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
    if (geo && geo.precision !== 'pincode') {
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
