const express = require('express');
const multer  = require('multer');
const prisma  = require('../../lib/prisma');
const { uploadToS3 }   = require('../../lib/s3');
const { verifyToken }  = require('../../middleware/auth');
const { requireRole }  = require('../../middleware/rbac');
const { calculateItemPricing } = require('../../lib/pricing');
const { isValidIndianPincode } = require('../../lib/shiprocket');
const { normalizeEan } = require('../../lib/ean');

const router = express.Router();
router.use(verifyToken, requireRole('vendor'));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/** POST /api/vendor/products/preview-price — Live preview of customer price & commission */
router.post('/preview-price', async (req, res) => {
  try {
    const { vendorPrice, basePrice, mrp, categoryId, fulfillmentType } = req.body;
    const isQuick = fulfillmentType === 'quick_commerce' || fulfillmentType === 'quick';
    const pricing = await calculateItemPricing({
      vendorPrice: vendorPrice != null ? parseFloat(vendorPrice) : undefined,
      basePrice: basePrice != null ? parseFloat(basePrice) : undefined,
      mrp: mrp ? parseFloat(mrp) : null,
      context: { vendorId: req.user.vendorId, categoryId, vertical: isQuick ? 'quick' : 'shop' }
    });
    const cleanPrice = Number(vendorPrice || basePrice || pricing.vendorPrice || 0);
    return res.json({
      success: true,
      pricing: {
        ...pricing,
        customerPrice: cleanPrice,
        vendorPrice: cleanPrice,
        checkoutCommissionEstimate: pricing.commissionAmount,
        mrpExceeded: Boolean(mrp && cleanPrice > parseFloat(mrp))
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/vendor/products — FR-02.2: Vendor's own products */
router.get('/', async (req, res) => {
  try {
    const { status, page = 1, limit = 100, q, channel } = req.query;
    const where = { vendorId: req.user.vendorId };
    if (status) where.status = status;
    else where.status = { not: 'deleted' };
    if (q) {
      const qClean = String(q).trim();
      const qEan = normalizeEan(qClean);
      where.OR = [
        { name: { contains: qClean, mode: 'insensitive' } },
        ...(qEan
          ? [
              { ean: { contains: qEan, mode: 'insensitive' } },
              { variants: { some: { ean: { contains: qEan, mode: 'insensitive' } } } },
            ]
          : []),
      ];
    }

    // Strict filter: vendor goods catalog ONLY allows 'traditional' and 'quick_commerce'
    // Doorstep services ('hvac_service', etc.) are excluded from vendor retail catalog
    if (channel === 'traditional' || channel === 'quick_commerce') {
      where.fulfillmentType = channel;
    } else {
      where.fulfillmentType = { in: ['traditional', 'quick_commerce'] };
    }

    const pageNum = Number(page);
    const limitNum = Number(limit);

    const [products, total, traditionalCount, quickCount] = await Promise.all([
      prisma.product.findMany({
        where,
        include: { variants: true, images: true, category: true },
        orderBy: { createdAt: 'desc' },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
      }),
      prisma.product.count({ where }),
      prisma.product.count({
        where: {
          vendorId: req.user.vendorId,
          status: { not: 'deleted' },
          fulfillmentType: 'traditional',
        },
      }),
      prisma.product.count({
        where: {
          vendorId: req.user.vendorId,
          status: { not: 'deleted' },
          fulfillmentType: 'quick_commerce',
        },
      }),
    ]);
    res.json({
      products,
      total,
      traditionalCount,
      quickCount,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** GET /api/vendor/products/:id */
router.get('/:id', async (req, res) => {
  try {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: { variants: true, images: true },
    });
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    res.json(product);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** POST /api/vendor/products */
function normalizeIncomingVariants(rawVariants, fallbackWeightGrams) {
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) return [];
  const cleaned = rawVariants
    .filter((v) => v && String(v.name || v.colorName || '').trim())
    .map((v) => {
      const colorName = v.colorName && String(v.colorName).trim() ? String(v.colorName).trim() : null;
      const rawHex = v.colorHex ? String(v.colorHex).trim() : '';
      const colorHex = /^#[0-9a-fA-F]{6}$/.test(rawHex) ? rawHex.toLowerCase() : null;
      const name = String(v.name || colorName || '').trim();
      const rawImages = Array.isArray(v.images)
        ? Array.from(new Set(v.images.map((u) => String(u || '').trim()).filter(Boolean))).slice(0, 8)
        : [];
      const imageUrl = v.imageUrl && String(v.imageUrl).trim()
        ? String(v.imageUrl).trim()
        : (rawImages[0] || null);
      const images = rawImages.length > 0 ? rawImages : (imageUrl ? [imageUrl] : []);
      const videoUrl = v.videoUrl && String(v.videoUrl).trim() ? String(v.videoUrl).trim() : null;
      const vPrice = Math.max(0, parseFloat(v.vendorPrice ?? v.price ?? 0) || 0);
      const mrp = v.mrp !== undefined && v.mrp !== null && v.mrp !== '' ? parseFloat(v.mrp) : null;
      const stock = Math.max(0, parseInt(v.stock ?? 0, 10) || 0);
      const weightGrams = v.weightGrams !== undefined && v.weightGrams !== null && v.weightGrams !== ''
        ? Math.max(1, parseInt(v.weightGrams, 10) || 0)
        : (fallbackWeightGrams ? Math.max(1, parseInt(fallbackWeightGrams, 10) || 0) : null);
      return {
        name,
        colorName,
        colorHex,
        imageUrl,
        images,
        videoUrl,
        price: vPrice,
        vendorPrice: vPrice,
        mrp,
        stock,
        weightGrams,
        sku: v.sku ? String(v.sku).trim() : null,
        ean: normalizeEan(v.ean),
        isDefault: Boolean(v.isDefault),
      };
    });
  if (cleaned.length > 0 && !cleaned.some((v) => v.isDefault)) {
    cleaned[0].isDefault = true;
  }
  return cleaned;
}

router.post('/', async (req, res) => {
  try {
    const { variants, images, ...data } = req.body;
    if (data.ean !== undefined) {
      data.ean = normalizeEan(data.ean);
    }
    if (data.fulfillmentType && !['traditional', 'quick_commerce'].includes(data.fulfillmentType)) {
      data.fulfillmentType = 'traditional';
    }
    const isTraditional = !data.fulfillmentType || data.fulfillmentType === 'traditional';

    // For Shop India (Shiprocket), verify vendor pincode and unit weight (auto-box dimensions if omitted)
    if (isTraditional) {
      const vendor = await prisma.vendor.findUnique({
        where: { id: req.user.vendorId },
        select: { pincode: true }
      });
      if (!vendor || !isValidIndianPincode(vendor.pincode)) {
        return res.status(400).json({
          error: 'Please set a valid 6-digit store pincode in Store Settings before adding Shop India products so Shiprocket can calculate live shipping.'
        });
      }

      const parsedVariantsTemp = normalizeIncomingVariants(variants, data.weightGrams);
      const fallbackVarWeight = parsedVariantsTemp.length > 0 ? (parsedVariantsTemp.find((v) => v.isDefault)?.weightGrams || parsedVariantsTemp[0]?.weightGrams) : null;
      const w = parseFloat(data.weightGrams || fallbackVarWeight);
      if (isNaN(w) || w < 50) {
        return res.status(400).json({
          error: 'Please enter a valid product weight (min 50g) for Shiprocket delivery.'
        });
      }
      const autoDims = w <= 500
        ? { l: 20, b: 15, h: 4 }
        : w <= 2000
          ? { l: 25, b: 20, h: 10 }
          : w <= 5000
            ? { l: 35, b: 25, h: 15 }
            : { l: 42, b: 32, h: 22 };
      data.weightGrams = w;
      data.lengthCm = parseFloat(data.lengthCm) >= 5 ? parseFloat(data.lengthCm) : autoDims.l;
      data.breadthCm = parseFloat(data.breadthCm) >= 5 ? parseFloat(data.breadthCm) : autoDims.b;
      data.heightCm = parseFloat(data.heightCm) >= 2 ? parseFloat(data.heightCm) : autoDims.h;
    }

    const parsedVariants = normalizeIncomingVariants(variants, data.weightGrams);
    if (parsedVariants.length > 0) {
      for (const pv of parsedVariants) {
        if (pv.mrp && pv.vendorPrice > pv.mrp) {
          return res.status(400).json({
            error: `Variant "${pv.name}" price (₹${pv.vendorPrice}) exceeds its MRP (₹${pv.mrp}).`
          });
        }
      }
      const defVar = parsedVariants.find((v) => v.isDefault) || parsedVariants[0];
      data.vendorPrice = defVar.vendorPrice;
      data.basePrice = defVar.vendorPrice;
      if (defVar.mrp) data.mrp = defVar.mrp;
      const totalVarStock = parsedVariants.reduce((sum, v) => sum + v.stock, 0);
      data.stock = totalVarStock;
      data.isOutOfStock = totalVarStock <= 0;
      if (isTraditional && defVar.weightGrams && !data.weightGrams) {
        data.weightGrams = defVar.weightGrams;
      }
    }

    // Single source of truth for Shop India & Quick Shopping: store clean vendorPrice in basePrice (no stale baked-in commission)
    const cleanVendorPrice = parseFloat(data.vendorPrice || data.basePrice || 0);
    if (data.mrp && cleanVendorPrice > parseFloat(data.mrp)) {
      return res.status(400).json({
        error: `Product price (₹${cleanVendorPrice}) exceeds MRP (₹${data.mrp}). Please reduce price or increase MRP.`
      });
    }
    data.basePrice = cleanVendorPrice;
    data.vendorPrice = cleanVendorPrice;

    if (data.stock !== undefined && data.stock !== null && data.stock !== '') {
      const parsedStock = Math.max(0, parseInt(data.stock, 10) || 0);
      data.stock = parsedStock;
      data.isOutOfStock = parsedStock <= 0;
    }

    const product = await prisma.product.create({
      data: {
        ...data,
        vendorId: req.user.vendorId,
        variants: parsedVariants.length ? { create: parsedVariants } : undefined,
        images: images && images.length ? { create: images.map((url, i) => ({ url, displayOrder: i })) } : undefined,
      },
      include: { variants: true, images: true },
    });
    res.status(201).json(product);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

/** POST /api/vendor/products/upload-image — S3 Image Upload */
router.post('/upload-image', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image file provided.' });
    const key = `products/${req.user.vendorId}/${Date.now()}-${req.file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    const result = await uploadToS3({
      key,
      body: req.file.buffer,
      contentType: req.file.mimetype,
      isPrivate: false,
    });
    res.json({ url: result.url, key });
  } catch (err) {
    console.error('S3 upload error:', err);
    res.status(500).json({ error: err.message || 'S3 upload failed' });
  }
});

/** POST /api/vendor/products/upload-images — Multiple S3 Images Upload */
router.post('/upload-images', upload.array('images', 10), async (req, res) => {
  try {
    const files = req.files || (req.file ? [req.file] : []);
    if (!files || files.length === 0) return res.status(400).json({ error: 'No image files provided.' });
    const uploadedUrls = [];
    for (const f of files) {
      const key = `products/${req.user.vendorId}/${Date.now()}-${Math.random().toString(36).substring(7)}-${f.originalname.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const result = await uploadToS3({
        key,
        body: f.buffer,
        contentType: f.mimetype,
        isPrivate: false,
      });
      uploadedUrls.push(result.url);
    }
    res.json({ urls: uploadedUrls });
  } catch (err) {
    console.error('Multi S3 upload error:', err);
    res.status(500).json({ error: err.message || 'Multiple S3 upload failed' });
  }
});

const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Only video files (MP4, WebM, MOV, etc.) are allowed.'));
    }
  }
});

/** POST /api/vendor/products/upload-video — S3 Video Upload (up to 100MB) */
router.post('/upload-video', (req, res, next) => {
  uploadVideo.single('video')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Video file size exceeds 100MB limit. Please compress or select a smaller video.' });
      }
      return res.status(400).json({ error: err.message || 'Video upload failed' });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No video file provided.' });
    const ext = req.file.originalname.split('.').pop() || 'mp4';
    const key = `products/${req.user.vendorId || 'common'}/videos/${Date.now()}-${Math.random().toString(36).substring(7)}.${ext}`;
    const result = await uploadToS3({
      key,
      body: req.file.buffer,
      contentType: req.file.mimetype,
      isPrivate: false,
    });
    res.json({ url: result.url });
  } catch (err) {
    console.error('Video upload error:', err);
    res.status(500).json({ error: err.message || 'Video upload failed' });
  }
});

/** PUT /api/vendor/products/:id */
router.put('/:id', async (req, res) => {
  try {
    const { variants, images, ...data } = req.body;
    if (data.ean !== undefined) {
      data.ean = normalizeEan(data.ean);
    }
    if (data.fulfillmentType && !['traditional', 'quick_commerce'].includes(data.fulfillmentType)) {
      data.fulfillmentType = 'traditional';
    }
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
    });
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const effectiveChannel = data.fulfillmentType || existing.fulfillmentType;
    const isTraditional = effectiveChannel === 'traditional';

    if (isTraditional && (data.weightGrams !== undefined || data.lengthCm !== undefined || data.breadthCm !== undefined || data.heightCm !== undefined)) {
      const w = data.weightGrams !== undefined ? parseFloat(data.weightGrams) : (existing.weightGrams || 500);
      const l = data.lengthCm !== undefined ? parseFloat(data.lengthCm) : (existing.lengthCm || 15);
      const b = data.breadthCm !== undefined ? parseFloat(data.breadthCm) : (existing.breadthCm || 15);
      const h = data.heightCm !== undefined ? parseFloat(data.heightCm) : (existing.heightCm || 10);
      if (isNaN(w) || w < 50 || isNaN(l) || l < 5 || isNaN(b) || b < 5 || isNaN(h) || h < 2) {
        return res.status(400).json({
          error: 'Shipping weight must be at least 50g and dimensions at least 5x5x2 cm.'
        });
      }
      data.weightGrams = w;
      data.lengthCm = l;
      data.breadthCm = b;
      data.heightCm = h;
    }

    const parsedVariants = Array.isArray(variants)
      ? normalizeIncomingVariants(variants, data.weightGrams ?? existing.weightGrams)
      : null;

    if (parsedVariants && parsedVariants.length > 0) {
      for (const pv of parsedVariants) {
        if (pv.mrp && pv.vendorPrice > pv.mrp) {
          return res.status(400).json({
            error: `Variant "${pv.name}" price (₹${pv.vendorPrice}) exceeds its MRP (₹${pv.mrp}).`
          });
        }
      }
      const defVar = parsedVariants.find((v) => v.isDefault) || parsedVariants[0];
      data.vendorPrice = defVar.vendorPrice;
      data.basePrice = defVar.vendorPrice;
      if (defVar.mrp) data.mrp = defVar.mrp;
      const totalVarStock = parsedVariants.reduce((sum, v) => sum + v.stock, 0);
      data.stock = totalVarStock;
      data.isOutOfStock = totalVarStock <= 0;
    }

    // Single source of truth for Shop India & Quick Shopping: store clean vendorPrice in basePrice (no stale baked-in commission)
    const cleanVendorPrice = parseFloat(data.vendorPrice ?? data.basePrice ?? existing.vendorPrice ?? existing.basePrice);
    const effectiveMrp = data.mrp ? parseFloat(data.mrp) : existing.mrp;
    if (effectiveMrp && cleanVendorPrice > effectiveMrp) {
      return res.status(400).json({
        error: `Product price (₹${cleanVendorPrice}) exceeds MRP (₹${effectiveMrp}). Please reduce price or increase MRP.`
      });
    }
    data.basePrice = cleanVendorPrice;
    data.vendorPrice = cleanVendorPrice;

    if (data.stock !== undefined && data.stock !== null && data.stock !== '') {
      const parsedStock = Math.max(0, parseInt(data.stock, 10) || 0);
      data.stock = parsedStock;
      data.isOutOfStock = data.isOutOfStock === true ? true : parsedStock <= 0;
    }

    if (Array.isArray(images)) {
      await prisma.productImage.deleteMany({ where: { productId: req.params.id } });
      if (images.length > 0) {
        await prisma.productImage.createMany({
          data: images.map((url, i) => ({ productId: req.params.id, url, displayOrder: i }))
        });
      }
    }

    if (parsedVariants !== null) {
      await prisma.productVariant.deleteMany({ where: { productId: req.params.id } });
      if (parsedVariants.length > 0) {
        await prisma.productVariant.createMany({
          data: parsedVariants.map((v) => ({ ...v, productId: req.params.id }))
        });
      }
    }

    const product = await prisma.product.update({
      where: { id: req.params.id },
      data,
      include: { variants: true, images: true },
    });
    res.json(product);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

/** PATCH /api/vendor/products/:id/stock — toggle out-of-stock or update per-variant stock */
router.patch('/:id/stock', async (req, res) => {
  try {
    const { stock, isOutOfStock, variantId } = req.body;
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
      include: { variants: true },
    });
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    if (variantId) {
      const targetVar = existing.variants.find((v) => v.id === variantId);
      if (!targetVar) return res.status(404).json({ error: 'Variant not found.' });
      const safeVarStock = Math.max(0, parseInt(stock, 10) || 0);
      await prisma.productVariant.update({
        where: { id: variantId },
        data: { stock: safeVarStock },
      });
      const updatedVars = await prisma.productVariant.findMany({
        where: { productId: req.params.id },
      });
      const totalStock = updatedVars.reduce((sum, v) => sum + (v.stock || 0), 0);
      const product = await prisma.product.update({
        where: { id: req.params.id },
        data: { stock: totalStock, isOutOfStock: totalStock <= 0 },
        include: { variants: true, images: true },
      });
      return res.json(product);
    }

    const data = {};
    if (stock !== undefined) {
      data.stock = Math.max(0, parseInt(stock, 10) || 0);
      data.isOutOfStock = data.stock <= 0;
    } else if (isOutOfStock !== undefined) {
      data.isOutOfStock = isOutOfStock;
      if (!isOutOfStock && existing.stock <= 0) {
        data.stock = 1;
      }
    }

    const product = await prisma.product.update({
      where: { id: req.params.id },
      data,
      include: { variants: true, images: true },
    });
    res.json(product);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

/** DELETE /api/vendor/products/:id — soft delete */
router.delete('/:id', async (req, res) => {
  try {
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, vendorId: req.user.vendorId },
    });
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    await prisma.product.update({
      where: { id: req.params.id },
      data: { status: 'deleted' },
    });
    res.json({ message: 'Product deleted.' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
