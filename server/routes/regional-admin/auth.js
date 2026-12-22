const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../../lib/prisma');
const { recordUserDevice } = require('../../lib/devicePlatform');
const loginRateLimiter = require('../../middleware/loginRateLimiter');
const { sendPasswordResetEmail } = require('../../lib/mailer');
const {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  assertVerifiedRegistrationEmail,
} = require('../../lib/registrationOtp');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'shopindia_dev_secret';

/**
 * POST /api/regional-admin/auth/send-otp
 * Sends a 6-digit email verification OTP before Regional Admin registration.
 */
router.post('/send-otp', async (req, res) => {
  try {
    const { email, name } = req.body || {};
    const cleanEmail = String(email || '').toLowerCase().trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const existing = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const result = await sendRegistrationOtp({ email: cleanEmail, name, role: 'regional_admin' });
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || 'Failed to send verification OTP.' });
  }
});

/**
 * POST /api/regional-admin/auth/verify-otp
 * Verifies the 6-digit email OTP and returns a short-lived verification token.
 */
router.post('/verify-otp', async (req, res) => {
  try {
    const { email, otp } = req.body || {};
    const result = verifyRegistrationOtp({ email, otp, role: 'regional_admin' });
    res.json(result);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message || 'Invalid or expired OTP.' });
  }
});

/**
 * POST /api/regional-admin/auth/register
 * Self-service registration for Regional Hub & Zone Administrators.
 * Enters pending_approval status awaiting Super Admin verification.
 */
router.post('/register', async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      regionName,
      district,
      state,
      assignedPincodes = [],
      idProofUrl,
      branchId,
      otp,
      verificationToken,
    } = req.body;

    if (!name || !email || !password || !regionName) {
      return res.status(400).json({ error: 'Name, email, password, and region name are required.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Require verified email OTP before creating pending Regional Admin application
    await assertVerifiedRegistrationEmail({
      email: normalizedEmail,
      role: 'regional_admin',
      otp,
      verificationToken,
    });

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email: normalizedEmail,
        phone,
        password: hashedPassword,
        role: 'regional_admin',
        branchId: branchId || undefined,
        regionalAdminProfile: {
          create: {
            regionName,
            district,
            state,
            assignedPincodes: Array.isArray(assignedPincodes) ? assignedPincodes : [assignedPincodes].filter(Boolean),
            idProofUrl,
            status: 'pending_approval',
            branchId: branchId || undefined,
          },
        },
      },
      include: {
        regionalAdminProfile: true,
      },
    });
    recordUserDevice(user.id, req);

    try {
      const { getIo } = require('../../lib/socket');
      const { broadcastAdminBadgeCounts } = require('../../lib/adminBadges');
      const io = getIo ? getIo() : null;
      if (io) {
        io.to('panel:admin').emit('admin:new_regional_admin_application', {
          admin: {
            id: user.id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            regionName,
          },
        });
      }
      broadcastAdminBadgeCounts();
    } catch (e) {}

    res.status(201).json({
      success: true,
      message: 'Regional Admin application submitted! Your credentials will be activated upon Super Admin approval.',
      regionalAdmin: {
        id: user.id,
        name: user.name,
        email: user.email,
        regionName,
        status: user.regionalAdminProfile?.status,
      },
    });
  } catch (err) {
    console.error('Regional admin register error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Registration failed' });
  }
});

/**
 * POST /api/regional-admin/auth/login
 * Regional Admin authentication
 */
router.post('/login', loginRateLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required.' });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      include: { regionalAdminProfile: true },
    });

    if (!user || (user.role !== 'regional_admin' && user.role !== 'branch_manager' && user.role !== 'super_admin')) {
      return res.status(401).json({ error: 'Invalid regional admin credentials.' });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const profile = user.regionalAdminProfile;
    // Super admins can bypass approval; regional admins must be approved
    if (user.role === 'regional_admin' && profile?.status !== 'approved') {
      return res.status(403).json({
        error: `Your Regional Admin account is ${profile?.status || 'pending'}. Awaiting Super Admin approval.`,
      });
    }

    const token = jwt.sign(
      {
        userId: user.id,
        role: user.role,
        regionName: profile?.regionName,
        branchId: user.branchId || profile?.branchId,
        name: user.name,
        email: user.email,
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    recordUserDevice(user.id, req);

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      profile,
    });
  } catch (err) {
    console.error('Regional admin login error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/regional-admin/auth/forgot-password
 * Generates and sends a 6-digit OTP specifically for Regional Admin account password reset.
 */
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required.' });

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { regionalAdminProfile: true },
    });

    if (!user || (!user.regionalAdminProfile && user.role !== 'regional_admin' && user.role !== 'branch_manager' && user.role !== 'super_admin')) {
      return res.status(404).json({ error: 'No regional administrator account found with this email address.' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetOtp: otp,
        resetOtpExpires: expiresAt,
      },
    });

    try {
      await sendPasswordResetEmail({
        to: normalizedEmail,
        name: user.name || 'Regional Administrator',
        otp,
      });
    } catch (mailErr) {
      console.warn('SMTP send failed (continuing with dev OTP):', mailErr.message);
    }

    res.json({
      success: true,
      message: 'Password reset OTP sent to your regional administrator email address.',
      devOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
    });
  } catch (err) {
    console.error('Regional admin forgot password error:', err);
    res.status(500).json({ error: err.message || 'Failed to send OTP.' });
  }
});

/**
 * POST /api/regional-admin/auth/reset-password
 * Verifies OTP and updates Regional Admin password securely
 */
router.post('/reset-password', async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ error: 'Email, OTP, and new password are required.' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        resetOtp: otp.toString().trim(),
        resetOtpExpires: { gte: new Date() },
      },
    });

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired OTP code. Please request a new one.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetOtp: null,
        resetOtpExpires: null,
      },
    });

    res.json({ success: true, message: 'Password updated successfully! You can now log in.' });
  } catch (err) {
    console.error('Regional admin reset password error:', err);
    res.status(500).json({ error: err.message || 'Failed to reset password.' });
  }
});

module.exports = router;

