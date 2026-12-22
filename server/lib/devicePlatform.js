'use strict';

const prisma = require('./prisma');

const ALLOWED_PLATFORMS = new Set([
  'android_app',
  'ios_app',
  'web_mobile',
  'web_desktop',
]);

/**
 * Resolves the user's device platform from explicit X-Client-Platform header
 * or HTTP User-Agent string. Returns one of ALLOWED_PLATFORMS or fallback.
 */
function detectDevicePlatform(req, fallback = null) {
  try {
    const explicit = String(req?.headers?.['x-client-platform'] || '').trim().toLowerCase();
    if (ALLOWED_PLATFORMS.has(explicit)) return explicit;

    const ua = String(req?.headers?.['user-agent'] || '').toLowerCase();
    if (!ua) return fallback;

    if (/okhttp|expo|dalvik|reactnative|shopindia-android/.test(ua)) {
      return 'android_app';
    }
    if (/cfnetwork|darwin|shopindia-ios/.test(ua) && !ua.includes('mozilla/')) {
      return 'ios_app';
    }
    if (/android|iphone|ipad|ipod|mobile|opera mini|iemobile/.test(ua)) {
      return 'web_mobile';
    }
    if (/mozilla\/|chrome\/|safari\/|firefox\/|edg\//.test(ua)) {
      return 'web_desktop';
    }
    return fallback;
  } catch (_) {
    return fallback;
  }
}

/**
 * Non-blocking update of a user's lastDevicePlatform and lastLoginAt.
 * Never throws so authentication flows are never interrupted.
 */
function recordUserDevice(userId, req, fallback = null) {
  if (!userId) return;
  const platform = detectDevicePlatform(req, fallback);
  const data = { lastLoginAt: new Date() };
  if (platform) data.lastDevicePlatform = platform;
  prisma.user
    .update({ where: { id: userId }, data })
    .catch((err) => console.warn('[DevicePlatform] Update skipped:', err?.message));
}

module.exports = {
  ALLOWED_PLATFORMS,
  detectDevicePlatform,
  recordUserDevice,
};
