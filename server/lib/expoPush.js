'use strict';

const prisma = require('./prisma');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

function isValidExpoToken(token) {
  return typeof token === 'string' && /^Expo(nent)?PushToken\[.+\]$/.test(token.trim());
}

/**
 * Send an external OS push notification via Expo Push Service (works in Expo Go & Android APK).
 */
async function sendExpoPushMessages(messages = []) {
  const valid = (messages || []).filter((m) => isValidExpoToken(m.to));
  if (valid.length === 0) return { sent: 0 };

  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        valid.map((m) => ({
          to: m.to.trim(),
          sound: 'default',
          priority: 'high',
          ttl: 120,
          channelId: m.channelId || 'orders_v2',
          ...(m.categoryId ? { categoryId: m.categoryId } : {}),
          title: m.title || 'ShopIndia',
          body: m.body || '',
          data: {
            ...(m.data || {}),
            ...(m.targetUserId ? { targetUserId: m.targetUserId } : {}),
            ...(m.targetPortal ? { targetPortal: m.targetPortal } : {}),
          },
        }))
      ),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[ExpoPush] HTTP error:', res.status, JSON.stringify(json));
      return { sent: 0, status: res.status, response: json };
    }

    // Check individual ticket statuses for silent failures / dead tokens
    const tickets = Array.isArray(json?.data) ? json.data : [];
    const deadTokens = [];
    tickets.forEach((ticket, idx) => {
      if (ticket?.status === 'error') {
        const msg = valid[idx];
        console.warn(
          `[ExpoPush] Ticket error for token=${msg?.to?.slice(0, 28)}...: ${ticket.message || ticket?.details?.error}`,
          ticket.details || ''
        );
        if (ticket?.details?.error === 'DeviceNotRegistered' && msg?.to) {
          deadTokens.push(msg.to.trim());
        }
      }
    });

    if (deadTokens.length > 0) {
      prisma.user
        .updateMany({
          where: { expoPushToken: { in: deadTokens } },
          data: { expoPushToken: null },
        })
        .catch(() => {});
    }

    return { sent: valid.length, response: json };
  } catch (err) {
    console.warn('[ExpoPush] Failed to send push notification:', err.message);
    return { sent: 0, error: err.message };
  }
}

async function sendExpoPushToUser(userId, { title, body, data = {}, channelId = 'orders_v2', targetPortal }) {
  if (!userId) return { sent: 0 };
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true, expoPushToken: true },
    });
    if (!user || user.status === 'blocked' || !user.expoPushToken) return { sent: 0 };
    return sendExpoPushMessages([
      {
        to: user.expoPushToken,
        title,
        body,
        data,
        channelId,
        targetUserId: user.id,
        targetPortal: targetPortal || user.role,
      },
    ]);
  } catch (err) {
    console.warn('[ExpoPush] User lookup failed:', err.message);
    return { sent: 0 };
  }
}

async function sendExpoPushToRiderProfile(
  riderProfileId,
  { title, body, data = {}, channelId = 'rider_radar_call_v3' }
) {
  if (!riderProfileId) return { sent: 0 };
  try {
    const rp = await prisma.riderProfile.findUnique({
      where: { id: riderProfileId },
      select: {
        id: true,
        userId: true,
        user: { select: { id: true, role: true, status: true, expoPushToken: true } },
      },
    });
    const user = rp?.user;
    if (!user || user.status === 'blocked' || !user.expoPushToken) return { sent: 0 };
    return sendExpoPushMessages([
      {
        to: user.expoPushToken,
        title,
        body,
        data,
        channelId,
        targetUserId: user.id,
        targetPortal: 'rider',
      },
    ]);
  } catch (err) {
    console.warn('[ExpoPush] Rider lookup failed:', err.message);
    return { sent: 0 };
  }
}

/**
 * Save persistent UserNotification and dispatch external Expo Push (+ optional Socket.IO alert).
 */
