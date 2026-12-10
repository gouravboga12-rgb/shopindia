const express = require('express');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requirePermission } = require('../../middleware/rbac');
const { postLedgerEntries } = require('../../lib/ledger');
const { notifyTicketUpdate } = require('../../lib/socket');

const router = express.Router();
router.use(verifyToken, requirePermission('manage_support'));

/** GET /api/admin/support/tickets — FR-05.7 */
router.get('/tickets', async (req, res) => {
  try {
    const { status, priority, assignedTo, filter, dateRange, startDate, endDate, page = 1, limit = 100 } = req.query;
    const where = {};
    const now = new Date();

    if (status) where.status = status;
    if (priority) where.priority = priority;
    if (assignedTo) where.assignedToId = assignedTo;

    // Filter tabs
    if (filter === 'pending') {
      where.status = 'open';
    } else if (filter === 'active') {
      where.status = 'in_progress';
    } else if (filter === 'closed') {
      where.status = { in: ['closed', 'resolved'] };
    } else if (filter === 'refund_requests') {
      where.refundRequested = true;
    } else if (filter === 'escalated') {
      where.OR = [
        { tier: { in: [2, 3] } },
        { escalatedAt: { not: null } }
      ];
    } else if (filter === 'sla_breached') {
      where.slaDeadline = { lte: now };
      where.status = { in: ['open', 'in_progress'] };
    }

    // Day-wise / Date-range filtering
    if (dateRange === 'today') {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      where.createdAt = { gte: startOfDay };
    } else if (dateRange === 'yesterday') {
      const startOfYesterday = new Date();
      startOfYesterday.setDate(startOfYesterday.getDate() - 1);
      startOfYesterday.setHours(0, 0, 0, 0);
      const endOfYesterday = new Date();
      endOfYesterday.setDate(endOfYesterday.getDate() - 1);
      endOfYesterday.setHours(23, 59, 59, 999);
      where.createdAt = { gte: startOfYesterday, lte: endOfYesterday };
    } else if (dateRange === 'last7days') {
      const d7 = new Date();
      d7.setDate(d7.getDate() - 7);
      d7.setHours(0, 0, 0, 0);
      where.createdAt = { gte: d7 };
    } else if (dateRange === 'last30days') {
      const d30 = new Date();
      d30.setDate(d30.getDate() - 30);
      d30.setHours(0, 0, 0, 0);
      where.createdAt = { gte: d30 };
    } else if (startDate && endDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      where.createdAt = { gte: s, lte: e };
    } else if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      where.createdAt = { gte: s };
    }

    const pageNum = Number(page);
    const limitNum = Number(limit);

    const [tickets, total, allCount, pendingCount, activeCount, closedCount, refundCount, breachedCount, escalatedCount] = await Promise.all([
      prisma.ticket.findMany({
        where,
        include: {
          customer: { select: { name: true, email: true, phone: true } },
          assignedTo: { select: { name: true, email: true } },
          order: {
            select: {
              id: true,
              orderNumber: true,
              total: true,
              subtotal: true,
              discount: true,
              status: true,
              paymentMethod: true,
              paymentStatus: true,
              refundAmount: true,
              refundReason: true,
              refundedAt: true,
              deliveryLine1: true,
              deliveryLine2: true,
              deliveryCity: true,
              deliveryState: true,
              deliveryPincode: true,
              vendor: {
                select: {
                  id: true,
                  businessName: true,
                  phone: true,
                  city: true,
                  street: true,
                }
              },
              items: {
                select: {
                  id: true,
                  name: true,
                  price: true,
                  quantity: true,
                  product: {
                    select: {
                      id: true,
                      name: true,
                      images: { select: { url: true }, take: 1 }
                    }
                  }
                }
              },
              delivery: {
                select: {
                  status: true,
                  distanceKm: true,
                  riderProfile: {
                    select: {
                      id: true,
                      user: { select: { name: true, phone: true } }
                    }
                  }
                }
              }
            }
          },
          messages: { orderBy: { sentAt: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.ticket.count({ where }),
      prisma.ticket.count(),
      prisma.ticket.count({ where: { status: 'open' } }),
      prisma.ticket.count({ where: { status: 'in_progress' } }),
      prisma.ticket.count({ where: { status: { in: ['closed', 'resolved'] } } }),
      prisma.ticket.count({ where: { refundRequested: true } }),
      prisma.ticket.count({ where: { slaDeadline: { lte: now }, status: { in: ['open', 'in_progress'] } } }),
      prisma.ticket.count({ where: { OR: [{ tier: { in: [2, 3] } }, { escalatedAt: { not: null } }] } }),
    ]);

    // Fetch vendor details for any ticket having vendorId
    const vendorIds = [...new Set(tickets.map(t => t.vendorId).filter(Boolean))];
    const vendors = vendorIds.length > 0 ? await prisma.vendor.findMany({
      where: { id: { in: vendorIds } },
      select: {
        id: true,
        businessName: true,
        city: true,
        phone: true,
        user: { select: { name: true, email: true, phone: true } }
      }
    }) : [];
    const vendorMap = new Map(vendors.map(v => [v.id, v]));

    // Fetch regional admin profiles for tickets assigned to regions
    const regionIds = [...new Set(tickets.map(t => t.regionId).filter(Boolean))];
    const regions = regionIds.length > 0 ? await prisma.regionalAdminProfile.findMany({
      where: { id: { in: regionIds } },
      select: {
        id: true,
        regionName: true,
        district: true,
        state: true,
        user: { select: { name: true, phone: true, email: true } }
      }
    }) : [];
    const regionMap = new Map(regions.map(r => [r.id, r]));

    // Attach computed SLA status, vendor details, and regional hub
    const enriched = tickets.map(t => {
      let slaRemainingMinutes = null;
      let isBreached = false;
      if (t.slaDeadline) {
        const diffMs = new Date(t.slaDeadline).getTime() - now.getTime();
        slaRemainingMinutes = Math.round(diffMs / 60000);
        isBreached = slaRemainingMinutes <= 0 && t.status !== 'resolved' && t.status !== 'closed';
      }
      return {
        ...t,
        vendor: t.vendorId ? vendorMap.get(t.vendorId) || null : null,
        region: t.regionId ? regionMap.get(t.regionId) || null : null,
        slaRemainingMinutes,
        isBreached
      };
    });

    res.json({
      tickets: enriched,
      total,
      counts: {
        all: allCount,
        pending: pendingCount,
        active: activeCount,
        closed: closedCount,
        refund: refundCount,
        breached: breachedCount,
        escalated: escalatedCount,
      },
      page: pageNum,
      pages: Math.ceil(total / limitNum),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** GET /api/admin/support/tickets/:id */
router.get('/tickets/:id', async (req, res) => {
  try {
    const ticket = await prisma.ticket.findFirst({
      where: {
        OR: [{ id: req.params.id }, { ticketNumber: req.params.id }],
      },
      include: {
        customer: { select: { name: true, email: true, phone: true } },
        assignedTo: { select: { name: true, email: true } },
        order: {
          include: {
            items: {
              include: {
                product: {
                  include: {
                    images: { take: 1 }
                  }
                }
              }
            },
            vendor: {
              select: {
                id: true,
                businessName: true,
                phone: true,
                city: true,
                street: true,
              }
            },
            delivery: {
              include: {
                riderProfile: {
                  include: { user: { select: { name: true, phone: true } } }
                }
              }
            }
          }
        },
        messages: { orderBy: { sentAt: 'asc' } },
      },
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

    let region = null;
    if (ticket.regionId) {
      region = await prisma.regionalAdminProfile.findUnique({
        where: { id: ticket.regionId },
        select: { id: true, regionName: true, district: true, state: true, user: { select: { name: true, phone: true } } }
      });
    }

    const now = new Date();
    let slaRemainingMinutes = null;
    let isBreached = false;
    if (ticket.slaDeadline) {
      const diffMs = new Date(ticket.slaDeadline).getTime() - now.getTime();
      slaRemainingMinutes = Math.round(diffMs / 60000);
      isBreached = slaRemainingMinutes <= 0 && ticket.status !== 'resolved' && ticket.status !== 'closed';
    }

    let vendor = null;
    if (ticket.vendorId) {
      vendor = await prisma.vendor.findUnique({
        where: { id: ticket.vendorId },
        select: {
          id: true,
          businessName: true,
          city: true,
          phone: true,
          user: { select: { name: true, email: true, phone: true } }
        }
      });
    }

    res.json({ ...ticket, vendor, region, slaRemainingMinutes, isBreached });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** PATCH /api/admin/support/tickets/:id/status */
router.patch('/tickets/:id/status', async (req, res) => {
  try {
    const { status, assignedTo, tier, priority } = req.body;
    const target = await prisma.ticket.findFirst({
      where: { OR: [{ id: req.params.id }, { ticketNumber: req.params.id }] },
    });
    if (!target) return res.status(404).json({ error: 'Ticket not found.' });

    const data = {};
    if (status) data.status = status;
    if (assignedTo) data.assignedToId = assignedTo;
    if (tier) data.tier = Number(tier);
    if (priority) data.priority = priority;

    const ticket = await prisma.ticket.update({
      where: { id: target.id },
      data,
      include: { messages: true },
    });
    notifyTicketUpdate(ticket.id, { status: ticket.status });
    res.json(ticket);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** POST /api/admin/support/tickets/:id/reply */
router.post('/tickets/:id/reply', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || !text.trim()) return res.status(400).json({ error: 'Reply text required' });

    const target = await prisma.ticket.findFirst({
      where: { OR: [{ id: req.params.id }, { ticketNumber: req.params.id }] },
    });
    if (!target) return res.status(404).json({ error: 'Ticket not found.' });

    await prisma.ticketMessage.create({
      data: {
        ticketId: target.id,
        senderRole: 'support',
        text: text.trim(),
        sentAt: new Date(),
      },
    });
    const ticket = await prisma.ticket.update({
      where: { id: target.id },
      data: { status: 'in_progress' },
      include: { messages: true },
    });

    // In-App Alert Notification to Customer
    if (ticket.customerId) {
      const preview = text.trim().length > 100 ? text.trim().slice(0, 100) + '...' : text.trim();
      const repTitle = `Support Specialist Replied #${ticket.ticketNumber} 💬`;
      const repBody = `Support Desk: "${preview}"`;
      await prisma.userNotification.create({
        data: {
          userId: ticket.customerId,
          category: 'order',
          title: repTitle,
          message: repBody,
          channel: 'IN_APP',
          isRead: false,
          link: '/dashboard?tab=support'
        }
      }).catch(err => console.error('Admin reply userNotification error:', err));

      try {
        const { sendExpoPushToUser } = require('../../lib/expoPush');
        const { notifyUserAlert } = require('../../lib/socket');
        sendExpoPushToUser(ticket.customerId, {
          title: repTitle,
          body: repBody,
          data: { type: 'support_reply', ticketId: ticket.id },
          channelId: 'orders_v2',
          targetPortal: 'customer',
        }).catch(() => {});
        notifyUserAlert({
          userId: ticket.customerId,
          title: repTitle,
          body: repBody,
          category: 'support',
          data: { ticketId: ticket.id },
          targetPortal: 'customer',
        });
      } catch (_) {}
    }

    notifyTicketUpdate(ticket.id, { hasNewMessage: true });
    res.json(ticket);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** PATCH /api/admin/support/messages/:id — Super Admin edits a message */
router.patch('/messages/:id', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || !text.trim()) return res.status(400).json({ error: 'Message text required' });

    const message = await prisma.ticketMessage.update({
      where: { id: req.params.id },
      data: { text: text.trim() },
    });
    res.json({ success: true, message });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** DELETE /api/admin/support/messages/:id — Super Admin deletes a message */
router.delete('/messages/:id', async (req, res) => {
  try {
    await prisma.ticketMessage.delete({
      where: { id: req.params.id },
    });
    res.json({ success: true, message: 'Message deleted' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** POST /api/admin/support/tickets/:id/internal-note */
router.post('/tickets/:id/internal-note', async (req, res) => {
  try {
    const { note } = req.body;
    if (!note || !note.trim()) return res.status(400).json({ error: 'Note is required' });

    const ticket = await prisma.ticket.findUnique({ where: { id: req.params.id } });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    const updated = await prisma.ticket.update({
      where: { id: req.params.id },
      data: {
        internalNotes: `${ticket.internalNotes ? ticket.internalNotes + '\n' : ''}[Admin Note (${new Date().toLocaleTimeString()}): ${note.trim()}]`
      }
    });

    res.json({ success: true, internalNotes: updated.internalNotes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/admin/support/tickets/:id/refund — approve/reject refund with at-fault ledger debit
 */
router.post('/tickets/:id/refund', async (req, res) => {
  try {
    const { refundStatus, refundAmount, refundAtFault = 'platform', adminNotes } = req.body;
    const amount = parseFloat(refundAmount);

    const ticket = await prisma.ticket.findUnique({
      where: { id: req.params.id },
      include: {
        order: {
          include: {
            delivery: true
          }
        }
      }
    });

    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    if (refundStatus === 'rejected') {
      const updated = await prisma.ticket.update({
        where: { id: ticket.id },
        data: {
          refundStatus: 'rejected',
          status: 'resolved',
          internalNotes: `${ticket.internalNotes ? ticket.internalNotes + '\n' : ''}[Refund Rejected by Super Admin: ${adminNotes || 'No notes'}]`
        }
      });
      await prisma.ticketMessage.create({
        data: {
          ticketId: ticket.id,
          senderRole: 'support',
          text: `❌ Refund request of ₹${amount || ticket.refundAmount} has been reviewed and declined. Reason: ${adminNotes || 'Does not meet refund criteria'}.`,
          sentAt: new Date()
        }
      });

      // In-App Alert Notification for Refund Rejection
      if (ticket.customerId) {
        const decTitle = `Refund Request Declined #${ticket.ticketNumber}`;
        const decBody = `Your refund request was declined: ${adminNotes || 'Does not meet refund criteria'}.`;
        await prisma.userNotification.create({
          data: {
            userId: ticket.customerId,
            category: 'order',
            title: decTitle,
            message: decBody,
            channel: 'IN_APP',
            isRead: false,
            link: '/dashboard?tab=support'
          }
        }).catch(e => console.error('Refund rejection userNotification error:', e));

        try {
          const { sendExpoPushToUser } = require('../../lib/expoPush');
          const { notifyUserAlert } = require('../../lib/socket');
          sendExpoPushToUser(ticket.customerId, {
            title: decTitle,
            body: decBody,
            data: { type: 'refund_status', ticketId: ticket.id },
            channelId: 'orders_v2',
            targetPortal: 'customer',
          }).catch(() => {});
          notifyUserAlert({
            userId: ticket.customerId,
            title: decTitle,
            body: decBody,
            category: 'refund',
            data: { ticketId: ticket.id },
            targetPortal: 'customer',
          });
        } catch (_) {}
      }

      return res.json({ success: true, ticket: updated });
    }

    if (refundStatus === 'approved') {
      const finalRefundAmt = amount || ticket.refundAmount || 0;

      await prisma.$transaction(async (tx) => {
        // 1. Update ticket
        await tx.ticket.update({
          where: { id: ticket.id },
          data: {
            refundStatus: 'approved',
            refundAmount: finalRefundAmt,
            refundAtFault,
            status: 'resolved',
            internalNotes: `${ticket.internalNotes ? ticket.internalNotes + '\n' : ''}[Refund Approved ₹${finalRefundAmt} — At Fault: ${refundAtFault}]`
          }
        });

        // 2. Update order if attached
        if (ticket.orderId) {
          await tx.order.update({
            where: { id: ticket.orderId },
            data: {
              refundAmount: finalRefundAmt,
              refundedAt: new Date(),
              paymentStatus: 'refunded',
              status: 'refunded'
            }
          });
        }

        // 3. Post Ledger Debit to At-Fault Party
        if (refundAtFault === 'vendor' && ticket.vendorId) {
          await tx.vendor.update({
            where: { id: ticket.vendorId },
            data: { walletBalance: { decrement: finalRefundAmt } }
          });
          await postLedgerEntries(tx, [{
            party: 'VENDOR',
            partyId: ticket.vendorId,
            type: 'REFUND_DEBIT',
            amount: -finalRefundAmt,
            orderId: ticket.orderId,
            description: `Refund debit for Ticket #${ticket.ticketNumber} (Order #${ticket.order?.orderNumber || ticket.orderId})`,
            metadata: { ticketId: ticket.id, atFault: 'vendor', refundAmount: finalRefundAmt }
          }]);
        } else if (refundAtFault === 'rider' && ticket.order?.delivery?.riderProfileId) {
          const riderId = ticket.order.delivery.riderProfileId;
          await tx.riderProfile.update({
            where: { id: riderId },
            data: { walletBalance: { decrement: finalRefundAmt } }
          });
          await postLedgerEntries(tx, [{
            party: 'RIDER',
            partyId: riderId,
            type: 'REFUND_DEBIT',
            amount: -finalRefundAmt,
            orderId: ticket.orderId,
            description: `Delivery refund deduction for Ticket #${ticket.ticketNumber}`,
            metadata: { ticketId: ticket.id, atFault: 'rider', refundAmount: finalRefundAmt }
          }]);
        }

        // 4. Ticket message
        await tx.ticketMessage.create({
          data: {
            ticketId: ticket.id,
            senderRole: 'support',
            text: `✅ Refund of ₹${finalRefundAmt} approved by Super Admin. Ledger entry created (At-fault party: ${refundAtFault.toUpperCase()}).`,
            sentAt: new Date()
          }
        });
      });

      // In-App Alert Notification for Refund Approval
      if (ticket.customerId) {
        const appTitle = `Refund Approved: ₹${finalRefundAmt} 🎉`;
        const appBody = `Your refund request for Ticket #${ticket.ticketNumber} has been approved and processed.`;
        await prisma.userNotification.create({
          data: {
            userId: ticket.customerId,
            category: 'order',
            title: appTitle,
            message: appBody,
            channel: 'IN_APP',
            isRead: false,
            link: '/dashboard?tab=support'
          }
        }).catch(e => console.error('Refund approval userNotification error:', e));

        try {
          const { sendExpoPushToUser } = require('../../lib/expoPush');
          const { notifyUserAlert } = require('../../lib/socket');
          sendExpoPushToUser(ticket.customerId, {
            title: appTitle,
            body: appBody,
            data: { type: 'refund_status', ticketId: ticket.id },
            channelId: 'orders_v2',
            targetPortal: 'customer',
          }).catch(() => {});
          notifyUserAlert({
            userId: ticket.customerId,
            title: appTitle,
            body: appBody,
            category: 'refund',
            data: { ticketId: ticket.id },
            targetPortal: 'customer',
          });
        } catch (_) {}
      }

      const refreshed = await prisma.ticket.findUnique({
        where: { id: ticket.id },
        include: { messages: true }
      });

      return res.json({ success: true, ticket: refreshed, message: 'Refund approved and ledger updated successfully' });
    }

    res.status(400).json({ error: 'Invalid refund status' });
  } catch (err) {
    console.error('[AdminSupport] Refund error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
