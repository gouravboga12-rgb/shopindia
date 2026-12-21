const express = require('express');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');

const router = express.Router();
router.use(verifyToken, requireRole('rider'));

function buildDateFilter(range, exactDate) {
  const now = new Date();
  if (exactDate && /^\d{4}-\d{2}-\d{2}$/.test(String(exactDate))) {
    const start = new Date(`${exactDate}T00:00:00.000+05:30`);
    const end = new Date(`${exactDate}T23:59:59.999+05:30`);
    return { gte: start, lte: end };
  }
  const r = String(range || 'all').toLowerCase();
  if (r === 'all') return undefined;

  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const startOfTodayIst = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - istOffsetMs
  );

  if (r === 'today') return { gte: startOfTodayIst };
  if (r === 'yesterday') {
    const startOfYesterdayIst = new Date(startOfTodayIst.getTime() - 24 * 60 * 60 * 1000);
    return { gte: startOfYesterdayIst, lt: startOfTodayIst };
  }
  if (r === '7d') return { gte: new Date(startOfTodayIst.getTime() - 6 * 24 * 60 * 60 * 1000) };
  if (r === '30d') return { gte: new Date(startOfTodayIst.getTime() - 29 * 24 * 60 * 60 * 1000) };
  return undefined;
}

/**
 * GET /api/rider/wallet
 * Balance, total earnings, day-wise filtered & paginated payout requests
 */
