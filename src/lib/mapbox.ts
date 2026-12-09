/**
 * Mapbox & Reverse Geocoding Utility
 * Connects with backend reverse-geocode service (/api/tracking/reverse-geocode)
 * with multi-provider fallback to accurately resolve:
 * Road Number / Street, Colony / Village, Mandal, District / City, State, Pincode, and Country.
 */

const RAW_API_BASE = import.meta.env.VITE_API_URL || '';
const API_BASE = RAW_API_BASE.replace(/\/api\/?$/, '').replace(/\/$/, '');

export type LocationSource = 'gps' | 'network' | 'ip';

export interface BrowserCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
  source: LocationSource;
  isApproximate?: boolean;
  ipMeta?: {
    city?: string;
    state?: string;
    pincode?: string;
    country?: string;
  };
}

export interface AddressHierarchy {
  houseNumber: string | null;
  roadNumber: string | null;
  colonyName: string | null;
  areaName: string | null;
  villageName: string | null;
  mandal: string | null;
  district: string | null;
  city: string | null;
  pincode: string | null;
  state: string | null;
  country: string;
}

export interface GeocodedAddress {
  fullAddress: string;
  road?: string;
  houseNumber?: string;
  neighborhood?: string;
  colony?: string;
  area?: string;
  village?: string;
  mandal?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
  pincode?: string;
  line1?: string;
  line2?: string;
  landmark?: string;
  latitude: number;
  longitude: number;
  formattedAddress?: string;
  hierarchy?: AddressHierarchy;
  source?: LocationSource;
  isApproximate?: boolean;
}

const PERMISSION_DENIED_MESSAGE =
  'Location permission is blocked in your browser settings. Please click the location/lock icon in your address bar to allow location access, or search your area manually.';

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function requestPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

