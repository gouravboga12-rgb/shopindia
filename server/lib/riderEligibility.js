'use strict';

/**
 * Single Source of Truth for Rider & Service Partner Dispatch Eligibility.
 * Used identically across:
 *   1. Broadcast Feed (GET /api/rider/broadcast-feed)
 *   2. Service Schedule Feed (GET /api/rider/service-schedule)
 *   3. Real-time WebSocket dispatch (notifyNewOrder & re-broadcasts)
 *   4. Expo OS Push Notifications (pushRideBroadcastToNearbyRiders)
 *   5. Atomic Claim validation (POST /api/rider/orders/:id/accept)
 *   6. Checkout Quick Commerce rider coverage check (quoteEngine.js)
 */

const DEFAULT_RIDER_RADIUS_KM = 25;
const MIN_RIDER_RADIUS_KM = 5;
const MAX_RIDER_RADIUS_KM = 100;

const SERVICE_SKILL_KEYWORDS = {
  plumbing: ['plumb', 'plumber', 'pipe', 'leak', 'tap', 'sink', 'drain', 'sanitary', 'faucet', 'motor', 'geyser', 'flush', 'water'],
  electrician: ['electr', 'wire', 'wiring', 'switch', 'light', 'fan', 'fuse', 'mcb', 'inverter', 'short circuit', 'appliance install', 'bulb', 'power'],
  ac_service: ['ac', 'air condition', 'hvac', 'cooling', 'compressor', 'gas refill', 'filter clean', 'jet wash', 'duct', 'split ac', 'window ac'],
  cleaning: ['clean', 'deep clean', 'disinfect', 'pest', 'pest control', 'sanitize', 'wash', 'mopping', 'sofa clean', 'kitchen clean', 'bathroom clean'],
  appliance_repair: ['appliance', 'washing machine', 'refrigerator', 'fridge', 'microwave', 'ro', 'purifier', 'water purifier', 'oven', 'chimney', 'dishwasher'],
  carpentry: ['carpent', 'wood', 'furniture', 'door', 'lock', 'hinge', 'bed', 'cabinet', 'shelf', 'drill'],
  painting: ['paint', 'painter', 'wall', 'waterproof', 'seepage', 'texture', 'distemper', 'primer'],
  salon_grooming: ['salon', 'groom', 'haircut', 'facial', 'massage', 'styling', 'beauty', 'spa', 'makeup', 'waxing', 'shave'],
  vehicle_care: ['car service', 'bike service', 'motorcycle', 'engine', 'oil change', 'tuning', 'vehicle periodic', 'periodic service', 'auto service', 'mechanic', 'brake oil'],
  vehicle_wash: ['wash', 'foam wash', 'car wash', 'bike wash', 'detailing', 'spa', 'pressure wash', 'vacuum'],
  vehicle_breakdown: ['tow', 'towing', 'breakdown', 'recovery', 'rsa', 'roadside', 'flatbed'],
  vehicle_battery: ['battery', 'jumpstart', 'jump start', 'voltage', 'car battery', 'bike battery'],
  vehicle_tyres: ['tyre', 'tire', 'wheel', 'brake', 'balancing', 'puncture', 'alignment'],
};

function normalizeServiceRadiusKm(val) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_RIDER_RADIUS_KM;
  return Math.min(MAX_RIDER_RADIUS_KM, Math.max(MIN_RIDER_RADIUS_KM, n));
}

function isValidCoordPair(lat, lng) {
  const nLat = lat != null && lat !== '' ? Number(lat) : NaN;
  const nLng = lng != null && lng !== '' ? Number(lng) : NaN;
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) >= 0.1 &&
    Math.abs(nLng) >= 0.1 &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180
  );
}

/**
 * Exact Haversine distance in km (rounded to 2 decimals).
 * Returns null if either coordinate pair is missing/invalid. Never falls back to 3.5 km.
 */
function calcHaversineKm(lat1, lng1, lat2, lng2) {
  if (!isValidCoordPair(lat1, lng1) || !isValidCoordPair(lat2, lng2)) return null;
  const aLat = Number(lat1);
  const aLng = Number(lng1);
  const bLat = Number(lat2);
  const bLng = Number(lng2);
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLng - aLng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 100) / 100;
}

function doesRiderMatchServiceSkills(skills, { items = [], pickupName = '', notes = '' } = {}) {
  if (!Array.isArray(skills) || skills.length === 0) return true;

  const loweredSkills = skills.map((sk) => String(sk || '').toLowerCase().trim()).filter(Boolean);
  if (loweredSkills.length === 0) return true;
  if (loweredSkills.some((s) => s === 'all' || s === 'all_round' || s === 'general')) return true;

  const itemList = Array.isArray(items) ? items : [];
  const itemText = itemList
    .map((i) => {
      const tags = Array.isArray(i?.tags) ? i.tags : Array.isArray(i?.product?.tags) ? i.product.tags : [];
      const catName = i?.categoryName || i?.product?.category?.name || '';
      return `${i?.name || ''} ${catName} ${tags.join(' ')}`;
    })
    .join(' ');
  const combinedText = `${pickupName || ''} ${itemText} ${notes || ''}`.toLowerCase();

  return loweredSkills.some((s) => {
    for (const item of itemList) {
      const catId = String(item?.categoryId || item?.product?.categoryId || '').toLowerCase().trim();
      const catSlug = String(item?.categorySlug || item?.product?.category?.slug || '').toLowerCase().trim();
      const catName = String(item?.categoryName || item?.product?.category?.name || '').toLowerCase().trim();
      if (catId && catId === s) return true;
      if (catSlug && catSlug === s) return true;
      if (catName && catName === s) return true;
    }
    const keywords = SERVICE_SKILL_KEYWORDS[s] || [s];
    return keywords.some((kw) => combinedText.includes(kw));
  });
}

