const express = require('express');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const { detectDevicePlatform } = require('../lib/devicePlatform');
const { isValidExpoToken, sendExpoPushToUser } = require('../lib/expoPush');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'shopindia_dev_secret';

function authenticateAnyPortal(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required.' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.authUserId = decoded.userId || decoded.id;
    if (!req.authUserId) return res.status(401).json({ error: 'Invalid token payload.' });
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

/**
 * POST /api/notifications/register-token
 * Registers or updates the authenticated user's Expo Push Token (Customer, Vendor, Rider, Regional Admin).
 * Ensures 1 device token is exclusively bound to only the currently logged-in account.
 */
router.post('/register-token', authenticateAnyPortal, async (req, res) => {
  try {
    const { expoPushToken } = req.body || {};
    if (!isValidExpoToken(expoPushToken)) {
      return res.status(400).json({ error: 'Valid ExpoPushToken is required.' });
    }

    const trimmedToken = expoPushToken.trim();

    const user = await prisma.user.findUnique({
      where: { id: req.authUserId },
      select: { id: true, status: true },
    });
    if (!user || user.status === 'blocked') {
      return res.status(403).json({ error: 'Account is not active.' });
    }

    await prisma.$transaction([
      // Clear this device token from any previous account that used this phone
      prisma.user.updateMany({
        where: { expoPushToken: trimmedToken, id: { not: req.authUserId } },
        data: { expoPushToken: null },
      }),
      // Bind exclusively to the currently authenticated user
      prisma.user.update({
        where: { id: req.authUserId },
        data: {
          expoPushToken: trimmedToken,
          lastDevicePlatform: detectDevicePlatform(req, 'android_app'),
          lastLoginAt: new Date(),
        },
      }),
    ]);

    res.json({ success: true, message: 'Push token registered.' });
  } catch (err) {
    console.error('[PushRegister] Error:', err);
    res.status(500).json({ error: 'Failed to register push token.' });
  }
});

/**
 * POST /api/notifications/unregister-token
 * Clears the authenticated user's Expo Push Token on logout (and sets rider offline)
 * so notifications for the signed-out account stop reaching this device.
 */
router.post('/unregister-token', authenticateAnyPortal, async (req, res) => {
  try {
    const { expoPushToken } = req.body || {};
    const whereUser = { id: req.authUserId };
    if (expoPushToken && typeof expoPushToken === 'string') {
      whereUser.expoPushToken = expoPushToken.trim();
    }

    await prisma.user.updateMany({
      where: whereUser,
      data: { expoPushToken: null },
    });

    // If the user is a rider signing out, take them offline from dispatch radar
    await prisma.riderProfile
      .updateMany({
        where: { userId: req.authUserId },
        data: { isOnline: false },
      })
      .catch(() => {});

    res.json({ success: true, message: 'Push token unregistered.' });
  } catch (err) {
    console.error('[PushUnregister] Error:', err);
    res.status(500).json({ error: 'Failed to unregister push token.' });
  }
});

/**
 * POST /api/notifications/test-push
 * Sends a test external push notification to the currently authenticated device.
 */
router.post('/test-push', authenticateAnyPortal, async (req, res) => {
  try {
    const result = await sendExpoPushToUser(req.authUserId, {
      title: 'ShopIndia Push Ready',
      body: 'External push notifications are active on this device.',
      data: { type: 'test' },
      channelId: 'orders_v2',
    });
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
