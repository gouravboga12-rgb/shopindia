const express = require('express');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const { recordVendorCredit } = require('../../lib/ledger');
const { settleTraditionalOrderDelivery } = require('../../lib/settlement');
const { cancelShiprocketOrder, generateShiprocketLabel } = require('../../lib/shiprocket');
const { geocodeIndianAddress } = require('../../lib/geocode');
const { isValidCoordPair } = require('../../lib/riderEligibility');

const router = express.Router();
router.use(verifyToken, requireRole('vendor'));

const VENDOR_STATUSES = ['placed', 'confirmed', 'packing', 'ready_to_ship', 'shipped', 'delivered', 'cancelled'];

/** GET /api/vendor/orders — FR-02.3: Vendor's orders */
router.get('/', async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const where = { vendorId: req.user.vendorId };
    if (status) where.status = status;

    const pageNum = Number(page);
    const limitNum = Number(limit);

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, email: true, phone: true } },
          vendor: { select: { id: true, businessName: true, phone: true, email: true, street: true, city: true, state: true, pincode: true, gstNumber: true } },
          delivery: {
            include: {
              riderProfile: {
                include: {
                  user: { select: { id: true, name: true, phone: true, avatar: true } },
                },
              },
            },
          },
          shiprocketShipment: true,
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  brand: true,
                  basePrice: true,
                  mrp: true,
                  stock: true,
                  tags: true,
                  category: { select: { name: true } },
                  images: { select: { url: true }, take: 1 },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.order.count({ where }),
    ]);
    res.json({ orders, total, page: pageNum, pages: Math.ceil(total / limitNum) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** GET /api/vendor/orders/:id */
router.get('/:id', async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: {
        customer: { select: { name: true, email: true, phone: true } },
        items: { include: { product: true } },
      },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json(order);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** PATCH /api/vendor/orders/:id/status — FR-02.3: Process/pack/update */
router.patch('/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    if (!VENDOR_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${VENDOR_STATUSES.join(', ')}` });
    }
    const existing = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
    });
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    let order;
    if (status === 'delivered' && existing.status !== 'delivered') {
      if (existing.type === 'traditional') {
        const settled = await settleTraditionalOrderDelivery(existing.id);
        order = settled.order;
      } else {
        // Quick Commerce / Service Jobs wallet settlement
        const vendor = await prisma.vendor.findUnique({ where: { id: req.user.vendorId } });
        const commRateRaw = Number(vendor?.commissionRate) || 10;
        const commRate = commRateRaw > 1 ? commRateRaw / 100 : commRateRaw;
        const commission = parseFloat(((existing.total || 0) * commRate).toFixed(2));
        const netEarnings = parseFloat(((existing.total || 0) - commission).toFixed(2));

        await prisma.$transaction(async (tx) => {
          order = await tx.order.update({
            where: { id: req.params.id },
            data: {
              status: 'delivered',
              paymentStatus: 'paid',
              commission,
            },
            include: { items: true },
          });

          await tx.vendor.update({
            where: { id: req.user.vendorId },
            data: {
              walletBalance: { increment: netEarnings },
            },
          });

          // Mark all items as paid out
          await tx.orderItem.updateMany({
            where: { orderId: req.params.id },
            data: { vendorPaidOut: true },
          });

          // Write immutable ledger entries (VENDOR_CREDIT + PLATFORM_FEE)
          await recordVendorCredit(tx, {
            orderId: req.params.id,
            vendorId: req.user.vendorId,
            vendorAmount: netEarnings,
            commission,
            orderTotal: existing.total || 0,
          });
        });
      }
    } else {
      order = await prisma.order.update({
        where: { id: req.params.id },
        data: { status },
        include: { items: true },
      });
    }

    if (existing.customerId) {
      let title = `Order Update: ${status.toUpperCase()}`;
      let message = `Your order #${existing.orderNumber} status has been updated to ${status}.`;

      if (status === 'confirmed') {
        title = existing.type === 'traditional' ? 'Order Confirmed by Seller 🏪' : 'Order Confirmed! 🎉';
        message = existing.type === 'traditional' 
          ? `Your order #${existing.orderNumber} has been verified and seller is preparing your package.`
          : `Your order #${existing.orderNumber} is confirmed by the merchant.`;
      } else if (status === 'packing' || status === 'ready_to_ship') {
        title = existing.type === 'quick_commerce' ? 'Packing your 10-Min Order 🛍️' : existing.type === 'traditional' ? 'Package Boxed & Ready 📦' : 'Items Packed & Ready 📦';
        message = existing.type === 'traditional'
          ? `Your order #${existing.orderNumber} is packed and ready for courier pickup.`
          : `Your order #${existing.orderNumber} is packed and ready for delivery.`;
      } else if (status === 'shipped') {
        title = existing.type === 'quick_commerce' ? 'Rider On The Way! ⚡🛵' : 'Package Shipped & In Transit 🚚';
        message = existing.type === 'traditional'
          ? `Your order #${existing.orderNumber} has been dispatched via courier service.`
          : `Your order #${existing.orderNumber} has been dispatched and is on the way!`;
      } else if (status === 'delivered') {
        title = existing.type === 'traditional' ? 'Package Delivered! 🎁' : 'Order Delivered! 🥳';
        message = existing.type === 'traditional'
          ? `Package #${existing.orderNumber} was delivered to your address. Enjoy your purchase!`
          : `Order #${existing.orderNumber} was delivered. Enjoy your items!`;
      }

      await prisma.userNotification.create({
        data: {
          userId: existing.customerId,
          category: 'order',
          title,
          message,
          channel: 'in_app',
          isRead: false,
          link: `/orders/${existing.id}`,
        }
      }).catch(err => console.error('Failed to notify customer from vendor update', err));

      try {
        const { notifyOrderStatus } = require('../../lib/socket');
        notifyOrderStatus(order.id, status, {
          customerId: existing.customerId,
          vendorId: existing.vendorId,
          branchId: existing.branchId,
          orderNumber: existing.orderNumber,
          title,
          body: message,
          skipDb: true,
        });
      } catch (_) {}
    }

    res.json(order);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** DELETE /api/vendor/orders/:id — Delete order permanently from entire platform */
router.delete('/:id', async (req, res) => {
  try {
    const existing = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
    });
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    const orderId = req.params.id;

    await prisma.$transaction(async (tx) => {
      // Revert vendor wallet balance if order was delivered & credited (Vendor Net: 100% of vendor items price)
      if (existing.status === 'delivered') {
        const orderItems = await tx.orderItem.findMany({ where: { orderId } });
        const vendorEarningsToRevert = orderItems.reduce(
          (sum, it) => sum + ((it.price || 0) * (it.quantity || 1)),
          0
        ) || (existing.total || 0);

        const vendor = await tx.vendor.findUnique({ where: { id: req.user.vendorId } });
        if (vendor && vendorEarningsToRevert > 0) {
          await tx.vendor.update({
            where: { id: req.user.vendorId },
            data: { walletBalance: Math.max(0, (vendor.walletBalance || 0) - vendorEarningsToRevert) },
          });
        }
      }

      // Revert rider wallet balance if order was delivered by a rider
      const linkedDelivery = await tx.delivery.findFirst({ where: { orderId } });
      if (linkedDelivery && linkedDelivery.riderProfileId && existing.status === 'delivered') {
        const fee = linkedDelivery.deliveryFee || 20;
        const wasCash = existing.paymentMethod === 'COD' || existing.paymentMethod === 'cash';
        const orderCash = Number(existing.total) || 0;
        const netChange = wasCash && orderCash > 0 ? (fee - orderCash) : fee;

        await tx.riderProfile.update({
          where: { id: linkedDelivery.riderProfileId },
          data: {
            walletBalance: { decrement: netChange },
            totalDeliveries: { decrement: 1 },
            ...(wasCash && orderCash > 0 ? { codCashFloat: { decrement: orderCash } } : {}),
          },
        }).catch(() => {});
      }

      // Purge related ledger and transaction rows so deleted order completely disappears from wallet history
      await tx.ledgerEntry.deleteMany({ where: { orderId } }).catch(() => {});
      await tx.transaction.deleteMany({ where: { orderId } }).catch(() => {});
      await tx.ticket.updateMany({ where: { orderId }, data: { orderId: null } });

      // 2. Detach review references from order items
      const orderItems = await tx.orderItem.findMany({ where: { orderId }, select: { id: true } });
      const orderItemIds = orderItems.map(i => i.id);
      if (orderItemIds.length > 0) {
        await tx.review.updateMany({ where: { orderItemId: { in: orderItemIds } }, data: { orderItemId: null } });
      }

      // 3. Delete dependent records
      await tx.shiprocketShipment.deleteMany({ where: { orderId } });
      await tx.delivery.deleteMany({ where: { orderId } });
      await tx.paymentRecord.deleteMany({ where: { orderId } });
      await tx.serviceJob.deleteMany({ where: { orderId } });

      // 4. Delete items and finally the order
      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.order.delete({ where: { id: orderId } });
    });

    res.json({ success: true, message: 'Order deleted successfully.' });
  } catch (err) {
    console.error('Vendor order delete error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/vendor/orders/:id/broadcast — Broadcast order to nearby riders */
router.post('/:id/broadcast', async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: {
        vendor: true,
        items: true,
        delivery: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    // Generate random 4-digit OTP for completion
    const otp = Math.floor(1000 + Math.random() * 9000).toString();

    const shipping = order.shippingAddress || {};
    let pickupLat = order.vendor.lat ?? null;
    let pickupLng = order.vendor.lng ?? null;
    if (!isValidCoordPair(pickupLat, pickupLng)) {
      const vendorGeo = await geocodeIndianAddress({
        line1: order.vendor.street,
        city: order.vendor.city,
        state: order.vendor.state,
        pincode: order.vendor.pincode,
      }).catch(() => null);
      if (vendorGeo) {
        pickupLat = Math.round(vendorGeo.lat * 1000000) / 1000000;
        pickupLng = Math.round(vendorGeo.lng * 1000000) / 1000000;
        prisma.vendor.update({
          where: { id: order.vendor.id },
          data: { lat: pickupLat, lng: pickupLng },
        }).catch(() => {});
      }
    }

    // Build clean dropoff address without empty comma patterns
    const rawParts = [
      order.deliveryLine1,
      order.deliveryLine2,
      order.deliveryCity,
      order.deliveryState,
      order.deliveryPincode
    ];
    const validParts = rawParts.filter(p => typeof p === 'string' && p.trim() && p.trim() !== ',');
    let dropoffAddress = validParts.length > 0 ? validParts.join(', ') : '';

    if (!dropoffAddress && shipping) {
      if (typeof shipping === 'string' && shipping.trim() && shipping.trim() !== ',') {
        dropoffAddress = shipping.trim();
      } else if (typeof shipping === 'object') {
        const shipParts = [shipping.street, shipping.city, shipping.state, shipping.pincode]
          .filter(p => typeof p === 'string' && p.trim() && p.trim() !== ',');
        dropoffAddress = shipParts.join(', ');
      }
    }
    if (!dropoffAddress || dropoffAddress.replace(/[,\s]/g, '').length === 0) {
      dropoffAddress = 'Customer Doorstep, Dilsukhnagar, Hyderabad';
    }

    // Dropoff coordinates: use exact customer GPS pin from order if present, else geocode address once
    let dropoffLat = order.deliveryLat ?? null;
    let dropoffLng = order.deliveryLng ?? null;
    if (dropoffLat == null || dropoffLng == null) {
      const geo = await geocodeIndianAddress({
        addressLine: dropoffAddress,
        line1: order.deliveryLine1,
        line2: order.deliveryLine2,
        city: order.deliveryCity,
        state: order.deliveryState,
        pincode: order.deliveryPincode,
      }).catch(() => null);
      if (geo) {
        dropoffLat = geo.lat;
        dropoffLng = geo.lng;
        prisma.order
          .update({
            where: { id: order.id },
            data: { deliveryLat: dropoffLat, deliveryLng: dropoffLng },
          })
          .catch(() => {});
      }
    }

    const pickupAddress = [order.vendor.street, order.vendor.city, order.vendor.state, order.vendor.pincode]
      .filter(p => typeof p === 'string' && p.trim() && p.trim() !== ',')
      .join(', ') || 'Merchant Store Address';

    // Calculate accurate dynamic distance between store and customer doorstep
    let calculatedDist = 3.5;
    if (pickupLat && pickupLng && dropoffLat && dropoffLng) {
      const R = 6371;
      const dLat = ((dropoffLat - pickupLat) * Math.PI) / 180;
      const dLon = ((dropoffLng - pickupLng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((pickupLat * Math.PI) / 180) *
          Math.cos((dropoffLat * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      calculatedDist = Math.max(0.5, Math.round(R * c * 10) / 10);
    }

    // Calculate delivery fee (base ₹50 + ₹10/km or fixed ₹60)
    const deliveryFee = 60;

    const delivery = await prisma.delivery.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        status: 'broadcasted',
        deliveryFee,
        distanceKm: calculatedDist,
        deliveryOtp: otp,
        pickupName: order.vendor.businessName || 'Merchant Store',
        pickupAddress,
        pickupPhone: order.vendor.phone,
        pickupLat,
        pickupLng,
        dropoffName: (shipping && shipping.name) || order.customer?.name || 'Customer',
        dropoffAddress,
        dropoffPhone: (shipping && shipping.phone) || order.customer?.phone,
        dropoffLat,
        dropoffLng,
      },
      update: {
        status: 'broadcasted',
        riderProfileId: null,
        deliveryOtp: otp,
        distanceKm: calculatedDist,
        assignedAt: null,
        pickupLat,
        pickupLng,
        dropoffLat,
        dropoffLng,
        pickupAddress,
        dropoffAddress,
      },
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'packing' },
    });

    try {
      const { getIo } = require('../../lib/socket');
      const { pushRideBroadcastToNearbyRiders } = require('../../lib/expoPush');
      const io = getIo();
      if (io) {
        io.to('panel:rider:radar').emit('radar:new_dispatch', {
          deliveryId: delivery.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          type: order.type,
          total: order.total,
        });
      }
      pushRideBroadcastToNearbyRiders({
        orderId: order.id,
        deliveryId: delivery.id,
        orderNumber: order.orderNumber,
        type: order.type || 'quick_commerce',
        total: order.total,
        deliveryFee,
        pickupName: delivery.pickupName,
        dropoffAddress: delivery.dropoffAddress,
        pickupLat,
        pickupLng,
      }).catch(() => {});
    } catch (_) {}

    res.json({
      success: true,
      message: 'Order broadcasted to active nearby riders!',
      delivery,
    });
  } catch (err) {
    console.error('Broadcast order error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/vendor/orders/:id/handover — Vendor confirms physical package handover to rider */
router.post('/:id/handover', async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: { delivery: true },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (!order.delivery) return res.status(400).json({ error: 'No delivery assigned to this order.' });

    const now = new Date();
    await prisma.$transaction([
      prisma.delivery.update({
        where: { id: order.delivery.id },
        data: {
          vendorHandoverAt: now,
          pickedUpAt: now,
          status: 'picked_up',
        },
      }),
      prisma.order.update({
        where: { id: order.id },
        data: { status: 'in_transit' },
      }),
    ]);

    // Real-time WebSocket broadcast to Rider, Customer, and Admin panels
    try {
      const { notifyOrderStatus, getIo, emitDeliveryStageChange } = require('../../lib/socket');
      emitDeliveryStageChange(order.delivery.id, {
        stage: 'picked_up',
        vendorHandoverAt: now.toISOString(),
      });
      const io = getIo();
      if (io) {
        io.to(`delivery:${order.delivery.id}`).emit('delivery:handover_confirmed', {
          orderId: order.id,
          deliveryId: order.delivery.id,
          vendorHandoverAt: now.toISOString(),
        });
        if (order.delivery.riderProfileId) {
          io.to(`panel:rider:${order.delivery.riderProfileId}`).emit('delivery:handover_confirmed', {
            orderId: order.id,
            deliveryId: order.delivery.id,
            vendorHandoverAt: now.toISOString(),
          });
        }
      }
      notifyOrderStatus(order.id, 'in_transit', {
        deliveryId: order.delivery.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        vendorId: order.vendorId,
        branchId: order.branchId,
        riderProfileId: order.delivery.riderProfileId,
        title: 'Order Picked Up — On The Way! ⚡🛵',
        body: `Store handed over order #${order.orderNumber} to your Captain. Track live on the map!`,
        notifyRider: true,
        riderTitle: 'Handover Confirmed! 📦',
        riderBody: `Store confirmed handover for order #${order.orderNumber}. Head to customer address.`,
      });
    } catch (wsErr) {
      console.error('[Handover WS Error]:', wsErr.message);
    }

    res.json({
      success: true,
      message: 'Handover confirmed! Order verified and cleared for delivery.',
      vendorHandoverAt: now.toISOString(),
    });
  } catch (err) {
    console.error('Handover order error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/vendor/orders/:id/cancel — Vendor cancels order with mandatory reason */
router.post('/:id/cancel', async (req, res) => {
  try {
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Cancellation reason is strictly mandatory.' });
    }

    const order = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: { items: true, delivery: true, shiprocketShipment: true },
    });

    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.status === 'delivered') {
      return res.status(400).json({ error: 'Delivered orders cannot be cancelled.' });
    }
    if (order.status === 'in_transit' && order.type === 'quick_commerce' && order.delivery?.status === 'picked_up') {
      return res.status(400).json({ error: 'Order has already been handed over to rider and is in transit.' });
    }

    await prisma.$transaction(async (tx) => {
      // 1. Update order status and record reason
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'cancelled',
          refundReason: reason.trim(),
        },
      });

      // 2. Restock items
      for (const it of order.items) {
        if (it.productId) {
          await tx.product.update({
            where: { id: it.productId },
            data: {
              stock: { increment: it.quantity },
              isOutOfStock: false,
            },
          }).catch(() => {});
        }
      }

      // 3. If quick commerce delivery was scheduled, cancel delivery
      if (order.delivery) {
        await tx.delivery.update({
          where: { id: order.delivery.id },
          data: { status: 'cancelled' },
        }).catch(() => {});
      }

      // 4. If Shiprocket shipment exists, mark cancelled locally
      if (order.shiprocketShipment) {
        await tx.shiprocketShipment.update({
          where: { id: order.shiprocketShipment.id },
          data: { currentStatus: 'CANCELLED' },
        }).catch(() => {});
      }
    });

    // Cancel pickup on Shiprocket if booked
    if (order.shiprocketShipment?.shiprocketOrderId) {
      cancelShiprocketOrder([order.shiprocketShipment.shiprocketOrderId]).catch(() => {});
    }

    // 4. Notify customer & any assigned rider
    const isPrepaid = order.paymentStatus === 'paid';
    const refundMsg = isPrepaid ? ' Your refund will be processed back to your original payment method in 3–5 working days.' : '';
    const cancelTitle = `Order #${order.orderNumber} Cancelled by Store`;
    const cancelMsg = `The store cancelled your order. Reason: "${reason.trim()}".${refundMsg}`;

    if (order.customerId) {
      await prisma.userNotification.create({
        data: {
          userId: order.customerId,
          category: 'order',
          title: cancelTitle,
          message: cancelMsg,
          channel: 'in_app',
          isRead: false,
          link: `/orders/${order.id}`,
        },
      }).catch(() => {});
    }

    try {
      const { notifyOrderStatus } = require('../../lib/socket');
      notifyOrderStatus(order.id, 'cancelled', {
        deliveryId: order.delivery?.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        vendorId: order.vendorId,
        branchId: order.branchId,
        riderProfileId: order.delivery?.riderProfileId,
        title: cancelTitle,
        body: cancelMsg,
        skipDb: true,
        notifyRider: Boolean(order.delivery?.riderProfileId),
        riderTitle: `Trip Cancelled #${order.orderNumber}`,
        riderBody: `Store cancelled order #${order.orderNumber}. Reason: "${reason.trim()}".`,
      });
    } catch (_) {}

    res.json({
      success: true,
      message: 'Order cancelled successfully. Customer has been notified with the reason, and inventory has been restocked.',
    });
  } catch (err) {
    console.error('Vendor cancel order error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/vendor/orders/:id/shipping-label — live 4x6 label data + Shiprocket PDF URL */
router.get('/:id/shipping-label', async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: {
        customer: { select: { name: true, phone: true } },
        vendor: { select: { businessName: true, street: true, city: true, state: true, pincode: true, phone: true, gstNumber: true } },
        items: true,
        shiprocketShipment: true,
      },
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    let labelUrl = order.shiprocketShipment?.labelUrl || null;
    if (!labelUrl && order.shiprocketShipment?.shipmentId) {
      const gen = await generateShiprocketLabel(order.shiprocketShipment.shipmentId).catch(() => null);
      if (gen?.labelUrl) {
        labelUrl = gen.labelUrl;
        await prisma.shiprocketShipment.update({
          where: { id: order.shiprocketShipment.id },
          data: { labelUrl },
        }).catch(() => {});
      }
    }

    res.json({
      success: true,
      label: {
        orderNumber: order.orderNumber,
        createdAt: order.createdAt,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        total: order.total,
        awbCode: order.shiprocketShipment?.awbCode || null,
        courierName: order.shiprocketShipment?.courierName || order.courierName || null,
        parcelWeightGrams: order.parcelWeightGrams || null,
        parcelDimensions: order.parcelDimensions || null,
        labelUrl,
        vendor: order.vendor || { businessName: 'ShopIndia Partner' },
        customer: {
          name: order.deliveryName || order.customer?.name || 'Customer',
          phone: order.deliveryPhone || order.customer?.phone || null,
          line1: order.deliveryLine1 || null,
          line2: order.deliveryLine2 || null,
          landmark: order.deliveryLandmark || null,
          city: order.deliveryCity || null,
          state: order.deliveryState || null,
          pincode: order.deliveryPincode || null,
        },
        items: (order.items || []).map((it) => ({
          name: it.name,
          variantName: it.variantName || null,
          quantity: it.quantity,
        })),
      },
    });
  } catch (err) {
    console.error('Shipping label error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

