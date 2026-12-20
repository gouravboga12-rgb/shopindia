'use strict';

/**
 * server/routes/vendor/push.js
 * Vendor multi-device Web Push subscription management (W3C Push API + VAPID).
 * Strictly relational PostgreSQL storage scoped to authenticated vendorId.
 */

const express = require('express');
const router = express.Router();
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const {
  isWebPushConfigured,
  getVapidPublicKey,
  sendVendorPush,
} = require('../../lib/webPush');

router.use(verifyToken, requireRole('vendor'));

function requireVendorId(req, res) {
  const vendorId = req.user?.vendorId;
  if (!vendorId) {
    res.status(403).json({ error: 'Vendor profile not found.' });
    return null;
  }
  return vendorId;
}

function isValidHttpsEndpoint(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * GET /api/vendor/push/vapid-public-key
 * Returns only the public VAPID key (never exposes private key).
 */
router.get('/vapid-public-key', (req, res) => {
  if (!requireVendorId(req, res)) return;
  const configured = isWebPushConfigured();
  res.json({
    configured,
    publicKey: configured ? getVapidPublicKey() : null,
  });
});

/**
 * GET /api/vendor/push/status
 * Returns whether Web Push is configured and how many active devices this vendor has.
 */
router.get('/status', async (req, res) => {
  const vendorId = requireVendorId(req, res);
  if (!vendorId) return;
  try {
    const activeDeviceCount = await prisma.vendorWebPushSubscription.count({
      where: { vendorId },
    });
    res.json({
      configured: isWebPushConfigured(),
      activeDeviceCount,
    });
  } catch (err) {
    console.error('[VendorPush] GET /status error:', err);
    res.status(500).json({ error: 'Failed to load push status.' });
  }
});

/**
 * POST /api/vendor/push/subscribe
 * Upserts a browser push subscription strictly for the authenticated vendorId.
 * Reassigning on @unique endpoint prevents cross-vendor leaks on shared devices.
 */
router.post('/subscribe', async (req, res) => {
  const vendorId = requireVendorId(req, res);
  if (!vendorId) return;
  const userId = req.user?.userId;
  if (!userId) {
    return res.status(401).json({ error: 'Authenticated user ID missing.' });
  }

  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
  const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
  const rawUa = typeof req.body?.userAgent === 'string' ? req.body.userAgent : req.headers['user-agent'];
  const cleanUserAgent = typeof rawUa === 'string' ? rawUa.trim().slice(0, 500) || null : null;

  if (!isValidHttpsEndpoint(endpoint)) {
    return res.status(400).json({ error: 'A valid https push endpoint is required.' });
  }
  if (!p256dh || p256dh.length > 512 || !auth || auth.length > 256) {
    return res.status(400).json({ error: 'Valid push subscription keys (p256dh, auth) are required.' });
  }

  try {
    await prisma.vendorWebPushSubscription.upsert({
      where: { endpoint },
      create: {
        vendorId,
        userId,
        endpoint,
        p256dh,
        auth,
        userAgent: cleanUserAgent,
      },
      update: {
        vendorId,
        userId,
        p256dh,
        auth,
        userAgent: cleanUserAgent,
      },
    });

    const activeDeviceCount = await prisma.vendorWebPushSubscription.count({
      where: { vendorId },
    });

    res.json({ success: true, activeDeviceCount });
  } catch (err) {
    console.error('[VendorPush] POST /subscribe error:', err);
    res.status(500).json({ error: 'Failed to save push subscription.' });
  }
});

/**
 * DELETE /api/vendor/push/unsubscribe
 * Deletes a browser push subscription strictly matching this vendorId + endpoint.
 */
router.delete('/unsubscribe', async (req, res) => {
  const vendorId = requireVendorId(req, res);
  if (!vendorId) return;

  const rawEndpoint = req.body?.endpoint ?? req.query?.endpoint;
  const endpoint = typeof rawEndpoint === 'string' ? rawEndpoint.trim() : '';

  if (!endpoint) {
    return res.status(400).json({ error: 'Subscription endpoint is required.' });
  }

  try {
    const result = await prisma.vendorWebPushSubscription.deleteMany({
      where: { endpoint, vendorId },
    });
    res.json({ success: true, removed: result.count });
  } catch (err) {
    console.error('[VendorPush] DELETE /unsubscribe error:', err);
    res.status(500).json({ error: 'Failed to remove push subscription.' });
  }
});

/**
 * POST /api/vendor/push/test
 * Sends a test Web Push alert to all active devices registered for this vendor.
 */
router.post('/test', async (req, res) => {
  const vendorId = requireVendorId(req, res);
  if (!vendorId) return;

  if (!isWebPushConfigured()) {
    return res.status(503).json({ error: 'Web Push is not configured on the server.' });
  }

  try {
    const result = await sendVendorPush(vendorId, {
      title: 'ShopIndia Order Alerts Active',
      body: 'You will receive instant order notifications on this device.',
      tag: 'vendor-test-alert',
      url: '/vendor?tab=orders',
    });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[VendorPush] POST /test error:', err);
    res.status(500).json({ error: 'Failed to send test push notification.' });
  }
});

module.exports = router;