router.get('/', async (req, res) => {
  try {
    const { range = 'all', date, limit, offset } = req.query || {};
    const take = Math.min(50, Math.max(1, parseInt(String(limit || '15'), 10) || 15));
    const skip = Math.max(0, parseInt(String(offset || '0'), 10) || 0);
    const createdAtFilter = buildDateFilter(range, date);

    const profile = await prisma.riderProfile.findUnique({
      where: { userId: req.user.userId },
      select: {
        id: true,
        walletBalance: true,
        totalDeliveries: true,
        upiId: true,
        accountNumber: true,
        ifsc: true,
      },
    });

    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const prWhere = {
      partyType: 'RIDER',
      riderProfileId: profile.id,
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };
    const legacyWhere = {
      riderProfileId: profile.id,
      ...(createdAtFilter ? { createdAt: createdAtFilter } : {}),
    };

    const [
      prTotal,
      payoutRequests,
      recentDeliveries,
      pendingAgg,
      orderEarningsAgg,
      serviceEarningsAgg,
    ] = await Promise.all([
      prisma.payoutRequest.count({ where: prWhere }),
      prisma.payoutRequest.findMany({
        where: prWhere,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.delivery.findMany({
        where: { riderProfileId: profile.id, status: 'delivered' },
        select: {
          id: true,
          deliveryFee: true,
          deliveredAt: true,
          pickupName: true,
          dropoffName: true,
        },
        orderBy: { deliveredAt: 'desc' },
        take: 10,
      }),
      prisma.payoutRequest.aggregate({
        where: {
          partyType: 'RIDER',
          riderProfileId: profile.id,
          status: { in: ['pending', 'approved', 'under_review'] },
        },
        _sum: { amount: true },
      }),
      prisma.delivery.aggregate({
        where: {
          riderProfileId: profile.id,
          status: 'delivered',
          order: { type: { notIn: ['hvac_service', 'hvac'] } },
        },
        _sum: { deliveryFee: true },
        _count: { id: true },
      }),
      prisma.delivery.aggregate({
        where: {
          riderProfileId: profile.id,
          status: 'delivered',
          order: { type: { in: ['hvac_service', 'hvac'] } },
        },
        _sum: { deliveryFee: true },
        _count: { id: true },
      }),
    ]);

    const pendingPayoutTotal = Math.round(Number(pendingAgg?._sum?.amount || 0) * 100) / 100;
    const withdrawableBalance = Math.max(
      0,
      Math.round((Number(profile.walletBalance || 0) - pendingPayoutTotal) * 100) / 100
    );
    const orderEarningsTotal = Math.round(Number(orderEarningsAgg?._sum?.deliveryFee || 0) * 100) / 100;
    const orderTripsCount = Number(orderEarningsAgg?._count?.id || 0);
    const serviceEarningsTotal = Math.round(Number(serviceEarningsAgg?._sum?.deliveryFee || 0) * 100) / 100;
    const serviceTripsCount = Number(serviceEarningsAgg?._count?.id || 0);

    // Format unified payout items for the rider panel
    let unifiedPayouts = [];
    let totalPayouts = prTotal;
    if (prTotal > 0) {
      unifiedPayouts = payoutRequests.map(r => {
        let cleanReason = r.rejectionReason;
        if (!cleanReason && r.notes && r.notes.includes('Rejection')) {
          const parts = r.notes.split(']:');
          cleanReason = parts.length > 1 ? parts[1].trim() : r.notes;
        }

        const snapshot = r.bankSnapshot || {};
        let accDisplay = snapshot.upiId ? `UPI: ${snapshot.upiId}` : null;
        if (!accDisplay && snapshot.accountNumber) {
          accDisplay = `Bank A/c: ••••${String(snapshot.accountNumber).slice(-4)}`;
        }
        if (!accDisplay) {
          accDisplay = profile.upiId ? `UPI: ${profile.upiId}` : (profile.accountNumber ? `Bank A/c: ••••${profile.accountNumber.slice(-4)}` : 'Bank Transfer');
        }

        return {
          id: r.id,
          amount: r.amount,
          status: r.status, // pending, approved, under_review, completed, rejected
          bankAccountNumber: accDisplay,
          ifscCode: snapshot.ifsc || profile.ifsc || '',
          rejectionReason: cleanReason || null,
          notes: r.notes || null,
          razorpayPayoutId: r.razorpayPayoutId || null,
          isCodSettled: Boolean(
            String(r.razorpayPayoutId || '').startsWith('COD-SETTLED-') ||
              String(r.notes || '').includes('COD Cash Auto-Settlement')
          ),
          createdAt: r.requestedAt || r.createdAt,
          processedAt: r.processedAt,
        };
      });
    } else {
      const [legacyTotal, legacyPayouts] = await Promise.all([
        prisma.riderPayout.count({ where: legacyWhere }),
        prisma.riderPayout.findMany({
          where: legacyWhere,
          orderBy: { createdAt: 'desc' },
          take,
          skip,
        }),
      ]);
      totalPayouts = legacyTotal;
      unifiedPayouts = legacyPayouts.map(p => ({
        id: p.id,
        amount: p.amount,
        status: p.status,
        bankAccountNumber: p.bankAccountNumber,
        ifscCode: p.ifscCode,
        rejectionReason: p.referenceNumber,
        razorpayPayoutId: p.referenceNumber || null,
        isCodSettled: Boolean(String(p.referenceNumber || '').startsWith('COD-SETTLED-')),
        createdAt: p.createdAt,
      }));
    }

    res.json({
      walletBalance: profile.walletBalance,
      pendingPayoutTotal,
      withdrawableBalance,
      orderEarningsTotal,
      orderTripsCount,
      serviceEarningsTotal,
      serviceTripsCount,
      totalDeliveries: profile.totalDeliveries,
      payouts: unifiedPayouts,
      totalPayouts,
      hasMore: skip + unifiedPayouts.length < totalPayouts,
      recentEarnings: recentDeliveries,
    });
  } catch (err) {
    console.error('Fetch wallet error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/wallet/payout-request
 * Submit bank or UPI withdrawal request
 */
router.post('/payout-request', async (req, res) => {
  try {
    const { amount, bankAccountNumber, ifscCode, upiId, method = 'bank' } = req.body;
    const withdrawAmount = parseFloat(amount);

    if (!withdrawAmount || withdrawAmount <= 0) {
      return res.status(400).json({ error: 'Please enter a valid withdrawal amount.' });
    }

    if (method === 'upi') {
      if (!upiId || !upiId.trim() || !upiId.includes('@')) {
        return res.status(400).json({ error: 'Please enter a valid UPI ID (e.g. mobile@upi or name@okaxis).' });
      }
    } else {
      if (!bankAccountNumber || !ifscCode) {
        return res.status(400).json({ error: 'Bank account number and IFSC code are required for bank transfer.' });
      }
    }

    const profile = await prisma.riderProfile.findUnique({
      where: { userId: req.user.userId },
    });

    if (!profile) return res.status(404).json({ error: 'Rider profile not found.' });

    const pendingAgg = await prisma.payoutRequest.aggregate({
      where: {
        partyType: 'RIDER',
        riderProfileId: profile.id,
        status: { in: ['pending', 'approved', 'under_review'] },
      },
      _sum: { amount: true },
    });
    const pendingPayoutTotal = Math.round(Number(pendingAgg?._sum?.amount || 0) * 100) / 100;
    const withdrawableBalance = Math.max(
      0,
      Math.round((Number(profile.walletBalance || 0) - pendingPayoutTotal) * 100) / 100
    );

    if (withdrawAmount > withdrawableBalance) {
      return res.status(400).json({
        error:
          pendingPayoutTotal > 0
            ? `Insufficient available balance. Wallet: ₹${Number(profile.walletBalance || 0).toFixed(2)}, pending approval: ₹${pendingPayoutTotal.toFixed(2)}, available to withdraw: ₹${withdrawableBalance.toFixed(2)}.`
            : `Insufficient wallet balance. Available: ₹${withdrawableBalance.toFixed(2)}`,
      });
    }

    // NOTE: We do NOT decrement walletBalance here on request submission.
    // The wallet is only decremented when the Super Admin actually disburses (marks paid).
    // This prevents a double-decrement: request creates a "pending" hold tracked by
    // the payoutRequest record; the real debit happens in /api/admin/payouts/:id/complete.
    const [payout, payoutReq] = await prisma.$transaction([
      prisma.riderPayout.create({
        data: {
          riderProfileId: profile.id,
          amount: withdrawAmount,
          bankAccountNumber: method === 'upi' ? `UPI: ${upiId.trim()}` : bankAccountNumber.trim(),
          ifscCode: method === 'upi' ? 'UPI' : ifscCode.trim().toUpperCase(),
          status: 'pending',
        },
      }),
      prisma.payoutRequest.create({
        data: {
          partyType: 'RIDER',
          partyId: profile.id,
          riderProfileId: profile.id,
          amount: withdrawAmount,
          status: 'pending',
          bankSnapshot: {
            payoutMethod: method,
            accountHolder: profile.accountHolder,
            accountNumber: method === 'upi' ? null : (bankAccountNumber || profile.accountNumber),
            ifsc: method === 'upi' ? null : (ifscCode || profile.ifsc),
            bankName: profile.bankName,
            upiId: method === 'upi' ? upiId.trim() : (profile.upiId || null),
          },
        },
      }),
      // Save updated UPI/bank details to profile (but do NOT touch walletBalance here)
      prisma.riderProfile.update({
        where: { id: profile.id },
        data: {
          ...(method === 'upi' && upiId ? { upiId: upiId.trim() } : {}),
          ...(method === 'bank' && bankAccountNumber ? { accountNumber: bankAccountNumber.trim() } : {}),
          ...(method === 'bank' && ifscCode ? { ifsc: ifscCode.trim().toUpperCase() } : {}),
        },
      }),
    ]);

    try {
      const { notifyPayoutRequest } = require('../../lib/socket');
      notifyPayoutRequest({ ...payout, riderProfile: profile });
    } catch (_) {}

    res.json({
      success: true,
      message: `Withdrawal request for ₹${withdrawAmount} submitted via ${method === 'upi' ? 'UPI' : 'Bank'}! Funds will arrive within 24 hours.`,
      payout,
    });
  } catch (err) {
    console.error('Payout request error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
