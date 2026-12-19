const express = require('express');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const {
  createShiprocketOrder,
  trackAwb,
  getShiprocketStatus,
  getShiprocketRates,
  computeParcelDimensions,
} = require('../../lib/shiprocket');
const { settleTraditionalOrderDelivery } = require('../../lib/settlement');

const router = express.Router();

/**
 * GET /api/shiprocket/status
 * Exposes Shiprocket live vs sandbox estimator configuration status (non-sensitive)
 */
router.get('/status', (req, res) => {
  res.json({ success: true, ...getShiprocketStatus() });
});

/**
 * POST /api/shiprocket/check-rate
 * Public rate check for single product / pincode estimator
 */
router.post('/check-rate', async (req, res) => {
  try {
    const {
      productId,
      pickupPincode,
      deliveryPincode,
      weightGrams,
      lengthCm,
      breadthCm,
      heightCm,
      quantity = 1,
      declaredValue,
    } = req.body || {};

    let pickupPin = pickupPincode;
    let items = [
      {
        weightGrams: Number(weightGrams) || 500,
        lengthCm: Number(lengthCm) || 15,
        breadthCm: Number(breadthCm) || 15,
        heightCm: Number(heightCm) || 10,
        quantity: Number(quantity) || 1,
      },
    ];
    let val = declaredValue || 500;

    if (productId) {
      const prod = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          weightGrams: true,
          lengthCm: true,
          breadthCm: true,
          heightCm: true,
          vendorPrice: true,
          basePrice: true,
          vendor: { select: { pincode: true, city: true, businessName: true } },
        },
      });
      if (prod) {
        pickupPin = pickupPin || prod.vendor?.pincode;
        items = [
          {
            weightGrams: prod.weightGrams || 500,
            lengthCm: prod.lengthCm || 15,
            breadthCm: prod.breadthCm || 15,
            heightCm: prod.heightCm || 10,
            quantity: Number(quantity) || 1,
          },
        ];
        val = (prod.vendorPrice || prod.basePrice || 500) * (Number(quantity) || 1);
      }
    }

    const parcel = computeParcelDimensions(items);
    const rateResult = await getShiprocketRates({
      pickupPincode: pickupPin,
      deliveryPincode,
      weightKg: parcel.weightKg,
      lengthCm: parcel.lengthCm,
      breadthCm: parcel.breadthCm,
      heightCm: parcel.heightCm,
      declaredValue: val,
      cod: 0,
    });

    res.json({
      success: true,
      pickupPincode: pickupPin,
      deliveryPincode,
      parcel,
      ...rateResult,
    });
  } catch (err) {
    console.error('Shiprocket check-rate error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/shiprocket/create-shipment
 * Initiated by vendor or admin to book 3PL shipping for a traditional order
 */
router.post('/create-shipment', verifyToken, async (req, res) => {
  try {
    const allowedRoles = new Set(['vendor', 'super_admin', 'regional_admin', 'branch_manager']);
    if (!req.user?.role || !allowedRoles.has(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient permissions to create shipments.' });
    }

    const { orderId } = req.body;
    if (!orderId) {
      return res.status(400).json({ error: 'Order ID is required.' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: {
          include: {
            product: {
              select: {
                weightGrams: true,
                lengthCm: true,
                breadthCm: true,
                heightCm: true,
              },
            },
          },
        },
        vendor: true,
        customer: { select: { id: true, name: true, phone: true, email: true } },
        shiprocketShipment: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    // Strict vendor isolation: vendors may only book shipments for their own orders
    if (req.user.role === 'vendor' && order.vendorId !== req.user.vendorId) {
      return res.status(403).json({ error: 'Forbidden: you can only create shipments for your own store orders.' });
    }

    if (order.shiprocketShipment?.awbCode) {
      return res.json({
        success: true,
        message: 'Shipment already booked.',
        shipment: order.shiprocketShipment,
      });
    }

    // Call Shiprocket integration with actual parcel weight & dimensions
    const shiprocketResult = await createShiprocketOrder({
      order,
      vendor: order.vendor,
    });

    // Save or update ShiprocketShipment in DB
    const shipment = await prisma.shiprocketShipment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        vendorId: order.vendorId,
        shipmentId: shiprocketResult.shipmentId,
        shiprocketOrderId: shiprocketResult.shiprocketOrderId,
        awbCode: shiprocketResult.awbCode,
        courierName: shiprocketResult.courierName,
        labelUrl: shiprocketResult.labelUrl,
        manifestUrl: shiprocketResult.manifestUrl,
        trackingUrl: shiprocketResult.trackingUrl,
        currentStatus: shiprocketResult.currentStatus || 'AWB_ASSIGNED',
        pickupScheduledDate: new Date(),
      },
      update: {
        shipmentId: shiprocketResult.shipmentId,
        shiprocketOrderId: shiprocketResult.shiprocketOrderId,
        awbCode: shiprocketResult.awbCode,
        courierName: shiprocketResult.courierName,
        labelUrl: shiprocketResult.labelUrl,
        trackingUrl: shiprocketResult.trackingUrl,
        currentStatus: shiprocketResult.currentStatus || 'AWB_ASSIGNED',
      },
    });

    // Update order status to shipped and record actual courier name
    await prisma.order.update({
      where: { id: order.id },
      data: {
        status: 'shipped',
        courierName: shiprocketResult.courierName || order.courierName,
      },
    });

    res.status(201).json({
      success: true,
      message: `Shipment booked successfully with ${shiprocketResult.courierName}! AWB: ${shiprocketResult.awbCode || 'Generated'}`,
      shipment,
    });
  } catch (err) {
    console.error('Create Shiprocket shipment error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/shiprocket/track/:awb
 * Live courier tracking timeline
 */
router.get('/track/:awb', async (req, res) => {
  try {
    const { awb } = req.params;
    const trackingData = await trackAwb(awb);
    res.json({ tracking: trackingData });
  } catch (err) {
    console.error('Shiprocket track error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/shiprocket/webhook
 * Receives live tracking webhooks from Shiprocket & settles vendor wallet on DELIVERED
 */
router.post('/webhook', async (req, res) => {
  try {
    const { awb, current_status, courier_name } = req.body || {};
    if (awb) {
      await prisma.shiprocketShipment.updateMany({
        where: { awbCode: awb },
        data: {
          currentStatus: current_status || 'IN_TRANSIT',
          ...(courier_name ? { courierName: courier_name } : {}),
        },
      });

      const normStatus = String(current_status || '').toUpperCase().trim();
      const shipment = await prisma.shiprocketShipment.findFirst({ where: { awbCode: awb } });

      if (shipment?.orderId) {
        if (normStatus === 'DELIVERED') {
          await settleTraditionalOrderDelivery(shipment.orderId);
        } else if (normStatus === 'IN TRANSIT' || normStatus === 'OUT FOR DELIVERY' || normStatus === 'PICKED UP') {
          await prisma.order.updateMany({
            where: { id: shipment.orderId, status: { notIn: ['delivered', 'cancelled', 'returned'] } },
            data: { status: 'in_transit' },
          });
        } else if (normStatus === 'RTO DELIVERED' || normStatus === 'CANCELED' || normStatus === 'CANCELLED') {
          await prisma.order.updateMany({
            where: { id: shipment.orderId, status: { not: 'delivered' } },
            data: { status: normStatus === 'RTO DELIVERED' ? 'returned' : 'cancelled' },
          });
        }
      }
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Shiprocket webhook error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
