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
          channelId: m.channelId || 'orders',
          title: m.title || 'ShopIndia',
          body: m.body || '',
          data: m.data || {},
        }))
      ),
    });
    const json = await res.json().catch(() => ({}));
    return { sent: valid.length, response: json };
  } catch (err) {
    console.warn('[ExpoPush] Failed to send push notification:', err.message);
    return { sent: 0, error: err.message };
  }
}

async function sendExpoPushToUser(userId, { title, body, data = {}, channelId = 'orders' }) {
  if (!userId) return { sent: 0 };
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    if (!user?.expoPushToken) return { sent: 0 };
    return sendExpoPushMessages([{ to: user.expoPushToken, title, body, data, channelId }]);
  } catch (err) {
    console.warn('[ExpoPush] User lookup failed:', err.message);
    return { sent: 0 };
  }
}

module.exports = {
  isValidExpoToken,
  sendExpoPushMessages,
  sendExpoPushToUser,
};
