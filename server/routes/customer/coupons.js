const express = require('express');
const prisma = require('../../lib/prisma');
const customerAuth = require('../../middleware/customerAuth');
const {
  evaluateCouponForItems,
  doesCouponMatchVertical,
  normalizeCouponVertical,
  computeCouponDiscount,
  verticalLabel,
} = require('../../lib/couponValidator');

const router = express.Router();

/**
 * GET /api/customer/coupons/available
 * Public endpoint for Cart/Checkout to list eligible active coupons for the user's cart verticals.
 * Query: ?verticals=shop,quick (or ?vertical=shop)
 */
router.get('/available', async (req, res) => {
  try {
    const rawVerticals = String(req.query.verticals || req.query.vertical || 'shop,quick')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const now = new Date();
    const coupons = await prisma.coupon.findMany({
      where: {
        isActive: true,
        validFrom: { lte: now },
        validUntil: { gte: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    const filtered = coupons
      .filter((c) => c.usageLimit === 0 || c.usedCount < c.usageLimit)
      .filter((c) => rawVerticals.some((v) => doesCouponMatchVertical(c.vertical, v)))
      .map((c) => ({
        id: c.id,
        title: c.title || 'Special Offer',
        code: c.code,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderValue: c.minOrderValue,
        maxDiscount: c.maxDiscount,
        validUntil: c.validUntil,
        usageLimit: c.usageLimit,
        usedCount: c.usedCount,
        vertical: normalizeCouponVertical(c.vertical),
        verticalLabel: verticalLabel(c.vertical),
      }));

    res.json({ coupons: filtered });
  } catch (err) {
    console.error('Error fetching available coupons:', err);
    res.status(500).json({ error: 'Failed to load available coupons.' });
  }
});

/**
 * POST /api/customer/coupons/validate
 * Validates a coupon code against the user's cart items (authoritative product prices when available).
 */
router.post('/validate', async (req, res) => {
  try {
    const { code, couponCode, items = [] } = req.body || {};
    const requestedCode = code || couponCode;

    if (!requestedCode) {
      return res.status(400).json({ valid: false, error: 'Please enter a coupon code.' });
    }

    const productIds = Array.from(new Set((items || []).map((it) => it.productId).filter(Boolean)));
    const dbProducts = productIds.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            basePrice: true,
            vendorPrice: true,
            fulfillmentType: true,
            category: { select: { vertical: true } },
          },
        })
      : [];
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    const resolvedItems = (items || []).map((it) => {
      const p = prodMap.get(it.productId);
      const itemVertical = p
        ? (p.fulfillmentType === 'quick_commerce'
            ? 'quick'
            : p.fulfillmentType === 'hvac_service'
            ? 'services'
            : (p.category?.vertical || it.vertical || 'shop'))
        : (it.vertical || 'shop');
      const unitPrice = p
        ? (itemVertical === 'services'
            ? Number(p.basePrice ?? it.price ?? 0)
            : Number(p.vendorPrice != null && p.vendorPrice > 0 ? p.vendorPrice : (p.basePrice ?? it.price ?? 0)))
        : Number(it.price ?? 0);

      return {
        productId: it.productId,
        quantity: Math.max(1, Number(it.quantity) || 1),
        price: unitPrice,
        vertical: itemVertical,
        fulfillmentType: p?.fulfillmentType || it.fulfillmentType,
      };
    });

    const result = await evaluateCouponForItems({
      couponCode: requestedCode,
      items: resolvedItems,
    });

    if (!result.valid) {
      return res.status(400).json({
        valid: false,
        error: result.reason,
        discountAmount: 0,
      });
    }

    return res.json({
      valid: true,
      discountAmount: result.discountAmount,
      eligibleSubtotal: result.eligibleSubtotal,
      coupon: {
        id: result.coupon.id,
        title: result.coupon.title || 'Special Offer',
        code: result.coupon.code,
        discountType: result.coupon.discountType,
        discountValue: result.coupon.discountValue,
        minOrderValue: result.coupon.minOrderValue,
        maxDiscount: result.coupon.maxDiscount,
        vertical: normalizeCouponVertical(result.coupon.vertical),
        verticalLabel: verticalLabel(result.coupon.vertical),
      },
      previewDiscount: computeCouponDiscount(result.coupon, result.eligibleSubtotal),
    });
  } catch (err) {
    console.error('Error validating coupon:', err);
    res.status(500).json({ valid: false, error: 'Failed to validate coupon.' });
  }
});

router.use(customerAuth);

/** GET /api/customer/coupons — available (grouped by validity) + rewards summary */
router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const coupons = await prisma.coupon.findMany({ where: { isActive: true }, orderBy: { validUntil: 'asc' } });
    const usedCodes = await prisma.order.findMany({
      where: { customerId: req.user.userId, couponId: { not: null } },
      select: { couponId: true },
    });
    const usedSet = new Set(usedCodes.map((o) => o.couponId));

    const available = coupons.filter((c) => c.validUntil > now && !usedSet.has(c.id));
    const used = coupons.filter((c) => usedSet.has(c.id));
    const expired = coupons.filter((c) => c.validUntil <= now);

    const rewards = await prisma.reward.findMany({ where: { userId: req.user.userId }, orderBy: { createdAt: 'desc' } });
    const points = rewards.reduce((s, r) => s + (r.expiresAt && r.expiresAt < now ? 0 : r.points), 0);

    res.json({ coupons: { available, used, expired }, rewards, points });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
