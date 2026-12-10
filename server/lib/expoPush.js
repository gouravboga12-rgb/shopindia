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
          channelId: m.channelId || 'orders_v2',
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
  { title, body, data = {}, channelId = 'rider_radar_v2' }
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

module.exports = {
  isValidExpoToken,
  sendExpoPushMessages,
  sendExpoPushToUser,
  sendExpoPushToRiderProfile,
  saveAndPushUserNotification,
};