async function getIpLocationFallback(): Promise<BrowserCoordinates> {
  const providers: Array<{
    url: string;
    timeoutMs: number;
    parse: (data: any) => BrowserCoordinates | null;
  }> = [
    {
      url: `${API_BASE}/api/tracking/ip-location`,
      timeoutMs: 5000,
      parse: (data) => {
        if (!data || !data.success) return null;
        const latitude = Number(data.latitude);
        const longitude = Number(data.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
        return {
          latitude,
          longitude,
          source: 'ip',
          isApproximate: true,
          ipMeta: {
            city: data.city || undefined,
            state: data.state || undefined,
            pincode: data.pincode || undefined,
            country: data.country || 'India',
          },
        };
      },
    },
    {
      url: 'https://ipwho.is/',
      timeoutMs: 4000,
      parse: (data) => {
        if (!data || data.success === false) return null;
        const latitude = Number(data.latitude);
        const longitude = Number(data.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
        return {
          latitude,
          longitude,
          source: 'ip',
          isApproximate: true,
          ipMeta: {
            city: data.city || undefined,
            state: data.region || undefined,
            pincode: data.postal || undefined,
            country: data.country || 'India',
          },
        };
      },
    },
    {
      url: 'https://get.geojs.io/v1/ip/geo.json',
      timeoutMs: 4000,
      parse: (data) => {
        if (!data) return null;
        const latitude = Number(data.latitude);
        const longitude = Number(data.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
        return {
          latitude,
          longitude,
          source: 'ip',
          isApproximate: true,
          ipMeta: {
            city: data.city || undefined,
            state: data.region || undefined,
            country: data.country || 'India',
          },
        };
      },
    },
  ];

  for (const provider of providers) {
    try {
      const res = await fetchWithTimeout(provider.url, provider.timeoutMs);
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = provider.parse(data);
      if (parsed) return parsed;
    } catch {
      // Try next IP geolocation provider
    }
  }

  throw new Error('Location information is unavailable on this device. Please search or enter your area manually.');
}

/**
 * Request browser coordinates via 3-tier cascade:
 * 1) High-accuracy GPS -> 2) Low-accuracy/network retry -> 3) IP geolocation fallback.
 */
export async function getBrowserCoordinates(options?: { allowIpFallback?: boolean }): Promise<BrowserCoordinates> {
  const allowIpFallback = options?.allowIpFallback !== false;

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    if (allowIpFallback) {
      return await getIpLocationFallback();
    }
    throw new Error('Geolocation is not supported by your browser.');
  }

  // Tier 1: High-accuracy GPS
  try {
    const pos = await requestPosition({
      enableHighAccuracy: true,
      timeout: 7000,
      maximumAge: 15000,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      source: 'gps',
      isApproximate: false,
    };
  } catch (err: any) {
    if (err?.code === 1) {
      throw new Error(PERMISSION_DENIED_MESSAGE);
    }
  }

  // Tier 2: Low-accuracy / Wi-Fi / cached fix (handles macOS kCLErrorLocationUnknown & desktops)
  try {
    const pos = await requestPosition({
      enableHighAccuracy: false,
      timeout: 9000,
      maximumAge: 300000,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      source: 'network',
      isApproximate: false,
    };
  } catch (err: any) {
    if (err?.code === 1) {
      throw new Error(PERMISSION_DENIED_MESSAGE);
    }
  }

  // Tier 3: Approximate IP geolocation fallback
  if (allowIpFallback) {
    return await getIpLocationFallback();
  }

  throw new Error('Location information is unavailable on this device. Please search or enter your area manually.');
}

/**
 * Resilient GPS watcher that downgrades from high-accuracy to network watch and triggers an initial fallback fix if needed.
 */
export function watchBrowserCoordinates(
  onPosition: (pos: { latitude: number; longitude: number; speed: number; heading: number | null; source: LocationSource }) => void,
  onError?: (err: Error) => void
): () => void {
  let stopped = false;
  let activeWatchId: number | null = null;
  let downgraded = false;
  let hasReceivedFix = false;

  const clearActiveWatch = () => {
    if (activeWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(activeWatchId);
      activeWatchId = null;
    }
  };

  const emitInitialFallback = async () => {
    try {
      const coords = await getBrowserCoordinates();
      if (!stopped && !hasReceivedFix) {
        hasReceivedFix = true;
        onPosition({
          latitude: coords.latitude,
          longitude: coords.longitude,
          speed: 0,
          heading: null,
          source: coords.source,
        });
      }
    } catch (err: any) {
      if (!stopped && onError) {
        onError(err instanceof Error ? err : new Error('Unable to detect location.'));
      }
    }
  };

  const startWatch = (highAccuracy: boolean) => {
    if (stopped || typeof navigator === 'undefined' || !navigator.geolocation) {
      void emitInitialFallback();
      return;
    }

    clearActiveWatch();
    activeWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (stopped) return;
        hasReceivedFix = true;
        onPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          speed: pos.coords.speed || 0,
          heading: pos.coords.heading ?? null,
          source: highAccuracy ? 'gps' : 'network',
        });
      },
      (err) => {
        if (stopped) return;
        if (err.code === 1) {
          if (onError) onError(new Error(PERMISSION_DENIED_MESSAGE));
          return;
        }
        if ((err.code === 2 || err.code === 3) && !downgraded) {
          downgraded = true;
          startWatch(false);
          if (!hasReceivedFix) {
            void emitInitialFallback();
          }
          return;
        }
        if (!hasReceivedFix) {
          void emitInitialFallback();
        } else if (onError) {
          onError(new Error(err.message || 'Location watch interrupted.'));
        }
      },
      highAccuracy
        ? { enableHighAccuracy: true, timeout: 10000, maximumAge: 3000 }
        : { enableHighAccuracy: false, timeout: 15000, maximumAge: 10000 }
    );
  };

  startWatch(true);

  return () => {
    stopped = true;
    clearActiveWatch();
  };
}

/**
 * Reverse geocode longitude and latitude into structured address components.
 * Prioritizes the backend reverse-geocode service (which holds Mapbox token + Nominatim).
 * Falls back to direct reverse geocoding if the backend is unreachable.
 */
