'use strict';
/**
 * Authoritative Checkout Quote Engine — ShopIndia Platform
 * Computes server-side Product Charge, Platform Charge (Commission + 3% Razorpay buffer),
 * and Live Delivery/Shipping Charge across all three isolated verticals:
 *   - Shop India ('traditional'): Smart Nearby Vendor Routing + Live Shiprocket Rate per store
 *   - Quick Shopping ('quick_commerce'): Unchanged hyperlocal distance rider pricing
 *   - Services ('hvac_service'): Unchanged catalog service pricing
 */

const prisma = require('./prisma');
const { calculateCartTotals, getCachedRules } = require('./pricing');
const { isValidIndianPincode } = require('./shiprocket');
const { routeTraditionalItems } = require('./vendorRouter');
const { evaluateCouponForItems, doesCouponMatchVertical } = require('./couponValidator');
const { geocodeIndianAddress } = require('./geocode');
const {
  calcHaversineKm,
  isRiderEligibleForDispatch,
  normalizeServiceRadiusKm,
  isValidCoordPair,
} = require('./riderEligibility');

const MAX_QUICK_RADIUS_KM = 6;
const UNAVAILABLE_MSG = 'Currently not available at this address. Please change your delivery address or location.';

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

function doesTechMatchServiceItem(tech, item) {
  if (!tech.skills || tech.skills.length === 0) return true;
  const combinedText = `${item.name || ''} ${item.categoryName || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
  return tech.skills.some((skill) => {
    const s = String(skill || '').toLowerCase().trim();
    if (!s || s === 'all' || s === 'all_round' || s === 'general') return true;
    if (item.categoryId && item.categoryId === skill) return true;
    if (item.categorySlug && item.categorySlug.toLowerCase() === s) return true;
    if (item.categoryName && item.categoryName.toLowerCase() === s) return true;
    const keywords = SERVICE_SKILL_KEYWORDS[s] || [s];
    return keywords.some((kw) => combinedText.includes(kw));
  });
}

function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 3.5;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(0.5, Math.round(R * c * 10) / 10);
}

// Legacy wrapper removed in favor of evaluateCouponForItems (vertical-isolated DB coupon validation)

async function resolveDeliveryContext({ addressId, deliveryPincode, latitude, longitude, location, geocodeIfMissing = false }) {
  let resolvedPin = deliveryPincode ? String(deliveryPincode).trim() : null;
  const parsedLat = latitude != null && latitude !== '' ? parseFloat(latitude) : NaN;
  const parsedLng = longitude != null && longitude !== '' ? parseFloat(longitude) : NaN;
  let userLat = Number.isFinite(parsedLat) && Math.abs(parsedLat) > 0.1 ? parsedLat : null;
  let userLng = Number.isFinite(parsedLng) && Math.abs(parsedLng) > 0.1 ? parsedLng : null;
  let coordsPrecision = userLat != null && userLng != null ? 'gps' : null;
  let resolvedAddress = null;

  if (addressId) {
    try {
      const addr = await prisma.address.findUnique({ where: { id: addressId } });
      if (addr) {
        resolvedAddress = addr;
        // Strictly use the selected booking address's pincode & coordinates (never leak browse GPS)
        if (addr.pincode) resolvedPin = String(addr.pincode).trim();
        if (isValidCoordPair(addr.latitude, addr.longitude)) {
          userLat = Number(addr.latitude);
          userLng = Number(addr.longitude);
          coordsPrecision = 'gps';
        } else {
          userLat = null;
          userLng = null;
          coordsPrecision = null;
        }
      }
    } catch (_) {}
  }

  if (!resolvedPin && location) {
    const m = String(location).match(/\b[1-9]\d{5}\b/);
    if (m) resolvedPin = m[0];
  }

  // Forward-geocode missing booking address coordinates whenever requested (all verticals)
  if (geocodeIfMissing && (userLat == null || userLng == null) && (resolvedAddress || location || resolvedPin)) {
    try {
      const geo = await geocodeIndianAddress({
        addressLine: !resolvedAddress && typeof location === 'string' ? location : undefined,
        line1: resolvedAddress?.line1,
        line2: resolvedAddress?.line2,
        landmark: resolvedAddress?.landmark,
        city: resolvedAddress?.city,
        state: resolvedAddress?.state,
        pincode: resolvedPin,
      });
      if (geo && isValidCoordPair(geo.lat, geo.lng)) {
        userLat = Number(geo.lat);
        userLng = Number(geo.lng);
        coordsPrecision = geo.precision || 'locality';
        if (
          resolvedAddress &&
          geo.precision !== 'pincode' &&
          (resolvedAddress.latitude == null || resolvedAddress.longitude == null)
        ) {
          prisma.address
            .update({
              where: { id: resolvedAddress.id },
              data: { latitude: geo.lat, longitude: geo.lng },
            })
            .catch(() => {});
        }
      }
    } catch (_) {}
  }

  // Resolve Regional Branch ID from pincode (for existing order tracking)
  let branchId = null;
  if (resolvedPin) {
    try {
      const sap = await prisma.serviceAreaPincode.findFirst({
        where: { pincode: resolvedPin },
        include: { serviceArea: true },
      });
      if (sap?.serviceArea?.branchId) {
        branchId = sap.serviceArea.branchId;
      } else {
        const directBranch = await prisma.branch.findFirst({
          where: { pincode: resolvedPin, isActive: true },
        });
        if (directBranch) branchId = directBranch.id;
      }
    } catch (_) {}
  }

  return {
    deliveryPincode: resolvedPin,
    userLat,
    userLng,
    coordsPrecision,
    address: resolvedAddress,
    branchId,
  };
}

/**
 * Compute authoritative checkout quote across Shop India (Shiprocket), Quick Shopping, and Services.
 */
async function buildAuthoritativeQuote({
  items = [],
  addressId = null,
  deliveryPincode = null,
  latitude = null,
  longitude = null,
  location = null,
  couponCode = null,
  geocodeIfMissing = false,
} = {}) {
  let ctx = await resolveDeliveryContext({
    addressId,
    deliveryPincode,
    latitude,
    longitude,
    location,
    geocodeIfMissing,
  });
  const productIds = Array.from(new Set(items.map((i) => i.productId).filter(Boolean)));

  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      name: true,
      basePrice: true,
      vendorPrice: true,
      mrp: true,
      vendorId: true,
      categoryId: true,
      tags: true,
      fulfillmentType: true,
      weightGrams: true,
      lengthCm: true,
      breadthCm: true,
      heightCm: true,
      category: { select: { vertical: true, name: true, slug: true } },
      variants: true,
    },
  });
  const pMap = new Map(products.map((p) => [p.id, p]));

  const resolved = items.map((it) => {
    const p = pMap.get(it.productId);
    const catV = (p?.category?.vertical || '').toLowerCase();
    let itemChannel = p?.fulfillmentType;
    if (!itemChannel || itemChannel === 'traditional') {
      if (catV === 'quick' || catV === 'quick_commerce') {
        itemChannel = 'quick_commerce';
      } else if (catV === 'services' || catV === 'hvac_service' || catV === 'hvac') {
        itemChannel = 'hvac_service';
      } else {
        itemChannel = 'traditional';
      }
    }
    const itemVertical =
      itemChannel === 'hvac_service' || catV === 'services' || catV === 'hvac'
        ? 'services'
        : itemChannel === 'quick_commerce' || catV === 'quick'
          ? 'quick'
          : 'shop';

    const selectedVariant = it.variantId && Array.isArray(p?.variants)
      ? p.variants.find((v) => v.id === it.variantId)
      : null;

    const rawVariantPrice = selectedVariant
      ? Number(selectedVariant.vendorPrice != null && selectedVariant.vendorPrice > 0 ? selectedVariant.vendorPrice : selectedVariant.price)
      : null;

    const cleanUnitPrice =
      itemVertical === 'services'
        ? Number(p?.basePrice ?? it.price ?? 0)
        : rawVariantPrice != null
          ? rawVariantPrice
          : Number(p?.vendorPrice != null && p.vendorPrice > 0 ? p.vendorPrice : (p?.basePrice ?? it.price ?? 0));

    const formatVariantLabel = (v) => {
      if (!v) return null;
      const cName = v.colorName ? String(v.colorName).trim() : '';
      const vName = v.name ? String(v.name).trim() : '';
      if (cName && vName && vName.toLowerCase() !== cName.toLowerCase()) {
        return `${cName} • ${vName}`;
      }
      return cName || vName || null;
    };
    const resolvedVariantLabel = selectedVariant ? formatVariantLabel(selectedVariant) : (it.variantName || null);

    return {
      productId: it.productId,
      variantId: selectedVariant?.id || it.variantId || null,
      variantName: resolvedVariantLabel,
      colorName: selectedVariant?.colorName || it.colorName || null,
      colorHex: selectedVariant?.colorHex || it.colorHex || null,
      variantSku: selectedVariant?.sku || null,
      vendorId: p?.vendorId || it.vendorId,
      categoryId: p?.categoryId || it.categoryId,
      categoryName: p?.category?.name,
      categorySlug: p?.category?.slug,
      tags: p?.tags || [],
      name: resolvedVariantLabel ? `${p?.name || it.name || 'Product Item'} (${resolvedVariantLabel})` : (p?.name || it.name || 'Product Item'),
      price: cleanUnitPrice,
      vendorPrice: rawVariantPrice != null ? rawVariantPrice : (p?.vendorPrice != null && p.vendorPrice > 0 ? Number(p.vendorPrice) : Number(p?.basePrice ?? it.price ?? 0)),
      mrp: selectedVariant?.mrp ?? p?.mrp,
      quantity: Math.max(1, Number(it.quantity) || 1),
      fulfillmentType: itemChannel,
      vertical: itemVertical,
      weightGrams: selectedVariant?.weightGrams ?? p?.weightGrams,
      lengthCm: p?.lengthCm,
      breadthCm: p?.breadthCm,
      heightCm: p?.heightCm,
      deliveryTime: it.deliveryTime,
      specs: it.specs,
    };
  });

  const traditionalItems = resolved.filter((r) => r.fulfillmentType === 'traditional');
  const otherItems = resolved.filter((r) => r.fulfillmentType !== 'traditional');

  let quoteSubtotal = 0;
  let quoteDeliveryFee = 0;
  let quotePlatformFee = 0;
  let quoteDiscount = 0;
  let quoteTotal = 0;
  let isStoreOnline = true;
  let maxDistKm = 0;
  let isFreeDelivery = false;
  let allServiceable = true;
  let serviceabilityStatus = 'SERVICEABLE';
  let unserviceableMessage = null;
  let unavailableItems = [];
  let pincodeRequired = false;
  const storeBreakdown = [];
  const routedGroups = [];

  // Compute vertical-scoped coupon discount upfront so allocation applies ONLY to matching verticals
  const couponEval = couponCode
    ? await evaluateCouponForItems({ couponCode, items: resolved })
    : { valid: false, discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  const totalCouponDiscount = couponEval.valid ? couponEval.discountAmount : 0;
  const eligibleCouponSubtotal = couponEval.valid ? couponEval.eligibleSubtotal : 0;
  const appliedCouponVertical = couponEval.valid ? couponEval.coupon.vertical : null;

  // ─── 1. SHOP INDIA ('traditional') -> Smart Nearby Vendor Router + Live Shiprocket ─
  if (traditionalItems.length > 0) {
    if (!ctx.deliveryPincode || !isValidIndianPincode(ctx.deliveryPincode)) {
      if (!ctx.deliveryPincode) {
        pincodeRequired = true;
      } else {
        allServiceable = false;
        unserviceableMessage = UNAVAILABLE_MSG;
      }
      const tradSub = traditionalItems.reduce((s, r) => s + r.price * r.quantity, 0);
      const tradEligible = couponEval.valid && doesCouponMatchVertical(appliedCouponVertical, 'shop');
      const tradDisc = tradEligible && eligibleCouponSubtotal > 0
        ? Math.round((totalCouponDiscount * tradSub) / eligibleCouponSubtotal)
        : 0;
      quoteSubtotal += tradSub;
      quoteDiscount += tradDisc;
      quoteTotal += Math.max(0, tradSub - tradDisc);
    } else {
      const routing = await routeTraditionalItems({
        traditionalItems,
        deliveryPincode: ctx.deliveryPincode,
        deliveryLat: ctx.userLat,
        deliveryLng: ctx.userLng,
      });

      if (!routing.allServiceable) {
        allServiceable = false;
        unserviceableMessage = UNAVAILABLE_MSG;
      }

      const tradOrderSubtotal = traditionalItems.reduce((s, r) => s + r.price * r.quantity, 0);
      for (const grp of routing.groups) {
        const grpSub = grp.items.reduce((s, it) => s + it.price * it.quantity, 0);
        const grpEligible = couponEval.valid && doesCouponMatchVertical(appliedCouponVertical, 'shop');
        const grpDisc = grpEligible && eligibleCouponSubtotal > 0
          ? Math.round((totalCouponDiscount * grpSub) / eligibleCouponSubtotal)
          : 0;
        const shipRate = grp.shiprocket.serviceable ? grp.shiprocket.rate : 0;

        const gTotals = await calculateCartTotals({
          items: grp.items,
          fulfillmentType: 'traditional',
          shiprocketRate: shipRate,
          couponDiscount: grpDisc,
          orderSubtotalOverride: tradOrderSubtotal,
        });

        quoteSubtotal += gTotals.subtotal;
        quoteDeliveryFee += gTotals.deliveryFee;
        quotePlatformFee += gTotals.customerPlatformFee;
        quoteDiscount += gTotals.discount;
        quoteTotal += gTotals.finalCustomerTotal;
        if (gTotals.delivery?.isFreeDelivery) isFreeDelivery = true;

        storeBreakdown.push({
          channel: 'traditional',
          vendorId: grp.vendorId,
          vendorName: grp.vendorName,
          originCity: grp.vendorCity,
          pickupPincode: grp.pickupPincode,
          deliveryPincode: ctx.deliveryPincode,
          itemCount: grp.items.reduce((s, it) => s + it.quantity, 0),
          itemsSubtotal: gTotals.subtotal,
          platformFee: gTotals.customerPlatformFee,
          shippingFee: gTotals.deliveryFee,
          chargeableWeightKg: grp.parcel.chargeableWeightKg,
          dimensionsLabel: grp.parcel.dimensionsLabel,
          courierCompanyId: grp.shiprocket.courierCompanyId || null,
          courierName: grp.shiprocket.courierName || 'Standard Shipping',
          estimatedDeliveryDays: grp.shiprocket.estimatedDeliveryDays || '3-4',
          etd: grp.shiprocket.etd || null,
          serviceable: grp.shiprocket.serviceable,
          isEstimated: Boolean(grp.shiprocket.isEstimated),
          reason: grp.shiprocket.reason || null,
        });

        routedGroups.push({
          channel: 'traditional',
          vendorId: grp.vendorId,
          vendorName: grp.vendorName,
          items: gTotals.items,
          totals: gTotals,
          parcel: grp.parcel,
          shiprocket: grp.shiprocket,
        });
      }
    }
  }

  // ─── 2. QUICK COMMERCE (<= 6km Smart Vendor Re-Routing + Rider Coverage) & SERVICES ─────
  if (otherItems.length > 0) {
    const rawQuickItems = otherItems.filter((r) => r.fulfillmentType === 'quick_commerce');
    const rawServiceItems = otherItems.filter((r) => r.fulfillmentType === 'hvac_service');
    const hasQuickGroup = rawQuickItems.length > 0;
    const hasServiceGroup = rawServiceItems.length > 0;

    if ((hasQuickGroup || hasServiceGroup) && (ctx.userLat == null || ctx.userLng == null) && (ctx.address || location || ctx.deliveryPincode)) {
      ctx = await resolveDeliveryContext({
        addressId,
        deliveryPincode,
        latitude,
        longitude,
        location,
        geocodeIfMissing: true,
      });
    }

    // Helper: check variant-level or product-level stock
    const findMatchingVariant = (prod, item, isSameProduct) => {
      if (!item.variantId && !item.variantName) return null;
      const list = Array.isArray(prod?.variants) ? prod.variants : [];
      if (isSameProduct && item.variantId) {
        const byId = list.find((v) => v.id === item.variantId);
        if (byId) return byId;
      }
      if (item.variantName) {
        const targetName = String(item.variantName).trim().toLowerCase();
        return list.find((v) => String(v.name || '').trim().toLowerCase() === targetName) || null;
      }
      return null;
    };

    const getCandidateStock = (prod, item, isSameProduct) => {
      if (prod.isOutOfStock) return 0;
      if (item.variantId || item.variantName) {
        const mv = findMatchingVariant(prod, item, isSameProduct);
        if (!mv) return -1; // variant not carried by this store
        return Number(mv.stock ?? prod.stock ?? 0);
      }
      return Number(prod.stock || 0);
    };

    const getCandidatePrice = (prod, item, isSameProduct) => {
      const mv = findMatchingVariant(prod, item, isSameProduct);
      if (mv) {
        return Number(mv.vendorPrice != null && mv.vendorPrice > 0 ? mv.vendorPrice : mv.price);
      }
      return Number(prod.vendorPrice != null && prod.vendorPrice > 0 ? prod.vendorPrice : prod.basePrice);
    };

    const routedOtherItems = [];
    const quickUnavailableByKey = new Map(); // vendorId or itemKey -> { reason, message, items }
    const quickGroupMeta = new Map(); // vendorId -> { distKm, reRouted, vendorName, serviceable, reason }

    // ─── 2A. QUICK COMMERCE SMART BOOKING-ADDRESS ROUTING & 6 KM + RIDER CHECK ───
    if (hasQuickGroup) {
      const hasBookingCoords = isValidCoordPair(ctx.userLat, ctx.userLng);

      if (!hasBookingCoords) {
        allServiceable = false;
        serviceabilityStatus = 'ADDRESS_UNRESOLVED';
        unserviceableMessage = 'Please select or search a valid delivery location so we can verify Quick delivery availability.';
        for (const qItem of rawQuickItems) {
          unavailableItems.push({
            productId: qItem.productId,
            name: qItem.name,
            reason: 'ADDRESS_UNRESOLVED',
            message: 'Delivery address coordinates could not be resolved.',
          });
          routedOtherItems.push({ ...qItem, _groupServiceable: false, _unserviceableReason: 'ADDRESS_UNRESOLVED' });
        }
      } else {
        const qProdIds = Array.from(new Set(rawQuickItems.map((i) => i.productId).filter(Boolean)));
        const origQuickProds = await prisma.product.findMany({
          where: { id: { in: qProdIds } },
          include: {
            variants: true,
            category: { select: { id: true, name: true, slug: true, vertical: true } },
            vendor: {
              select: {
                id: true,
                businessName: true,
                city: true,
                pincode: true,
                lat: true,
                lng: true,
                deliveryRadiusKm: true,
                isActive: true,
                isOnline: true,
                approvalStatus: true,
              },
            },
          },
        });
        const origProdMap = new Map(origQuickProds.map((p) => [p.id, p]));

        // Fetch alternative Quick Commerce products carrying the same item names
        const quickNames = Array.from(new Set(origQuickProds.map((p) => p.name).filter(Boolean)));
        const altQuickProds = quickNames.length > 0
          ? await prisma.product.findMany({
              where: {
                status: 'active',
                fulfillmentType: 'quick_commerce',
                isOutOfStock: false,
                name: { in: quickNames, mode: 'insensitive' },
                vendor: {
                  isActive: true,
                  isOnline: true,
                  approvalStatus: 'approved',
                  lat: { not: null },
                  lng: { not: null },
                },
              },
              include: {
                variants: true,
                category: { select: { id: true, name: true, slug: true, vertical: true } },
                vendor: {
                  select: {
                    id: true,
                    businessName: true,
                    city: true,
                    pincode: true,
                    lat: true,
                    lng: true,
                    deliveryRadiusKm: true,
                    isActive: true,
                    isOnline: true,
                    approvalStatus: true,
                  },
                },
              },
            })
          : [];

        // Fetch online, approved, active delivery partners once for rider coverage check
        const onlineDeliveryRiders = await prisma.riderProfile.findMany({
          where: {
            isActive: true,
            isApproved: true,
            isOnline: true,
            partnerType: { in: ['delivery', 'both'] },
            currentLat: { not: null },
            currentLng: { not: null },
          },
          select: {
            id: true,
            currentLat: true,
            currentLng: true,
            serviceRadiusKm: true,
            partnerType: true,
          },
        });

        const hasRiderCoveringVendor = (vLat, vLng) =>
          onlineDeliveryRiders.some((r) => {
            const dist = calcHaversineKm(r.currentLat, r.currentLng, vLat, vLng);
            return dist !== null && dist <= normalizeServiceRadiusKm(r.serviceRadiusKm);
          });

        for (const qItem of rawQuickItems) {
          const orig = origProdMap.get(qItem.productId);
          const qty = Math.max(1, Number(qItem.quantity) || 1);
          const origVendor = orig?.vendor || null;
          const origMaxRad = Math.min(MAX_QUICK_RADIUS_KM, Math.max(1, origVendor?.deliveryRadiusKm || MAX_QUICK_RADIUS_KM));
          const origDist = origVendor ? calcHaversineKm(origVendor.lat, origVendor.lng, ctx.userLat, ctx.userLng) : null;
          const origStock = orig ? getCandidateStock(orig, qItem, true) : 0;
          const origOnline = Boolean(origVendor && origVendor.isActive !== false && origVendor.isOnline !== false && origVendor.approvalStatus === 'approved');
          const origEligible = Boolean(orig && origOnline && origStock >= qty && origDist !== null && origDist <= origMaxRad);

          let chosenProd = null;
          let chosenDist = origDist;
          let reRouted = false;
          let chosenReason = null;

          if (origEligible) {
            chosenProd = orig;
            chosenDist = origDist;
          } else {
            // Smart Re-Routing: find nearest eligible online Quick vendor within <= 6 km of booking address
            const origNameNorm = String(orig?.name || qItem.name || '').trim().toLowerCase();
            const origPrice = Number(qItem.price || 0);
            const candidates = altQuickProds
              .filter((cand) => {
                if (!orig || cand.id === orig.id) return false;
                if (String(cand.name || '').trim().toLowerCase() !== origNameNorm) return false;
                if (orig.categoryId && cand.categoryId !== orig.categoryId) return false;
                const candStock = getCandidateStock(cand, qItem, false);
                if (candStock < qty) return false;
                const candPrice = getCandidatePrice(cand, qItem, false);
                if (origPrice > 0 && (candPrice <= 0 || candPrice > origPrice)) return false;
                const vMaxRad = Math.min(MAX_QUICK_RADIUS_KM, Math.max(1, cand.vendor?.deliveryRadiusKm || MAX_QUICK_RADIUS_KM));
                const d = calcHaversineKm(cand.vendor?.lat, cand.vendor?.lng, ctx.userLat, ctx.userLng);
                return d !== null && d <= vMaxRad;
              })
              .map((cand) => ({
                cand,
                dist: calcHaversineKm(cand.vendor.lat, cand.vendor.lng, ctx.userLat, ctx.userLng),
              }))
              .sort((a, b) => (a.dist ?? 999) - (b.dist ?? 999));

            if (candidates.length > 0) {
              chosenProd = candidates[0].cand;
              chosenDist = candidates[0].dist;
              reRouted = true;
            } else {
              chosenReason = orig && !origOnline && origDist !== null && origDist <= origMaxRad
                ? 'STORE_OFFLINE'
                : 'OUT_OF_RANGE';
            }
          }

          if (chosenProd && chosenProd.vendor) {
            const riderAvailable = hasRiderCoveringVendor(chosenProd.vendor.lat, chosenProd.vendor.lng);
            if (!riderAvailable) {
              allServiceable = false;
              serviceabilityStatus = 'NO_RIDER_AVAILABLE';
              const noRiderMsg = UNAVAILABLE_MSG;
              unserviceableMessage = unserviceableMessage || noRiderMsg;
              unavailableItems.push({
                productId: chosenProd.id,
                name: qItem.name,
                reason: 'NO_RIDER_AVAILABLE',
                message: 'Not available at this address',
              });
              quickGroupMeta.set(chosenProd.vendorId, {
                vendorName: chosenProd.vendor.businessName || 'Local Quick Store',
                distKm: chosenDist,
                reRouted,
                serviceable: false,
                reason: noRiderMsg,
              });
              routedOtherItems.push({
                ...qItem,
                vendorId: chosenProd.vendorId,
                _groupServiceable: false,
                _unserviceableReason: noRiderMsg,
                _distKm: chosenDist,
                _reRouted: reRouted,
              });
            } else {
              const matchedVariant = findMatchingVariant(chosenProd, qItem, chosenProd.id === orig?.id);
              const unitPrice = reRouted ? getCandidatePrice(chosenProd, qItem, false) : qItem.price;
              quickGroupMeta.set(chosenProd.vendorId, {
                vendorName: chosenProd.vendor.businessName || 'Local Quick Store',
                distKm: chosenDist,
                reRouted,
                serviceable: true,
                reason: null,
              });
              routedOtherItems.push({
                ...qItem,
                productId: chosenProd.id,
                originalProductId: qItem.productId,
                variantId: matchedVariant?.id || qItem.variantId || null,
                variantName: matchedVariant
                  ? (matchedVariant.colorName && matchedVariant.name && matchedVariant.name.toLowerCase() !== matchedVariant.colorName.toLowerCase()
                      ? `${matchedVariant.colorName} • ${matchedVariant.name}`
                      : (matchedVariant.colorName || matchedVariant.name))
                  : (qItem.variantName || null),
                colorName: matchedVariant?.colorName || qItem.colorName || null,
                colorHex: matchedVariant?.colorHex || qItem.colorHex || null,
                vendorId: chosenProd.vendorId,
                price: unitPrice,
                vendorPrice: unitPrice,
                mrp: matchedVariant?.mrp ?? chosenProd.mrp ?? qItem.mrp,
                name: matchedVariant ? `${chosenProd.name} (${matchedVariant.name})` : chosenProd.name,
                _groupServiceable: true,
                _distKm: chosenDist,
                _reRouted: reRouted,
              });
            }
          } else {
            allServiceable = false;
            const errCode = chosenReason || 'OUT_OF_RANGE';
            serviceabilityStatus = errCode;
            const msg = UNAVAILABLE_MSG;
            unserviceableMessage = unserviceableMessage || msg;
            unavailableItems.push({
              productId: qItem.productId,
              name: qItem.name,
              reason: errCode,
              message: 'Not available at this address',
            });
            const vKey = origVendor?.id || qItem.vendorId || 'platform_direct';
            quickGroupMeta.set(vKey, {
              vendorName: origVendor?.businessName || 'Local Quick Store',
              distKm: origDist,
              reRouted: false,
              serviceable: false,
              reason: msg,
            });
            quickUnavailableByKey.set(vKey, msg);
            routedOtherItems.push({
              ...qItem,
              vendorId: vKey === 'platform_direct' ? null : vKey,
              _groupServiceable: false,
              _unserviceableReason: msg,
              _distKm: origDist,
              _reRouted: false,
            });
          }
        }
      }
    }

    // ─── 2B. DOORSTEP SERVICES (Strict Booking-Address Technician Radius + Skill Check) ───
    let serviceTechnicians = null;
    if (hasServiceGroup) {
      serviceTechnicians = await prisma.riderProfile.findMany({
        where: {
          isActive: true,
          isApproved: true,
          isOnline: true,
          partnerType: { in: ['service', 'both'] },
          currentLat: { not: null },
          currentLng: { not: null },
        },
        select: {
          id: true,
          currentLat: true,
          currentLng: true,
          address: true,
          serviceRadiusKm: true,
          skills: true,
          isOnline: true,
          isApproved: true,
          isActive: true,
          partnerType: true,
        },
      });
      for (const sItem of rawServiceItems) {
        routedOtherItems.push({ ...sItem, _groupServiceable: true });
      }
    }

    // ─── 2C. Group & Price Quick + Services Items ───
    const otherGroups = new Map();
    for (const it of routedOtherItems) {
      const channel = it.fulfillmentType;
      const gKey =
        channel === 'hvac_service'
          ? `services_${it.categoryId || 'appointment'}`
          : `${channel}_${it.vendorId || 'platform_direct'}`;
      if (!otherGroups.has(gKey)) {
        otherGroups.set(gKey, {
          channel,
          vendorId: channel === 'hvac_service' ? null : it.vendorId || null,
          items: [],
        });
      }
      otherGroups.get(gKey).items.push(it);
    }

    for (const group of otherGroups.values()) {
      let gDistKm = null;
      let groupServiceable = group.items.every((it) => it._groupServiceable !== false);
      let groupReason = group.items.find((it) => it._unserviceableReason)?._unserviceableReason || null;
      let reRouted = group.items.some((it) => it._reRouted);
      let vendorName = group.channel === 'hvac_service' ? 'Certified Service Partner' : 'Local Quick Store';

      if (group.channel === 'quick_commerce') {
        const meta = quickGroupMeta.get(group.vendorId || 'platform_direct');
        if (meta) {
          vendorName = meta.vendorName;
          gDistKm = meta.distKm;
          reRouted = reRouted || meta.reRouted;
          if (!meta.serviceable) {
            groupServiceable = false;
            groupReason = groupReason || meta.reason;
          }
        }
      }

      if (group.channel === 'hvac_service') {
        if (!isValidCoordPair(ctx.userLat, ctx.userLng)) {
          groupServiceable = false;
          allServiceable = false;
          serviceabilityStatus = 'ADDRESS_UNRESOLVED';
          groupReason = 'Please select or search a valid service address to check technician availability.';
          unserviceableMessage = unserviceableMessage || groupReason;
        } else if (serviceTechnicians) {
          for (const srvItem of group.items) {
            const covered = serviceTechnicians.some(
              (tech) =>
                isRiderEligibleForDispatch({
                  profile: tech,
                  isService: true,
                  pickupLat: ctx.userLat,
                  pickupLng: ctx.userLng,
                  items: [srvItem],
                  pickupName: srvItem.name,
                  requireOnline: true,
                }).eligible
            );
            if (!covered) {
              groupServiceable = false;
              allServiceable = false;
              serviceabilityStatus = 'SERVICE_UNAVAILABLE';
              groupReason = UNAVAILABLE_MSG;
              unserviceableMessage = unserviceableMessage || groupReason;
              unavailableItems.push({
                productId: srvItem.productId,
                name: srvItem.name,
                reason: 'SERVICE_UNAVAILABLE',
                message: 'Not available at this address',
              });
            }
          }
        }
      }

      if (group.channel === 'quick_commerce' && group.vendorId) {
        const v = await prisma.vendor.findUnique({
          where: { id: group.vendorId },
          select: { lat: true, lng: true, isOnline: true, businessName: true },
        });
        if (v?.businessName) vendorName = v.businessName;
        if (v?.isOnline === false) isStoreOnline = false;
        if (gDistKm == null && v?.lat && v?.lng && ctx.userLat && ctx.userLng) {
          gDistKm = calcHaversineKm(v.lat, v.lng, ctx.userLat, ctx.userLng);
        }
      }

      if (gDistKm != null && gDistKm > maxDistKm) maxDistKm = gDistKm;

      const grpSub = group.items.reduce((s, it) => s + it.price * it.quantity, 0);
      const grpEligible = couponEval.valid && doesCouponMatchVertical(appliedCouponVertical, group.channel);
      const grpDisc = grpEligible && eligibleCouponSubtotal > 0
        ? Math.round((totalCouponDiscount * grpSub) / eligibleCouponSubtotal)
        : 0;

      const quickOrderSubtotal = routedOtherItems
        .filter((it) => it.fulfillmentType === 'quick_commerce')
        .reduce((s, it) => s + it.price * it.quantity, 0);

      // Avoid showing misleading long-distance delivery fee when group is not deliverable
      if (!groupServiceable) {
        quoteSubtotal += grpSub;
        quoteDiscount += grpDisc;
        quoteTotal += Math.max(0, grpSub - grpDisc);

        storeBreakdown.push({
          channel: group.channel,
          vendorId: group.vendorId,
          vendorName,
          itemCount: group.items.reduce((s, it) => s + it.quantity, 0),
          itemsSubtotal: grpSub,
          platformFee: 0,
          shippingFee: null,
          distanceKm: gDistKm,
          reRouted,
          estimatedDeliveryDays: group.channel === 'quick_commerce' ? 'Unavailable' : 'Coming Soon',
          serviceable: false,
          reason: groupReason,
        });

        routedGroups.push({
          channel: group.channel,
          vendorId: group.vendorId,
          vendorName,
          distanceKm: gDistKm,
          serviceable: false,
          items: group.items,
          totals: {
            subtotal: grpSub,
            deliveryFee: 0,
            customerPlatformFee: 0,
            discount: grpDisc,
            finalCustomerTotal: Math.max(0, grpSub - grpDisc),
            totalRiderPayout: 0,
            items: group.items,
          },
        });
        continue;
      }

      const gTotals = await calculateCartTotals({
        items: group.items,
        fulfillmentType: group.channel,
        distanceKm: gDistKm != null ? Math.max(0.5, gDistKm) : 2.0,
        zoneId: ctx.branchId,
        couponDiscount: grpDisc,
        orderSubtotalOverride: group.channel === 'quick_commerce' ? quickOrderSubtotal : null,
      });

      quoteSubtotal += gTotals.subtotal;
      quoteDeliveryFee += gTotals.deliveryFee;
      quotePlatformFee += gTotals.customerPlatformFee;
      quoteDiscount += gTotals.discount;
      quoteTotal += gTotals.finalCustomerTotal;
      if (gTotals.delivery?.isFreeDelivery) isFreeDelivery = true;

      storeBreakdown.push({
        channel: group.channel,
        vendorId: group.vendorId,
        vendorName,
        itemCount: group.items.reduce((s, it) => s + it.quantity, 0),
        itemsSubtotal: gTotals.subtotal,
        platformFee: gTotals.customerPlatformFee,
        shippingFee: gTotals.deliveryFee,
        distanceKm: gDistKm,
        reRouted,
        estimatedDeliveryDays: group.channel === 'quick_commerce' ? '10-20 mins' : 'As scheduled',
        serviceable: true,
        reason: null,
      });

      routedGroups.push({
        channel: group.channel,
        vendorId: group.vendorId,
        vendorName,
        distanceKm: gDistKm,
        serviceable: true,
        items: gTotals.items,
        totals: gTotals,
      });
    }
  }

  // Compute isolated per-vertical free delivery progress metadata for Cart & Checkout banners
  const { settings } = await getCachedRules();
  const tradSubtotal = traditionalItems.reduce((s, r) => s + r.price * r.quantity, 0);
  const quickSubtotal = otherItems
    .filter((it) => it.fulfillmentType === 'quick_commerce')
    .reduce((s, it) => s + it.price * it.quantity, 0);

  const shopFreeEnabled = String(settings['shiprocket_free_delivery_enabled']) === 'true';
  const shopFreeThreshold = Math.max(0, parseFloat(settings['shiprocket_free_threshold'] || 499) || 0);
  const quickFreeEnabled = String(settings['quick_free_delivery_enabled']) === 'true';
  const quickFreeThreshold = Math.max(0, parseFloat(settings['quick_free_threshold'] || 999) || 0);

  const freeDeliveryProgress = {
    shop: {
      enabled: shopFreeEnabled && shopFreeThreshold > 0,
      threshold: shopFreeThreshold,
      subtotal: Math.round(tradSubtotal * 100) / 100,
      remaining: Math.max(0, Math.round((shopFreeThreshold - tradSubtotal) * 100) / 100),
      unlocked: shopFreeEnabled && shopFreeThreshold > 0 && tradSubtotal >= shopFreeThreshold,
    },
    quick: {
      enabled: quickFreeEnabled && quickFreeThreshold > 0,
      threshold: quickFreeThreshold,
      subtotal: Math.round(quickSubtotal * 100) / 100,
      remaining: Math.max(0, Math.round((quickFreeThreshold - quickSubtotal) * 100) / 100),
      unlocked: quickFreeEnabled && quickFreeThreshold > 0 && quickSubtotal >= quickFreeThreshold,
    },
  };

  // Round aggregated currency totals cleanly
  quoteSubtotal = Math.round(quoteSubtotal * 100) / 100;
  quoteDeliveryFee = Math.round(quoteDeliveryFee * 100) / 100;
  quotePlatformFee = Math.round(quotePlatformFee * 100) / 100;
  quoteDiscount = Math.round(quoteDiscount * 100) / 100;
  quoteTotal = Math.round(quoteTotal * 100) / 100;

  return {
    deliveryContext: ctx,
    subtotal: quoteSubtotal,
    deliveryFee: pincodeRequired && otherItems.length === 0 ? null : quoteDeliveryFee,
    platformFee: pincodeRequired && otherItems.length === 0 ? null : quotePlatformFee,
    discount: quoteDiscount,
    total: quoteTotal,
    appliedCoupon: couponEval.valid && couponEval.coupon ? {
      id: couponEval.coupon.id,
      code: couponEval.coupon.code,
      title: couponEval.coupon.title,
      discountType: couponEval.coupon.discountType,
      discountValue: couponEval.coupon.discountValue,
      usageLimit: couponEval.coupon.usageLimit,
      vertical: couponEval.coupon.vertical || 'both',
    } : null,
    distanceKm: maxDistKm,
    isStoreOnline,
    isFreeDelivery,
    freeDeliveryProgress,
    pincodeRequired,
    allServiceable,
    serviceabilityStatus: allServiceable ? 'SERVICEABLE' : serviceabilityStatus,
    unavailableItems,
    unserviceableMessage,
    storeCount: storeBreakdown.length || 1,
    storeBreakdown,
    routedGroups,
  };
}

module.exports = {
  buildAuthoritativeQuote,
  resolveDeliveryContext,
  calculateHaversineDistanceKm,
};
