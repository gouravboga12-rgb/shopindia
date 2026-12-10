const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const { uploadToS3 } = require('../../lib/s3');
const { getIo } = require('../../lib/socket');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

const router = express.Router();
router.use(verifyToken, requireRole('regional_admin', 'branch_manager', 'super_admin'));

/**
 * Helper to fetch Regional Admin Profile and branch association
 */
async function getAdminProfile(userId) {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { regionalAdminProfile: true },
  });
  return user?.regionalAdminProfile || null;
}

/**
 * GET /api/regional-admin/dashboard
 * Live pulse of regional metrics: active deliveries, online riders, GMV, orders
 */
router.get('/dashboard', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    const branchFilter = profile?.branchId ? { branchId: profile.branchId } : {};

    // Parallel fetch scoped statistics
    const [
      activeDeliveries,
      onlineRidersCount,
      totalRegionalRiders,
      pendingApprovalRiders,
      recentDeliveries,
      regionalOrders,
    ] = await Promise.all([
      // Active deliveries (quick commerce)
      prisma.delivery.count({
        where: {
          status: { in: ['broadcasted', 'assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
        },
      }),
      // Online riders
      prisma.riderProfile.count({
        where: {
          isOnline: true,
          ...branchFilter,
        },
      }),
      // Total riders
      prisma.riderProfile.count({
        where: branchFilter,
      }),
      // Pending KYC verification riders
      prisma.riderProfile.count({
        where: {
          isApproved: false,
          ...branchFilter,
        },
      }),
      // Recent deliveries list - exclude cancelled deliveries from active dispatch pulse
      prisma.delivery.findMany({
        where: {
          status: { notIn: ['cancelled'] },
        },
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
          order: { select: { id: true, orderNumber: true, total: true, status: true } },
          riderProfile: {
            select: {
              id: true,
              user: { select: { name: true, phone: true } },
              vehicleType: true,
              vehicleNumber: true,
            },
          },
        },
      }),
      // Regional orders for GMV calculation - strictly exclude cancelled and refunded orders
      prisma.order.findMany({
        where: {
          ...branchFilter,
          status: { notIn: ['cancelled', 'refunded', 'returned'] },
          paymentStatus: 'paid',
        },
        select: { total: true, createdAt: true, status: true },
        take: 100,
      }),
    ]);

    const regionalGmv = Math.round(regionalOrders.reduce((sum, o) => sum + (o.total || 0), 0) * 100) / 100;

    res.json({
      profile,
      metrics: {
        activeDeliveries,
        onlineRidersCount,
        totalRegionalRiders,
        pendingApprovalRiders,
        regionalGmv,
        totalOrdersCount: regionalOrders.length,
      },
      recentDeliveries,
    });
  } catch (err) {
    console.error('Regional admin dashboard error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Haversine formula to compute great-circle distance between two GPS coordinates in kilometers
 */
function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 999999;
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371; // Earth's radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * GET /api/regional-admin/vendors
 * List vendors strictly within this Regional Admin's territory radius / assigned pincodes
 */
router.get('/vendors', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    const assignedPins = Array.isArray(profile?.assignedPincodes) ? profile.assignedPincodes : [];
    const hubLat = profile?.currentLat;
    const hubLng = profile?.currentLng;
    const district = (profile?.district || '').toLowerCase().trim();
    const regionName = (profile?.regionName || '').toLowerCase().trim();

    const allVendors = await prisma.vendor.findMany({
      where: {
        isActive: true,
      },
      include: {
        user: { select: { avatar: true } },
        documents: true,
        orders: {
          where: {
            status: { in: ['placed', 'confirmed', 'packing', 'processing'] },
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            type: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Strictly scope vendors to the regional territory
    const scopedVendors = allVendors.filter((v) => {
      // 1. If assigned pincodes exist, check if vendor's pincode matches
      if (v.pincode && assignedPins.length > 0 && assignedPins.includes(v.pincode)) {
        return true;
      }
      // 2. If both hub and vendor have GPS coordinates, check if within 15 km coverage radius
      if (hubLat && hubLng && v.lat && v.lng) {
        const dist = haversineDistanceKm(hubLat, hubLng, v.lat, v.lng);
        if (dist <= 15) return true;
      }
      // 3. If vendor's city/state matches the hub territory name or district
      if (v.city && district && (district.includes(v.city.toLowerCase()) || v.city.toLowerCase().includes(district))) {
        return true;
      }
      if (v.city && regionName && regionName.includes(v.city.toLowerCase())) {
        return true;
      }
      // Unmapped vendors or out-of-territory vendors are excluded
      return false;
    });

    res.json({ vendors: scopedVendors, total: scopedVendors.length });
  } catch (err) {
    console.error('Regional admin vendors error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/regional-admin/riders
 * Regional rider fleet, approval queue, and active statuses
 */
router.get('/riders', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    const branchFilter = profile?.branchId ? { branchId: profile.branchId } : {};

    const riders = await prisma.riderProfile.findMany({
      where: branchFilter,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, avatar: true, status: true } },
        branch: { select: { id: true, name: true, city: true } },
        _count: {
          select: { deliveries: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ riders });
  } catch (err) {
    console.error('Regional admin riders error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/regional-admin/riders/:id/verify
 * Approve or reject regional rider KYC
 */
router.patch('/riders/:id/verify', async (req, res) => {
  try {
    const { id } = req.params;
    const { approved } = req.body;

    const rider = await prisma.riderProfile.update({
      where: { id },
      data: {
        isApproved: Boolean(approved),
        isActive: Boolean(approved),
      },
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    if (rider?.user?.id) {
      await prisma.user.update({
        where: { id: rider.user.id },
        data: { status: approved ? 'active' : 'suspended' },
      });

      try {
        const { saveAndPushUserNotification } = require('../../lib/expoPush');
        const { notifyUserAlert } = require('../../lib/socket');
        const kycTitle = approved ? 'KYC Verified & Approved! 🎉' : 'KYC Verification Update ⚠️';
        const kycBody = approved
          ? 'Your partner account is now active. You can go online and start receiving orders!'
          : 'Your KYC documents were declined or account suspended. Please check details in your Profile tab.';
        await saveAndPushUserNotification({
          userId: rider.user.id,
          category: 'kyc',
          title: kycTitle,
          message: kycBody,
          link: '/rider',
          data: { type: 'kyc_status', approved: Boolean(approved) },
          channelId: 'rider_radar_v2',
          targetPortal: 'rider',
        });
        notifyUserAlert({
          userId: rider.user.id,
          riderProfileId: rider.id,
          title: kycTitle,
          body: kycBody,
          category: 'kyc',
          data: { approved: Boolean(approved) },
          targetPortal: 'rider',
        });
      } catch (_) {}
    }

    try {
      const { broadcastAdminBadgeCounts } = require('../../lib/adminBadges');
      broadcastAdminBadgeCounts();
    } catch (e) {}

    res.json({
      success: true,
      message: `Rider ${rider.user.name} KYC ${approved ? 'approved' : 'rejected'}.`,
      rider,
    });
  } catch (err) {
    console.error('Verify rider error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/regional-admin/deliveries/live
 * Real-time map of all quick-commerce trips & Shiprocket shipments in transit
 */
router.get('/deliveries/live', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    const hubLat = profile?.currentLat;
    const hubLng = profile?.currentLng;

    const [quickCommerceDeliveries, rawOnlineRiders, shiprocketShipments] = await Promise.all([
      // Only active, non-cancelled, non-refunded deliveries
      prisma.delivery.findMany({
        where: {
          status: { in: ['broadcasted', 'assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
          order: {
            status: { notIn: ['cancelled', 'refunded', 'returned'] },
          },
        },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              total: true,
              type: true,
              status: true,
              vendor: { select: { businessName: true, phone: true } },
            },
          },
          riderProfile: {
            select: {
              id: true,
              currentLat: true,
              currentLng: true,
              vehicleType: true,
              vehicleNumber: true,
              user: { select: { name: true, phone: true } },
            },
          },
        },
      }),
      // Query strictly approved, active, online riders only
      prisma.riderProfile.findMany({
        where: {
          isOnline: true,
          isApproved: true,
          isActive: true,
        },
        select: {
          id: true,
          userId: true,
          currentLat: true,
          currentLng: true,
          vehicleType: true,
          vehicleNumber: true,
          serviceRadiusKm: true,
          updatedAt: true,
          user: { select: { id: true, name: true, phone: true, avatar: true } },
        },
      }),
      prisma.shiprocketShipment.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: {
          order: { select: { orderNumber: true, total: true, deliveryLine1: true, deliveryCity: true, deliveryPincode: true } },
          vendor: { select: { businessName: true, city: true } },
        },
      }),
    ]);

    // Deduplicate riders by phone number or userId so the same rider never appears multiple times
    const seenRiders = new Set();
    const onlineRiders = [];

    for (const r of rawOnlineRiders) {
      const phoneKey = (r.user?.phone || '').replace(/[^0-9]/g, '');
      const uniqueKey = phoneKey || r.userId || r.id;

      if (!seenRiders.has(uniqueKey)) {
        seenRiders.add(uniqueKey);

        // If hub has coordinates and rider has coordinates, check if within regional radius (30km)
        if (hubLat && hubLng && r.currentLat && r.currentLng) {
          const dist = haversineDistanceKm(hubLat, hubLng, r.currentLat, r.currentLng);
          if (dist > (r.serviceRadiusKm || 30)) {
            continue; // Skip out-of-territory rider
          }
        }
        onlineRiders.push(r);
      }
    }

    res.json({
      deliveries: quickCommerceDeliveries,
      onlineRiders,
      shiprocketShipments,
    });
  } catch (err) {
    console.error('Regional live deliveries error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/regional-admin/deliveries/:id/reassign
 * Emergency reassignment or re-broadcasting of delayed order
 */
router.post('/deliveries/:id/reassign', async (req, res) => {
  try {
    const { id } = req.params;

    const delivery = await prisma.delivery.update({
      where: { id },
      data: {
        riderProfileId: null,
        status: 'broadcasted',
        assignedAt: null,
      },
      include: { order: true },
    });

    try {
      const { getIo } = require('../../lib/socket');
      const { pushRideBroadcastToNearbyRiders } = require('../../lib/expoPush');
      const io = getIo();
      if (io) {
        io.to('panel:rider:radar').emit('radar:new_dispatch', {
          deliveryId: delivery.id,
          orderId: delivery.orderId,
          orderNumber: delivery.order?.orderNumber,
          type: delivery.order?.type,
          total: delivery.order?.total,
        });
      }
      pushRideBroadcastToNearbyRiders({
        orderId: delivery.orderId,
        deliveryId: delivery.id,
        orderNumber: delivery.order?.orderNumber,
        type: delivery.order?.type || 'quick_commerce',
        total: delivery.order?.total,
        deliveryFee: delivery.deliveryFee,
        pickupName: delivery.pickupName,
        dropoffAddress: delivery.dropoffAddress,
        pickupLat: delivery.pickupLat,
        pickupLng: delivery.pickupLng,
        isRebroadcast: true,
      }).catch(() => {});
    } catch (_) {}

    res.json({
      success: true,
      message: `Delivery ${delivery.order.orderNumber} re-broadcasted to available riders.`,
      delivery,
    });
  } catch (err) {
    console.error('Reassign delivery error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/regional-admin/demand-leads
 * Fetches service demand leads matching regional admin's assigned pincodes
 */
router.get('/demand-leads', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    const assignedPincodes = profile?.assignedPincodes || [];

    const where = assignedPincodes.length > 0
      ? { pincode: { in: assignedPincodes } }
      : {};

    const leads = await prisma.serviceDemandLead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    res.json(leads);
  } catch (err) {
    console.error('[RegionalAdmin] Error fetching demand leads:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/regional-admin/location
 * Returns current regional admin base station location and assigned territory
 */
router.get('/location', async (req, res) => {
  try {
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    if (!profile) return res.status(404).json({ error: 'Regional admin profile not found.' });
    res.json({
      success: true,
      regionName: profile.regionName,
      district: profile.district,
      state: profile.state,
      address: profile.address || null,
      currentLat: profile.currentLat ?? null,
      currentLng: profile.currentLng ?? null,
      assignedPincodes: profile.assignedPincodes || [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/regional-admin/location
 * Updates regional admin base station location, address, geocoded coordinates, and assigned pincodes
 */
router.patch('/location', async (req, res) => {
  try {
    const { regionName, address, district, state, pincode, pincodes, latitude, longitude } = req.body;
    const profile = await getAdminProfile(req.user?.userId || req.user?.id);
    if (!profile) return res.status(404).json({ error: 'Regional admin profile not found.' });

    let newPincodes = Array.isArray(pincodes) ? [...pincodes] : [...(profile.assignedPincodes || [])];
    if (pincode && !newPincodes.includes(String(pincode).trim())) {
      newPincodes.push(String(pincode).trim());
    }

    if (address) {
      const matchPin = address.match(/\b([1-9][0-9]{5})\b/);
      if (matchPin && !newPincodes.includes(matchPin[1])) {
        newPincodes.push(matchPin[1]);
      }
    }

    const latNum = (latitude !== undefined && latitude !== null && !isNaN(Number(latitude)))
      ? Number(latitude)
      : profile.currentLat;
    const lngNum = (longitude !== undefined && longitude !== null && !isNaN(Number(longitude)))
      ? Number(longitude)
      : profile.currentLng;

    const updated = await prisma.regionalAdminProfile.update({
      where: { id: profile.id },
      data: {
        regionName: regionName ? regionName.trim() : profile.regionName,
        address: address ? address.trim() : profile.address,
        currentLat: latNum,
        currentLng: lngNum,
        district: district || profile.district,
        state: state || profile.state,
        assignedPincodes: newPincodes,
      },
    });

    res.json({
      success: true,
      message: 'Regional hub base station location updated successfully.',
      profile: updated,
    });
  } catch (err) {
    console.error('Update regional admin location error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/regional-admin/profile
 * Get current authenticated regional admin user and hub profile details
 */
router.get('/profile', async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        regionalAdminProfile: {
          include: {
            branch: { select: { id: true, name: true, city: true, state: true } },
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'Regional administrator not found.' });
    }

    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
      },
      profile: user.regionalAdminProfile,
    });
  } catch (err) {
    console.error('Fetch regional admin profile error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PUT /api/regional-admin/profile
 * Update personal info, hub jurisdiction, assigned pincodes, base address, GPS coordinates, and optional password
 */
router.put('/profile', async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;
    const {
      name,
      phone,
      regionName,
      district,
      state,
      assignedPincodes,
      address,
      latitude,
      longitude,
      idProofUrl,
      currentPassword,
      newPassword,
    } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { regionalAdminProfile: true },
    });

    if (!user) {
      return res.status(404).json({ error: 'Regional administrator not found.' });
    }

    // Optional password change with security validation
    let updatedPasswordHash = undefined;
    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password.' });
      }
      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ error: 'Current password entered is incorrect.' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      updatedPasswordHash = await bcrypt.hash(newPassword, 10);
    }

    // Sanitize assigned pincodes (strictly 6-digit Indian postal codes, no duplicates)
    let sanitizedPincodes = undefined;
    if (assignedPincodes !== undefined) {
      const rawList = Array.isArray(assignedPincodes)
        ? assignedPincodes
        : String(assignedPincodes).split(',');
      sanitizedPincodes = Array.from(
        new Set(
          rawList
            .map((p) => String(p).trim().replace(/\D/g, ''))
            .filter((p) => p.length === 6)
        )
      );
    }

    // Update user record
    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name && name.trim() ? { name: name.trim() } : {}),
        ...(phone !== undefined ? { phone: phone ? phone.trim() : null } : {}),
        ...(updatedPasswordHash ? { password: updatedPasswordHash } : {}),
      },
    });

    // Update or create regional admin profile record
    const profileData = {
      ...(regionName && regionName.trim() ? { regionName: regionName.trim() } : {}),
      ...(district !== undefined ? { district: district ? district.trim() : null } : {}),
      ...(state !== undefined ? { state: state ? state.trim() : null } : {}),
      ...(sanitizedPincodes !== undefined ? { assignedPincodes: sanitizedPincodes } : {}),
      ...(address !== undefined ? { address: address ? address.trim() : null } : {}),
      ...(latitude !== undefined && latitude !== null && !isNaN(Number(latitude))
        ? { currentLat: Number(latitude) }
        : {}),
      ...(longitude !== undefined && longitude !== null && !isNaN(Number(longitude))
        ? { currentLng: Number(longitude) }
        : {}),
      ...(idProofUrl !== undefined ? { idProofUrl: idProofUrl || null } : {}),
    };

    let updatedProfile = null;
    if (user.regionalAdminProfile) {
      updatedProfile = await prisma.regionalAdminProfile.update({
        where: { id: user.regionalAdminProfile.id },
        data: profileData,
      });
    } else {
      updatedProfile = await prisma.regionalAdminProfile.create({
        data: {
          userId,
          regionName: regionName || 'Regional Hub',
          ...profileData,
        },
      });
    }

    // Real-time broadcast to Super Admin panel and Regional clients
    try {
      const io = getIo ? getIo() : null;
      if (io) {
        io.emit('regional_admin:profile_updated', {
          userId,
          user: { id: updatedUser.id, name: updatedUser.name, email: updatedUser.email, phone: updatedUser.phone },
          profile: updatedProfile,
        });
      }
    } catch (e) {
      console.warn('Socket broadcast warning:', e.message);
    }

    res.json({
      success: true,
      message: 'Regional Hub profile and settings updated successfully.',
      user: {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
      },
      profile: updatedProfile,
    });
  } catch (err) {
    console.error('Update regional admin profile error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/regional-admin/profile/upload-doc
 * Direct upload of Regional Admin ID proof / Trade License / Branch certificate to AWS S3
 */
router.post('/upload-doc', upload.single('document'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No document file provided.' });
    }

    const userId = req.user?.userId || req.user?.id;
    const safeName = req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    const key = `regional-admins/docs/${userId}/idproof-${Date.now()}-${safeName}`;

    const result = await uploadToS3({
      key,
      body: req.file.buffer,
      contentType: req.file.mimetype,
      isPrivate: false,
    });

    // Auto-save immediately to database
    let updatedProfile = null;
    const existing = await prisma.regionalAdminProfile.findUnique({ where: { userId } });
    if (existing) {
      updatedProfile = await prisma.regionalAdminProfile.update({
        where: { userId },
        data: { idProofUrl: result.url },
      });
    } else {
      updatedProfile = await prisma.regionalAdminProfile.create({
        data: {
          userId,
          regionName: 'Regional Hub',
          idProofUrl: result.url,
        },
      });
    }

    // Broadcast update
    try {
      const io = getIo ? getIo() : null;
      if (io) {
        io.emit('regional_admin:profile_updated', { userId, profile: updatedProfile });
      }
    } catch (e) {
      console.warn('Socket broadcast warning:', e.message);
    }

    res.json({
      success: true,
      url: result.url,
      profile: updatedProfile,
    });
  } catch (err) {
    console.error('Regional admin doc upload error:', err);
    res.status(500).json({ error: err.message || 'Failed to upload document to AWS S3.' });
  }
});

module.exports = router;

