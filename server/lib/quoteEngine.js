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
  let resolvedAddress = null;

  if (addressId) {
    try {
      const addr = await prisma.address.findUnique({ where: { id: addressId } });
      if (addr) {
        resolvedAddress = addr;
        if (!resolvedPin && addr.pincode) resolvedPin = String(addr.pincode).trim();
        // Prefer saved coordinates stored on the selected address record when present
        if (addr.latitude != null && addr.longitude != null && Math.abs(addr.latitude) > 0.1) {
          userLat = addr.latitude;
          userLng = addr.longitude;
        }
      }
    } catch (_) {}
  }

  if (!resolvedPin && location) {
    const m = String(location).match(/\b[1-9]\d{5}\b/);
    if (m) resolvedPin = m[0];
  }

  // Only forward-geocode missing address coordinates when explicitly creating an order (1x lookup, zero polling load)
  if (geocodeIfMissing && (userLat == null || userLng == null) && (resolvedAddress || location || resolvedPin)) {
    try {
      const geo = await geocodeIndianAddress({
        addressLine: typeof location === 'string' ? location : undefined,
        line1: resolvedAddress?.line1,
        line2: resolvedAddress?.line2,
        landmark: resolvedAddress?.landmark,
        city: resolvedAddress?.city,
        state: resolvedAddress?.state,
        pincode: resolvedPin,
      });
      if (geo) {
        userLat = geo.lat;
        userLng = geo.lng;
        if (resolvedAddress && (resolvedAddress.latitude == null || resolvedAddress.longitude == null)) {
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

    return {
      productId: it.productId,
      variantId: selectedVariant?.id || it.variantId || null,
      variantName: selectedVariant?.name || it.variantName || null,
      variantSku: selectedVariant?.sku || null,
      vendorId: p?.vendorId || it.vendorId,
      categoryId: p?.categoryId || it.categoryId,
      categoryName: p?.category?.name,
      categorySlug: p?.category?.slug,
      tags: p?.tags || [],
      name: selectedVariant ? `${p?.name || it.name || 'Product Item'} (${selectedVariant.name})` : (p?.name || it.name || 'Product Item'),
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
  let maxDistKm = 3.5;
  let isFreeDelivery = false;
  let allServiceable = true;
  let unserviceableMessage = null;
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
        unserviceableMessage = `Delivery pincode "${ctx.deliveryPincode}" is not valid or not serviceable for courier shipping.`;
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
        const bad = routing.groups.find((g) => !g.shiprocket.serviceable);
        unserviceableMessage = bad?.shiprocket?.reason || `Courier delivery is unavailable to pincode ${ctx.deliveryPincode}.`;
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

  // ─── 2. QUICK COMMERCE & GLACONS SERVICES -> 100% Unchanged Existing Logic ─────
  if (otherItems.length > 0) {
    const otherGroups = new Map();
    for (const it of otherItems) {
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

    const hasServiceGroup = otherItems.some((r) => r.fulfillmentType === 'hvac_service');
    if (hasServiceGroup && !geocodeIfMissing && (ctx.userLat == null || ctx.userLng == null) && (ctx.address || location || ctx.deliveryPincode)) {
      ctx = await resolveDeliveryContext({
        addressId,
        deliveryPincode,
        latitude,
        longitude,
        location,
        geocodeIfMissing: true,
      });
    }

    let serviceTechnicians = null;
    const hasAddressInput = Boolean(
      (ctx.userLat != null && ctx.userLng != null) ||
      ctx.deliveryPincode ||
      ctx.address?.city ||
      (location && String(location).trim())
    );
    if (hasServiceGroup && hasAddressInput) {
      serviceTechnicians = await prisma.riderProfile.findMany({
        where: {
          isActive: true,
          isApproved: true,
          isOnline: true,
          partnerType: { in: ['service', 'both'] },
        },
        select: {
          id: true,
          currentLat: true,
          currentLng: true,
          address: true,
          serviceRadiusKm: true,
          skills: true,
        },
      });
    }

    for (const group of otherGroups.values()) {
      let gDistKm = 3.5;
      let groupServiceable = true;
      let vendorName = group.channel === 'hvac_service' ? 'Certified Service Partner' : 'Local Quick Store';
      if (group.channel === 'hvac_service' && serviceTechnicians) {
        const cityStr = String(ctx.address?.city || '').toLowerCase().trim();
        const pinStr = String(ctx.deliveryPincode || '').trim();
        const allItemsCovered = group.items.every((srvItem) =>
          serviceTechnicians.some((tech) => {
            if (!doesTechMatchServiceItem(tech, srvItem)) return false;
            if (ctx.userLat != null && ctx.userLng != null && tech.currentLat != null && tech.currentLng != null) {
              const dist = calculateHaversineDistanceKm(ctx.userLat, ctx.userLng, tech.currentLat, tech.currentLng);
              return dist <= (tech.serviceRadiusKm || 25);
            }
            const techAddr = String(tech.address || '').toLowerCase();
            if (pinStr && techAddr.includes(pinStr)) return true;
            if (cityStr && techAddr.includes(cityStr)) return true;
            return false;
          })
        );
        if (!allItemsCovered) {
          groupServiceable = false;
          allServiceable = false;
          unserviceableMessage = 'Currently unavailable at this address — Coming Soon to your area.';
        }
      }
      if (group.vendorId) {
        const v = await prisma.vendor.findUnique({
          where: { id: group.vendorId },
          select: { lat: true, lng: true, isOnline: true, businessName: true },
        });
        if (v?.businessName) vendorName = v.businessName;
        if (v?.isOnline === false && group.channel === 'quick_commerce') {
          isStoreOnline = false;
        }
        if (v?.lat && v?.lng && ctx.userLat && ctx.userLng) {
          gDistKm = calculateHaversineDistanceKm(v.lat, v.lng, ctx.userLat, ctx.userLng);
        }
      }
      if (gDistKm > maxDistKm) maxDistKm = gDistKm;

      const grpSub = group.items.reduce((s, it) => s + it.price * it.quantity, 0);
      const grpEligible = couponEval.valid && doesCouponMatchVertical(appliedCouponVertical, group.channel);
      const grpDisc = grpEligible && eligibleCouponSubtotal > 0
        ? Math.round((totalCouponDiscount * grpSub) / eligibleCouponSubtotal)
        : 0;

      const quickOrderSubtotal = otherItems
        .filter((it) => it.fulfillmentType === 'quick_commerce')
        .reduce((s, it) => s + it.price * it.quantity, 0);
      const gTotals = await calculateCartTotals({
        items: group.items,
        fulfillmentType: group.channel,
        distanceKm: gDistKm,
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
        estimatedDeliveryDays: group.channel === 'quick_commerce' ? '10-20 mins' : 'As scheduled',
        serviceable: groupServiceable,
      });

      routedGroups.push({
        channel: group.channel,
        vendorId: group.vendorId,
        vendorName,
        distanceKm: gDistKm,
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
