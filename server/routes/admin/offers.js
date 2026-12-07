const express = require('express');
const router = express.Router();
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');

router.use(verifyToken);
router.use(requireRole('super_admin', 'branch_manager'));

function normalizeAdminVertical(v) {
  const s = String(v || 'both').toLowerCase().trim();
  if (s === 'shop' || s === 'traditional' || s === 'shop_india') return 'shop';
  if (s === 'quick' || s === 'quick_commerce') return 'quick';
  if (s === 'services' || s === 'hvac_service') return 'services';
  return 'both';
}

// Get all coupons
router.get('/', async (_req, res) => {
  try {
    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json({ coupons });
  } catch (error) {
    console.error('Error fetching coupons:', error);
    res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

// Create new coupon
router.post('/', async (req, res) => {
  try {
    const {
      title,
      code,
      discountType = 'PERCENTAGE',
      discountValue,
      minOrderValue = 0,
      maxDiscount = null,
      validUntil,
      usageLimit = 0,
      vertical = 'both',
      isActive = true,
    } = req.body || {};

    if (!code || !String(code).trim()) {
      return res.status(400).json({ error: 'Coupon code is required.' });
    }
    const cleanCode = String(code).trim().toUpperCase();
    const numDiscount = Number(discountValue);
    if (!Number.isFinite(numDiscount) || numDiscount <= 0) {
      return res.status(400).json({ error: 'Discount value must be greater than 0.' });
    }
    if (String(discountType).toUpperCase() === 'PERCENTAGE' && numDiscount > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
    }
    if (!validUntil) {
      return res.status(400).json({ error: 'Expiry date is required.' });
    }

    const existing = await prisma.coupon.findUnique({ where: { code: cleanCode } });
    if (existing) {
      return res.status(400).json({ error: 'Coupon code already exists.' });
    }

    const coupon = await prisma.coupon.create({
      data: {
        title: title ? String(title).trim() : null,
        code: cleanCode,
        discountType: String(discountType).toUpperCase() === 'FLAT' ? 'FLAT' : 'PERCENTAGE',
        discountValue: numDiscount,
        minOrderValue: Math.max(0, Number(minOrderValue || 0)),
        maxDiscount: maxDiscount != null && maxDiscount !== '' ? Math.max(0, Number(maxDiscount)) : null,
        validUntil: new Date(validUntil),
        usageLimit: Math.max(0, parseInt(usageLimit, 10) || 0),
        vertical: normalizeAdminVertical(vertical),
        isActive: Boolean(isActive),
      },
    });

    res.json({ coupon });
  } catch (error) {
    console.error('Error creating coupon:', error);
    res.status(500).json({ error: 'Failed to create coupon' });
  }
});

// Update existing coupon
router.put('/:id', async (req, res) => {
  try {
    const existing = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Coupon not found.' });

    const {
      title,
      code,
      discountType,
      discountValue,
      minOrderValue,
      maxDiscount,
      validUntil,
      usageLimit,
      vertical,
      isActive,
    } = req.body || {};

    const cleanCode = code ? String(code).trim().toUpperCase() : existing.code;
    if (cleanCode !== existing.code) {
      const dup = await prisma.coupon.findUnique({ where: { code: cleanCode } });
      if (dup) return res.status(400).json({ error: 'Another coupon already uses this code.' });
    }

    const nextType = discountType
      ? (String(discountType).toUpperCase() === 'FLAT' ? 'FLAT' : 'PERCENTAGE')
      : existing.discountType;
    const nextValue = discountValue != null ? Number(discountValue) : existing.discountValue;
    if (!Number.isFinite(nextValue) || nextValue <= 0) {
      return res.status(400).json({ error: 'Discount value must be greater than 0.' });
    }
    if (nextType === 'PERCENTAGE' && nextValue > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
    }

    const coupon = await prisma.coupon.update({
      where: { id: req.params.id },
      data: {
        title: title !== undefined ? (title ? String(title).trim() : null) : existing.title,
        code: cleanCode,
        discountType: nextType,
        discountValue: nextValue,
        minOrderValue: minOrderValue != null ? Math.max(0, Number(minOrderValue)) : existing.minOrderValue,
        maxDiscount: maxDiscount !== undefined
          ? (maxDiscount != null && maxDiscount !== '' ? Math.max(0, Number(maxDiscount)) : null)
          : existing.maxDiscount,
        validUntil: validUntil ? new Date(validUntil) : existing.validUntil,
        usageLimit: usageLimit != null ? Math.max(0, parseInt(usageLimit, 10) || 0) : existing.usageLimit,
        vertical: vertical !== undefined ? normalizeAdminVertical(vertical) : existing.vertical,
        isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      },
    });

    res.json({ coupon });
  } catch (error) {
    console.error('Error updating coupon:', error);
    res.status(500).json({ error: 'Failed to update coupon' });
  }
});

// Toggle status
router.patch('/:id/toggle', async (req, res) => {
  try {
    const coupon = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!coupon) return res.status(404).json({ error: 'Not found' });

    const updated = await prisma.coupon.update({
      where: { id: req.params.id },
      data: { isActive: !coupon.isActive },
    });
    res.json({ message: 'Toggled successfully', coupon: updated });
  } catch (error) {
    res.status(500).json({ error: 'Failed to toggle' });
  }
});

// Delete coupon
router.delete('/:id', async (req, res) => {
  try {
    const existing = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Coupon not found.' });

    await prisma.coupon.delete({ where: { id: req.params.id } });
    res.json({ message: 'Coupon deleted successfully.' });
  } catch (error) {
    console.error('Error deleting coupon:', error);
    res.status(500).json({ error: 'Failed to delete coupon (it may be linked to past orders; disable it instead).' });
  }
});

module.exports = router;
