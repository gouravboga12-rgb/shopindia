const express = require('express');
const router = express.Router();
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole, requirePermission } = require('../../middleware/rbac');

router.use(verifyToken);
router.use(requireRole('super_admin', 'branch_manager'));
router.use(requirePermission('view_users', 'manage_users'));

// Get all riders with profiles
router.get('/', async (req, res) => {
  try {
    const where = { role: 'rider' };
    
    // Data isolation for Branch Managers
    if (req.user.role === 'branch_manager' && req.user.branchId) {
      where.branchId = req.user.branchId;
    }

    const riders = await prisma.user.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true, city: true } },
        riderProfile: {
          include: {
            branch: { select: { id: true, name: true, city: true } },
            deliveries: { select: { id: true, status: true, deliveryFee: true, createdAt: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ riders });
  } catch (error) {
    console.error('Error fetching riders:', error);
    res.status(500).json({ error: 'Failed to fetch riders' });
  }
});

// Update rider profile status / payouts
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, isActive, isApproved, payoutAmount } = req.body;

    // Update user status
    if (status) {
      await prisma.user.update({
        where: { id },
        data: { status }
      });
    }

    // Update rider profile
    let updatedProfile = null;
    if (isApproved !== undefined || isActive !== undefined || payoutAmount !== undefined) {
      const data = {};
      if (isApproved !== undefined) {
        data.isApproved = Boolean(isApproved);
        if (Boolean(isApproved) && isActive === undefined) {
          data.isActive = true;
        }
      }
      if (isActive !== undefined) data.isActive = Boolean(isActive);
      if (payoutAmount !== undefined) {
        const amount = Number(payoutAmount);
        if (!Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({ error: 'Invalid payout amount.' });
        }
        const existing = await prisma.riderProfile.findUnique({
          where: { userId: id },
          select: { walletBalance: true },
        });
        if (!existing) {
          return res.status(404).json({ error: 'Rider profile not found.' });
        }
        data.walletBalance = Math.max(0, Number(((existing.walletBalance || 0) - amount).toFixed(2)));
      }

      updatedProfile = await prisma.riderProfile.update({
        where: { userId: id },
        data
      });
    }

    try {
      const { broadcastAdminBadgeCounts } = require('../../lib/adminBadges');
      broadcastAdminBadgeCounts();
    } catch (e) {}

    if (isApproved !== undefined || status !== undefined) {
      try {
        const { saveAndPushUserNotification } = require('../../lib/expoPush');
        const { notifyUserAlert } = require('../../lib/socket');
        let alertTitle = 'Account Status Updated';
        let alertBody = 'Your ShopIndia Partner account status has been updated by admin.';
        if (isApproved === true) {
          alertTitle = 'KYC Approved! Welcome Aboard 🎉';
          alertBody = 'Your Rider / Technician account has been verified. Go online to receive jobs!';
        } else if (isApproved === false || status === 'suspended' || status === 'blocked') {
          alertTitle = 'Account / KYC Hold ⚠️';
          alertBody = 'Your partner account requires verification review. Contact regional support.';
        }
        await saveAndPushUserNotification({
          userId: id,
          category: 'kyc',
          title: alertTitle,
          message: alertBody,
          link: '/rider',
          data: { type: 'rider_status', isApproved, status },
          channelId: 'rider_radar_v2',
          targetPortal: 'rider',
        });
        notifyUserAlert({
          userId: id,
          riderProfileId: updatedProfile?.id,
          title: alertTitle,
          body: alertBody,
          category: 'kyc',
          data: { isApproved, status },
          targetPortal: 'rider',
        });
      } catch (_) {}
    }

    res.json({ message: 'Rider updated successfully', profile: updatedProfile });
  } catch (error) {
    console.error('Error updating rider:', error);
    res.status(500).json({ error: 'Failed to update rider' });
  }
});

// DELETE /api/admin/riders/:id — Permanently delete rider profile and user record
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id },
      include: { riderProfile: true },
    });

    if (!user) {
      return res.status(404).json({ error: 'Rider not found.' });
    }

    await prisma.$transaction(async (tx) => {
      if (user.riderProfile) {
        const rpId = user.riderProfile.id;
        // Unlink or clean up related child records
        await tx.payoutRequest.deleteMany({ where: { partyType: 'RIDER', partyId: rpId } });
        await tx.cODRemittance.deleteMany({ where: { riderId: rpId } });
        await tx.riderPayout.deleteMany({ where: { riderId: rpId } });
        await tx.ledgerEntry.deleteMany({ where: { party: 'RIDER', partyId: rpId } });
        await tx.delivery.updateMany({
          where: { riderProfileId: rpId },
          data: { riderProfileId: null },
        });
        await tx.riderProfile.delete({ where: { id: rpId } });
      }

      await tx.address.deleteMany({ where: { userId: id } });
      await tx.review.deleteMany({ where: { userId: id } });
      await tx.userNotification.deleteMany({ where: { userId: id } });
      await tx.userActivity.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
    });

    try {
      const { broadcastAdminBadgeCounts } = require('../../lib/adminBadges');
      broadcastAdminBadgeCounts();
    } catch (e) {}

    if (isApproved !== undefined || status !== undefined) {
      try {
        const { saveAndPushUserNotification } = require('../../lib/expoPush');
        const { notifyUserAlert } = require('../../lib/socket');
        let alertTitle = 'Account Status Updated';
        let alertBody = 'Your ShopIndia Partner account status has been updated by admin.';
        if (isApproved === true) {
          alertTitle = 'KYC Approved! Welcome Aboard 🎉';
          alertBody = 'Your Rider / Technician account has been verified. Go online to receive jobs!';
        } else if (isApproved === false || status === 'suspended' || status === 'blocked') {
          alertTitle = 'Account / KYC Hold ⚠️';
          alertBody = 'Your partner account requires verification review. Contact regional support.';
        }
        await saveAndPushUserNotification({
          userId: id,
          category: 'kyc',
          title: alertTitle,
          message: alertBody,
          link: '/rider',
          data: { type: 'rider_status', isApproved, status },
          channelId: 'rider_radar_v2',
          targetPortal: 'rider',
        });
        notifyUserAlert({
          userId: id,
          riderProfileId: updatedProfile?.id,
          title: alertTitle,
          body: alertBody,
          category: 'kyc',
          data: { isApproved, status },
          targetPortal: 'rider',
        });
      } catch (_) {}
    }

    res.json({
      success: true,
      message: `Rider ${user.name} (${user.email}) and user account permanently deleted.`,
    });
  } catch (error) {
    console.error('Error deleting rider:', error);
    res.status(500).json({ error: error.message || 'Failed to delete rider.' });
  }
});

module.exports = router;

