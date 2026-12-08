const { Server } = require('socket.io');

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
        'https://api.codetechawsurl1.shop',
      ],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket) => {
    // 1. Join panel-specific room on login / session start
    socket.on('join_panel', ({ role, userId, vendorId, riderProfileId, branchId }) => {
      if (role === 'super_admin') {
        socket.join('panel:admin');
      }
      if (role === 'regional_admin') {
        socket.join('panel:regional');
        if (branchId) socket.join(`panel:regional:${branchId}`);
      }
      if (vendorId) {
        socket.join(`panel:vendor:${vendorId}`);
      }
      if (riderProfileId) {
        socket.join(`panel:rider:${riderProfileId}`);
        socket.join('panel:rider:radar');
      }
      if (userId) {
        socket.join(`panel:customer:${userId}`);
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

function notifyNewOrder(order) {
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
  }

  // Rider Radar (Quick commerce & HVAC service dispatches)
  if (order.type === 'quick_commerce' || order.type === 'hvac_service') {
    io.to('panel:rider:radar').emit('radar:new_dispatch', {
      orderId: order.id,
      orderNumber: order.orderNumber,
      type: order.type,
      total: order.total,
      deliveryPincode: order.deliveryPincode,
    });
  }

  // External Expo Push Notifications (non-blocking)
  try {
    const prisma = require('./prisma');
    const { sendExpoPushMessages } = require('./expoPush');
    if (order.vendorId) {
      prisma.user.findMany({
        where: { vendorId: order.vendorId, expoPushToken: { not: null } },
        select: { expoPushToken: true },
      }).then((users) => {
        if (users.length > 0) {
          sendExpoPushMessages(users.map((u) => ({
            to: u.expoPushToken,
            title: `New Order #${order.orderNumber || ''}`,
            body: `Order total ₹${Number(order.total || 0).toLocaleString('en-IN')} received.`,
            data: { type: 'new_order', orderId: order.id },
            channelId: 'orders',
          })));
        }
      }).catch(() => {});
    }
    if (order.type === 'quick_commerce' || order.type === 'hvac_service') {
      prisma.user.findMany({
        where: { role: 'rider', expoPushToken: { not: null }, riderProfile: { isOnline: true } },
        select: { expoPushToken: true },
        take: 50,
      }).then((riders) => {
        if (riders.length > 0) {
          sendExpoPushMessages(riders.map((r) => ({
            to: r.expoPushToken,
            title: order.type === 'hvac_service' ? 'New Service Job Nearby' : 'New Quick Delivery Alert',
            body: `Order #${order.orderNumber || ''} • ₹${Number(order.total || 0).toLocaleString('en-IN')}`,
            data: { type: 'radar_dispatch', orderId: order.id },
            channelId: 'rider_radar',
          })));
        }
      }).catch(() => {});
    }
  } catch (_) {}
}

function notifyOrderStatus(orderId, status, meta = {}) {
  if (!io) return;
  const payload = { orderId, status, ...meta, timestamp: new Date().toISOString() };

  io.to('panel:admin').emit('order:status_changed', payload);
  if (meta.branchId) io.to(`panel:regional:${meta.branchId}`).emit('order:status_changed', payload);
  if (meta.vendorId) io.to(`panel:vendor:${meta.vendorId}`).emit('order:status_changed', payload);
  if (meta.customerId) io.to(`panel:customer:${meta.customerId}`).emit('order:status_changed', payload);
  if (meta.riderProfileId) io.to(`panel:rider:${meta.riderProfileId}`).emit('order:status_changed', payload);

  // Also emit to the specific delivery room if tracked live
  if (meta.deliveryId) {
    io.to(`delivery:${meta.deliveryId}`).emit('delivery:stage_changed', payload);
  }

  // External Expo Push Notification to Customer on status changes (non-blocking)
  if (meta.customerId) {
    try {
      const { sendExpoPushToUser } = require('./expoPush');
      sendExpoPushToUser(meta.customerId, {
        title: `Order Update: ${String(status).replace(/_/g, ' ').toUpperCase()}`,
        body: meta.orderNumber
          ? `Your order #${meta.orderNumber} is now ${String(status).replace(/_/g, ' ')}.`
          : `Your order status is now ${String(status).replace(/_/g, ' ')}.`,
        data: { type: 'order_status', orderId, status },
        channelId: 'orders',
      }).catch(() => {});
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
};
