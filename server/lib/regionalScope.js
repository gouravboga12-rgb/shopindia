'use strict';

/**
 * server/lib/regionalScope.js
 * Shared strictly relational PostgreSQL territory scoping helper for Regional Admins.
 * Note: Vendor model does NOT have a branchId column — scope uses pincode, city, and GPS radius.
 */

const prisma = require('./prisma');

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 999999;
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);
  if (![nLat1, nLon1, nLat2, nLon2].every(Number.isFinite)) return 999999;
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(nLat2 - nLat1);
  const dLon = toRad(nLon2 - nLon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(nLat1)) * Math.cos(toRad(nLat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Loads the Regional Admin's territory scope from PostgreSQL.
 */
async function getRegionalScope(userId) {
  if (!userId) {
    return {
      profile: null,
      branchId: null,
      assignedPincodes: [],
      districtLower: '',
      regionNameLower: '',
      hubLat: null,
      hubLng: null,
      hasTerritory: false,
    };
  }

  const profile = await prisma.regionalAdminProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      branchId: true,
      regionName: true,
      district: true,
      state: true,
      address: true,
      currentLat: true,
      currentLng: true,
      assignedPincodes: true,
      status: true,
    },
  });

  if (!profile) {
    return {
      profile: null,
      branchId: null,
      assignedPincodes: [],
      districtLower: '',
      regionNameLower: '',
      hubLat: null,
      hubLng: null,
      hasTerritory: false,
    };
  }

  const assignedPincodes = Array.isArray(profile.assignedPincodes)
    ? profile.assignedPincodes.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const districtLower = (profile.district || '').toLowerCase().trim();
  const regionNameLower = (profile.regionName || '').toLowerCase().trim();
  const hubLat = profile.currentLat != null && Number.isFinite(Number(profile.currentLat))
    ? Number(profile.currentLat)
    : null;
  const hubLng = profile.currentLng != null && Number.isFinite(Number(profile.currentLng))
    ? Number(profile.currentLng)
    : null;
  const hasTerritory = Boolean(
    profile.branchId ||
    assignedPincodes.length > 0 ||
    (hubLat != null && hubLng != null) ||
    districtLower
  );

  return {
    profile,
    branchId: profile.branchId || null,
    assignedPincodes,
    districtLower,
    regionNameLower,
    hubLat,
    hubLng,
    hasTerritory,
  };
}

function isVendorInTerritory(vendor, scope) {
  if (!vendor || !scope?.hasTerritory) return false;
  const vPin = (vendor.pincode || '').trim();
  if (vPin && scope.assignedPincodes.length > 0 && scope.assignedPincodes.includes(vPin)) {
    return true;
  }
  if (scope.hubLat != null && scope.hubLng != null && vendor.lat != null && vendor.lng != null) {
    const dist = haversineDistanceKm(scope.hubLat, scope.hubLng, vendor.lat, vendor.lng);
    if (dist <= 15) return true;
  }
  const vCity = (vendor.city || '').toLowerCase().trim();
  if (vCity && scope.districtLower && (scope.districtLower.includes(vCity) || vCity.includes(scope.districtLower))) {
    return true;
  }
  if (vCity && scope.regionNameLower && scope.regionNameLower.includes(vCity)) {
    return true;
  }
  return false;
}

/**
 * Builds a PostgreSQL pre-filter `where` clause for Vendor (no branchId column exists on Vendor).
 */
function buildVendorTerritoryWhere(scope) {
  if (!scope?.hasTerritory) {
    return { id: '__no_territory__' };
  }
  const or = [];
  if (scope.assignedPincodes.length > 0) {
    or.push({ pincode: { in: scope.assignedPincodes } });
  }
  if (scope.hubLat != null && scope.hubLng != null) {
    const delta = 0.16; // ~17.7 km bounding box before exact <= 15 km Haversine refine
    or.push({
      lat: { gte: scope.hubLat - delta, lte: scope.hubLat + delta },
      lng: { gte: scope.hubLng - delta, lte: scope.hubLng + delta },
    });
  }
  if (scope.profile?.district && scope.profile.district.trim()) {
    or.push({ city: { contains: scope.profile.district.trim(), mode: 'insensitive' } });
  }
  if (or.length === 0) {
    return { id: '__no_territory__' };
  }
  return { OR: or };
}

