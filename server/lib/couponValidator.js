'use strict';

const prisma = require('./prisma');

function normalizeItemVertical(v) {
  const s = String(v || 'shop').toLowerCase();
  if (s === 'quick_commerce' || s === 'quick') return 'quick';
  if (s === 'hvac_service' || s === 'services' || s === 'hvac') return 'services';
  return 'shop';
}

function normalizeCouponVertical(v) {
  if (!v) return 'both';
  const s = String(v).toLowerCase().trim();
  if (s === 'traditional' || s === 'shop' || s === 'shop_india') return 'shop';
  if (s === 'quick_commerce' || s === 'quick') return 'quick';
  if (s === 'hvac_service' || s === 'services') return 'services';
  if (s === 'all') return 'all';
  return 'both';
}

function doesCouponMatchVertical(couponVertical, itemVertical) {
  const cVert = normalizeCouponVertical(couponVertical);
  const iVert = normalizeItemVertical(itemVertical);
  if (cVert === 'all') return true;
  if (cVert === 'both') return iVert === 'shop' || iVert === 'quick';
  return cVert === iVert;
}

function verticalLabel(v) {
  const norm = normalizeCouponVertical(v);
  if (norm === 'shop') return 'Shop India';
  if (norm === 'quick') return 'Quick Commerce';
  if (norm === 'services') return 'Services';
  return 'Shop India & Quick Commerce';
}

function computeCouponDiscount(coupon, eligibleSubtotal) {
  if (!coupon || eligibleSubtotal <= 0) return 0;
  if (String(coupon.discountType).toUpperCase() === 'PERCENTAGE') {
    const rawDisc = Math.round((eligibleSubtotal * Number(coupon.discountValue || 0)) / 100);
    const capped = coupon.maxDiscount ? Math.min(rawDisc, Number(coupon.maxDiscount)) : rawDisc;
    return Math.min(eligibleSubtotal, Math.max(0, capped));
  }
  return Math.min(eligibleSubtotal, Math.max(0, Math.round(Number(coupon.discountValue || 0))));
}

/**
 * Evaluate a coupon code against a list of cart items ({ price, quantity, vertical/fulfillmentType }).
 * Strictly enforces vertical isolation, active state, date window, usageLimit, and minOrderValue.
 */
async function evaluateCouponForItems({ couponCode, items = [] }) {
  if (!couponCode || !String(couponCode).trim()) {
    return { valid: false, reason: 'Coupon code is required.', discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  }

  const code = String(couponCode).trim().toUpperCase();
  const coupon = await prisma.coupon.findUnique({ where: { code } });

  if (!coupon || !coupon.isActive) {
    return { valid: false, reason: 'Invalid or inactive coupon code.', discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  }

  const now = new Date();
  if (coupon.validFrom && new Date(coupon.validFrom) > now) {
    return { valid: false, reason: 'This coupon is not active yet.', discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  }
  if (coupon.validUntil && new Date(coupon.validUntil) < now) {
    return { valid: false, reason: 'This coupon has expired.', discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, reason: 'This coupon has reached its maximum usage limit.', discountAmount: 0, eligibleSubtotal: 0, coupon: null };
  }

  const eligibleItems = (items || []).filter((it) =>
    doesCouponMatchVertical(coupon.vertical, it.vertical || it.fulfillmentType || it.channel)
  );

  if (eligibleItems.length === 0) {
    return {
      valid: false,
      reason: `This coupon is only valid for ${verticalLabel(coupon.vertical)} orders.`,
      discountAmount: 0,
      eligibleSubtotal: 0,
      coupon: null,
    };
  }

  const eligibleSubtotal = eligibleItems.reduce(
    (sum, it) => sum + Number(it.price ?? it.vendorPrice ?? 0) * Math.max(1, Number(it.quantity) || 1),
    0
  );

  const minOrder = Number(coupon.minOrderValue || 0);
  if (eligibleSubtotal < minOrder) {
    const shortfall = Math.ceil(minOrder - eligibleSubtotal);
    return {
      valid: false,
      reason: `Add ₹${shortfall.toLocaleString('en-IN')} more in ${verticalLabel(coupon.vertical)} items to use this coupon (Min ₹${minOrder.toLocaleString('en-IN')}).`,
      discountAmount: 0,
      eligibleSubtotal,
      coupon: null,
    };
  }

  const discountAmount = computeCouponDiscount(coupon, eligibleSubtotal);
  return {
    valid: true,
    reason: null,
    discountAmount,
    eligibleSubtotal,
    coupon,
  };
}

module.exports = {
  normalizeItemVertical,
  normalizeCouponVertical,
  doesCouponMatchVertical,
  verticalLabel,
  computeCouponDiscount,
  evaluateCouponForItems,
};
