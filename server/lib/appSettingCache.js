'use strict';

const prisma = require('./prisma');

const DEFAULT_TTL_MS = 60 * 1000;
const _cache = new Map();

/**
 * Reads and parses a JSON AppSetting row with short-TTL in-memory caching.
 * Eliminates repeated DB round-trips and JSON.parse calls on public storefront endpoints.
 */
async function getCachedJsonSetting(key, ttlMs = DEFAULT_TTL_MS) {
  const now = Date.now();
  const cached = _cache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }

  const row = await prisma.appSetting.findUnique({ where: { key } });
  let parsed = null;
  if (row && row.value) {
    try {
      parsed = JSON.parse(row.value);
    } catch (_) {
      parsed = null;
    }
  }

  _cache.set(key, { value: parsed, expiresAt: now + ttlMs });
  return parsed;
}

/**
 * Invalidates one or more cached AppSetting keys immediately after an admin write.
 */
function invalidateSetting(...keys) {
  for (const key of keys) {
    _cache.delete(key);
  }
}

module.exports = {
  getCachedJsonSetting,
  invalidateSetting,
};
