'use strict';

const webpush = require('web-push');
const prisma = require('./prisma');

let vapidInitialized = false;
let vapidConfigured = false;

function ensureVapidConfigured() {
  if (vapidInitialized) return vapidConfigured;
  vapidInitialized = true;

  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:support@shopindia.co.in').trim();

  if (!publicKey || !privateKey) {
    vapidConfigured = false;
    console.warn('[WebPush] VAPID keys missing in environment; browser push disabled.');
    return false;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  } catch (err) {
    vapidConfigured = false;
    console.warn('[WebPush] Failed to initialize VAPID details:', err.message);
  }
  return vapidConfigured;
}

function isWebPushConfigured() {
  return ensureVapidConfigured();
}

function getVapidPublicKey() {
  return (process.env.VAPID_PUBLIC_KEY || '').trim() || null;
}

/**
 * Send a Web Push notification to all active browser subscriptions of one vendor.
 * Uses a narrow B-Tree indexed PostgreSQL query and batched stale-row cleanup.
 */
async function sendVendorPush(vendorId, payload) {
  if (!vendorId) {
    return { sent: 0, failed: 0, removedStale: 0, configured: ensureVapidConfigured() };
  }
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removedStale: 0, configured: false };
  }

  try {
    const subs = await prisma.vendorWebPushSubscription.findMany({
      where: { vendorId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });

    if (subs.length === 0) {
      return { sent: 0, failed: 0, removedStale: 0, configured: true };
    }

    const bodyJson = JSON.stringify({
      title: payload?.title || 'ShopIndia Order Alert',
      body: payload?.body || 'You have a new update in your Vendor Panel.',
      tag: payload?.tag || 'vendor-order-alert',
      orderId: payload?.orderId || null,
      orderNumber: payload?.orderNumber || '',
      url: payload?.url || '/vendor?tab=orders',
      timestamp: Date.now(),
    });

    const results = await Promise.allSettled(
      subs.map((sub) =>
        webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          bodyJson,
          { TTL: 300, urgency: 'high' }
        )
      )
    );

    let sent = 0;
    let failed = 0;
    const staleIds = [];

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        sent += 1;
        return;
      }
      failed += 1;
      const err = result.reason;
      const statusCode = err?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        staleIds.push(subs[idx].id);
      } else {
        console.warn(`[WebPush] Send failed for vendor=${vendorId} status=${statusCode || 'err'}:`, err?.message || err);
      }
    });

    let removedStale = 0;
    if (staleIds.length > 0) {
      const deleted = await prisma.vendorWebPushSubscription.deleteMany({
        where: { id: { in: staleIds } },
      });
      removedStale = deleted.count;
    }

    return { sent, failed, removedStale, configured: true };
  } catch (err) {
    console.warn('[WebPush] Unexpected dispatch error:', err.message);
    return { sent: 0, failed: 0, removedStale: 0, configured: true };
  }
}

/**
 * Convenience wrapper for incoming vendor orders. Never throws.
 */
async function sendVendorOrderPush(order) {
  if (!order || !order.vendorId) return { sent: 0, failed: 0, removedStale: 0 };
  const orderNum = order.orderNumber || '';
  const totalFormatted = Number(order.total || 0).toLocaleString('en-IN');
  const title =
    order.type === 'quick_commerce'
      ? `New Quick Order #${orderNum}`
      : `New ShopIndia Order #${orderNum}`;

  return sendVendorPush(order.vendorId, {
    title,
    body: `Total ₹${totalFormatted} • Tap to accept & fulfill`,
    tag: `vendor-order-${order.id}`,
    orderId: order.id,
    orderNumber: orderNum,
    url: '/vendor?tab=orders',
  });
}

module.exports = {
  isWebPushConfigured,
  getVapidPublicKey,
  sendVendorPush,
  sendVendorOrderPush,
};
