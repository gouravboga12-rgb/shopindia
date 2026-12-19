const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const prisma = require('../../lib/prisma');
const customerAuth = require('../../middleware/customerAuth');
const { uploadToS3 } = require('../../lib/s3');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const router = express.Router();

router.use(customerAuth);

const PUBLIC_FIELDS = { id: true, name: true, email: true, phone: true, avatar: true, createdAt: true };

/** GET /api/customer/profile */
router.get('/', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.userId }, select: PUBLIC_FIELDS });
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const [addressCount, orderCount, reviewCount, rewardAgg, cartCount, wishlistCount, notifCount] = await Promise.all([
      prisma.address.count({ where: { userId: user.id } }),
      prisma.order.count({ where: { customerId: user.id } }),
      prisma.review.count({ where: { userId: user.id } }),
      prisma.reward.aggregate({ where: { userId: user.id }, _sum: { points: true } }),
      prisma.cartItem.count({ where: { userId: user.id, savedForLater: false } }),
      prisma.wishlistItem.count({ where: { userId: user.id } }),
      prisma.userNotification.count({ where: { userId: user.id, isRead: false } }),
    ]);
    res.json({
      user,
      stats: {
        addresses: addressCount, orders: orderCount, reviews: reviewCount,
        rewardPoints: rewardAgg._sum?.points || 0,
        cartItems: cartCount, wishlistItems: wishlistCount, unreadNotifications: notifCount,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/customer/profile/avatar — multipart avatar upload to S3 */
router.post('/avatar', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const cleanName = String(req.file.originalname || 'avatar.jpg').replace(/[^a-zA-Z0-9.-]/g, '_');
    const uploaded = await uploadToS3({
      key: `customers/avatars/${req.user.userId}_${Date.now()}_${cleanName}`,
      body: req.file.buffer,
      contentType: req.file.mimetype || 'image/jpeg',
      isPrivate: false,
    });
    const user = await prisma.user.update({
      where: { id: req.user.userId },
      data: { avatar: uploaded.url },
      select: PUBLIC_FIELDS,
    });
    res.json({ user, url: uploaded.url });
  } catch (err) {
    console.error('[CustomerProfile] Multipart avatar upload error:', err);
    res.status(500).json({ error: err.message || 'Avatar upload failed.' });
  }
});

/** PUT /api/v1/customer/profile */
router.put('/', async (req, res) => {
  try {
    const { name, phone, avatar } = req.body || {};
    let resolvedAvatar = avatar || undefined;

    if (typeof avatar === 'string' && avatar.startsWith('data:image/')) {
      const m = avatar.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        try {
          const mime = m[1];
          const ext = (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
          const buf = Buffer.from(m[2], 'base64');
          const uploaded = await uploadToS3({
            key: `customers/avatars/${req.user.userId}_${Date.now()}.${ext}`,
            body: buf,
            contentType: mime,
            isPrivate: false,
          });
          if (uploaded?.url) resolvedAvatar = uploaded.url;
        } catch (s3Err) {
          console.warn('[CustomerProfile] S3 avatar upload warning:', s3Err.message);
        }
      }
    }

    const user = await prisma.user.update({
      where: { id: req.user.userId },
      data: { name: name || undefined, phone: phone || undefined, avatar: resolvedAvatar },
      select: PUBLIC_FIELDS,
    });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/customer/profile/change-password { currentPassword, newPassword } */
router.post('/change-password', async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'Current password is required; new password must be at least 6 characters.' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (!user.password) {
      return res.status(400).json({ error: 'No password set on this account. Please use forgot password to set one.' });
    }
    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok) return res.status(401).json({ error: 'Current password incorrect.' });
    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: req.user.userId }, data: { password: hashed } });
    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/customer/profile { password } */
router.delete('/', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const { password } = req.body || {};
    if (!password) {
      return res.status(400).json({ error: 'Password is required to confirm account deletion.' });
    }
    if (user.password) {
      const ok = await bcrypt.compare(password, user.password);
      if (!ok) return res.status(401).json({ error: 'Password incorrect. Please enter your valid password.' });
    }
    await prisma.user.update({
      where: { id: req.user.userId },
      data: {
        status: 'blocked',
        resetOtp: null,
        resetOtpExpires: null,
      },
    });
    res.json({ ok: true, message: 'Account deleted successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;