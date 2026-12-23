const express = require('express');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const { emitDeliveryStageChange, cleanDeliveryTracking, getIo, notifyOrderStatus } = require('../../lib/socket');
const { pushRideBroadcastToNearbyRiders } = require('../../lib/expoPush');
const { recordRiderCredit } = require('../../lib/ledger');
const { createOrder: createRazorpayOrder, verifyPaymentSignature } = require('../../lib/razorpay');
const { resolveVerifiedDropoffCoords } = require('../../lib/geocode');
const {
  isRiderEligibleForDispatch,
  findEligibleRidersForDispatch,
  calcHaversineKm,
  isValidCoordPair,
} = require('../../lib/riderEligibility');

function cleanServiceNotes(raw) {
  if (!raw || typeof raw !== 'string') return raw || '';
  const seen = new Set();
  const parts = raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((seg) => !/^(service\s*address|contact|whatsapp|site)\s*:/i.test(seg))
    .filter((seg) => {
      const key = seg.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return parts.length > 0 ? parts.join(' • ') : '';
}

function cleanDropoffAddress(raw) {
  if (!raw || typeof raw !== 'string') return raw || '';
  return raw
    .replace(/(-\s*\d{6})\s*,\s*\d{6}\b/g, '$1')
    .replace(/\b(\d{6})\s*,\s*\1\b/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeDeliveryForRider(del) {
  if (!del) return del;
  const isSvc = del.order?.type === 'hvac_service';
  const cleaned = {
    ...del,
    pickupName:
      typeof del.pickupName === 'string'
        ? del.pickupName.replace(/glacons/gi, 'ShopIndia')
        : del.pickupName,
    dropoffAddress: del.dropoffAddress ? cleanDropoffAddress(del.dropoffAddress) : del.dropoffAddress,
  };
  if (isSvc) {
    if (del.pickupAddress) {
      cleaned.pickupAddress = cleanServiceNotes(del.pickupAddress) || del.pickupAddress;
    }
    if (del.order) {
      cleaned.order = {
        ...del.order,
        notes: del.order.notes ? cleanServiceNotes(del.order.notes) : del.order.notes,
      };
    }
  }
  return cleaned;
}

// Comprehensive dictionary of skill IDs to matching keywords, product synonyms, and stems
const SKILL_KEYWORDS = {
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

const router = express.Router();
router.use(verifyToken, requireRole('rider'));

/**
 * Helper to calculate Haversine distance in km between two GPS coordinates
 */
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
  return Math.round(R * c * 10) / 10;
}

/**
 * Helper to fetch the rider profile for the authenticated user
 */
async function getRiderProfile(userId) {
  return prisma.riderProfile.findUnique({
    where: { userId },
  });
}

/**
 * GET /api/rider/broadcast-feed
 * Fetch delivery & service opportunities broadcasted to this partner.
 * Isolated strictly by partnerType ('delivery' | 'service' | 'both'), skills, and service radius.
 */
router.get('/broadcast-feed', async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    // Only return broadcast feed if rider is online
    if (!profile.isOnline) {
      return res.json({ deliveries: [], message: 'Partner is currently offline.' });
    }

    // Fetch unclaimed deliveries
    const deliveries = await prisma.delivery.findMany({
      where: {
        status: 'broadcasted',
      },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            total: true,
            type: true,
            notes: true,
            deliveryLine1: true,
            customer: {
              select: {
                name: true,
                phone: true,
              },
            },
            items: {
              select: {
                id: true,
                name: true,
                quantity: true,
                price: true,
                productId: true,
                product: {
                  select: {
                    id: true,
                    categoryId: true,
                    category: {
                      select: {
                        id: true,
                        name: true,
                        slug: true,
                        vertical: true,
                      },
                    },
                  },
                },
              },
            },
            vendor: {
              select: {
                id: true,
                businessName: true,
                phone: true,
                street: true,
                city: true,
                state: true,
                pincode: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });

    const riderLat = profile.currentLat;
    const riderLng = profile.currentLng;

    // Strict fail-closed GPS requirement: never broadcast nationwide if partner GPS is missing
    if (!isValidCoordPair(riderLat, riderLng)) {
      return res.json({
        deliveries: [],
        gpsRequired: true,
        message: 'Please update your GPS location to receive orders within your service radius.',
      });
    }

    // Filter strictly by capability, skills, and saved serviceRadiusKm (5–100 km)
    const filteredDeliveries = [];
    for (const del of deliveries) {
      const isService = del.order?.type === 'hvac_service';
      const check = isRiderEligibleForDispatch({
        profile,
        isService,
        pickupLat: del.pickupLat,
        pickupLng: del.pickupLng,
        items: del.order?.items || [],
        pickupName: del.pickupName,
        notes: del.order?.notes,
        requireOnline: true,
      });
      if (check.eligible) {
        filteredDeliveries.push({
          ...del,
          distanceKm: check.distanceKm,
        });
      }
    }

    res.json({ deliveries: filteredDeliveries.map(sanitizeDeliveryForRider) });
  } catch (err) {
    console.error('Fetch broadcast feed error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/accept
 * ATOMIC CLAIM: Lock order to this rider/technician.
 * - Prevents multiple ongoing quick-commerce deliveries
 * - Prevents time-slot conflicts for scheduled services ("You already got a service order for tomorrow at this particular time. We can't accept this.")
 */
router.post(['/:id/accept', '/orders/:id/accept'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    // Fetch target delivery to inspect fulfillment type, items, and coordinates
    const targetDelivery = await prisma.delivery.findUnique({
      where: { id: req.params.id },
      include: {
        order: {
          select: {
            id: true,
            type: true,
            notes: true,
            items: {
              select: {
                id: true,
                name: true,
                product: {
                  select: {
                    categoryId: true,
                    tags: true,
                    category: { select: { id: true, name: true, slug: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!targetDelivery) {
      return res.status(404).json({ success: false, error: 'Delivery job not found.' });
    }

    const isServiceJob = targetDelivery.order?.type === 'hvac_service';

    // Strict eligibility enforcement: partnerType, skills, valid GPS, and saved serviceRadiusKm
    const eligCheck = isRiderEligibleForDispatch({
      profile,
      isService: isServiceJob,
      pickupLat: targetDelivery.pickupLat,
      pickupLng: targetDelivery.pickupLng,
      items: targetDelivery.order?.items || [],
      pickupName: targetDelivery.pickupName,
      notes: targetDelivery.order?.notes,
      requireOnline: false,
    });

    if (!eligCheck.eligible) {
      const msgMap = {
        OUT_OF_RADIUS: `This order is ${eligCheck.distanceKm} km away, outside your saved ${eligCheck.maxRadiusKm} km service radius.`,
        GPS_REQUIRED: 'Please update your GPS location before accepting orders.',
        PARTNER_TYPE_MISMATCH: isServiceJob
          ? 'Only service technicians or dual partners can accept service jobs.'
          : 'Only delivery riders or dual partners can accept delivery orders.',
        SKILL_MISMATCH: 'This service job does not match your registered service skills.',
        NOT_APPROVED: 'Your partner account is pending approval.',
        INACTIVE: 'Your partner account is currently inactive.',
      };
      return res.status(403).json({
        success: false,
        code: eligCheck.reason,
        message: msgMap[eligCheck.reason] || 'You are not eligible to accept this order.',
      });
    }

    if (!isServiceJob) {
      // Check if rider already has an active ongoing quick delivery
      const existingActive = await prisma.delivery.findFirst({
        where: {
          riderProfileId: profile.id,
          status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
          order: { type: { not: 'hvac_service' } },
        },
      });

      if (existingActive) {
        return res.status(400).json({
          success: false,
          code: 'HAS_ACTIVE_DELIVERY',
          message: 'You already have an active ongoing delivery! Complete it before taking another.',
        });
      }
    } else {
      // Time-Slot Conflict Check for Service Jobs
      const targetSlot = (targetDelivery.order?.notes || targetDelivery.pickupAddress || '').toLowerCase();

      const existingServiceJobs = await prisma.delivery.findMany({
        where: {
          riderProfileId: profile.id,
          status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
          order: { type: 'hvac_service' },
        },
        include: { order: true },
      });

      const extractSlotKey = (text) => {
        const clean = String(text || '').toLowerCase();
        const timeMatch = clean.match(/(\d{1,2}:\d{2}\s*(?:am|pm))/i);
        if (!timeMatch) return null;
        const idx = clean.indexOf(timeMatch[1].toLowerCase());
        const beforeTime = clean.slice(0, idx).replace(/\s+at\s*$/i, '').trim();
        // Keep date/day portion (e.g. "today (17 dec)" or "tomorrow (18 dec)")
        const datePrefix = beforeTime.split('|')[0].trim();
        return `${datePrefix}::${timeMatch[1].replace(/\s+/g, '').toLowerCase()}`;
      };

      const targetKey = extractSlotKey(targetSlot);

      const hasConflict = existingServiceJobs.some(job => {
        const existingSlot = (job.order?.notes || job.pickupAddress || '').toLowerCase();
        if (!targetSlot || !existingSlot) return false;
        if (targetSlot.trim() === existingSlot.trim()) return true;
        const existingKey = extractSlotKey(existingSlot);
        if (targetKey && existingKey && targetKey === existingKey) return true;
        return false;
      });

      if (hasConflict) {
        return res.status(400).json({
          success: false,
          code: 'SLOT_CONFLICT',
          message: "You already got a service order for tomorrow at this particular time. We can't accept this.",
        });
      }
    }

    const isInstantService =
      isServiceJob &&
      String(targetDelivery.order?.notes || targetDelivery.pickupAddress || '')
        .toLowerCase()
        .includes('instant');

    // ATOMIC FIRST-COME-FIRST-SERVED CLAIM
    // For instant service jobs, technician heads straight to customer (no vendor pickup),
    // so transition directly to 'picked_up' to enable immediate live GPS tracking.
    const result = await prisma.delivery.updateMany({
      where: {
        id: req.params.id,
        status: 'broadcasted',
        riderProfileId: null,
      },
      data: {
        riderProfileId: profile.id,
        status: isInstantService ? 'picked_up' : 'assigned',
        assignedAt: new Date(),
        ...(isInstantService ? { pickedUpAt: new Date() } : {}),
      },
    });

    if (result.count === 0) {
      return res.status(409).json({
        success: false,
        code: 'ALREADY_ASSIGNED',
        message: 'Sorry! Another technician/rider accepted this opportunity first.',
      });
    }

    // Update ServiceJob status if applicable
    if (isServiceJob) {
      await prisma.serviceJob.updateMany({
        where: { orderId: targetDelivery.orderId },
        data: { status: isInstantService ? 'dispatched' : 'scheduled' },
      }).catch(() => {});
    }

    // Fetch the updated delivery with full details
    const delivery = await prisma.delivery.findUnique({
      where: { id: req.params.id },
      include: {
        order: {
          include: {
            items: true,
            customer: { select: { id: true, name: true, phone: true } },
            vendor: { select: { id: true, businessName: true, phone: true, street: true, city: true } },
          },
        },
      },
    });

    // Update order status (instant service jobs go straight to in_transit for immediate live tracking)
    const nextOrderStatus = isServiceJob
      ? (isInstantService ? 'in_transit' : 'confirmed')
      : 'in_transit';
    await prisma.order.update({
      where: { id: delivery.orderId },
      data: { status: nextOrderStatus },
    }).catch(() => {});

    try {
      const { notifyOrderStatus, getIo } = require('../../lib/socket');
      const ordNum = delivery.order?.orderNumber || '';
      notifyOrderStatus(delivery.orderId, nextOrderStatus, {
        deliveryId: delivery.id,
        orderNumber: ordNum,
        customerId: delivery.order?.customer?.id,
        vendorId: delivery.order?.vendor?.id,
        riderProfileId: profile.id,
        title: isServiceJob ? 'Technician Assigned! 🛠️' : 'Delivery Partner Assigned! 🛵',
        body: isServiceJob
          ? `A certified technician accepted your booking #${ordNum}.`
          : `Your Captain is heading to the store to pick up order #${ordNum}.`,
      });

      // Broadcast to ALL riders on the radar: this delivery is now taken.
      // This clears the stale broadcast from every other rider's screen in real-time
      // instead of waiting up to 10 seconds for their next poll cycle.
      const io = getIo();
      if (io) {
        io.to('panel:rider:radar').emit('radar:order_claimed', {
          deliveryId: req.params.id,
          orderId: delivery.orderId,
          claimedByRiderProfileId: profile.id,
        });
      }
    } catch (_) {}

    res.json({
      success: true,
      message: isServiceJob
        ? 'Service job scheduled and assigned to your roster!'
        : 'Delivery successfully assigned to you! Proceed to vendor store.',
      delivery,
    });
  } catch (err) {
    console.error('Accept order error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/decline
 * Dismiss delivery alert from this rider's radar
 */
router.post(['/:id/decline', '/orders/:id/decline'], async (_req, res) => {
  res.json({ success: true, message: 'Order dismissed from radar.' });
});

/**
 * GET /api/rider/active-job
 * Get current ongoing delivery details and checkpoints.
 * Future scheduled service appointments (e.g. tomorrow) do not hijack this screen.
 */
router.get(['/active-job', '/orders/active-job'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    // Fetch all active/assigned deliveries for this partner
    const candidateJobs = await prisma.delivery.findMany({
      where: {
        riderProfileId: profile.id,
        status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
      },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: {
                  select: { id: true, name: true, images: { select: { url: true }, take: 1 } },
                },
              },
            },
            customer: { select: { id: true, name: true, phone: true } },
            vendor: { select: { id: true, businessName: true, phone: true, street: true, city: true, lat: true, lng: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Separate active live trips (quick commerce, food, parcel, or en-route services)
    // from future advance scheduled services (which stay in the scheduled roster until started)
    const liveJobs = [];
    const scheduledUpcoming = [];

    for (const job of candidateJobs) {
      if (job.order?.type === 'hvac_service') {
        const isAlreadyEnRoute = job.status === 'picked_up' || job.status === 'arrived_customer';
        const notes = (job.order?.notes || job.pickupAddress || '').toLowerCase();
        const isInstant = notes.includes('instant');

        if (isAlreadyEnRoute || isInstant) {
          liveJobs.push(job);
        } else {
          scheduledUpcoming.push(job);
        }
      } else {
        // Quick commerce, food, grocery, medicines, or retail deliveries are always immediate active jobs
        liveJobs.push(job);
      }
    }

    // Sort live jobs by stage urgency: arrived_customer > picked_up > arrived_pickup > assigned
    const stagePriority = {
      arrived_customer: 4,
      picked_up: 3,
      arrived_pickup: 2,
      assigned: 1,
    };
    liveJobs.sort((a, b) => {
      const pA = stagePriority[a.status] || 0;
      const pB = stagePriority[b.status] || 0;
      if (pB !== pA) return pB - pA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const activeJob = liveJobs.length > 0 ? liveJobs[0] : null;

    if (activeJob) {
      if (!activeJob.dropoffAddress || activeJob.dropoffAddress.replace(/[,\s]/g, '').length === 0) {
        activeJob.dropoffAddress = 'Customer Doorstep, Dilsukhnagar, Hyderabad';
      }
      if (!activeJob.pickupLat) activeJob.pickupLat = activeJob.order?.vendor?.lat || 17.3732;
      if (!activeJob.pickupLng) activeJob.pickupLng = activeJob.order?.vendor?.lng || 78.5385;
      const verifiedDrop = await resolveVerifiedDropoffCoords(activeJob, prisma);
      activeJob.dropoffLat = verifiedDrop.lat;
      activeJob.dropoffLng = verifiedDrop.lng;

      if (activeJob.order?.type === 'hvac_service') {
        const svcJob = await prisma.serviceJob.findFirst({
          where: { orderId: activeJob.orderId },
          select: { status: true, updatedAt: true },
        }).catch(() => null);
        if (svcJob?.status === 'in_progress') {
          activeJob.serviceStarted = true;
          activeJob.serviceStartedAt = svcJob.updatedAt;
        }
      }

      const sanitizedActive = sanitizeDeliveryForRider(activeJob);
      return res.json({ activeJob: sanitizedActive, activeDelivery: sanitizedActive });
    }

    if (scheduledUpcoming.length > 0) {
      return res.json({
        activeJob: null,
        activeDelivery: null,
        isScheduledUpcoming: true,
        scheduledDelivery: sanitizeDeliveryForRider(scheduledUpcoming[0]),
      });
    }

    res.json({ activeJob: null, activeDelivery: null });
  } catch (err) {
    console.error('Fetch active job error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/start-service
 * Technician explicitly begins travel to customer site for a scheduled service appointment.
 * Advances status to 'picked_up' (en route to customer site, bypassing store pickup).
 */
router.post(['/:id/start-service', '/orders/:id/start-service'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Assigned service job not found.' });

    const updated = await prisma.delivery.update({
      where: { id: delivery.id },
      data: {
        status: 'picked_up', // En route to customer doorstep
        pickedUpAt: new Date(),
      },
      include: {
        order: {
          include: {
            items: true,
            customer: { select: { id: true, name: true, phone: true } },
          },
        },
      },
    });

    try {
      const { notifyOrderStatus } = require('../../lib/socket');
      const ordNum = updated.order?.orderNumber || '';
      notifyOrderStatus(updated.orderId, 'in_transit', {
        deliveryId: updated.id,
        orderNumber: ordNum,
        customerId: updated.order?.customer?.id,
        vendorId: updated.order?.vendorId,
        riderProfileId: profile.id,
        title: 'Technician On The Way! 🛠️',
        body: `Your technician is en route to your address for booking #${ordNum}.`,
      });
    } catch (_) {}

    res.json({ success: true, message: 'En route to customer site!', delivery: updated });
  } catch (err) {
    console.error('Start service error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/verify-service-otp
 * Verifies customer 4-digit PIN when technician arrives at customer doorstep to start work
 */
router.post(['/:id/verify-service-otp', '/orders/:id/verify-service-otp'], async (req, res) => {
  try {
    const { otp } = req.body;
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Service job not found.' });

    if (delivery.deliveryOtp) {
      if (!otp || String(delivery.deliveryOtp).trim() !== String(otp).trim()) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP',
          error: 'Incorrect Customer Service OTP. Please ask the customer for their 4-digit PIN.',
        });
      }
    }

    const startedAt = new Date();
    await prisma.serviceJob.updateMany({
      where: { orderId: delivery.orderId },
      data: { status: 'in_progress' },
    }).catch(() => {});

    res.json({
      success: true,
      serviceStarted: true,
      serviceStartedAt: startedAt.toISOString(),
      message: 'OTP verified. Service work authorized!',
    });
  } catch (err) {
    console.error('Verify service OTP error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/rider/orders/:id/stage
 * Advance delivery stage: arrived_pickup -> picked_up -> arrived_customer
 */
router.patch(['/:id/stage', '/orders/:id/stage'], async (req, res) => {
  try {
    const { stage } = req.body;
    const allowedStages = ['arrived_pickup', 'picked_up', 'arrived_customer'];

    if (!allowedStages.includes(stage)) {
      return res.status(400).json({ error: `Invalid stage. Allowed: ${allowedStages.join(', ')}` });
    }

    const profile = await getRiderProfile(req.user.userId);
    const existing = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: { order: true },
    });

    if (!existing) return res.status(404).json({ error: 'Active delivery not found.' });

    // Strict Handover Gate: ONLY for Quick Instant Shopping (quick_commerce)
    // Services, Services, and Pan-India e-commerce do not have a store handover step
    const isQuickCommerce = existing.order?.type === 'quick_commerce';
    if (stage === 'picked_up' && isQuickCommerce) {
      if (!existing.vendorHandoverAt && existing.status !== 'picked_up') {
        return res.status(400).json({
          error: `Store merchant has not confirmed handover yet. Please tell the vendor your Order Number (#${existing.order?.orderNumber || ''}) so they can verify the items and tap Confirm Handover.`
        });
      }
    }

    const data = { status: stage };
    if (stage === 'picked_up') {
      data.pickedUpAt = new Date();
      if (!existing.vendorHandoverAt && !isQuickCommerce) {
        data.vendorHandoverAt = new Date();
      }
    }

    const updated = await prisma.delivery.update({
      where: { id: req.params.id },
      data,
      include: {
        order: {
          include: {
            items: true,
            customer: { select: { id: true, name: true, phone: true } },
            vendor: { select: { id: true, businessName: true, phone: true } },
          },
        },
      },
    });

    emitDeliveryStageChange(req.params.id, { stage: updated.status });

    try {
      const { notifyOrderStatus } = require('../../lib/socket');
      const ordNum = updated.order?.orderNumber || '';
      const stageMeta = {
        arrived_pickup: {
          title: 'Captain Reached Store 🏪',
          body: `Your delivery partner arrived at the store to pick up order #${ordNum}.`,
        },
        picked_up: {
          title: 'Order Picked Up — On The Way! ⚡🛵',
          body: `Your Captain picked up order #${ordNum} and is heading to your address.`,
        },
        arrived_customer: {
          title: 'Captain Arrived at Your Location! 📍',
          body: `Your Captain is at your doorstep for order #${ordNum}. Please share your 4-digit OTP.`,
        },
      };
      notifyOrderStatus(updated.orderId, updated.status, {
        deliveryId: updated.id,
        orderNumber: ordNum,
        customerId: updated.order?.customer?.id,
        vendorId: updated.order?.vendor?.id,
        riderProfileId: profile.id,
        title: stageMeta[stage]?.title,
        body: stageMeta[stage]?.body,
      });
    } catch (_) {}

    res.json({ success: true, stage: updated.status, delivery: updated });
  } catch (err) {
    console.error('Update delivery stage error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/create-doorstep-razorpay-order
 * Allows rider to initiate an instant Razorpay payment for customer at the doorstep.
 */
router.post(['/:id/create-doorstep-razorpay-order', '/orders/:id/create-doorstep-razorpay-order'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            customer: { select: { id: true, name: true, phone: true, email: true } },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Delivery job not found.' });
    if (!delivery.order) return res.status(404).json({ error: 'Associated order not found.' });
    if (delivery.order.paymentStatus === 'paid') {
      return res.status(400).json({ error: 'Order is already paid.' });
    }

    const amountInPaise = Math.round(delivery.order.total * 100);
    const receipt = `doorstep_${delivery.id.slice(0, 8)}_${Date.now()}`;
    const rzpOrder = await createRazorpayOrder(amountInPaise, receipt, {
      deliveryId: delivery.id,
      orderId: delivery.order.id,
      riderId: profile.id,
      type: 'DOORSTEP_CUSTOMER_PAYMENT',
    });

    // Upsert PaymentRecord
    try {
      await prisma.paymentRecord.upsert({
        where: { orderId: delivery.order.id },
        create: {
          orderId: delivery.order.id,
          razorpayOrderId: rzpOrder.id,
          amount: delivery.order.total,
          currency: 'INR',
          status: 'initiated',
        },
        update: {
          razorpayOrderId: rzpOrder.id,
          amount: delivery.order.total,
          status: 'initiated',
        },
      });
    } catch (recErr) {
      console.warn('Doorstep PaymentRecord upsert warning:', recErr.message);
    }

    res.json({
      success: true,
      orderId: rzpOrder.id,
      amount: rzpOrder.amount, // in paise
      currency: rzpOrder.currency,
      keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_TrcIdNBK1BkfF0',
      customer: {
        name: delivery.order.customer?.name || 'Customer',
        phone: delivery.order.customer?.phone || '',
        email: delivery.order.customer?.email || '',
      },
      orderNumber: delivery.order.orderNumber,
      totalINR: delivery.order.total,
    });
  } catch (err) {
    console.error('Doorstep Razorpay Order Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/verify-doorstep-razorpay
 * Verifies customer payment at doorstep, marks order paid directly to admin,
 * so rider collects ₹0 cash and incurs 0 COD float.
 */
router.post(['/:id/verify-doorstep-razorpay', '/orders/:id/verify-doorstep-razorpay'], async (req, res) => {
  try {
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
    const profile = await getRiderProfile(req.user.userId);

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Delivery not found.' });

    const isValid = verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (!isValid) {
      return res.status(400).json({ error: 'Invalid payment signature from Razorpay.' });
    }

    // Atomic update: Order paymentStatus to paid, paymentMethod to razorpay
    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: delivery.orderId },
        data: {
          paymentStatus: 'paid',
          paymentMethod: 'razorpay',
          paymentRef: razorpayPaymentId,
        },
      });

      await tx.paymentRecord.updateMany({
        where: { orderId: delivery.orderId },
        data: {
          razorpayPaymentId,
          razorpaySignature,
          status: 'captured',
          capturedAt: new Date(),
        },
      });
    });

    res.json({
      success: true,
      message: 'Customer payment of ₹' + delivery.order.total + ' captured directly via Razorpay to ShopIndia Admin.',
      paymentId: razorpayPaymentId,
    });
  } catch (err) {
    console.error('Verify Doorstep Payment Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/rider/orders/:id/doorstep-payment-info
 * Returns dynamic UPI QR details and payment link for doorstep collection.
 */
router.get(['/:id/doorstep-payment-info', '/orders/:id/doorstep-payment-info'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            customer: { select: { id: true, name: true, phone: true } },
          },
        },
      },
    });

    if (!delivery || !delivery.order) return res.status(404).json({ error: 'Order not found' });

    const upiVpa = process.env.COMPANY_UPI_VPA || 'shopindia36@icici';
    const upiName = 'ShopIndia';
    const orderNo = delivery.order.orderNumber || delivery.order.id.slice(0, 8);
    const total = delivery.order.total;
    const upiLink = `upi://pay?pa=${upiVpa}&pn=${encodeURIComponent(upiName)}&am=${total}&cu=INR&tn=Order_${orderNo}&tr=${delivery.id}`;

    res.json({
      success: true,
      total,
      orderNumber: orderNo,
      token: orderNo.replace(/^OD-/, '').slice(-4),
      upiVpa,
      upiName,
      upiLink,
      qrUrl: `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(upiLink)}`,
      paymentStatus: delivery.order.paymentStatus,
      paymentMethod: delivery.order.paymentMethod,
    });
  } catch (err) {
    console.error('Fetch Doorstep Payment Info Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/confirm-doorstep-upi
 * Rider confirms customer scanned dynamic UPI QR code and paid directly to ShopIndia.
 * Marks order paid, so rider collects ₹0 offline cash and keeps ₹0 COD float.
 */
router.post(['/:id/confirm-doorstep-upi', '/orders/:id/confirm-doorstep-upi'], async (req, res) => {
  try {
    const { upiRef } = req.body;
    const profile = await getRiderProfile(req.user.userId);

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Delivery not found.' });

    const ref = upiRef || `UPI-QR-${Date.now()}`;

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: delivery.orderId },
        data: {
          paymentStatus: 'paid',
          paymentMethod: 'upi_qr',
          paymentRef: ref,
        },
      });

      await tx.paymentRecord.upsert({
        where: { orderId: delivery.orderId },
        create: {
          orderId: delivery.orderId,
          razorpayPaymentId: ref,
          amount: delivery.order.total,
          currency: 'INR',
          status: 'captured',
          capturedAt: new Date(),
        },
        update: {
          razorpayPaymentId: ref,
          status: 'captured',
          capturedAt: new Date(),
        },
      });
    });

    res.json({
      success: true,
      message: `Customer payment of ₹${delivery.order.total} verified via UPI QR.`,
      paymentId: ref,
    });
  } catch (err) {
    console.error('Confirm Doorstep UPI Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/complete
 * Stage 4: Customer Handover with 4-digit OTP or Photo Proof.
 * Credits delivery fee to rider wallet and marks order delivered.
 */
router.post(['/:id/complete', '/orders/:id/complete'], async (req, res) => {
  try {
    const { otp, proofPhotoUrl, paymentCollectedVia } = req.body;
    const profile = await getRiderProfile(req.user.userId);

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) return res.status(404).json({ error: 'Delivery job not found.' });

    // For Doorstep Service: if Customer OTP was already verified at Start PIN step, do NOT ask a 2nd time
    let alreadyVerifiedAtStart = false;
    if (delivery.order?.type === 'hvac_service') {
      const svcJob = await prisma.serviceJob.findFirst({
        where: { orderId: delivery.orderId },
        select: { status: true },
      }).catch(() => null);
      if (svcJob?.status === 'in_progress') {
        alreadyVerifiedAtStart = true;
      }
    }

    // Validate 4-digit Customer OTP once at customer doorstep
    if (delivery.deliveryOtp && !alreadyVerifiedAtStart) {
      if (!otp || String(delivery.deliveryOtp).trim() !== String(otp).trim()) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP',
          error: 'Incorrect Customer Delivery OTP. Please verify with the customer.',
        });
      }
    }

    const feeToCredit = delivery.deliveryFee || 50;
    
    // Determine whether payment was collected as physical cash
    // If rider explicitly confirmed 'razorpay', 'upi_qr', 'online', or order is already marked paid online, zero cash float is added
    let isCollectedCash = false;
    if (String(delivery.order?.paymentMethod || '').toLowerCase() === 'cod') {
      if (
        paymentCollectedVia === 'razorpay' ||
        paymentCollectedVia === 'upi_qr' ||
        paymentCollectedVia === 'online' ||
        delivery.order?.paymentStatus === 'paid'
      ) {
        isCollectedCash = false;
      } else if (paymentCollectedVia === 'cash') {
        isCollectedCash = true;
      } else {
        isCollectedCash = delivery.order?.paymentStatus !== 'paid';
      }
    }
    const orderCash = delivery.order?.total || 0;
    const netWalletChange =
      isCollectedCash && orderCash > 0
        ? Math.round((feeToCredit - orderCash) * 100) / 100
        : feeToCredit;

    // Atomic transaction: mark delivery completed, update order, credit rider wallet, write ledger entry
    const payoutOffsets = [];
    const updatedPayoutRecords = [];
    let updatedDelivery;
    await prisma.$transaction(async (tx) => {
      updatedDelivery = await tx.delivery.update({
        where: { id: req.params.id },
        data: {
          status: 'delivered',
          deliveredAt: new Date(),
          proofPhotoUrl: proofPhotoUrl || undefined,
        },
      });

      await tx.order.update({
        where: { id: delivery.orderId },
        data: {
          status: 'delivered',
          paymentStatus: 'paid',
        },
      });

      // Unified Net Wallet Auto-Offset Architecture (Industry Standard):
      // - The rider earns feeToCredit on every delivery.
      // - If rider collected offline cash (COD), they pocket the physical cash (orderCash).
      // - Net wallet change = isCollectedCash ? (feeToCredit - orderCash) : feeToCredit.
      // - As rider completes subsequent deliveries, their earnings (+65, +150) dynamically
      //   pay down any negative balance.
      // - When resulting balance is >= 0, all cash liability is 100% RECOVERED (codCashFloat = 0).
      // - When balance is negative, codCashFloat is strictly the remaining unrecovered float.
      const currentBalance = Number(profile.walletBalance) || 0;
      const newCalculatedBalance = Math.round((currentBalance + netWalletChange) * 100) / 100;
      const newFloat = newCalculatedBalance < 0 ? Math.round(Math.abs(newCalculatedBalance) * 100) / 100 : 0;

      await tx.riderProfile.update({
        where: { id: profile.id },
        data: {
          walletBalance: { increment: netWalletChange },
          totalDeliveries: { increment: 1 },
          codCashFloat: newFloat,
        },
      });

      // Auto-COMPLETE active pending withdrawal requests covered by collected COD cash
      // Do NOT double-deduct walletBalance — walletBalance += netWalletChange already netted (feeToCredit - orderCash)
      if (isCollectedCash && orderCash > 0 && netWalletChange < 0) {
        const maxAllowablePending = Math.max(0, newCalculatedBalance);
        const activePayoutReqs = await tx.payoutRequest.findMany({
          where: {
            partyType: 'RIDER',
            riderProfileId: profile.id,
            status: { in: ['pending', 'approved', 'under_review'] },
          },
          orderBy: { requestedAt: 'asc' },
        });
        let cashRemaining = Math.round(orderCash * 100) / 100;
        const ordRef = delivery.order?.orderNumber || delivery.orderId;
        const codUtr = `COD-SETTLED-${ordRef}`;

        // Pass 1: Auto-COMPLETE requests fully covered by collected COD cash (oldest first)
        for (const pr of activePayoutReqs) {
          const reqAmt = Math.round(Number(pr.amount || 0) * 100) / 100;
          if (cashRemaining + 0.001 >= reqAmt) {
            const noteLine = `[Mode: COD Cash Auto-Settlement] ₹${reqAmt.toFixed(2)} already covered under COD cash collected on Order #${ordRef} (No Bank/UPI transfer required)`;
            const updatedPr = await tx.payoutRequest.update({
              where: { id: pr.id },
              data: {
                status: 'completed',
                processedAt: new Date(),
                razorpayPayoutId: codUtr,
                notes: pr.notes ? `${pr.notes}\n${noteLine}` : noteLine,
              },
            });
            updatedPayoutRecords.push(updatedPr);

            const legacyPr = await tx.riderPayout.findFirst({
              where: { riderProfileId: profile.id, status: 'pending', amount: reqAmt },
              orderBy: { createdAt: 'asc' },
            });
            if (legacyPr) {
              await tx.riderPayout.update({
                where: { id: legacyPr.id },
                data: { status: 'completed', processedAt: new Date(), referenceNumber: codUtr },
              });
            }

            cashRemaining = Math.max(0, Math.round((cashRemaining - reqAmt) * 100) / 100);
            pr._settled = true;
            payoutOffsets.push({
              id: pr.id,
              previousAmount: reqAmt,
              newAmount: 0,
              settledViaCod: reqAmt,
              action: 'completed_via_cod',
            });
          }
        }

        // Pass 2: Partial-cover guarantee so remaining pending never exceeds new net wallet balance
        const unsettled = activePayoutReqs.filter((pr) => !pr._settled).reverse();
        const remainingPendingSum =
          Math.round(unsettled.reduce((s, r) => s + Number(r.amount || 0), 0) * 100) / 100;
        let excessToCut =
          Math.max(0, Math.round((remainingPendingSum - maxAllowablePending) * 100) / 100);

        for (const pr of unsettled) {
          if (excessToCut <= 0.001) break;
          const reqAmt = Math.round(Number(pr.amount || 0) * 100) / 100;
          if (reqAmt > excessToCut + 0.001) {
            const newReqAmt = Math.round((reqAmt - excessToCut) * 100) / 100;
            const noteLine = `[Mode: COD Cash Auto-Settlement] ₹${excessToCut.toFixed(2)} covered via COD cash on Order #${ordRef}; remaining ₹${newReqAmt.toFixed(2)} pending UPI/Bank transfer`;
            const updatedPr = await tx.payoutRequest.update({
              where: { id: pr.id },
              data: {
                amount: newReqAmt,
                notes: pr.notes ? `${pr.notes}\n${noteLine}` : noteLine,
              },
            });
            updatedPayoutRecords.push(updatedPr);

            const codCompletedPr = await tx.payoutRequest.create({
              data: {
                partyType: 'RIDER',
                partyId: profile.id,
                riderProfileId: profile.id,
                amount: excessToCut,
                status: 'completed',
                processedAt: new Date(),
                razorpayPayoutId: codUtr,
                bankSnapshot: pr.bankSnapshot || undefined,
                notes: `[Mode: COD Cash Auto-Settlement] Partial payout ₹${excessToCut.toFixed(2)} covered under COD cash collected on Order #${ordRef} (No Bank/UPI transfer required)`,
              },
            });
            updatedPayoutRecords.push(codCompletedPr);

            const legacyPr = await tx.riderPayout.findFirst({
              where: { riderProfileId: profile.id, status: 'pending', amount: reqAmt },
              orderBy: { createdAt: 'desc' },
            });
            if (legacyPr) {
              await tx.riderPayout.update({
                where: { id: legacyPr.id },
                data: { amount: newReqAmt, referenceNumber: noteLine },
              });
            }

            payoutOffsets.push({
              id: pr.id,
              previousAmount: reqAmt,
              newAmount: newReqAmt,
              settledViaCod: excessToCut,
              action: 'partial_completed_via_cod',
            });
            excessToCut = 0;
          } else {
            const noteLine = `[Mode: COD Cash Auto-Settlement] ₹${reqAmt.toFixed(2)} already covered under COD cash collected on Order #${ordRef} (No Bank/UPI transfer required)`;
            const updatedPr = await tx.payoutRequest.update({
              where: { id: pr.id },
              data: {
                status: 'completed',
                processedAt: new Date(),
                razorpayPayoutId: codUtr,
                notes: pr.notes ? `${pr.notes}\n${noteLine}` : noteLine,
              },
            });
            updatedPayoutRecords.push(updatedPr);

            const legacyPr = await tx.riderPayout.findFirst({
              where: { riderProfileId: profile.id, status: 'pending', amount: reqAmt },
              orderBy: { createdAt: 'desc' },
            });
            if (legacyPr) {
              await tx.riderPayout.update({
                where: { id: legacyPr.id },
                data: { status: 'completed', processedAt: new Date(), referenceNumber: codUtr },
              });
            }

            excessToCut = Math.max(0, Math.round((excessToCut - reqAmt) * 100) / 100);
            payoutOffsets.push({
              id: pr.id,
              previousAmount: reqAmt,
              newAmount: 0,
              settledViaCod: reqAmt,
              action: 'completed_via_cod',
            });
          }
        }
      }

      // If physical cash was collected, log COD_COLLECTION entry in ledger
      if (isCollectedCash && orderCash > 0) {
        await tx.ledgerEntry.create({
          data: {
            type: 'DEBIT',
            party: 'RIDER',
            partyId: profile.id,
            amount: orderCash,
            entryType: 'COD_COLLECTION',
            orderId: delivery.orderId,
            description: `Doorstep offline cash collected for Order #${delivery.order?.orderNumber || delivery.orderId}`,
            riderProfileId: profile.id,
          },
        }).catch(err => console.warn('[RiderOrders] Ledger COD debit warning:', err.message));
      }

      // Strict Orders vs Services Isolation
      const isServiceJob =
        delivery.orderType === 'hvac_service' ||
        delivery.order?.type === 'hvac_service' ||
        delivery.order?.type === 'hvac';
      const ordNumberRef = delivery.order?.orderNumber || delivery.orderId;
      const serviceTotalVal = isServiceJob ? Number(delivery.order?.total || 0) : undefined;
      const serviceCommVal = isServiceJob
        ? Number(delivery.order?.commission || 0) > 0
          ? Number(delivery.order.commission)
          : Math.max(0, Math.round((Number(delivery.order?.total || 0) - feeToCredit) * 100) / 100)
        : 0;

      // Write immutable ledger entry tagged strictly to 'service' or 'order' side
      await recordRiderCredit(tx, {
        orderId: delivery.orderId,
        riderProfileId: profile.id,
        deliveryFee: feeToCredit,
        orderNumber: ordNumberRef,
        side: isServiceJob ? 'service' : 'order',
        orderType: isServiceJob ? 'hvac_service' : (delivery.order?.type || 'quick_commerce'),
        serviceTotal: serviceTotalVal,
        serviceCommission: isServiceJob ? serviceCommVal : undefined,
      });

      // Record platform commission strictly on its own isolated side
      if (isServiceJob && serviceCommVal > 0) {
        const actualCommPct = serviceTotalVal > 0 ? Math.round((serviceCommVal / serviceTotalVal) * 100) : 20;
        await tx.ledgerEntry.create({
          data: {
            type: 'CREDIT',
            party: 'PLATFORM',
            partyId: 'services_commission',
            amount: serviceCommVal,
            entryType: 'PLATFORM_FEE',
            orderId: delivery.orderId,
            description: `Services platform commission (${actualCommPct}%) for Service Order #${ordNumberRef}`,
            metadata: {
              side: 'service',
              orderType: 'hvac_service',
              serviceTotal: serviceTotalVal,
              technicianPayout: feeToCredit,
            },
          },
        }).catch(err => console.warn('[RiderOrders] Service commission ledger warning:', err.message));
      } else if (!isServiceJob && Number(delivery.order?.commission || 0) > 0) {
        await tx.ledgerEntry.create({
          data: {
            type: 'CREDIT',
            party: 'PLATFORM',
            partyId: 'orders_commission',
            amount: Number(delivery.order.commission),
            entryType: 'PLATFORM_FEE',
            orderId: delivery.orderId,
            description: `Orders platform commission for Order #${ordNumberRef}`,
            metadata: {
              side: 'order',
              orderType: delivery.order?.type || 'quick_commerce',
              orderTotal: delivery.order?.total,
              deliveryFee: feeToCredit,
            },
          },
        }).catch(err => console.warn('[RiderOrders] Order commission ledger warning:', err.message));
      }

      // Credit Vendor Wallet (Vendor Net Model: Vendor receives 100% of product price)
      // Service jobs (Services technicians) are credited to the technician partner, NEVER to a retail vendor
      if (delivery.order?.vendorId && !isServiceJob) {
        const orderForVendor = await tx.order.findUnique({
          where: { id: delivery.orderId },
          include: { items: true }
        });
        if (orderForVendor) {
          const vendorEarning = orderForVendor.items?.reduce(
            (sum, it) => sum + ((it.price || it.basePrice || 0) * (it.quantity || 1)),
            0
          ) || (orderForVendor.total || 0);

          if (vendorEarning > 0) {
            await tx.vendor.update({
              where: { id: delivery.order.vendorId },
              data: { walletBalance: { increment: vendorEarning } }
            });

            await tx.orderItem.updateMany({
              where: { orderId: delivery.orderId },
              data: { vendorPaidOut: true }
            });

            await tx.ledgerEntry.create({
              data: {
                type: 'CREDIT',
                party: 'VENDOR',
                partyId: delivery.order.vendorId,
                amount: vendorEarning,
                entryType: 'VENDOR_CREDIT',
                orderId: delivery.orderId,
                description: `Vendor 100% payout credit for delivered Order #${orderForVendor.orderNumber || delivery.orderId}`
              }
            }).catch(err => console.warn('[RiderOrders] Vendor ledger warning:', err.message));
          }
        }
      }
    });

    emitDeliveryStageChange(req.params.id, { stage: 'delivered' });
    cleanDeliveryTracking(req.params.id);

    try {
      const {
        notifyOrderStatus,
        notifyWalletUpdate,
        notifyPayoutStatus,
        notifyTreasuryUpdate,
      } = require('../../lib/socket');
      const ordNum = delivery.order?.orderNumber || '';
      notifyOrderStatus(delivery.orderId, 'delivered', {
        deliveryId: delivery.id,
        orderNumber: ordNum,
        customerId: delivery.order?.customerId,
        vendorId: delivery.order?.vendorId,
        riderProfileId: profile.id,
        title: delivery.order?.type === 'hvac_service' ? 'Service Completed! ✅' : 'Order Delivered! 🥳',
        body:
          delivery.order?.type === 'hvac_service'
            ? `Your service job #${ordNum} has been completed. Thank you for choosing ShopIndia!`
            : `Order #${ordNum} has been delivered to your doorstep. Enjoy!`,
      });
      notifyWalletUpdate('RIDER', profile.id, null, { delta: netWalletChange });
      for (const rec of updatedPayoutRecords) {
        notifyPayoutStatus(rec);
      }
      if (payoutOffsets.length > 0) {
        const { getPlatformTreasuryStats } = require('../../lib/treasury');
        const treasury = await getPlatformTreasuryStats().catch(() => null);
        if (treasury) notifyTreasuryUpdate(treasury);
      }
      if (delivery.order?.vendorId) {
        notifyWalletUpdate('VENDOR', delivery.order.vendorId, null);
      }
    } catch (_) {}

    const baseCompletionMessage =
      isCollectedCash && orderCash > 0 && netWalletChange === 0
        ? `Job complete! ₹${feeToCredit} collected directly in cash (COD). Wallet balance unchanged.`
        : isCollectedCash && orderCash > 0 && netWalletChange < 0
          ? `Delivery complete! ₹${feeToCredit} earned against ₹${orderCash} COD cash in hand (wallet offset: -₹${Math.abs(netWalletChange)}).`
          : `Delivery complete! ₹${feeToCredit} credited to your wallet balance.`;

    const completionMessage =
      payoutOffsets.length > 0
        ? `${baseCompletionMessage} Pending withdrawal automatically marked COMPLETED (covered under COD cash).`
        : baseCompletionMessage;

    res.json({
      success: true,
      message: completionMessage,
      delivery: updatedDelivery,
      payoutAmount: feeToCredit,
      netWalletChange,
      cashCollected: isCollectedCash ? orderCash : 0,
      payoutOffsets,
    });
  } catch (err) {
    console.error('Complete delivery error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/rider/orders/history
 * Fetch past completed or cancelled deliveries
 */
router.get(['/history', '/orders/history'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const history = await prisma.delivery.findMany({
      where: {
        riderProfileId: profile.id,
        status: { in: ['delivered', 'cancelled'] },
      },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            total: true,
            paymentMethod: true,
            paymentStatus: true,
            createdAt: true,
          },
        },
      },
      orderBy: [
        { deliveredAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
      take: 50,
    });

    const deliveredOrderIds = history
      .filter((d) => d.status === 'delivered' && d.orderId)
      .map((d) => d.orderId);

    const codLedgers = deliveredOrderIds.length
      ? await prisma.ledgerEntry.findMany({
          where: {
            partyId: profile.id,
            entryType: 'COD_COLLECTION',
            orderId: { in: deliveredOrderIds },
          },
          select: { orderId: true, amount: true },
        })
      : [];

    const codByOrderId = new Map();
    for (const l of codLedgers) {
      codByOrderId.set(l.orderId, (codByOrderId.get(l.orderId) || 0) + Number(l.amount || 0));
    }

    const formattedHistory = history.map((d) => {
      const cleaned = sanitizeDeliveryForRider(d);
      const isCancelled = d.status === 'cancelled';
      const cashCollected = isCancelled
        ? 0
        : Math.round((codByOrderId.get(d.orderId) || 0) * 100) / 100;
      const walletNetChange = isCancelled
        ? 0
        : Math.round((Number(d.deliveryFee || 0) - cashCollected) * 100) / 100;

      let settlementType = 'wallet_credited';
      if (isCancelled) {
        settlementType = 'cancelled';
      } else if (cashCollected > 0 && walletNetChange === 0) {
        settlementType = 'cod_cash_in_hand';
      } else if (cashCollected > 0 && walletNetChange < 0) {
        settlementType = 'cod_auto_offset';
      } else if (cashCollected > 0 && walletNetChange > 0) {
        settlementType = 'cod_partial_wallet';
      }

      return {
        ...cleaned,
        orderNumber: cleaned.order?.orderNumber || cleaned.orderId,
        cashCollected,
        walletNetChange,
        settlementType,
      };
    });

    res.json({ history: formattedHistory });
  } catch (err) {
    console.error('Fetch order history error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/rider/scheduled-services
 * Returns upcoming scheduled service bookings accepted by this technician.
 * Grouped into TODAY, TOMORROW, and UPCOMING.
 */
router.get(['/scheduled-services', '/orders/scheduled-services'], async (req, res) => {
  try {
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    // 1. Fetch appointments already claimed / assigned to this technician
    const deliveries = await prisma.delivery.findMany({
      where: {
        riderProfileId: profile.id,
        status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
        order: { type: 'hvac_service' },
      },
      include: {
        order: {
          include: {
            items: true,
            customer: { select: { id: true, name: true, phone: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 2. Fetch available / unclaimed scheduled service opportunities in the technician's area
    let availableServices = [];
    const isServiceCapable = profile.partnerType === 'both' || profile.partnerType === 'service';
    if (isServiceCapable) {
      const openBroadcasts = await prisma.delivery.findMany({
        where: {
          status: 'broadcasted',
          riderProfileId: null,
          order: { type: 'hvac_service' },
        },
        include: {
          order: {
            include: {
              items: {
                include: {
                  product: {
                    include: {
                      category: true,
                    },
                  },
                },
              },
              customer: { select: { id: true, name: true, phone: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });

      availableServices = [];
      if (isValidCoordPair(profile.currentLat, profile.currentLng)) {
        for (const del of openBroadcasts) {
          const check = isRiderEligibleForDispatch({
            profile,
            isService: true,
            pickupLat: del.pickupLat,
            pickupLng: del.pickupLng,
            items: del.order?.items || [],
            pickupName: del.pickupName,
            notes: del.order?.notes,
            requireOnline: false,
          });
          if (check.eligible) {
            availableServices.push({ ...del, distanceKm: check.distanceKm });
          }
        }
      }
    }

    const nowIST = new Date(Date.now() + 5.5 * 3600 * 1000);
    const todayStr = nowIST.toISOString().split('T')[0];
    const tomorrowIST = new Date(nowIST.getTime() + 24 * 3600 * 1000);
    const tomorrowStr = tomorrowIST.toISOString().split('T')[0];

    const todayDateLabel = nowIST.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toLowerCase();
    const tomorrowDateLabel = tomorrowIST.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toLowerCase();

    const todayList = [];
    const tomorrowList = [];
    const upcomingList = [];

    deliveries.forEach((del) => {
      const notes = (del.order?.notes || del.pickupAddress || '').toLowerCase();
      if (notes.includes('today') || notes.includes(todayStr) || notes.includes(todayDateLabel) || notes.includes('instant')) {
        todayList.push(del);
      } else if (notes.includes('tomorrow') || notes.includes(tomorrowStr) || notes.includes(tomorrowDateLabel)) {
        tomorrowList.push(del);
      } else {
        upcomingList.push(del);
      }
    });

    res.json({
      success: true,
      services: deliveries.map(sanitizeDeliveryForRider),
      available: availableServices.map(sanitizeDeliveryForRider),
      totalCount: deliveries.length + availableServices.length,
      grouped: {
        today: todayList.map(sanitizeDeliveryForRider),
        tomorrow: tomorrowList.map(sanitizeDeliveryForRider),
        upcoming: upcomingList.map(sanitizeDeliveryForRider),
      },
    });
  } catch (err) {
    console.error('Fetch scheduled services error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/cancel-service
 * Mandatory cancellation reason prompt.
 * If cancelled before scheduled time: automatically re-broadcasts with [URGENT REPLACEMENT] tag.
 * If slot expired / unreached: cancels and initiates customer refund.
 */
router.post(['/:id/cancel-service', '/orders/:id/cancel-service'], async (req, res) => {
  try {
    const { reason, isExpired } = req.body;
    if (!reason || String(reason).trim().length < 5) {
      return res.status(400).json({
        error: 'A specific explanation/reason (at least 5 characters) is mandatory to cancel a service appointment.',
      });
    }

    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) {
      return res.status(404).json({ error: 'Assigned service appointment not found.' });
    }

    const cleanReason = String(reason).trim();
    const cancellationLog = `[Technician Cancellation - ${new Date().toLocaleDateString('en-IN')}]: ${cleanReason}`;
    const updatedNotes = delivery.order?.notes ? `${delivery.order.notes}\n${cancellationLog}` : cancellationLog;

    if (isExpired) {
      // Mark as unreached / expired slot -> initiate customer refund
      await prisma.$transaction([
        prisma.order.update({
          where: { id: delivery.orderId },
          data: {
            status: 'cancelled',
            refundReason: `Service Member Unavailable (Slot Expired): ${cleanReason}`,
            refundAmount: delivery.order?.total || 0,
            refundedAt: new Date(),
            notes: updatedNotes,
          },
        }),
        prisma.delivery.update({
          where: { id: delivery.id },
          data: { status: 'cancelled' },
        }),
      ]);

      return res.json({
        success: true,
        message: 'Service appointment cancelled. Customer refund has been registered.',
        status: 'cancelled',
      });
    } else {
      // Automatic Re-Broadcast for replacement technician
      const urgentPickupName = delivery.pickupName.startsWith('[URGENT REPLACEMENT]')
        ? delivery.pickupName
        : `[URGENT REPLACEMENT] ${delivery.pickupName}`;

      await prisma.$transaction([
        prisma.delivery.update({
          where: { id: delivery.id },
          data: {
            riderProfileId: null,
            status: 'broadcasted',
            pickupName: urgentPickupName,
            assignedAt: null,
          },
        }),
        prisma.order.update({
          where: { id: delivery.orderId },
          data: {
            notes: updatedNotes,
            status: 'placed',
          },
        }),
      ]);

      try {
        const io = getIo();
        findEligibleRidersForDispatch({
          prisma,
          isService: true,
          pickupLat: delivery.pickupLat,
          pickupLng: delivery.pickupLng,
          items: delivery.order?.items || [],
          pickupName: urgentPickupName,
          notes: updatedNotes,
          excludeUserId: req.user.userId,
          requireFreeForDelivery: false,
        }).then((eligibleRiders) => {
          if (io) {
            for (const r of eligibleRiders) {
              if (r.riderProfile?.id) {
                io.to(`panel:rider:${r.riderProfile.id}`).emit('radar:new_dispatch', {
                  deliveryId: delivery.id,
                  orderId: delivery.orderId,
                  orderNumber: delivery.order?.orderNumber,
                  type: delivery.order?.type || 'hvac_service',
                  total: delivery.order?.total,
                  distanceKm: r.distanceKm,
                });
              }
            }
          }
          if (eligibleRiders.length > 0) {
            pushRideBroadcastToNearbyRiders({
              orderId: delivery.orderId,
              deliveryId: delivery.id,
              orderNumber: delivery.order?.orderNumber,
              type: delivery.order?.type || 'hvac_service',
              total: delivery.order?.total,
              deliveryFee: delivery.deliveryFee,
              pickupName: urgentPickupName,
              dropoffAddress: delivery.dropoffAddress,
              pickupLat: delivery.pickupLat,
              pickupLng: delivery.pickupLng,
              items: delivery.order?.items || [],
              notes: updatedNotes,
              excludeUserId: req.user.userId,
              isRebroadcast: true,
              preFilteredEligibleRiders: eligibleRiders,
            }).catch(() => {});
          }
        }).catch(() => {});
      } catch (_) {}

      return res.json({
        success: true,
        message: 'Service appointment cancelled. Order has been automatically re-broadcasted for a replacement technician.',
        status: 'broadcasted',
      });
    }
  } catch (err) {
    console.error('Cancel service appointment error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/orders/:id/cancel-active
 * Allows assigned rider to cancel an ongoing delivery/job if unable to complete.
 * Unbinds the rider, resets status to 'broadcasted', and immediately rebroadcasts to nearby fleet.
 */
router.post(['/:id/cancel-active', '/orders/:id/cancel-active'], async (req, res) => {
  try {
    const { reason } = req.body;
    const profile = await getRiderProfile(req.user.userId);
    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const delivery = await prisma.delivery.findFirst({
      where: { id: req.params.id, riderProfileId: profile.id },
      include: {
        order: {
          include: {
            items: {
              include: {
                product: { include: { category: true } },
              },
            },
          },
        },
      },
    });

    if (!delivery) {
      return res.status(404).json({ error: 'Active assigned delivery not found.' });
    }

    const cleanReason = String(reason || 'Rider reported emergency / unable to reach').trim();
    const updatedNotes = delivery.order?.notes
      ? `${delivery.order.notes}\n[Rider Cancelled]: ${cleanReason}`
      : `[Rider Cancelled]: ${cleanReason}`;

    const urgentPickupName = delivery.pickupName.startsWith('[RE-BROADCAST]')
      ? delivery.pickupName
      : `[RE-BROADCAST] ${delivery.pickupName}`;

    await prisma.$transaction([
      prisma.delivery.update({
        where: { id: delivery.id },
        data: {
          riderProfileId: null,
          status: 'broadcasted',
          pickupName: urgentPickupName,
          assignedAt: null,
        },
      }),
      prisma.order.update({
        where: { id: delivery.orderId },
        data: {
          status: 'placed',
          notes: updatedNotes,
        },
      }),
    ]);

    cleanDeliveryTracking(delivery.id);
    try {
      const io = getIo();
      const isRebService = delivery.order?.type === 'hvac_service';
      notifyOrderStatus(delivery.orderId, 'placed', {
        orderNumber: delivery.order?.orderNumber,
        vendorId: delivery.order?.vendorId,
        customerId: delivery.order?.customerId,
        deliveryId: delivery.id,
        title: `Finding Another Partner for #${delivery.order?.orderNumber || ''}`,
        body: 'Previous rider stepped back. Assigning another nearby partner now.',
      });
      findEligibleRidersForDispatch({
        prisma,
        isService: isRebService,
        pickupLat: delivery.pickupLat,
        pickupLng: delivery.pickupLng,
        items: delivery.order?.items || [],
        pickupName: urgentPickupName,
        notes: updatedNotes,
        excludeUserId: req.user.userId,
        requireFreeForDelivery: !isRebService,
      }).then((eligibleRiders) => {
        if (io) {
          for (const r of eligibleRiders) {
            if (r.riderProfile?.id) {
              io.to(`panel:rider:${r.riderProfile.id}`).emit('radar:new_dispatch', {
                deliveryId: delivery.id,
                orderId: delivery.orderId,
                orderNumber: delivery.order?.orderNumber,
                type: delivery.order?.type,
                total: delivery.order?.total,
                distanceKm: r.distanceKm,
              });
            }
          }
        }
        if (eligibleRiders.length > 0) {
          pushRideBroadcastToNearbyRiders({
            orderId: delivery.orderId,
            deliveryId: delivery.id,
            orderNumber: delivery.order?.orderNumber,
            type: delivery.order?.type || 'quick_commerce',
            total: delivery.order?.total,
            deliveryFee: delivery.deliveryFee,
            pickupName: urgentPickupName,
            dropoffAddress: delivery.dropoffAddress,
            pickupLat: delivery.pickupLat,
            pickupLng: delivery.pickupLng,
            items: delivery.order?.items || [],
            notes: updatedNotes,
            excludeUserId: req.user.userId,
            isRebroadcast: true,
            preFilteredEligibleRiders: eligibleRiders,
          }).catch(() => {});
        }
      }).catch(() => {});
    } catch (_) {}

    res.json({
      success: true,
      message: 'Delivery successfully cancelled and re-broadcasted to nearby partners.',
      status: 'broadcasted',
    });
  } catch (err) {
    console.error('Cancel active delivery error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