function isRiderEligibleForDispatch({
  profile,
  isService = false,
  pickupLat = null,
  pickupLng = null,
  items = [],
  pickupName = '',
  notes = '',
  requireOnline = true,
} = {}) {
  if (!profile) return { eligible: false, reason: 'NO_PROFILE' };
  if (profile.isActive === false) return { eligible: false, reason: 'INACTIVE' };
  if (profile.isApproved === false) return { eligible: false, reason: 'NOT_APPROVED' };
  if (requireOnline && !profile.isOnline) return { eligible: false, reason: 'OFFLINE' };

  const partnerType = profile.partnerType || 'delivery';
  if (partnerType === 'delivery' && isService) {
    return { eligible: false, reason: 'PARTNER_TYPE_MISMATCH' };
  }
  if (partnerType === 'service' && !isService) {
    return { eligible: false, reason: 'PARTNER_TYPE_MISMATCH' };
  }

  if (isService && !doesRiderMatchServiceSkills(profile.skills, { items, pickupName, notes })) {
    return { eligible: false, reason: 'SKILL_MISMATCH' };
  }

  // Strict fail-closed GPS & radius check
  const dist = calcHaversineKm(profile.currentLat, profile.currentLng, pickupLat, pickupLng);
  if (dist === null) {
    return { eligible: false, reason: 'GPS_REQUIRED' };
  }

  const maxRadiusKm = normalizeServiceRadiusKm(profile.serviceRadiusKm);
  if (dist > maxRadiusKm) {
    return { eligible: false, reason: 'OUT_OF_RADIUS', distanceKm: dist, maxRadiusKm };
  }

  return { eligible: true, distanceKm: dist, maxRadiusKm };
}

/**
 * Query DB for all online, approved, active riders eligible for a specific dispatch.
 * Used identically for WebSocket alerts and Expo Push Notifications.
 */
async function findEligibleRidersForDispatch({
  prisma,
  isService = false,
  pickupLat = null,
  pickupLng = null,
  items = [],
  pickupName = '',
  notes = '',
  excludeUserId = null,
  requireFreeForDelivery = true,
  onlyWithPushToken = false,
} = {}) {
  if (!prisma) return [];
  if (!isValidCoordPair(pickupLat, pickupLng)) return [];

  const allowedPartnerTypes = isService ? ['service', 'both'] : ['delivery', 'both'];

  const riderProfileWhere = {
    isOnline: true,
    isApproved: true,
    isActive: true,
    partnerType: { in: allowedPartnerTypes },
    currentLat: { not: null },
    currentLng: { not: null },
  };

  if (!isService && requireFreeForDelivery) {
    riderProfileWhere.deliveries = {
      none: {
        status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
        order: { type: { not: 'hvac_service' } },
      },
    };
  }

  const users = await prisma.user.findMany({
    where: {
      role: 'rider',
      status: { not: 'blocked' },
      ...(onlyWithPushToken ? { expoPushToken: { not: null } } : {}),
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
      riderProfile: riderProfileWhere,
    },
    select: {
      id: true,
      expoPushToken: true,
      riderProfile: {
        select: {
          id: true,
          isOnline: true,
          isApproved: true,
          isActive: true,
          partnerType: true,
          skills: true,
          currentLat: true,
          currentLng: true,
          serviceRadiusKm: true,
        },
      },
    },
    take: 250,
  });

  const eligible = [];
  for (const u of users) {
    const check = isRiderEligibleForDispatch({
      profile: u.riderProfile,
      isService,
      pickupLat,
      pickupLng,
      items,
      pickupName,
      notes,
      requireOnline: true,
    });
    if (check.eligible) {
      eligible.push({
        ...u,
        distanceKm: check.distanceKm,
        maxRadiusKm: check.maxRadiusKm,
      });
    }
  }

  eligible.sort((a, b) => a.distanceKm - b.distanceKm);
  return eligible;
}

module.exports = {
  DEFAULT_RIDER_RADIUS_KM,
  MIN_RIDER_RADIUS_KM,
  MAX_RIDER_RADIUS_KM,
  SERVICE_SKILL_KEYWORDS,
  normalizeServiceRadiusKm,
  isValidCoordPair,
  calcHaversineKm,
  doesRiderMatchServiceSkills,
  isRiderEligibleForDispatch,
  findEligibleRidersForDispatch,
};
