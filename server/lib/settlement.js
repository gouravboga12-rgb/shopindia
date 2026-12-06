'use strict';
/**
 * Idempotent Delivery Settlement Helper (Shop India Traditional E-Commerce)
 * Credits vendor wallet with exact 100% of vendor product price (never including Shiprocket shipping or 3% platform charge).
 */

const prisma = require('./prisma');
const { recordVendorCredit } = require('./ledger');

async function settleTraditionalOrderDelivery(orderId) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!existing) {
      throw new Error('Order not found');
    }

    const allPaidOut = existing.items.length > 0 && existing.items.every((it) => it.vendorPaidOut);
    if (existing.status === 'delivered' && allPaidOut) {
      return { alreadySettled: true, order: existing };
    }

    // Vendor receives exact 100% of their product price across all items (zero shipping or platform charge leakage)
    const vendorPayout = parseFloat(
      existing.items
        .reduce((sum, it) => {
          const unitVendorPrice = Number(it.vendorPrice != null ? it.vendorPrice : it.price) || 0;
          const qty = Number(it.quantity) || 1;
          return sum + unitVendorPrice * qty;
        }, 0)
        .toFixed(2)
    );

    const updatedOrder = await tx.order.update({
      where: { id: orderId },
      data: {
        status: 'delivered',
        paymentStatus: 'paid',
      },
      include: { items: true },
    });

    if (existing.vendorId && !allPaidOut && vendorPayout > 0) {
      await tx.vendor.update({
        where: { id: existing.vendorId },
        data: {
          walletBalance: { increment: vendorPayout },
        },
      });

      await tx.orderItem.updateMany({
        where: { orderId },
        data: { vendorPaidOut: true },
      });

      await recordVendorCredit(tx, {
        orderId,
        vendorId: existing.vendorId,
        vendorAmount: vendorPayout,
        commission: Number(existing.commission) || 0,
        orderTotal: Number(existing.total) || 0,
      });
    }

    return { alreadySettled: false, order: updatedOrder, vendorPayout };
  });
}

module.exports = {
  settleTraditionalOrderDelivery,
};
