const express = require('express');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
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
 */
router.post('/register-token', authenticateAnyPortal, async (req, res) => {
  try {
    const { expoPushToken } = req.body || {};
    if (!isValidExpoToken(expoPushToken)) {
      return res.status(400).json({ error: 'Valid ExpoPushToken is required.' });
    }

    await prisma.user.update({
      where: { id: req.authUserId },
      data: { expoPushToken: expoPushToken.trim() },
    });

    res.json({ success: true, message: 'Push token registered.' });
  } catch (err) {
    console.error('[PushRegister] Error:', err);
    res.status(500).json({ error: 'Failed to register push token.' });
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
      channelId: 'orders',
    });
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