function isRiderInTerritory(rider, scope) {
  if (!rider || !scope?.hasTerritory) return false;
  if (scope.branchId && rider.branchId === scope.branchId) {
    return true;
  }
  const addr = rider.address || '';
  if (addr && scope.assignedPincodes.some((pin) => addr.includes(pin))) {
    return true;
  }
  if (scope.hubLat != null && scope.hubLng != null && rider.currentLat != null && rider.currentLng != null) {
    const maxKm = Math.max(30, Number(rider.serviceRadiusKm) || 30);
    const dist = haversineDistanceKm(scope.hubLat, scope.hubLng, rider.currentLat, rider.currentLng);
    if (dist <= maxKm) return true;
  }
  if (addr && scope.districtLower && addr.toLowerCase().includes(scope.districtLower)) {
    return true;
  }
  return false;
}

/**
 * Builds a PostgreSQL pre-filter `where` clause for RiderProfile.
 */
function buildRiderTerritoryWhere(scope) {
  if (!scope?.hasTerritory) {
    return { id: '__no_territory__' };
  }
  const or = [];
  if (scope.branchId) {
    or.push({ branchId: scope.branchId });
  }
  for (const pin of scope.assignedPincodes) {
    if (pin) or.push({ address: { contains: pin } });
  }
  if (scope.hubLat != null && scope.hubLng != null) {
    const delta = 0.9; // ~100 km bounding box (covers max rider serviceRadiusKm)
    or.push({
      currentLat: { gte: scope.hubLat - delta, lte: scope.hubLat + delta },
      currentLng: { gte: scope.hubLng - delta, lte: scope.hubLng + delta },
    });
  }
  if (scope.profile?.district && scope.profile.district.trim()) {
    or.push({ address: { contains: scope.profile.district.trim(), mode: 'insensitive' } });
  }
  if (or.length === 0) {
    return { id: '__no_territory__' };
  }
  return { OR: or };
}

/**
 * Returns IDs of all vendors strictly inside the Regional Admin's territory.
 */
async function getTerritoryVendorIds(scope) {
  if (!scope?.hasTerritory) return [];
  const candidates = await prisma.vendor.findMany({
    where: buildVendorTerritoryWhere(scope),
    select: { id: true, pincode: true, city: true, lat: true, lng: true },
  });
  return candidates.filter((v) => isVendorInTerritory(v, scope)).map((v) => v.id);
}

/**
 * Builds a PostgreSQL `where` clause for Order scoped to the Regional Admin's territory.
 */
function buildOrderTerritoryWhere(scope, vendorIds = []) {
  if (!scope?.hasTerritory) {
    return { id: '__no_territory__' };
  }
  const or = [];
  if (scope.branchId) {
    or.push({ branchId: scope.branchId });
  }
  if (scope.assignedPincodes.length > 0) {
    or.push({ deliveryPincode: { in: scope.assignedPincodes } });
  }
  if (Array.isArray(vendorIds) && vendorIds.length > 0) {
    or.push({ vendorId: { in: vendorIds } });
  }
  if (or.length === 0) {
    return { id: '__no_territory__' };
  }
  return { OR: or };
}

module.exports = {
  haversineDistanceKm,
  getRegionalScope,
  isVendorInTerritory,
  buildVendorTerritoryWhere,
  isRiderInTerritory,
  buildRiderTerritoryWhere,
  getTerritoryVendorIds,
  buildOrderTerritoryWhere,
};