export async function reverseGeocodeMapbox(
  longitude: number,
  latitude: number
): Promise<GeocodedAddress> {
  // 1. Try Backend Proxy with Mapbox Access Token + Nominatim
  try {
    const res = await fetch(`${API_BASE}/api/tracking/reverse-geocode?lat=${latitude}&lng=${longitude}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        return {
          fullAddress: data.formattedAddress || data.fullAddress,
          formattedAddress: data.formattedAddress || data.fullAddress,
          houseNumber: data.houseNumber || undefined,
          road: data.road || undefined,
          neighborhood: data.colony || data.village || undefined,
          colony: data.colony || undefined,
          area: data.area || undefined,
          village: data.village || undefined,
          mandal: data.mandal || undefined,
          city: data.city || undefined,
          district: data.district || undefined,
          state: data.state || undefined,
          country: data.country || 'India',
          pincode: data.pincode || undefined,
          line1: data.line1 || undefined,
          line2: data.line2 || undefined,
          landmark: data.landmark || undefined,
          hierarchy: data.hierarchy || undefined,
          latitude,
          longitude,
        };
      }
    }
  } catch (backendErr) {
    console.warn('Backend reverse-geocode failed, attempting direct fallback...', backendErr);
  }

  // 2. Client-side Nominatim Fallback (Direct OpenStreetMap API)
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&addressdetails=1`;
    const nomRes = await fetch(nomUrl);
    if (nomRes.ok) {
      const nomData = await nomRes.json();
      const addr = nomData?.address || {};

      const pincode = addr.postcode || '';
      const rawRoad = [addr.house_number, addr.road].filter(Boolean).join(' ');
      const road = rawRoad === pincode ? '' : rawRoad;

      const colony = addr.suburb || addr.neighbourhood || addr.village || addr.hamlet || addr.residential || '';
      const village = addr.village || addr.hamlet || '';
      const mandal = addr.county || addr.subdistrict || addr.tehsil || addr.municipality || '';
      const city = addr.city || addr.town || addr.municipality || '';
      const district = addr.state_district || addr.district || city || '';
      const state = addr.state || '';
      const country = addr.country || 'India';

      const parts: string[] = [];
      if (road) parts.push(road);
      if (colony && !parts.includes(colony)) parts.push(colony);
      if (mandal && !parts.includes(mandal) && mandal !== colony) parts.push(mandal);
      if (district && !parts.includes(district) && district !== city) {
        if (city && !parts.includes(city)) {
          parts.push(`${district}, ${city}`);
        } else {
          parts.push(district);
        }
      } else if (city && !parts.includes(city)) {
        parts.push(city);
      }
      if (state) {
        parts.push(pincode ? `${state} - ${pincode}` : state);
      } else if (pincode) {
        parts.push(pincode);
      }
      if (country && !parts.includes(country)) parts.push(country);

      const formatted = parts.length > 0 ? parts.join(', ') : nomData?.display_name || `Lat: ${latitude.toFixed(4)}, Lng: ${longitude.toFixed(4)}`;

      return {
        fullAddress: formatted,
        formattedAddress: formatted,
        road: road || undefined,
        neighborhood: colony || undefined,
        colony: colony || undefined,
        village: village || undefined,
        mandal: mandal || undefined,
        city: city || undefined,
        district: district || undefined,
        state: state || undefined,
        country,
        pincode: pincode || undefined,
        latitude,
        longitude,
      };
    }
  } catch (fallbackErr) {
    console.error('All reverse-geocoding sources exhausted:', fallbackErr);
  }

  // 3. Fallback to basic coordinates representation
  return {
    fullAddress: `Lat: ${latitude.toFixed(4)}, Lng: ${longitude.toFixed(4)}`,
    formattedAddress: `Lat: ${latitude.toFixed(4)}, Lng: ${longitude.toFixed(4)}`,
    latitude,
    longitude,
  };
}

/**
 * Combined helper: Get current coordinates (GPS -> Network -> IP fallback) + Reverse Geocode
 */
export async function detectCurrentLocationWithMapbox(
  options?: { allowIpFallback?: boolean }
): Promise<GeocodedAddress> {
  const coords = await getBrowserCoordinates(options);
  const geo = await reverseGeocodeMapbox(coords.longitude, coords.latitude);
  const city = geo.city || coords.ipMeta?.city;
  const state = geo.state || coords.ipMeta?.state;
  const pincode = geo.pincode || coords.ipMeta?.pincode;
  const country = geo.country || coords.ipMeta?.country || 'India';

  return {
    ...geo,
    city,
    state,
    pincode,
    country,
    source: coords.source,
    isApproximate: Boolean(coords.isApproximate),
  };
}

/**
 * Search/forward geocode addresses using Mapbox Places API with Nominatim fallback
 */
export async function searchAddressesMapbox(query: string): Promise<GeocodedAddress[]> {
  if (!query || query.trim().length < 2) return [];

  // 1. Primary: Server-side Mapbox Geocoding Proxy (Avoids CORS and missing frontend env keys)
  try {
    const srvRes = await fetch(`${API_BASE}/api/tracking/search-address?q=${encodeURIComponent(query.trim())}`);
    if (srvRes.ok) {
      const srvData = await srvRes.json();
      if (srvData && Array.isArray(srvData.results) && srvData.results.length > 0) {
        return srvData.results;
      }
    }
  } catch (srvErr) {
    console.warn('Server search-address proxy failed, trying direct Mapbox...', srvErr);
  }

  const mbToken = import.meta.env.VITE_MAPBOX_TOKEN;

  // 2. Direct Mapbox Places API
  if (mbToken) {
    try {
      const mbUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query.trim())}.json?access_token=${mbToken}&country=in&limit=6`;
      const mbRes = await fetch(mbUrl);
      if (mbRes.ok) {
        const mbData = await mbRes.json();
        if (Array.isArray(mbData.features) && mbData.features.length > 0) {
          return mbData.features.map((feat: any) => {
            const [lng, lat] = feat.center || [0, 0];
            const ctx = feat.context || [];
            const getCtx = (prefix: string) => ctx.find((c: any) => c.id && c.id.startsWith(prefix))?.text;

            const pincode = getCtx('postcode') || '';
            const locality = getCtx('neighborhood') || getCtx('locality') || feat.text || '';
            const city = getCtx('place') || '';
            const district = getCtx('district') || city;
            const state = getCtx('region') || '';
            const country = getCtx('country') || 'India';
            const formatted = feat.place_name || feat.text || query;

            return {
              fullAddress: formatted,
              formattedAddress: formatted,
              road: feat.properties?.address || (feat.text !== city && feat.text !== pincode ? feat.text : undefined),
              neighborhood: locality || undefined,
              colony: locality || undefined,
              city: city || undefined,
              district: district || undefined,
              state: state || undefined,
              country,
              pincode: pincode || undefined,
              latitude: lat,
              longitude: lng,
            };
          });
        }
      }
    } catch (mbErr) {
      console.warn('Mapbox Places search failed, falling back to Nominatim...', mbErr);
    }
  }

  // 2. Fallback: OpenStreetMap Nominatim
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&countrycodes=in&addressdetails=1&limit=5`;
    const res = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];

    return data.map((item: any) => {
      const addr = item.address || {};
      const lat = parseFloat(item.lat) || 0;
      const lng = parseFloat(item.lon) || 0;
      const pincode = addr.postcode || '';
      const rawRoad = [addr.house_number, addr.road].filter(Boolean).join(' ');
      const road = rawRoad === pincode ? '' : rawRoad;
      const colony = addr.suburb || addr.neighbourhood || addr.village || addr.residential || '';
      const village = addr.village || '';
      const mandal = addr.county || addr.subdistrict || addr.tehsil || '';
      const city = addr.city || addr.town || addr.municipality || '';
      const district = addr.state_district || addr.district || city || '';
      const state = addr.state || '';
      const country = addr.country || 'India';
      const formatted = item.display_name || [road, colony, city, state, pincode].filter(Boolean).join(', ');

      return {
        fullAddress: formatted,
        formattedAddress: formatted,
        road: road || undefined,
        neighborhood: colony || undefined,
        colony: colony || undefined,
        village: village || undefined,
        mandal: mandal || undefined,
        city: city || undefined,
        district: district || undefined,
        state: state || undefined,
        country,
        pincode: pincode || undefined,
        latitude: lat,
        longitude: lng,
      };
    });
  } catch (err) {
    console.error('Failed to forward geocode query:', err);
    return [];
  }
}


