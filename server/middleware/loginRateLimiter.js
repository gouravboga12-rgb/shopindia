const rateLimit = require('express-rate-limit');

/**
 * Rate limiter for authentication login endpoints:
 * Allows up to 5 failed login attempts per IP + account identifier within 30 minutes.
 * Successful logins do not count toward the limit (skipSuccessfulRequests: true).
 */
const loginRateLimiter = rateLimit({
  windowMs: 30 * 60 * 1000, // 30 minutes
  max: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const identifier = String(
      req.body?.email || req.body?.phone || req.body?.mobile || ''
    ).toLowerCase().trim();
    return `${req.ip}:${identifier || 'unknown'}`;
  },
  handler: (_req, res) => {
    return res.status(429).json({
      error: 'Too many failed login attempts. Please try again after 30 minutes.',
      retryAfterMinutes: 30,
    });
  },
});

module.exports = loginRateLimiter;
