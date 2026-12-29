const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const customerAuth = require('../middleware/customerAuth');
const { getCachedRules } = require('../lib/pricing');
const { verifyPaymentSignature } = require('../lib/razorpay');
const { getPlatformOperatingStatus } = require('../lib/operatingHours');
const { notifyNewOrder, notifyOrderStatus, broadcastCaptainLocation } = require('../lib/socket');
const { uploadToS3 } = require('../lib/s3');
const { buildAuthoritativeQuote } = require('../lib/quoteEngine');
const { cancelShiprocketOrder } = require('../lib/shiprocket');
const { geocodeIndianAddress } = require('../lib/geocode');
const { isValidCoordPair } = require('../lib/riderEligibility');

const router = express.Router();

const rxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit for Rx documents/photos
});

/**
 * POST /api/orders/upload-prescription
 * Uploads patient prescription (image/PDF) to S3 or local static fallback
 */
router.post('/upload-prescription', rxUpload.single('prescription'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No prescription file uploaded' });
    }

    const ext = path.extname(req.file.originalname) || '.jpg';
    const cleanFileName = `rx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    const s3Key = `prescriptions/${cleanFileName}`;

    let finalUrl = null;

    try {
      const s3Res = await uploadToS3({
        key: s3Key,
        body: req.file.buffer,
        contentType: req.file.mimetype || 'image/jpeg',
        isPrivate: false
      });
      finalUrl = s3Res?.url;
    } catch (s3Err) {
      console.warn('[Orders Rx Upload] S3 upload error, falling back to local storage:', s3Err.message);
    }

    // Local fallback if S3 isn't configured in development
    if (!finalUrl || finalUrl.includes('mock-s3.local')) {
      const localDir = path.join(__dirname, '../public/uploads/prescriptions');
      if (!fs.existsSync(localDir)) {
        fs.mkdirSync(localDir, { recursive: true });
      }
      const localFilePath = path.join(localDir, cleanFileName);
      fs.writeFileSync(localFilePath, req.file.buffer);
      finalUrl = `/uploads/prescriptions/${cleanFileName}`;
    }

    res.json({
      success: true,
      url: finalUrl,
      fileName: req.file.originalname,
      size: req.file.size,
      mimeType: req.file.mimetype
    });
  } catch (err) {
    console.error('Prescription upload route error:', err);
    res.status(500).json({ error: err.message || 'Prescription upload failed' });
  }
});

function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 3.5;
  const R = 6371; // Earth radius in km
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

function mapType(vertical) {
  switch (vertical) {
    case 'quick': return 'quick_commerce';
    case 'services': return 'hvac_service';
    default: return 'traditional';
  }
}

/** GET /api/orders/operating-status — Public live schedule, midnight blackout, and Friday prayer break status */
router.get(['/operating-status', '/platform/operating-status'], async (req, res) => {
  try {
    const { settings } = await getCachedRules();
    const operatingStatus = getPlatformOperatingStatus(settings);
    res.json({ success: true, operatingStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/orders/pricing-config — Public dynamic checkout settings */
router.get('/pricing-config', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const { settings } = await getCachedRules();
    const operatingStatus = getPlatformOperatingStatus(settings);
    res.json({
      success: true,
      operatingStatus,
      settings: {
        shiprocket_base_fee: parseFloat(settings['shiprocket_base_fee'] || 49),
        shiprocket_free_delivery_enabled: String(settings['shiprocket_free_delivery_enabled']) === 'true',
        shiprocket_free_threshold: parseFloat(settings['shiprocket_free_threshold'] || 499),
        quick_customer_base_fee: parseFloat(settings['quick_customer_base_fee'] || 35),
        quick_customer_per_km: parseFloat(settings['quick_customer_per_km'] || 7),
        quick_free_delivery_enabled: String(settings['quick_free_delivery_enabled']) === 'true',
        quick_free_threshold: parseFloat(settings['quick_free_threshold'] || 999),
        service_visit_charge: parseFloat(settings['service_visit_charge'] || 199),
        gst_percent: parseFloat(settings['gst_percent'] || 18),
        cgst_percent: parseFloat(settings['cgst_percent'] || 9),
        sgst_percent: parseFloat(settings['sgst_percent'] || 9),
        platform_charge_pct: parseFloat(settings['platform_charge_pct'] || 3.0),
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/orders/quote — Real-time dynamic checkout bill calculation (incl. live Shiprocket & Nearby Vendor Routing) */
router.post('/quote', async (req, res) => {
  try {
    const { items = [], addressId, deliveryPincode, latitude, longitude, location, couponCode } = req.body || {};
    const quote = await buildAuthoritativeQuote({
      items,
      addressId,
      deliveryPincode,
      latitude,
      longitude,
      location,
      couponCode,
      geocodeIfMissing: true,
    });

    res.json({
      success: true,
      quote: {
        subtotal: quote.subtotal,
        deliveryFee: quote.deliveryFee,
        platformFee: quote.platformFee,
        discount: quote.discount,
        total: quote.total,
        distanceKm: quote.distanceKm,
        isStoreOnline: quote.isStoreOnline,
        isFreeDelivery: quote.isFreeDelivery,
        freeDeliveryProgress: quote.freeDeliveryProgress,
        pincodeRequired: quote.pincodeRequired,
        allServiceable: quote.allServiceable,
        serviceabilityStatus: quote.serviceabilityStatus || (quote.allServiceable ? 'SERVICEABLE' : 'UNSERVICEABLE'),
        unavailableItems: quote.unavailableItems || [],
        unserviceableMessage: quote.unserviceableMessage,
        storeCount: quote.storeCount,
        storeBreakdown: quote.storeBreakdown,
        appliedCoupon: quote.appliedCoupon || null,
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function resolveCustomerId(req) {
  const header = req.headers['authorization'];
  if (header && header.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
      if (payload.role === 'customer' && payload.userId) return payload.userId;
    } catch (_err) {
      // ignore — fall through to guest
    }
  }
  return null;
}

async function getGuestCustomer() {
  const email = 'guest@shopindia.local';
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    const hashedPassword = await bcrypt.hash('guest-not-login', 10);
    user = await prisma.user.create({
      data: {
        name: 'Guest Customer',
        email,
        password: hashedPassword,
        role: 'customer',
      },
    });
  }
  return user;
}

/** GET /api/orders — authenticated customer's orders (or ?email=<same email>) */
router.get('/', customerAuth, async (req, res) => {
  try {
    const email = req.query.email;
    if (email && email !== req.user.email) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const orders = await prisma.order.findMany({
      where: { customerId: req.user.userId },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true } },
        delivery: { select: { id: true, status: true, deliveryOtp: true, distanceKm: true, deliveredAt: true } },
        vendor: {
          select: {
            id: true,
            businessName: true,
            phone: true,
            email: true,
            street: true,
            city: true,
            state: true,
            pincode: true,
            gstNumber: true,
          }
        },
        items: {
          include: {
            product: {
              include: {
                images: true,
                category: true,
                vendor: {
                  select: {
                    id: true,
                    businessName: true,
                    phone: true,
                    email: true,
                    street: true,
                    city: true,
                    state: true,
                    pincode: true,
                    gstNumber: true,
                  }
                }
              }
            }
          }
        }
      },
      orderBy: [{ createdAt: 'desc' }, { orderNumber: 'desc' }],
    });

    const mappedOrders = orders.map((o) => {
      let vert = o.type === 'quick_commerce' ? 'quick' : (o.type === 'hvac_service' || o.type === 'hvac') ? 'services' : 'shop';

      if (o.type === 'traditional' || !o.type) {
        const catV = (o.items?.[0]?.product?.category?.vertical || '').toLowerCase();
        if (catV === 'quick' || catV === 'quick_commerce') {
          vert = 'quick';
        } else if (catV === 'services' || catV === 'hvac_service' || catV === 'hvac') {
          vert = 'services';
        } else {
          vert = 'shop';
        }
      }

      const vendorData = o.vendor || o.items?.[0]?.product?.vendor || null;

      const itemsSubtotal = o.items.reduce((s, it) => s + (it.price * it.quantity), 0);
      const orderSubtotal = o.subtotal ?? itemsSubtotal;
      const orderDiff = Math.max(0, (o.total || 0) - orderSubtotal);

      let deliveryFee = o.delivery?.deliveryFee ?? (o.shippingFee || 0);
      let platformFee = o.platformFee || 0;
      if (vert === 'quick') {
        if (orderDiff > 0 && platformFee === 0) {
          platformFee = 6;
          deliveryFee = Math.max(0, orderDiff - platformFee);
        }
      } else if (vert === 'services') {
        if (orderDiff > 0 && deliveryFee === 0) {
          deliveryFee = orderDiff;
        }
      } else {
        if (o.shippingFee > 0 || o.platformFee > 0) {
          deliveryFee = o.shippingFee || 0;
          platformFee = o.platformFee || 0;
        } else if (orderDiff > 0) {
          deliveryFee = orderDiff;
        }
      }

      return {
        id: o.id,
        orderNumber: o.orderNumber,
        masterOrderNumber: o.masterOrderNumber || null,
        isSubOrder: Boolean(o.isSubOrder),
        subtotal: orderSubtotal,
        discount: o.discount ?? 0,
        deliveryFee,
        shippingFee: o.shippingFee ?? deliveryFee,
        platformFee,
        courierName: o.courierName || null,
        estimatedDeliveryDays: o.estimatedDeliveryDays || null,
        total: o.total,
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        paymentRef: o.paymentRef,
        refundAmount: o.refundAmount || 0,
        refundReason: o.refundReason || null,
        refundedAt: o.refundedAt || null,
        type: vert === 'quick' ? 'quick_commerce' : vert === 'services' ? 'hvac_service' : 'traditional',
        vertical: vert,
        createdAt: o.createdAt,
        date: new Date(o.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
        deliveryOtp: o.delivery?.deliveryOtp || null,
        delivery: o.delivery ? {
          id: o.delivery.id,
          status: o.delivery.status,
          deliveryOtp: o.delivery.deliveryOtp,
          distanceKm: o.delivery.distanceKm,
          deliveredAt: o.delivery.deliveredAt || null,
        } : null,
        customer: o.customer ? {
          name: o.customer.name,
          email: o.customer.email,
          phone: o.customer.phone,
        } : undefined,
        vendor: vendorData ? {
          id: vendorData.id,
          businessName: vendorData.businessName,
          phone: vendorData.phone,
          email: vendorData.email,
          street: vendorData.street,
          city: vendorData.city,
          state: vendorData.state,
          pincode: vendorData.pincode,
        } : undefined,
        deliveryAddress: {
          street: [o.deliveryLine1, o.deliveryLine2].filter(Boolean).join(', ') || 'Customer Address',
          city: o.deliveryCity || 'Bengaluru',
          state: o.deliveryState || 'Karnataka',
          postalCode: o.deliveryPincode || '560102',
        },
        items: o.items.map((it) => ({
          product: {
            id: it.productId,
            title: it.name,
            price: it.price,
            image: it.product && it.product.images && it.product.images.length ? it.product.images[0].url : '',
            category: it.product?.category?.name,
          },
          title: it.name,
          price: it.price,
          quantity: it.quantity,
        })),
      };
    });

    mappedOrders.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    res.json({ orders: mappedOrders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/orders — place a storefront order (binds to customer if token sent) */
router.post('/', async (req, res) => {
  try {
    const {
      items,
      vertical,
      location,
      paymentMethod,
      paymentMethodId,
      addressId,
      deliveryPincode: reqPincode,
      deliveryName: reqDeliveryName,
      deliveryPhone: reqDeliveryPhone,
      deliveryAddress: reqDeliveryAddress,
      couponCode,
      latitude,
      longitude,
      razorpayPayment,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Cart is empty.' });
    }
    for (const it of items) {
      if (!it.productId || !Number.isInteger(it.quantity) || it.quantity < 1) {
        return res.status(400).json({ error: 'Invalid item in order.' });
      }
    }

    // Authoritative quote + Smart Nearby Vendor Routing (for Shop India) + live Shiprocket rate lookup
    const authoritativeQuote = await buildAuthoritativeQuote({
      items,
      addressId,
      deliveryPincode: reqPincode,
      latitude,
      longitude,
      location,
      couponCode,
      geocodeIfMissing: true,
    });

    if (authoritativeQuote.pincodeRequired) {
      return res.status(400).json({ error: 'Delivery 6-digit pincode is required to book Shop India orders.' });
    }
    if (!authoritativeQuote.allServiceable) {
      return res.status(400).json({ error: authoritativeQuote.unserviceableMessage || 'Selected delivery pincode is not serviceable.' });
    }

    const resolved = authoritativeQuote.routedGroups.flatMap((grp) => grp.items);
    if (resolved.length === 0) {
      return res.status(400).json({ error: 'No valid products found in order.' });
    }

    // Pre-verify stock availability for the routed products
    const routedProductIds = Array.from(new Set(resolved.map((r) => r.productId).filter(Boolean)));
    const products = await prisma.product.findMany({
      where: { id: { in: routedProductIds }, status: 'active' },
      select: {
        id: true,
        name: true,
        stock: true,
        isOutOfStock: true,
        tags: true,
        category: { select: { vertical: true, name: true } }
      },
    });
    const isPharmacyProduct = (prod) => {
      if (!prod) return false;
      const catName = String(prod.category?.name || '').toLowerCase();
      const prodName = String(prod.name || '').toLowerCase();
      const tags = (prod.tags || []).map((t) => String(t).toLowerCase().trim());
      if (tags.some((t) => ['rx_required', 'rx', 'prescription_required', 'rx_optional', 'prescription_optional', 'pharmacy', 'medicine'].includes(t))) {
        return true;
      }
      if (/pharmacy|pharma|medicine|medical|rx|wellness|chemist/.test(catName)) return true;
      return /\b(tablet|tablets|capsule|capsules|syrup|paracetamol|dolo|ointment|inhaler|insulin)\b/i.test(prodName);
    };
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const r of resolved) {
      const product = productMap.get(r.productId);
      if (!product) {
        return res.status(400).json({ error: `Unknown product ID: ${r.productId}` });
      }
      if (product.isOutOfStock || product.stock < r.quantity) {
        return res.status(400).json({ error: `Product "${product.name}" is out of stock or has insufficient units.` });
      }
    }

    // Auto-detect vertical if not passed
    let resolvedVertical = vertical;
    if (!resolvedVertical && products.length > 0) {
      const catV = (products[0].category?.vertical || '').toLowerCase();
      if (catV === 'quick' || catV === 'quick_commerce') {
        resolvedVertical = 'quick';
      } else if (catV === 'services' || catV === 'hvac_service' || catV === 'hvac') {
        resolvedVertical = 'services';
      } else {
        resolvedVertical = 'shop';
      }
    }

    // Check Operating Hours (Midnight Blackout & Friday Prayer Break)
    try {
      const { settings: cachedSettings } = await getCachedRules();
      const opStatus = getPlatformOperatingStatus(cachedSettings);

      const hasQuickItems = resolved.some(r => r.fulfillmentType === 'quick_commerce');
      const hasServiceItems = resolved.some(r => r.fulfillmentType === 'hvac_service');

      const isBlockedVertical = (target) => {
        // Shop India (standard e-commerce, 2-5 days) is 24/7 — only Quick Commerce and Services are paused
        if (target === 'both') return hasQuickItems || hasServiceItems;
        if (target === 'quick') return hasQuickItems;
        if (target === 'services') return hasServiceItems;
        return false;
      };

      if (opStatus.fridayBreak.isActive && isBlockedVertical(opStatus.fridayBreak.verticals)) {
        return res.status(400).json({
          error: `${opStatus.fridayBreak.title}: ${opStatus.fridayBreak.subtitle}. Orders are temporarily paused.`,
          code: 'FRIDAY_PRAYER_BREAK',
          remainingSeconds: opStatus.fridayBreak.remainingSeconds,
        });
      }

      if (opStatus.midnightBlackout.isActive && isBlockedVertical(opStatus.midnightBlackout.verticals)) {
        return res.status(400).json({
          error: `${opStatus.midnightBlackout.title} Orders are temporarily closed for the night.`,
          code: 'MIDNIGHT_BLACKOUT',
          remainingSeconds: opStatus.midnightBlackout.remainingSeconds,
        });
      }

      // Check future scheduled appointment times for Services against operating hours
      const rawSlotNote = String(req.body?.notes || req.body?.items?.[0]?.deliveryTime || '');
      const isScheduledBooking = rawSlotNote.toLowerCase().includes('scheduled') || rawSlotNote.includes(' at ');

      if (isScheduledBooking && (fulfillmentType === 'hvac_service' || resolvedVertical === 'services' || resolvedVertical === 'hvac_service')) {
        const timeMatch = rawSlotNote.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
        if (timeMatch) {
          let h = parseInt(timeMatch[1], 10);
          const m = parseInt(timeMatch[2], 10);
          const p = timeMatch[3].toUpperCase();
          if (p === 'PM' && h < 12) h += 12;
          if (p === 'AM' && h === 12) h = 0;
          const slotMinutes = h * 60 + m;

          // 1. Check Friday Prayer Break
          const isFridayMentioned = rawSlotNote.toLowerCase().includes('fri') || rawSlotNote.toLowerCase().includes('friday');
          if (isFridayMentioned && opStatus.fridayBreak.isEnabled && isBlockedVertical(opStatus.fridayBreak.verticals)) {
            const fStart = (opStatus.fridayBreak.start || '12:00').split(':').map(Number);
            const fEnd = (opStatus.fridayBreak.end || '14:00').split(':').map(Number);
            const fStartMin = fStart[0] * 60 + (fStart[1] || 0);
            const fEndMin = fEnd[0] * 60 + (fEnd[1] || 0);

            if (slotMinutes >= fStartMin && slotMinutes < fEndMin) {
              return res.status(400).json({
                error: `Requested appointment time falls during the Friday Prayer Break (${opStatus.fridayBreak.formattedStart} – ${opStatus.fridayBreak.formattedEnd}). Please choose an alternative arrival time.`,
                code: 'FRIDAY_PRAYER_BREAK'
              });
            }
          }

          // 2. Check Midnight Blackout
          if (opStatus.midnightBlackout.isEnabled && isBlockedVertical(opStatus.midnightBlackout.verticals)) {
            const mStart = (opStatus.midnightBlackout.start || '23:00').split(':').map(Number);
            const mEnd = (opStatus.midnightBlackout.end || '07:00').split(':').map(Number);
            const mStartMin = mStart[0] * 60 + (mStart[1] || 0);
            const mEndMin = mEnd[0] * 60 + (mEnd[1] || 0);

            let inBlackout = false;
            if (mStartMin > mEndMin) {
              inBlackout = slotMinutes >= mStartMin || slotMinutes < mEndMin;
            } else {
              inBlackout = slotMinutes >= mStartMin && slotMinutes < mEndMin;
            }

            if (inBlackout) {
              return res.status(400).json({
                error: `Requested appointment time falls during overnight closed hours (${opStatus.midnightBlackout.formattedStart} – ${opStatus.midnightBlackout.formattedEnd}). Field technicians operate during daytime hours only.`,
                code: 'MIDNIGHT_BLACKOUT'
              });
            }
          }
        }
      }
    } catch (_opErr) {
      // Non-blocking fallback
    }

    // Disallow COD for ShopIndia standard courier delivery
    const isOnlinePayment = paymentMethod === 'razorpay' || paymentMethod === 'online' || paymentMethodId === 'razorpay';
    const isCodPayment = paymentMethod === 'cod' || paymentMethod === 'COD' || paymentMethodId === 'COD';

    if (isCodPayment && (resolvedVertical === 'shop' || resolvedVertical === 'traditional' || resolved.some(r => r.fulfillmentType === 'traditional'))) {
      return res.status(400).json({ error: 'Cash on Delivery is not available for standard ShopIndia courier orders. Please pay online via Razorpay.' });
    }

    // Atomic Razorpay verification — order is recorded only if signature is valid
    if (isOnlinePayment) {
      if (!razorpayPayment || !razorpayPayment.orderId || !razorpayPayment.paymentId || !razorpayPayment.signature) {
        return res.status(400).json({ error: 'Online payment requires completed Razorpay details (orderId, paymentId, signature).' });
      }
      const isValid = verifyPaymentSignature(razorpayPayment.orderId, razorpayPayment.paymentId, razorpayPayment.signature);
      if (!isValid) {
        return res.status(400).json({ error: 'Invalid Razorpay payment signature. Payment verification failed.' });
      }
    }

    // Resolve delivery GPS coordinates & structured address fields from quote context
    const coordsPrecision = authoritativeQuote.deliveryContext.coordsPrecision;
    const isVerifiedDropCoords = Boolean(
      authoritativeQuote.deliveryContext.userLat != null &&
      authoritativeQuote.deliveryContext.userLng != null &&
      coordsPrecision !== 'pincode'
    );
    const orderLat = isVerifiedDropCoords ? authoritativeQuote.deliveryContext.userLat : null;
    const orderLng = isVerifiedDropCoords ? authoritativeQuote.deliveryContext.userLng : null;
    const deliveryAddrObj = authoritativeQuote.deliveryContext.address;
    const branchId = authoritativeQuote.deliveryContext.branchId;
    const deliveryPincode = authoritativeQuote.deliveryContext.deliveryPincode;

    const customerId = resolveCustomerId(req) || (await getGuestCustomer()).id;

    const fulfillmentType = mapType(resolvedVertical);
    const isQuickOrder = fulfillmentType === 'quick_commerce';
    const isServiceOrder = fulfillmentType === 'hvac_service' || resolvedVertical === 'services';
    const itemsList = Array.isArray(items) ? items : [];
    const firstServiceItem = itemsList.find(i => i.deliveryTime || i.specs?.['Scheduled Slot']) || itemsList[0] || null;
    const scheduledSlotInfo = req.body?.notes || firstServiceItem?.deliveryTime || firstServiceItem?.specs?.['Scheduled Slot'] || null;

    // Resolve Customer's stable 4-Digit Master Delivery PIN
    let masterDeliveryPin = '1234';
    const customerRecord = customerId
      ? await prisma.user.findUnique({ where: { id: customerId }, select: { id: true, name: true, phone: true } })
      : null;

    const cleanTenDigitPhone = (raw) => {
      if (!raw) return null;
      const digits = String(raw).replace(/\D/g, '');
      if (digits.length < 10) return null;
      return digits.slice(-10);
    };

    const resolvedDeliveryName =
      String(reqDeliveryName || deliveryAddrObj?.name || customerRecord?.name || '').trim() || null;
    const resolvedDeliveryPhone =
      cleanTenDigitPhone(reqDeliveryPhone) ||
      cleanTenDigitPhone(deliveryAddrObj?.mobile) ||
      cleanTenDigitPhone(customerRecord?.phone) ||
      null;

    if (customerRecord?.phone && customerRecord.phone.replace(/\D/g, '').length >= 4) {
      masterDeliveryPin = customerRecord.phone.replace(/\D/g, '').slice(-4);
    } else if (customerId) {
      let hash = 0;
      for (let i = 0; i < customerId.length; i++) {
        hash = (hash * 31 + customerId.charCodeAt(i)) % 9000;
      }
      masterDeliveryPin = String(1000 + Math.abs(hash));
    }

    // Create split sub-orders inside an atomic stock-checked transaction using authoritative routed groups
    const isMultiStore = authoritativeQuote.routedGroups.length > 1;
    const masterOrderNumber = isMultiStore
      ? 'MST-' + Date.now().toString(36).toUpperCase() + Math.floor(1000 + Math.random() * 9000)
      : null;

    // Pre-fetch vendor records & validate online status before transaction
    const vendorCache = new Map();
    for (const groupData of authoritativeQuote.routedGroups) {
      const gVendorId = groupData.vendorId;
      if (gVendorId && !vendorCache.has(gVendorId)) {
        const vendorRecord = await prisma.vendor.findUnique({
          where: { id: gVendorId },
          select: { id: true, businessName: true, phone: true, street: true, city: true, state: true, pincode: true, lat: true, lng: true, isOnline: true, isActive: true }
        });
        if (vendorRecord?.isOnline === false && groupData.channel === 'quick_commerce') {
          return res.status(400).json({
            error: `Merchant "${vendorRecord.businessName || 'Store'}" is currently offline and not accepting orders. Please try again when the store is open.`
          });
        }
        vendorCache.set(gVendorId, vendorRecord || null);
      }
    }

    const createdOrders = await prisma.$transaction(async (tx) => {
      // Atomic stock decrement (prevents overselling when 2 users buy last unit simultaneously)
      for (const it of resolved) {
        if (it.variantId) {
          const updatedVarStock = await tx.productVariant.updateMany({
            where: { id: it.variantId, stock: { gte: it.quantity } },
            data: { stock: { decrement: it.quantity } },
          });
          if (updatedVarStock.count === 0) {
            throw new Error(`Insufficient stock for "${it.name}". Please refresh your cart.`);
          }
        }
        const updatedStock = await tx.product.updateMany({
          where: {
            id: it.productId,
            stock: { gte: it.quantity },
            isOutOfStock: false,
          },
          data: {
            stock: { decrement: it.quantity },
          },
        });
        if (updatedStock.count === 0) {
          throw new Error(`Insufficient stock for "${it.name}". Please refresh your cart.`);
        }
        await tx.product.updateMany({
          where: { id: it.productId, stock: { lte: 0 } },
          data: { isOutOfStock: true },
        });
      }

      if (authoritativeQuote.appliedCoupon?.id) {
        const claimed = await tx.coupon.updateMany({
          where: {
            id: authoritativeQuote.appliedCoupon.id,
            isActive: true,
            OR: [
              { usageLimit: 0 },
              { usedCount: { lt: authoritativeQuote.appliedCoupon.usageLimit ?? 999999999 } },
            ],
          },
          data: { usedCount: { increment: 1 } },
        });
        if (claimed.count === 0) {
          throw new Error('This coupon has reached its maximum usage limit or is no longer active.');
        }
      }

      const ordersList = [];
      let subOrderIdx = 1;

      for (const groupData of authoritativeQuote.routedGroups) {
        const { channel: groupChannel, vendorId: gVendorId, items: groupItems, totals: groupTotals, parcel, shiprocket } = groupData;
        const groupIsQuickOrder = groupChannel === 'quick_commerce';
        const groupIsServiceOrder = groupChannel === 'hvac_service';
        const gDistKm = groupData.distanceKm || 3.5;
        const vendorRecord = gVendorId ? vendorCache.get(gVendorId) : null;

        const orderNumber = isMultiStore
          ? `${masterOrderNumber}-${subOrderIdx}`
          : ('OD-' + Date.now().toString(36).toUpperCase() + Math.floor(1000 + Math.random() * 9000));

        const deliveryLine1 = deliveryAddrObj?.line1 || reqDeliveryAddress?.line1 || location || '';
        const deliveryLine2 = deliveryAddrObj?.line2 || reqDeliveryAddress?.line2 || null;
        const deliveryCity = deliveryAddrObj?.city || reqDeliveryAddress?.city || null;
        const deliveryState = deliveryAddrObj?.state || reqDeliveryAddress?.state || null;

        const customerShippingFee = Number(groupTotals.deliveryFee || 0);
        const actualDeliveryCost = groupIsServiceOrder
          ? 0
          : groupIsQuickOrder
            ? Math.max(0, Number(groupTotals.totalRiderPayout ?? groupTotals.delivery?.riderPay ?? 0))
            : Math.max(0, Number(groupTotals.delivery?.estimatedCourierCost ?? shiprocket?.rate ?? customerShippingFee));
        const deliverySubsidy = Math.max(0, Math.round((actualDeliveryCost - customerShippingFee) * 100) / 100);
        const isFreeDeliveryFlag = Boolean(groupTotals.delivery?.isFreeDelivery);

        const subOrder = await tx.order.create({
          data: {
            orderNumber,
            masterOrderNumber,
            isSubOrder: isMultiStore,
            customerId,
            vendorId: gVendorId,
            branchId,
            type: groupChannel,
            status: groupIsQuickOrder ? 'confirmed' : 'placed',
            subtotal: groupTotals.subtotal,
            discount: groupTotals.discount || 0,
            couponId: authoritativeQuote.appliedCoupon?.id || null,
            commission: groupTotals.totalAdminCommission,
            shippingFee: customerShippingFee,
            actualDeliveryCost,
            deliverySubsidy,
            isFreeDelivery: isFreeDeliveryFlag,
            platformFee: groupTotals.customerPlatformFee || 0,
            courierCompanyId: shiprocket?.courierCompanyId || null,
            courierName: shiprocket?.courierName || null,
            estimatedDeliveryDays: shiprocket?.estimatedDeliveryDays || null,
            parcelWeightGrams: parcel?.totalWeightGrams || null,
            parcelDimensions: parcel?.dimensionsLabel || null,
            total: groupTotals.finalCustomerTotal,
            paymentMethod: isOnlinePayment ? 'razorpay' : 'COD',
            paymentStatus: isOnlinePayment ? 'paid' : 'pending',
            paymentRef: isOnlinePayment ? razorpayPayment.paymentId : null,
            deliveryName: resolvedDeliveryName,
            deliveryPhone: resolvedDeliveryPhone,
            deliveryLine1,
            deliveryLine2,
            deliveryCity,
            deliveryState,
            deliveryPincode,
            deliveryLat: orderLat,
            deliveryLng: orderLng,
            notes: (() => {
              const sanitizeServiceOrderNotes = (raw) => {
                if (!raw || typeof raw !== 'string') return '';
                const seen = new Set();
                return raw
                  .split('|')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .filter((seg) => !/^(service\s*address|contact|whatsapp)\s*:/i.test(seg))
                  .filter((seg) => {
                    const key = seg.toLowerCase();
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                  })
                  .join(' | ');
              };

              const notesArr = [];
              const seenParts = new Set();
              const addUniqueSegments = (rawStr) => {
                const cleaned = groupIsServiceOrder ? sanitizeServiceOrderNotes(rawStr) : String(rawStr || '').trim();
                if (!cleaned) return;
                for (const seg of cleaned.split('|').map((s) => s.trim()).filter(Boolean)) {
                  const key = seg.toLowerCase();
                  if (!seenParts.has(key)) {
                    seenParts.add(key);
                    notesArr.push(seg);
                  }
                }
              };

              if (scheduledSlotInfo) addUniqueSegments(scheduledSlotInfo);
              if (req.body.notes) addUniqueSegments(req.body.notes);
              const groupHasPharmacyItem = groupIsQuickOrder && groupItems.some((it) => isPharmacyProduct(productMap.get(it.productId)));
              if (req.body.prescriptionUrl && groupHasPharmacyItem) {
                const pDetails = [
                  `Rx Prescription: ${req.body.prescriptionUrl}`,
                  req.body.prescriptionPatient ? `Patient: ${req.body.prescriptionPatient}` : null,
                  req.body.prescriptionAge ? `Age: ${req.body.prescriptionAge}` : null,
                  req.body.prescriptionNotes ? `Rx Note: ${req.body.prescriptionNotes}` : null
                ].filter(Boolean).join(' | ');
                notesArr.push(`[${pDetails}]`);
              }
              return notesArr.join(' | ') || null;
            })(),
            items: {
              create: groupItems.map((it) => ({
                productId: it.productId,
                vendorId: groupIsServiceOrder ? null : it.vendorId,
                variantId: it.variantId || null,
                variantName: it.variantName || null,
                name: it.name,
                price: it.price,
                quantity: it.quantity,
                vendorPrice: it.vendorPrice,
                platformFee: it.commissionAmountPerUnit || 0,
                gatewayFeeShare: it.gatewayFeeShare || 0,
                vendorPaidOut: false
              })),
            },
          },
          include: {
            items: {
              include: {
                product: {
                  include: {
                    images: true
                  }
                }
              }
            }
          },
        });

        ordersList.push({ subOrder, groupChannel, gVendorId, vendorRecord, groupTotals, gDistKm, groupItems });
        subOrderIdx++;
      }

      return ordersList;
    });

    // Post-transaction async dispatches (Quick riders, Services technicians, WebSocket alerts)
    const finalCreatedOrders = [];
    for (const entry of createdOrders) {
      const { subOrder, groupChannel, gVendorId, vendorRecord, groupTotals, gDistKm, groupItems } = entry;
      const groupIsQuickOrder = groupChannel === 'quick_commerce';
      const groupIsServiceOrder = groupChannel === 'hvac_service';

      let dispatchMeta = null;

      // Auto-create Delivery record and broadcast to nearby riders ONLY for Quick Shopping
      if (groupIsQuickOrder && gVendorId && vendorRecord) {
        let pickupLat = vendorRecord.lat ?? null;
        let pickupLng = vendorRecord.lng ?? null;
        if (!isValidCoordPair(pickupLat, pickupLng)) {
          const vendorGeo = await geocodeIndianAddress({
            line1: vendorRecord.street,
            city: vendorRecord.city,
            state: vendorRecord.state,
            pincode: vendorRecord.pincode,
          }).catch(() => null);
          if (vendorGeo) {
            pickupLat = Math.round(vendorGeo.lat * 1000000) / 1000000;
            pickupLng = Math.round(vendorGeo.lng * 1000000) / 1000000;
            prisma.vendor.update({
              where: { id: gVendorId },
              data: { lat: pickupLat, lng: pickupLng },
            }).catch(() => {});
          }
        }
        const dropoffLat = orderLat ?? null;
        const dropoffLng = orderLng ?? null;
        const pickupAddress = [vendorRecord.street, vendorRecord.city, vendorRecord.state, vendorRecord.pincode].filter(Boolean).join(', ') || 'Merchant Store Address';
        const structuredDropParts = [
          deliveryLine1,
          deliveryLine2,
          deliveryAddrObj?.landmark || null,
          deliveryCity,
          deliveryState,
          deliveryPincode,
        ].filter((part) => typeof part === 'string' && part.trim().length > 0);
        const dropoffAddress =
          structuredDropParts.length > 0
            ? structuredDropParts.join(', ')
            : ([location, deliveryPincode].filter(Boolean).join(', ') || 'Customer Delivery Address');
        const riderFee = groupTotals.totalRiderPayout || 30;

        const createdDel = await prisma.delivery.create({
          data: {
            orderId: subOrder.id,
            status: 'broadcasted',
            deliveryFee: riderFee,
            distanceKm: gDistKm,
            deliveryOtp: masterDeliveryPin,
            pickupName: vendorRecord.businessName || 'Merchant Store',
            pickupAddress,
            pickupLat,
            pickupLng,
            pickupPhone: vendorRecord.phone || null,
            dropoffName: customerRecord?.name || 'Customer',
            dropoffAddress,
            dropoffLat,
            dropoffLng,
            dropoffPhone: customerRecord?.phone || '9999999999',
          },
        }).catch(err => {
          console.error('Auto-broadcast delivery error:', err.message);
          return null;
        });

        dispatchMeta = {
          deliveryId: createdDel?.id || null,
          pickupLat,
          pickupLng,
          pickupName: vendorRecord.businessName || 'Merchant Store',
          dropoffAddress,
          deliveryFee: riderFee,
          items: groupItems,
        };
      }

      // Auto-create Delivery record and broadcast to nearby technicians ONLY for Services / HVAC Services
      if (groupIsServiceOrder) {
        const serviceTitle = subOrder.items?.[0]?.name || groupItems?.[0]?.name || 'Technician Service';
        const structuredServiceParts = [
          deliveryLine1,
          deliveryLine2,
          deliveryAddrObj?.landmark || null,
          deliveryCity,
          deliveryState,
          deliveryPincode,
        ].filter((part) => typeof part === 'string' && part.trim().length > 0);
        const serviceAddress =
          structuredServiceParts.length > 0
            ? structuredServiceParts.join(', ')
            : ([location, deliveryPincode].filter(Boolean).join(', ') || 'Customer Service Address');
        const serviceLat = orderLat ?? null;
        const serviceLng = orderLng ?? null;
        const technicianGuaranteedFee = groupTotals.totalRiderPayout > 0 ? groupTotals.totalRiderPayout : (groupItems?.[0]?.vendorPrice || Math.round(subOrder.total * 0.8) || 400);

        const isInstantService = req.body?.bookingMode === 'instant' || (scheduledSlotInfo && scheduledSlotInfo.toLowerCase().includes('instant'));
        const formattedPickupName = isInstantService
          ? `⚡ Instant Match: ${serviceTitle}`
          : `Service: ${serviceTitle}`;
        const formattedPickupAddress = isInstantService
          ? `⚡ INSTANT MATCH (15–30 Min ETA) | Site: ${serviceAddress}`
          : (scheduledSlotInfo ? `🗓️ Scheduled: ${scheduledSlotInfo} | Site: ${serviceAddress}` : `Site: ${serviceAddress}`);

        const createdSvcDel = await prisma.delivery.create({
          data: {
            orderId: subOrder.id,
            status: 'broadcasted',
            deliveryFee: technicianGuaranteedFee,
            distanceKm: gDistKm,
            deliveryOtp: masterDeliveryPin,
            pickupName: formattedPickupName,
            pickupAddress: formattedPickupAddress,
            pickupLat: serviceLat,
            pickupLng: serviceLng,
            pickupPhone: customerRecord?.phone || null,
            dropoffName: customerRecord?.name || 'Customer',
            dropoffAddress: serviceAddress,
            dropoffLat: serviceLat,
            dropoffLng: serviceLng,
            dropoffPhone: customerRecord?.phone || '9999999999',
          },
        }).catch(err => {
          console.error('Auto-broadcast service delivery error:', err.message);
          return null;
        });

        await prisma.serviceJob.create({
          data: {
            orderId: subOrder.id,
            status: isInstantService ? 'dispatched' : 'scheduled',
            notes: scheduledSlotInfo || (isInstantService ? '⚡ Instant Match Service' : 'Scheduled Doorstep Service'),
            originalAmount: subOrder.total,
          }
        }).catch(err => console.error('Auto-create ServiceJob error:', err.message));

        dispatchMeta = {
          deliveryId: createdSvcDel?.id || null,
          pickupLat: serviceLat,
          pickupLng: serviceLng,
          pickupName: formattedPickupName,
          dropoffAddress: serviceAddress,
          deliveryFee: technicianGuaranteedFee,
          items: subOrder.items || groupItems,
        };
      }

      // Traditional Shop India courier orders DO NOT create local Delivery or dispatch riders/technicians.
      try {
        notifyNewOrder(subOrder, dispatchMeta);
      } catch (_wsErr) {
        console.warn('WebSocket notifyNewOrder error:', _wsErr.message);
      }

      finalCreatedOrders.push(subOrder);
    }

    const masterTotal = finalCreatedOrders.reduce((sum, o) => sum + (o.total || 0), 0);

    // If online payment was verified, create PaymentRecord in captured state
    if (isOnlinePayment && razorpayPayment && finalCreatedOrders.length > 0) {
      await prisma.paymentRecord.create({
        data: {
          orderId: finalCreatedOrders[0].id,
          razorpayOrderId: razorpayPayment.orderId,
          razorpayPaymentId: razorpayPayment.paymentId,
          amount: masterTotal,
          currency: 'INR',
          status: 'captured',
        }
      }).catch(err => console.error('Failed to create PaymentRecord on order placement:', err));
    }

    // Save notification to PostgreSQL + external Expo Push + live Socket alert for the customer
    if (customerId && finalCreatedOrders.length > 0) {
      const isQuick = fulfillmentType === 'quick_commerce';
      const isService = fulfillmentType === 'hvac_service';
      const notifOrderRef = masterOrderNumber || finalCreatedOrders[0].orderNumber;
      const placeTitle = isQuick
        ? (isMultiStore ? `Arriving in 10-25 mins! ⚡ (${finalCreatedOrders.length} Stores)` : 'Arriving in 10-15 mins! ⚡')
        : isService
          ? 'Service Booked Successfully 🛠️'
          : 'Order Placed Successfully! 🎉';
      const placeMsg = isMultiStore
        ? `Your multi-store order #${notifOrderRef} has been placed across ${finalCreatedOrders.length} shipments.`
        : isQuick
          ? `Your 10-Min order #${notifOrderRef} is placed and being packed at the dark store.`
          : isService
            ? `Your service appointment #${notifOrderRef} has been booked. Technician will arrive at scheduled time.`
            : `Your E-Commerce order #${notifOrderRef} is confirmed! Courier tracking will update once dispatched.`;

      await prisma.userNotification.create({
        data: {
          userId: customerId,
          category: 'order',
          title: placeTitle,
          message: placeMsg,
          channel: 'IN_APP',
          isRead: false,
          link: `/orders/${finalCreatedOrders[0].id}`,
        }
      }).catch(err => console.error('Failed to create order placement notification', err));

      try {
        const { sendExpoPushToUser } = require('../lib/expoPush');
        const { notifyUserAlert } = require('../lib/socket');
        sendExpoPushToUser(customerId, {
          title: placeTitle,
          body: placeMsg,
          data: { type: 'order_placed', orderId: finalCreatedOrders[0].id, orderNumber: notifOrderRef },
          channelId: 'orders_v2',
          targetPortal: 'customer',
        }).catch(() => {});
        notifyUserAlert({
          userId: customerId,
          title: placeTitle,
          body: placeMsg,
          category: 'order',
          data: { orderId: finalCreatedOrders[0].id, orderNumber: notifOrderRef },
          targetPortal: 'customer',
        });
      } catch (_) {}
    }

    const primaryOrder = finalCreatedOrders[0];
    res.status(201).json({
      id: primaryOrder.id,
      orderNumber: primaryOrder.orderNumber,
      masterOrderNumber: masterOrderNumber || null,
      total: masterTotal,
      status: primaryOrder.status,
      date: new Date(primaryOrder.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
      items: finalCreatedOrders.flatMap(o => o.items.map((it) => ({
        product: {
          id: it.productId,
          title: it.name,
          price: it.price,
          image: it.product && it.product.images && it.product.images.length ? it.product.images[0].url : '',
        },
        quantity: it.quantity,
      }))),
      subOrders: finalCreatedOrders.map(o => ({
        id: o.id,
        orderNumber: o.orderNumber,
        vendorId: o.vendorId,
        total: o.total,
        status: o.status,
        itemCount: o.items.length
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/orders/:id/cancel — cancel order */
router.post('/:id/cancel', customerAuth, async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, customerId: req.user.userId },
      include: { items: true, shiprocketShipment: true, delivery: true },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (!['placed', 'pending', 'confirmed', 'processing', 'packing'].includes(order.status)) {
      return res.status(400).json({ error: 'Order can no longer be cancelled.' });
    }
    await prisma.order.update({ where: { id: order.id }, data: { status: 'cancelled' } });
    if (order.delivery) {
      await prisma.delivery.update({
        where: { id: order.delivery.id },
        data: { status: 'cancelled' },
      }).catch(() => {});
    }
    await Promise.all(order.items.map(async (it) => {
      if (it.variantId) {
        await prisma.productVariant.updateMany({
          where: { id: it.variantId },
          data: { stock: { increment: it.quantity } },
        }).catch(() => {});
      }
      return prisma.product.updateMany({
        where: { id: it.productId },
        data: { stock: { increment: it.quantity }, isOutOfStock: false }
      });
    }));
    if (order.shiprocketShipment?.shiprocketOrderId) {
      await prisma.shiprocketShipment.update({
        where: { id: order.shiprocketShipment.id },
        data: { currentStatus: 'CANCELLED' },
      }).catch(() => {});
      cancelShiprocketOrder([order.shiprocketShipment.shiprocketOrderId]).catch(() => {});
    }
    try {
      notifyOrderStatus(order.id, 'cancelled', {
        deliveryId: order.delivery?.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        vendorId: order.vendorId,
        branchId: order.branchId,
        riderProfileId: order.delivery?.riderProfileId,
        title: `Order #${order.orderNumber} Cancelled`,
        body: `Your order #${order.orderNumber} has been cancelled successfully.`,
        notifyRider: Boolean(order.delivery?.riderProfileId),
        riderTitle: `Order Cancelled by Customer #${order.orderNumber}`,
        riderBody: `Customer cancelled order #${order.orderNumber}. Trip removed from active roster.`,
      });
    } catch (_) {}
    res.json({ ok: true, status: 'cancelled' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PUT /api/orders/:id/status — update order status (e.g. for returns/exchanges) */
router.put('/:id/status', customerAuth, async (req, res) => {
  try {
    const { status } = req.body;
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, customerId: req.user.userId },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    await prisma.order.update({ where: { id: order.id }, data: { status } });
    res.json({ ok: true, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const _deliveryLookupCache = new Map();
const _riderDbWriteAt = new Map();
const DELIVERY_CACHE_TTL_MS = 120 * 1000;
const RIDER_DB_WRITE_THROTTLE_MS = 25 * 1000;

/**
 * POST /api/orders/:id/location
 * Receives foreground/background GPS coordinates from Rider/Technician and broadcasts live.
 */
router.post('/:id/location', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Authentication required.' });

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET || 'shopindia_dev_secret');
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }

    if (!['rider', 'vendor', 'super_admin', 'regional_admin'].includes(decoded.role)) {
      return res.status(403).json({ error: 'Only authorized delivery partners can push location.' });
    }

    const { lat, lon, lng, heading = 0, bearing, speed = 0, stage } = req.body || {};
    const numLat = parseFloat(lat);
    const numLon = parseFloat(lon ?? lng);
    if (isNaN(numLat) || isNaN(numLon)) {
      return res.status(400).json({ error: 'Valid lat and lon coordinates are required.' });
    }

    const numHeading = parseFloat(heading ?? bearing ?? 0) || 0;
    const numSpeed = parseFloat(speed ?? 0) || 0;
    const paramId = req.params.id;
    const now = Date.now();

    let delivery = null;
    const cached = _deliveryLookupCache.get(paramId);
    if (cached && cached.expiresAt > now) {
      delivery = cached.delivery;
    } else {
      delivery = await prisma.delivery.findFirst({
        where: { OR: [{ orderId: paramId }, { id: paramId }] },
        select: { id: true, orderId: true, riderProfileId: true, status: true },
      });
      if (_deliveryLookupCache.size > 2000) _deliveryLookupCache.clear();
      _deliveryLookupCache.set(paramId, { delivery, expiresAt: now + DELIVERY_CACHE_TTL_MS });
    }

    const targetOrderId = delivery?.orderId || paramId;

    if (delivery?.riderProfileId) {
      const lastWrite = _riderDbWriteAt.get(delivery.riderProfileId) || 0;
      if (now - lastWrite >= RIDER_DB_WRITE_THROTTLE_MS) {
        if (_riderDbWriteAt.size > 2000) _riderDbWriteAt.clear();
        _riderDbWriteAt.set(delivery.riderProfileId, now);
        prisma.riderProfile
          .update({
            where: { id: delivery.riderProfileId },
            data: { currentLat: numLat, currentLng: numLon },
          })
          .catch(() => {});
      }
    }

    const payload = broadcastCaptainLocation({
      orderId: targetOrderId,
      deliveryId: delivery?.id,
      lat: numLat,
      lon: numLon,
      heading: numHeading,
      speed: numSpeed,
      stage: stage || delivery?.status,
    });

    res.json({ success: true, location: payload, ...payload });
  } catch (err) {
    console.error('[OrdersLocation] POST error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;