async function saveAndPushUserNotification({
  userId,
  category = 'order',
  title,
  message,
  link = null,
  channel = 'in_app',
  data = {},
  channelId = 'orders_v2',
  targetPortal,
  skipDb = false,
}) {
  if (!userId || !title) return;
  try {
    if (!skipDb) {
      await prisma.userNotification
        .create({
          data: {
            userId,
            category,
            title,
            message: message || '',
            channel,
            isRead: false,
            link,
          },
        })
        .catch(() => {});
    }
    await sendExpoPushToUser(userId, {
      title,
      body: message || '',
      data: { category, ...data },
      channelId,
      targetPortal,
    });
  } catch (err) {
    console.warn('[ExpoPush] saveAndPushUserNotification error:', err.message);
  }
}

function calcDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Push high-priority call-style ride/service alert to all eligible online riders nearby.
 */
async function pushRideBroadcastToNearbyRiders({
  orderId,
  deliveryId = null,
  orderNumber = '',
  type = 'quick_commerce',
  total = 0,
  deliveryFee = null,
  pickupName = '',
  dropoffAddress = '',
  pickupLat = null,
  pickupLng = null,
  excludeUserId = null,
  isRebroadcast = false,
}) {
  try {
    const isService = type === 'hvac_service' || type === 'hvac';
    const allowedPartnerTypes = isService ? ['service', 'both'] : ['delivery', 'both'];

    const riders = await prisma.user.findMany({
      where: {
        role: 'rider',
        status: { not: 'blocked' },
        expoPushToken: { not: null },
        ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        riderProfile: {
          isOnline: true,
          isApproved: true,
          isActive: true,
          partnerType: { in: allowedPartnerTypes },
          deliveries: {
            none: {
              status: { in: ['assigned', 'arrived_pickup', 'picked_up', 'arrived_customer'] },
            },
          },
        },
      },
      select: {
        id: true,
        expoPushToken: true,
        riderProfile: {
          select: {
            currentLat: true,
            currentLng: true,
            serviceRadiusKm: true,
          },
        },
      },
      take: 60,
    });

    const eligible = riders.filter((r) => {
      if (pickupLat == null || pickupLng == null) return true;
      const rLat = r.riderProfile?.currentLat;
      const rLng = r.riderProfile?.currentLng;
      if (rLat == null || rLng == null) return true;
      const maxRad = r.riderProfile?.serviceRadiusKm || 25;
      const dist = calcDistanceKm(pickupLat, pickupLng, rLat, rLng);
      return dist === null || dist <= maxRad;
    });

    if (eligible.length === 0) return { sent: 0 };

    const feeAmt = Math.round(Number(deliveryFee || (total ? Math.max(30, total * 0.1) : 40)));
    const shortPickup = String(pickupName || (isService ? 'Customer Site' : 'Local Store')).slice(0, 40);
    const shortDrop = String(dropoffAddress || 'Nearby Area').split(',')[0].slice(0, 36);
    const titlePrefix = isRebroadcast ? 'Urgent Re-Broadcast: ' : '';
    const title = isService
      ? `${titlePrefix}Incoming Service Job (₹${feeAmt})`
      : `${titlePrefix}Incoming Delivery Ride (₹${feeAmt})`;
    const body = `${shortPickup} ➔ ${shortDrop} • Order #${orderNumber || ''}. Tap to accept!`;

    return sendExpoPushMessages(
      eligible.map((r) => ({
        to: r.expoPushToken,
        title,
        body,
        data: {
          type: 'radar_dispatch',
          orderId,
          deliveryId,
          orderNumber,
          fee: feeAmt,
          pickupName: shortPickup,
          dropoffAddress: shortDrop,
        },
        channelId: 'rider_radar_call_v3',
        categoryId: 'incoming_ride',
        targetUserId: r.id,
        targetPortal: 'rider',
      }))
    );
  } catch (err) {
    console.warn('[ExpoPush] pushRideBroadcastToNearbyRiders error:', err.message);
    return { sent: 0 };
  }
}

module.exports = {
  isValidExpoToken,
  sendExpoPushMessages,
  sendExpoPushToUser,
  sendExpoPushToRiderProfile,
  saveAndPushUserNotification,
  pushRideBroadcastToNearbyRiders,
};
