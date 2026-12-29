const express = require('express');
const prisma = require('../../lib/prisma');
const customerAuth = require('../../middleware/customerAuth');

const router = express.Router();

router.use(customerAuth);

function formatWishlistProduct(prod) {
  if (!prod) return null;
  const price =
    prod.vendorPrice != null && Number(prod.vendorPrice) > 0
      ? Number(prod.vendorPrice)
      : Number(prod.basePrice || 0);
  const mrp = prod.mrp != null && Number(prod.mrp) > 0 ? Number(prod.mrp) : price;
  const ft = String(prod.fulfillmentType || '').toLowerCase();
  const vertical =
    ft === 'quick_commerce' || ft === 'quick'
      ? 'quick'
      : ft === 'hvac_service' || ft === 'hvac' || ft === 'services'
      ? 'services'
      : 'shop';

  return {
    ...prod,
    title: prod.name,
    price,
    originalPrice: mrp,
    image: prod.images?.[0]?.url || '',
    vertical,
  };
}

/** GET /api/customer/wishlist */
router.get('/', async (req, res) => {
  try {
    const rawItems = await prisma.wishlistItem.findMany({
      where: { userId: req.user.userId },
      include: {
        product: {
          include: {
            images: { orderBy: { displayOrder: 'asc' } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const items = rawItems
      .filter((it) => it.product && it.product.status !== 'deleted')
      .map((it) => ({
        ...it,
        product: formatWishlistProduct(it.product),
      }));

    // Return both full `items` (for mobile app) and `wishlist` product IDs (for website CustomerContext)
    res.json({
      items,
      wishlist: items.map((it) => it.productId),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/customer/wishlist  { productId, priceDropAlert? } */
router.post('/', async (req, res) => {
  try {
    const { productId, priceDropAlert } = req.body || {};
    if (!productId) return res.status(400).json({ error: 'productId required.' });
    let wishlist = await prisma.wishlist.findUnique({ where: { userId: req.user.userId } });
    if (!wishlist) {
      wishlist = await prisma.wishlist.create({ data: { userId: req.user.userId } });
    }
    const item = await prisma.wishlistItem.upsert({
      where: { wishlistId_productId: { wishlistId: wishlist.id, productId } },
      update: { priceDropAlert: Boolean(priceDropAlert) },
      create: {
        wishlistId: wishlist.id,
        userId: req.user.userId,
        productId,
        priceDropAlert: Boolean(priceDropAlert),
      },
    });
    res.status(201).json({ item });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/customer/wishlist/toggle  { productId } */
router.post('/toggle', async (req, res) => {
  try {
    const { productId } = req.body || {};
    if (!productId) return res.status(400).json({ error: 'productId required.' });

    const existing = await prisma.wishlistItem.findFirst({
      where: { userId: req.user.userId, productId },
    });

    if (existing) {
      await prisma.wishlistItem.deleteMany({
        where: { userId: req.user.userId, productId },
      });
      return res.json({ wishlisted: false });
    }

    let wishlist = await prisma.wishlist.findUnique({ where: { userId: req.user.userId } });
    if (!wishlist) {
      wishlist = await prisma.wishlist.create({ data: { userId: req.user.userId } });
    }
    await prisma.wishlistItem.upsert({
      where: { wishlistId_productId: { wishlistId: wishlist.id, productId } },
      update: {},
      create: {
        wishlistId: wishlist.id,
        userId: req.user.userId,
        productId,
      },
    });
    return res.status(201).json({ wishlisted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** DELETE /api/customer/wishlist/:productId */
router.delete('/:productId', async (req, res) => {
  try {
    await prisma.wishlistItem.deleteMany({
      where: { userId: req.user.userId, productId: req.params.productId },
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** PATCH /api/customer/wishlist/:productId  { priceDropAlert } */
router.patch('/:productId', async (req, res) => {
  try {
    const item = await prisma.wishlistItem.updateMany({
      where: { userId: req.user.userId, productId: req.params.productId },
      data: { priceDropAlert: Boolean(req.body?.priceDropAlert) },
    });
    res.json({ ok: item.count > 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
