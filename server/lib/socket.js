const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'shopindia_dev_secret';

let io = null;
const activeLocations = new Map(); // deliveryId -> { lat, lng, bearing, speed, updatedAt }
const lastDbSync = new Map(); // deliveryId -> timestamp

function initSocket(server) {
  io = new Server(server, {
    cors: {
      origin: [
        process.env.FRONTEND_URL || 'http://localhost:5173',
        'http://localhost:5173',
        'http://localhost:3000',
        'https://shopindia-three.vercel.app',
        'https://shopindia.co.in',
        'https://www.shopindia.co.in',
        'https://api.shopindia.co.in',
      ],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    const rawToken = socket.handshake?.auth?.token;
    if (rawToken && typeof rawToken === 'string') {
      try {
        const decoded = jwt.verify(rawToken, JWT_SECRET);
        socket.data.verifiedUser = decoded;
      } catch (_) {
        socket.data.verifiedUser = null;
      }
    }
    next();
  });

  io.on('connection', (socket) => {
    // 1. Join panel-specific room on login / session start
    socket.on('join_panel', ({ role, userId, vendorId, riderProfileId, branchId, token } = {}) => {
      // Leave any existing panel rooms before joining so account switches stay isolated
      for (const room of socket.rooms) {
        if (room.startsWith('panel:')) {
          socket.leave(room);
        }
      }

      let verified = socket.data.verifiedUser || null;
      if (!verified && token && typeof token === 'string') {
        try {
          verified = jwt.verify(token, JWT_SECRET);
          socket.data.verifiedUser = verified;
        } catch (_) {}
      }

      // If client authenticated with JWT, strictly bind rooms to verified token identity
      const effectiveRole = verified?.role || role;
      const effectiveUserId = verified ? (verified.userId || verified.id) : userId;
      const effectiveVendorId = verified ? (verified.vendorId || null) : vendorId;
      const effectiveRiderProfileId = verified ? (verified.riderProfileId || riderProfileId) : riderProfileId;
      const effectiveBranchId = verified ? (verified.branchId || branchId) : branchId;

      if (effectiveRole === 'super_admin') {
        socket.join('panel:admin');
      }
      if (effectiveRole === 'regional_admin') {
        socket.join('panel:regional');
        if (effectiveBranchId) socket.join(`panel:regional:${effectiveBranchId}`);
      }
      if (effectiveVendorId) {
        socket.join(`panel:vendor:${effectiveVendorId}`);
      }
      if (effectiveRiderProfileId) {
        socket.join(`panel:rider:${effectiveRiderProfileId}`);
        socket.join('panel:rider:radar');
      }
      if (effectiveUserId) {
        socket.join(`panel:customer:${effectiveUserId}`);
      }
    });

    // 2. Delivery & Order live tracking rooms
    socket.on('join_delivery', ({ deliveryId }) => {
      if (!deliveryId) return;
      socket.join(`delivery:${deliveryId}`);

      if (activeLocations.has(deliveryId)) {
        socket.emit('delivery:location_update', activeLocations.get(deliveryId));
      }
    });

    socket.on('leave_delivery', ({ deliveryId }) => {
      if (!deliveryId) return;
      socket.leave(`delivery:${deliveryId}`);
    });

    socket.on('join_order', (arg) => {
      const orderId = typeof arg === 'string' ? arg : arg?.orderId;
      if (!orderId) return;
      socket.join(`order_${orderId}`);
      if (activeLocations.has(`order_${orderId}`)) {
        socket.emit('captain_location_changed', activeLocations.get(`order_${orderId}`));
      }
    });

    socket.on('leave_order', (arg) => {
      const orderId = typeof arg === 'string' ? arg : arg?.orderId;
      if (!orderId) return;
      socket.leave(`order_${orderId}`);
    });

    // 3. High-frequency GPS ping from Rider (zero DB write overhead)
    socket.on('rider:location_ping', ({ deliveryId, orderId, lat, lng, lon, bearing = 0, heading, speed = 0, stage }) => {
      const resolvedLon = lon ?? lng;
      const resolvedHeading = heading ?? bearing ?? 0;
      if ((!deliveryId && !orderId) || lat === undefined || resolvedLon === undefined) return;

      const payload = {
        orderId: orderId || undefined,
        deliveryId: deliveryId || undefined,
        lat: Number(lat),
        lng: Number(resolvedLon),
        lon: Number(resolvedLon),
        bearing: Number(resolvedHeading),
        heading: Number(resolvedHeading),
        speed: Number(speed),
        stage,
        updatedAt: new Date().toISOString(),
      };

      if (deliveryId) {
        activeLocations.set(deliveryId, payload);
        io.to(`delivery:${deliveryId}`).emit('delivery:location_update', payload);
      }
      if (orderId) {
        activeLocations.set(`order_${orderId}`, payload);
        io.to(`order_${orderId}`).emit('captain_location_changed', payload);
      }

      const syncKey = deliveryId || `order_${orderId}`;
      const now = Date.now();
      const lastSync = lastDbSync.get(syncKey) || 0;
      if (now - lastSync > 30000) {
        lastDbSync.set(syncKey, now);
        try {
          const prisma = require('./prisma');
          const whereClause = deliveryId ? { id: deliveryId } : { orderId };
          prisma.delivery.findFirst({
            where: whereClause,
            select: { riderProfileId: true },
          }).then((del) => {
            if (del?.riderProfileId) {
              prisma.riderProfile.update({
                where: { id: del.riderProfileId },
                data: { currentLat: Number(lat), currentLng: Number(resolvedLon) },
              }).catch(() => {});
            }
          }).catch(() => {});
        } catch (_) {}
      }
    });

    socket.on('disconnect', () => {
      // Clean disconnect
    });
  });

  return io;
}

function getIo() {
  return io;
}

function getDeliveryLocation(deliveryIdOrOrderId) {
  return (
    activeLocations.get(deliveryIdOrOrderId) ||
    activeLocations.get(`order_${deliveryIdOrOrderId}`) ||
    null
  );
}

function broadcastCaptainLocation({ orderId, deliveryId, lat, lon, heading = 0, speed = 0, stage }) {
  const payload = {
    orderId,
    deliveryId,
    lat: Number(lat),
    lng: Number(lon),
    lon: Number(lon),
    bearing: Number(heading),
    heading: Number(heading),
    speed: Number(speed),
    stage,
    updatedAt: new Date().toISOString(),
  };

  if (deliveryId) activeLocations.set(deliveryId, payload);
  if (orderId) activeLocations.set(`order_${orderId}`, payload);

  if (io) {
    if (orderId) io.to(`order_${orderId}`).emit('captain_location_changed', payload);
    if (deliveryId) io.to(`delivery:${deliveryId}`).emit('delivery:location_update', payload);
  }
  return payload;
}

function emitDeliveryStageChange(deliveryId, data) {
  if (io) {
    io.to(`delivery:${deliveryId}`).emit('delivery:stage_changed', data);
  }
}

function cleanDeliveryTracking(deliveryId) {
  activeLocations.delete(deliveryId);
  lastDbSync.delete(deliveryId);
}

// ==========================================
// HIGH-LEVEL REAL-TIME BROADCASTERS
// ==========================================

function notifyNewOrder(order, dispatchMeta = null) {
  if (!io) return;
  // Admin
  io.to('panel:admin').emit('order:created', order);

  // Regional
  if (order.branchId) {
    io.to(`panel:regional:${order.branchId}`).emit('order:created', order);
  }
  io.to('panel:regional').emit('order:created', order);

  // Vendor
  if (order.vendorId) {
    io.to(`panel:vendor:${order.vendorId}`).emit('order:created', order);
    // Browser Web Push across all logged-in vendor devices (non-blocking, zero email)
    try {
      const { sendVendorOrderPush } = require('./webPush');
      sendVendorOrderPush(order).catch(() => {});
    } catch (_) {}
  }

  // External Expo Push Notifications + Radius-Targeted Rider Radar (non-blocking)
  try {
    const prisma = require('./prisma');
    const { sendExpoPushMessages, pushRideBroadcastToNearbyRiders } = require('./expoPush');
    const { findEligibleRidersForDispatch } = require('./riderEligibility');

    if (order.vendorId) {
      prisma.user.findMany({
        where: { vendorId: order.vendorId, status: { not: 'blocked' }, expoPushToken: { not: null } },
        select: { id: true, expoPushToken: true },
      }).then((users) => {
        if (users.length > 0) {
          sendExpoPushMessages(users.map((u) => ({
            to: u.expoPushToken,
            title: `New Order #${order.orderNumber || ''}`,
            body: `Order total ₹${Number(order.total || 0).toLocaleString('en-IN')} received.`,
            data: { type: 'new_order', orderId: order.id },
            channelId: 'orders_v2',
            targetUserId: u.id,
            targetPortal: 'vendor',
          })));
        }
      }).catch(() => {});
    }

    if (order.type === 'quick_commerce' || order.type === 'hvac_service') {
      const isService = order.type === 'hvac_service';
      const pickupLat = dispatchMeta?.pickupLat ?? (isService ? order.deliveryLat : order.vendor?.lat) ?? null;
      const pickupLng = dispatchMeta?.pickupLng ?? (isService ? order.deliveryLng : order.vendor?.lng) ?? null;
      const pickupName = dispatchMeta?.pickupName || order.vendor?.businessName || (isService ? 'Customer Site' : 'Nearby Store');
      const dropoffAddress = dispatchMeta?.dropoffAddress || order.deliveryCity || order.deliveryPincode || 'Customer Doorstep';
      const deliveryId = dispatchMeta?.deliveryId || null;
      const deliveryFee = dispatchMeta?.deliveryFee ?? null;
      const items = dispatchMeta?.items || order.items || [];
      const notes = order.notes || '';

      findEligibleRidersForDispatch({
        prisma,
        isService,
        pickupLat,
        pickupLng,
        items,
        pickupName,
        notes,
        requireFreeForDelivery: !isService,
      }).then((eligibleRiders) => {
        // Emit WebSocket radar alert ONLY to eligible riders within their saved serviceRadiusKm
        for (const r of eligibleRiders) {
          if (r.riderProfile?.id) {
            io.to(`panel:rider:${r.riderProfile.id}`).emit('radar:new_dispatch', {
              orderId: order.id,
              deliveryId,
              orderNumber: order.orderNumber,
              type: order.type,
              total: order.total,
              deliveryPincode: order.deliveryPincode,
              distanceKm: r.distanceKm,
            });
          }
        }
        // Send OS push strictly to the exact same radius-filtered eligible riders
        if (eligibleRiders.length > 0) {
          pushRideBroadcastToNearbyRiders({
            orderId: order.id,
            deliveryId,
            orderNumber: order.orderNumber,
            type: order.type,
            total: order.total,
            deliveryFee,
            pickupName,
            dropoffAddress,
            pickupLat,
            pickupLng,
            items,
            notes,
            preFilteredEligibleRiders: eligibleRiders,
          }).catch(() => {});
        }
      }).catch((err) => {
        console.warn('[Socket] Targeted radar dispatch error:', err.message);
      });
    }
  } catch (_) {}
}

function notifyOrderStatus(orderId, status, meta = {}) {
  const {
    title: customTitle,
    body: customBody,
    skipDb = false,
    riderTitle,
    riderBody,
    notifyRider = false,
  } = meta;

  const statusText = String(status || '').replace(/_/g, ' ');
  const resolvedTitle =
    customTitle || `Order Update: ${statusText.toUpperCase()}`;
  const resolvedBody =
    customBody ||
    (meta.orderNumber
      ? `Your order #${meta.orderNumber} is now ${statusText}.`
      : `Your order status is now ${statusText}.`);

  const payload = {
    orderId,
    status,
    ...meta,
    title: resolvedTitle,
    body: resolvedBody,
    timestamp: new Date().toISOString(),
  };

  if (io) {
    io.to('panel:admin').emit('order:status_changed', payload);
    if (meta.branchId) io.to(`panel:regional:${meta.branchId}`).emit('order:status_changed', payload);
    if (meta.vendorId) io.to(`panel:vendor:${meta.vendorId}`).emit('order:status_changed', payload);
    if (meta.customerId) io.to(`panel:customer:${meta.customerId}`).emit('order:status_changed', payload);
    if (meta.riderProfileId) io.to(`panel:rider:${meta.riderProfileId}`).emit('order:status_changed', payload);

    // Also emit to the specific delivery room if tracked live
    if (meta.deliveryId) {
      io.to(`delivery:${meta.deliveryId}`).emit('delivery:stage_changed', payload);
    }
  }

  // Persist DB notification + External Expo Push Notification to Customer on status changes
  if (meta.customerId) {
    try {
      const { saveAndPushUserNotification } = require('./expoPush');
      saveAndPushUserNotification({
        userId: meta.customerId,
        category: 'order',
        title: resolvedTitle,
        message: resolvedBody,
        link: `/orders/${orderId}`,
        data: { type: 'order_status', orderId, status, orderNumber: meta.orderNumber },
        channelId: 'orders_v2',
        targetPortal: 'customer',
        skipDb,
      }).catch(() => {});
    } catch (_) {}
  }

  // Optional external push + DB notification to Rider (handover, cancellation, admin updates)
  if (notifyRider && meta.riderProfileId) {
    try {
      const prisma = require('./prisma');
      const { saveAndPushUserNotification } = require('./expoPush');
      prisma.riderProfile
        .findUnique({
          where: { id: meta.riderProfileId },
          select: { userId: true },
        })
        .then((rp) => {
          if (rp?.userId) {
            return saveAndPushUserNotification({
              userId: rp.userId,
              category: 'order',
              title: riderTitle || `Delivery Update: ${statusText.toUpperCase()}`,
              message:
                riderBody ||
                (meta.orderNumber
                  ? `Order #${meta.orderNumber} status is now ${statusText}.`
                  : `Assigned trip status updated to ${statusText}.`),
              link: '/rider',
              data: { type: 'rider_order_update', orderId, deliveryId: meta.deliveryId, status },
              channelId: 'rider_radar_v2',
              targetPortal: 'rider',
            });
          }
        })
        .catch(() => {});
    } catch (_) {}
  }
}

function notifyPayoutRequest(payout) {
  if (!io) return;
  io.to('panel:admin').emit('payout:created', payout);
  io.to('panel:regional').emit('payout:created', payout);
  if (payout.branchId) io.to(`panel:regional:${payout.branchId}`).emit('payout:created', payout);
}

function notifyPayoutStatus(payout) {
  if (!io) return;
  io.to('panel:admin').emit('payout:updated', payout);
  io.to('panel:regional').emit('payout:updated', payout);
  if (payout.branchId) io.to(`panel:regional:${payout.branchId}`).emit('payout:updated', payout);

  if (payout.vendorId) {
    io.to(`panel:vendor:${payout.vendorId}`).emit('payout:updated', payout);
  }
  if (payout.riderProfileId) {
    io.to(`panel:rider:${payout.riderProfileId}`).emit('payout:updated', payout);
    try {
      const prisma = require('./prisma');
      const { saveAndPushUserNotification } = require('./expoPush');
      const st = String(payout.status || 'updated').toLowerCase();
      const amt = Number(payout.amount || 0).toLocaleString('en-IN');
      const title =
        st === 'completed' || st === 'paid'
          ? `Payout Credited: ₹${amt} 💸`
          : st === 'approved'
          ? `Payout Approved: ₹${amt} ✅`
          : st === 'rejected'
          ? `Payout Declined: ₹${amt}`
          : `Payout Update: ₹${amt}`;
      const body =
        st === 'rejected' && payout.rejectionReason
          ? `Your payout request was rejected: ${payout.rejectionReason}`
          : `Your payout request of ₹${amt} is now ${st.replace(/_/g, ' ')}.`;
      prisma.riderProfile
        .findUnique({ where: { id: payout.riderProfileId }, select: { userId: true } })
        .then((rp) => {
          if (rp?.userId) {
            io.to(`panel:customer:${rp.userId}`).emit('user:notification', {
              title,
              body,
              category: 'payout',
              targetUserId: rp.userId,
              targetPortal: 'rider',
              timestamp: new Date().toISOString(),
            });
            return saveAndPushUserNotification({
              userId: rp.userId,
              category: 'payout',
              title,
              message: body,
              link: '/rider',
              data: { type: 'payout_updated', payoutId: payout.id, status: st },
              channelId: 'orders_v2',
              targetPortal: 'rider',
            });
          }
        })
        .catch(() => {});
    } catch (_) {}
  }
}

function notifyUserAlert({ userId, riderProfileId, title, body, category = 'alert', data = {}, targetPortal }) {
  if (!io || !userId) return;
  const payload = {
    title,
    body,
    category,
    data,
    targetUserId: userId,
    targetPortal,
    timestamp: new Date().toISOString(),
  };
  io.to(`panel:customer:${userId}`).emit('user:notification', payload);
  if (riderProfileId) {
    io.to(`panel:rider:${riderProfileId}`).emit('user:notification', payload);
  }
}

function notifyWalletUpdate(partyType, partyId, balance, extra = {}) {
  if (!io) return;
  const payload = { partyType, partyId, balance, ...extra, timestamp: new Date().toISOString() };
  if (partyType === 'VENDOR') {
    io.to(`panel:vendor:${partyId}`).emit('wallet:updated', payload);
  } else if (partyType === 'RIDER') {
    io.to(`panel:rider:${partyId}`).emit('wallet:updated', payload);
  }
}

function notifyVendorStatus(vendorId, data = {}) {
  if (!io) return;
  const payload = { vendorId, ...data, timestamp: new Date().toISOString() };
  io.to('panel:admin').emit('vendor:status_changed', payload);
  io.to('panel:regional').emit('vendor:status_changed', payload);
  io.emit('vendor:public_status', payload);
}

function notifyTicketUpdate(ticketId, data = {}) {
  if (!io) return;
  const payload = { ticketId, ...data, timestamp: new Date().toISOString() };
  io.emit('ticket:updated', payload);
}

function notifyTreasuryUpdate(treasury) {
  if (!io) return;
  io.emit('treasury:updated', treasury);
  io.to('panel:admin').emit('treasury:updated', treasury);
}

module.exports = {
  initSocket,
  getIo,
  getDeliveryLocation,
  broadcastCaptainLocation,
  emitDeliveryStageChange,
  cleanDeliveryTracking,
  notifyNewOrder,
  notifyOrderStatus,
  notifyPayoutRequest,
  notifyPayoutStatus,
  notifyWalletUpdate,
  notifyVendorStatus,
  notifyTicketUpdate,
  notifyTreasuryUpdate,
  notifyUserAlert,
};
