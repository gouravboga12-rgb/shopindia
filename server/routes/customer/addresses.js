const express = require('express');
const prisma = require('../../lib/prisma');
const customerAuth = require('../../middleware/customerAuth');
const { geocodeIndianAddress } = require('../../lib/geocode');

const router = express.Router();

router.use(customerAuth);

const READ_FIELDS = {
  id: true, label: true, type: true, fullName: true, mobile: true,
  line1: true, line2: true, city: true, state: true, country: true,
  pincode: true, landmark: true, latitude: true, longitude: true, isDefault: true, isActive: true, createdAt: true,
};

/** GET /api/customer/addresses */
router.get('/', async (req, res) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user.userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select: READ_FIELDS,
    });
    res.json({ addresses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/customer/addresses */
router.post('/', async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.fullName || !b.mobile || !b.line1 || !b.city || !b.state || !b.pincode) {
      return res.status(400).json({ error: 'Required fields missing (fullName, mobile, line1, city, state, pincode).' });
    }
    const { _count } = await prisma.address.aggregate({ where: { userId: req.user.userId }, _count: true });
    const isDefault = b.isDefault || _count._count === 0;
    if (isDefault) {
      await prisma.address.updateMany({ where: { userId: req.user.userId }, data: { isDefault: false } });
    }
    const rawLat = b.latitude != null && b.latitude !== '' ? parseFloat(b.latitude) : NaN;
    const rawLng = b.longitude != null && b.longitude !== '' ? parseFloat(b.longitude) : NaN;
    let finalLat = Number.isFinite(rawLat) && Math.abs(rawLat) > 0.1 ? rawLat : null;
    let finalLng = Number.isFinite(rawLng) && Math.abs(rawLng) > 0.1 ? rawLng : null;

    if (finalLat == null || finalLng == null) {
      const geo = await geocodeIndianAddress({
        line1: b.line1,
        line2: b.line2,
        landmark: b.landmark,
        city: b.city,
        state: b.state,
        pincode: b.pincode,
      }).catch(() => null);
      if (geo && geo.precision !== 'pincode') {
        finalLat = geo.lat;
        finalLng = geo.lng;
      }
    }

    const address = await prisma.address.create({
      data: {
        userId: req.user.userId,
        label: b.label || 'Home',
        type: b.type || 'home',
        fullName: b.fullName,
        mobile: b.mobile,
        line1: b.line1,
        line2: b.line2,
        city: b.city,
        state: b.state,
        country: b.country || 'India',
        pincode: b.pincode,
        landmark: b.landmark,
        latitude: finalLat,
        longitude: finalLng,
        isDefault,
      },
      select: READ_FIELDS,
    });
    res.status(201).json({ address });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PUT /api/customer/addresses/:id */
router.put('/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const isDefault = Boolean(b.isDefault);
    if (isDefault) {
      await prisma.address.updateMany({ where: { userId: req.user.userId }, data: { isDefault: false } });
    }
    const rawLat = b.latitude != null && b.latitude !== '' ? parseFloat(b.latitude) : NaN;
    const rawLng = b.longitude != null && b.longitude !== '' ? parseFloat(b.longitude) : NaN;
    let updLat = b.latitude !== undefined ? (Number.isFinite(rawLat) && Math.abs(rawLat) > 0.1 ? rawLat : null) : undefined;
    let updLng = b.longitude !== undefined ? (Number.isFinite(rawLng) && Math.abs(rawLng) > 0.1 ? rawLng : null) : undefined;

    if ((updLat == null || updLng == null) && (b.line1 || b.pincode)) {
      const geo = await geocodeIndianAddress({
        line1: b.line1,
        line2: b.line2,
        landmark: b.landmark,
        city: b.city,
        state: b.state,
        pincode: b.pincode,
      }).catch(() => null);
      if (geo && geo.precision !== 'pincode') {
        updLat = geo.lat;
        updLng = geo.lng;
      }
    }

    const address = await prisma.address.updateMany({
      where: { id: req.params.id, userId: req.user.userId },
      data: {
        label: b.label,
        type: b.type,
        fullName: b.fullName,
        mobile: b.mobile,
        line1: b.line1,
        line2: b.line2,
        city: b.city,
        state: b.state,
        country: b.country,
        pincode: b.pincode,
        landmark: b.landmark,
        latitude: updLat,
        longitude: updLng,
        isDefault,
      },
    });
    const updated = address.count > 0
      ? await prisma.address.findFirst({ where: { id: req.params.id, userId: req.user.userId }, select: READ_FIELDS })
      : null;
    res.json({ ok: address.count > 0, address: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PUT & PATCH /api/customer/addresses/:id/default */
async function handleSetDefaultAddress(req, res) {
  try {
    const userId = req.user.userId;
    const target = await prisma.address.findFirst({
      where: { id: req.params.id, userId },
    });
    if (!target) {
      return res.status(404).json({ error: 'Address not found.' });
    }

    let geoUpdate = {};
    if (target.latitude == null || target.longitude == null) {
      const geo = await geocodeIndianAddress({
        line1: target.line1,
        line2: target.line2,
        landmark: target.landmark,
        city: target.city,
        state: target.state,
        pincode: target.pincode,
      }).catch(() => null);
      if (geo) {
        geoUpdate = { latitude: geo.lat, longitude: geo.lng };
      }
    }

    const updatedTarget = await prisma.$transaction(async (tx) => {
      await tx.address.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
      return tx.address.update({
        where: { id: target.id },
        data: { isDefault: true, ...geoUpdate },
        select: READ_FIELDS,
      });
    });

    const addresses = await prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select: READ_FIELDS,
    });

    res.json({ ok: true, address: updatedTarget, addresses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.put('/:id/default', handleSetDefaultAddress);
router.patch('/:id/default', handleSetDefaultAddress);

/** DELETE /api/customer/addresses/:id */
router.delete('/:id', async (req, res) => {
  try {
    const target = await prisma.address.findFirst({ where: { id: req.params.id, userId: req.user.userId } });
    await prisma.address.deleteMany({ where: { id: req.params.id, userId: req.user.userId } });
    if (target?.isDefault) {
      const next = await prisma.address.findFirst({ where: { userId: req.user.userId }, orderBy: { createdAt: 'asc' } });
      if (next) {
        await prisma.address.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;