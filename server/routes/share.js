'use strict';

const express = require('express');
const prisma = require('../lib/prisma');

const router = express.Router();

const ANDROID_PACKAGE = 'com.shopindia.app';
const WEB_ORIGIN = (process.env.WEBSITE_ORIGIN || 'https://shopindia.co.in').replace(/\/$/, '');
const PLAY_STORE_URL =
  process.env.PLAY_STORE_URL ||
  `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveAbsImage(raw, req) {
  if (!raw) return `${WEB_ORIGIN}/logo.png`;
  if (/^https?:\/\//i.test(raw)) return raw;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.get('host');
  return `${proto}://${host}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

/**
 * GET /api/share/product/:id
 * Unique smart deep-link landing page for a shared product.
 * - Opens shopindia://product/<id> via Android intent:// if app is installed
 * - Automatically falls back to Google Play Store if the app is not installed
 * - Provides OpenGraph preview card + direct "View on Website" button for that exact product
 */
router.get('/product/:id', async (req, res) => {
  try {
    const productId = String(req.params.id || '').trim();
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        images: { orderBy: { displayOrder: 'asc' }, take: 1 },
        vendor: { select: { businessName: true, city: true } },
      },
    });

    if (!product || product.status !== 'active') {
      return res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Product Not Found • ShopIndia</title></head>
<body style="font-family:system-ui,sans-serif;background:#FAF9F6;color:#1E293B;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
  <div style="background:#fff;padding:28px;border-radius:20px;max-width:400px;border:1px solid #E2E8F0;box-shadow:0 10px 30px rgba(15,44,89,0.08)">
    <h2 style="margin:0 0 8px;color:#0F2C59">Product Unavailable</h2>
    <p style="margin:0 0 18px;font-size:14px;color:#64748B">This item may have been removed or is currently inactive.</p>
    <a href="${escapeHtml(WEB_ORIGIN)}" style="display:inline-block;background:#0F2C59;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px;font-size:14px">Explore ShopIndia</a>
  </div>
</body>
</html>`);
    }

    const priceVal = Number(product.vendorPrice > 0 ? product.vendorPrice : product.basePrice || 0);
    const title = `${product.name} — ₹${priceVal.toLocaleString('en-IN')} | ShopIndia`;
    const desc = product.vendor?.businessName
      ? `Sold by ${product.vendor.businessName} on ShopIndia`
      : 'Shop authentic products on ShopIndia';
    const imageUrl = resolveAbsImage(product.images?.[0]?.url, req);
    const webProductUrl = `${WEB_ORIGIN}/product/${encodeURIComponent(product.id)}`;
    const appSchemeUrl = `shopindia://product/${encodeURIComponent(product.id)}`;
    const intentUrl = `intent://product/${encodeURIComponent(product.id)}#Intent;scheme=shopindia;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(PLAY_STORE_URL)};end`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta property="og:type" content="product" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(desc)}" />
  <meta property="og:image" content="${escapeHtml(imageUrl)}" />
  <meta property="og:url" content="${escapeHtml(webProductUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
</head>
<body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#FAF9F6;color:#1C1C1E;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;">
  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:24px;max-width:420px;width:100%;padding:24px;box-shadow:0 16px 40px rgba(15,44,89,0.08);text-align:center;">
    <div style="display:inline-block;background:#0F2C59;color:#FFFFFF;font-weight:900;font-size:13px;padding:6px 14px;border-radius:99px;margin-bottom:16px;">ShopIndia</div>
    <div style="background:#F8FAFC;border-radius:16px;padding:16px;margin-bottom:16px;">
      <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(product.name)}" style="max-width:100%;max-height:200px;object-fit:contain;border-radius:10px;" />
    </div>
    <h1 style="font-size:18px;font-weight:800;margin:0 0 8px;color:#0F172A;line-height:1.35;">${escapeHtml(product.name)}</h1>
    <p style="font-size:20px;font-weight:900;color:#0F2C59;margin:0 0 6px;">₹${priceVal.toLocaleString('en-IN')}</p>
    <p style="font-size:13px;color:#64748B;margin:0 0 20px;">${escapeHtml(desc)}</p>
    <a id="open-app-btn" href="${escapeHtml(appSchemeUrl)}" style="display:block;width:100%;box-sizing:border-box;background:#0F2C59;color:#FFFFFF;text-decoration:none;font-weight:800;padding:14px 16px;border-radius:14px;font-size:14px;margin-bottom:10px;">Open in ShopIndia App</a>
    <a href="${escapeHtml(PLAY_STORE_URL)}" style="display:block;width:100%;box-sizing:border-box;background:#EA580C;color:#FFFFFF;text-decoration:none;font-weight:800;padding:13px 16px;border-radius:14px;font-size:13.5px;margin-bottom:10px;">Install from Play Store</a>
    <a href="${escapeHtml(webProductUrl)}" style="display:block;width:100%;box-sizing:border-box;background:#F1F5F9;color:#0F2C59;text-decoration:none;font-weight:800;padding:12px 16px;border-radius:14px;font-size:13px;">Continue on Website</a>
  </div>
  <script>
    (function () {
      var isAndroid = /Android/i.test(navigator.userAgent || '');
      if (isAndroid) {
        var btn = document.getElementById('open-app-btn');
        var intentLink = ${JSON.stringify(intentUrl)};
        if (btn) btn.setAttribute('href', intentLink);
        setTimeout(function () {
          window.location.href = intentLink;
        }, 120);
      }
    })();
  </script>
</body>
</html>`);
  } catch (err) {
    console.error('[Share] Product link error:', err);
    return res.redirect(WEB_ORIGIN);
  }
});

module.exports = router;
