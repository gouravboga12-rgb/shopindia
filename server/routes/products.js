'use strict';
/**
 * server/routes/products.js
 * Public Storefront Products Catalog.
 * Implements:
 * 1. Hyper-local quick-commerce radius filtering (5km - 100km slider) with dynamic prepTime
 * 2. Services real-time technician & skill radius checking with demand capture
 * 3. Pan-India traditional e-commerce nationwide catalog (exempt from distance checks)
 */

const express = require('express');
const prisma = require('../lib/prisma');
const {
  doesRiderMatchServiceSkills,
  calcHaversineKm,
  normalizeServiceRadiusKm,
} = require('../lib/riderEligibility');
const { normalizeEan, decodeBarcodeFromBuffer } = require('../lib/ean');

const router = express.Router();

/**
 * Haversine formula to compute great-circle distance between two GPS coordinates in kilometers
 */
function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Single-source-of-truth technician availability check for storefront Services.
 * Shares skill matching (Category UUID, slug, name, keyword synonyms) and
 * strict radius validation with rider dispatch (server/lib/riderEligibility.js).
 */
function isTechnicianAvailableForService({ tech, product, customerLat, customerLng, customerCity }) {
  const hasSkill = doesRiderMatchServiceSkills(tech.skills, {
    items: [
      {
        name: product.name,
        categoryId: product.categoryId || product.category?.id || null,
        categorySlug: product.category?.slug || null,
        categoryName: product.category?.name || null,
        tags: product.tags || [],
      },
    ],
    pickupName: product.name,
  });
  if (!hasSkill) return false;

  if (customerLat !== null && customerLng !== null) {
    const techDist = calcHaversineKm(customerLat, customerLng, tech.currentLat, tech.currentLng);
    return techDist !== null && techDist <= normalizeServiceRadiusKm(tech.serviceRadiusKm);
  }

  if (customerCity && tech.address) {
    return tech.address.toLowerCase().includes(customerCity);
  }

  return false;
}

/**
 * Helper to separate clean description text from vendor showcase reviews metadata
 */
function parseProductDescription(raw) {
  if (!raw) return { description: '', showcaseReviews: [] };
  const marker = '<!--SHOWCASE_REVIEWS:';
  const idx = raw.indexOf(marker);
  if (idx !== -1) {
    const desc = raw.substring(0, idx).trim();
    try {
      const jsonStr = raw.substring(idx + marker.length).replace(/-->$/, '').trim();
      return { description: desc, showcaseReviews: JSON.parse(jsonStr) };
    } catch {
      return { description: desc, showcaseReviews: [] };
    }
  }
  return { description: raw, showcaseReviews: [] };
}

/**
 * Format a Prisma product record for API responses (used by catalog list and single-product deep link lookup)
 */
function formatProductRecord(p, options = {}) {
  const {
    vertical = mapVertical(p.fulfillmentType),
    subVertical = mapSubVertical(p.fulfillmentType, p.category, p.tags, p.name),
    distanceKm = null,
    isServiceAvailable = true,
    nearbyTechniciansCount = 0,
  } = options;

  let resolvedCategory = p.category?.name || '';
  if (!resolvedCategory && p.tags && p.tags.length) {
    const genericTags = new Set([
      'food', 'grocery', 'pharmacy', 'home_service', 'vehicle_service',
      'retail', 'veg', 'non-veg', 'rx', 'car', 'bike', 'both',
    ]);
    const specificTag = p.tags.find((t) => !genericTags.has(t.toLowerCase()));
    resolvedCategory = specificTag || p.tags[0];
  }
  if (!resolvedCategory && p.vendor?.category) resolvedCategory = p.vendor.category;

  let prepTime = subVertical === 'food' ? '25-30 mins' : '15-25 mins';
  if (vertical === 'quick') {
    if (distanceKm != null) {
      if (subVertical === 'food') {
        prepTime = distanceKm <= 5 ? '25-30 mins' : '30-40 mins';
      } else {
        prepTime = distanceKm <= 5 ? '15-20 mins' : distanceKm <= 15 ? '25-35 mins' : distanceKm <= 50 ? '45-60 mins' : 'Same-Day Express';
      }
    }
  } else if (vertical === 'services') {
    prepTime = isServiceAvailable ? 'Arrives in 45 min' : 'Currently Unavailable';
  } else {
    prepTime = '2-4 days';
  }

  const { description: cleanDesc, showcaseReviews } = parseProductDescription(p.description);
  const cleanMerchantPrice = (vertical === 'shop' || vertical === 'quick') && p.vendorPrice != null && p.vendorPrice > 0
    ? p.vendorPrice
    : p.basePrice;

  return {
    id: p.id,
    title: p.name,
    name: p.name,
    description: cleanDesc,
    showcaseReviews: showcaseReviews || [],
    price: cleanMerchantPrice,
    originalPrice: p.mrp || cleanMerchantPrice,
    rating: p.ratingAvg,
    ratingCount: p.ratingCount,
    image: p.images && p.images.length ? p.images[0].url : '',
    images: p.images && p.images.length ? p.images.map((img) => img.url) : [],
    videoUrl: p.videoUrl || null,
    category: resolvedCategory,
    categoryId: p.categoryId,
    brand: p.brand || (() => {
      const lowerName = (p.name || '').toLowerCase();
      if (lowerName.includes('iphone') || lowerName.includes('ipad') || lowerName.includes('apple')) return 'Apple';
      if (lowerName.includes('samsung') || lowerName.includes('galaxy')) return 'Samsung';
      if (lowerName.includes('oneplus') || lowerName.includes('nord')) return 'OnePlus';
      if (lowerName.includes('levis') || lowerName.includes("levi's")) return "Levi's";
      if (lowerName.includes('lego')) return 'LEGO';
      if (lowerName.includes('wildcraft')) return 'Wildcraft';
      if (lowerName.includes('boat')) return 'boAt';
      if (lowerName.includes('nike')) return 'Nike';
      if (lowerName.includes('puma')) return 'Puma';
      if (lowerName.includes('sony')) return 'Sony';
      return '';
    })(),
    ean: p.ean || null,
    vertical,
    subVertical,
    stock: p.stock,
    isOutOfStock: p.isOutOfStock || p.stock <= 0,
    variants: Array.isArray(p.variants) && p.variants.length > 0
      ? p.variants.map((v) => {
          const vPrice = (vertical === 'shop' || vertical === 'quick') && v.vendorPrice != null && v.vendorPrice > 0
            ? v.vendorPrice
            : v.price;
          const vImages = Array.isArray(v.images) && v.images.length > 0
            ? v.images
            : (v.imageUrl ? [v.imageUrl] : []);
          return {
            id: v.id,
            name: v.name,
            colorName: v.colorName || null,
            colorHex: v.colorHex || null,
            imageUrl: v.imageUrl || vImages[0] || null,
            images: vImages,
            videoUrl: v.videoUrl || null,
            price: vPrice,
            vendorPrice: v.vendorPrice ?? v.price,
            mrp: v.mrp || p.mrp || vPrice,
            stock: v.stock ?? 0,
            isOutOfStock: (v.stock ?? 0) <= 0,
            weightGrams: v.weightGrams || p.weightGrams || null,
            sku: v.sku || null,
            ean: v.ean || null,
            isDefault: Boolean(v.isDefault),
          };
        })
      : [],
    weightGrams: p.weightGrams || null,
    lengthCm: p.lengthCm || null,
    breadthCm: p.breadthCm || null,
    heightCm: p.heightCm || null,
    isAssured: false,
    vendor: {
      id: p.vendor?.id,
      name: p.vendor?.businessName,
      city: p.vendor?.city,
      pincode: p.vendor?.pincode,
      lat: p.vendor?.lat,
      lng: p.vendor?.lng,
      deliveryRadiusKm: Math.min(6, p.vendor?.deliveryRadiusKm || 6),
      isOnline: p.vendor?.isOnline !== false,
      distanceKm: distanceKm != null ? distanceKm : undefined,
    },
    distanceKm: distanceKm != null ? distanceKm : undefined,
    isServiceAvailable: vertical === 'services' ? isServiceAvailable : undefined,
    nearbyTechniciansCount: vertical === 'services' ? nearbyTechniciansCount : undefined,
    isVeg: (() => {
      const tagsLower = (p.tags || []).map((t) => t.toLowerCase().trim());
      if (tagsLower.some((t) => t === 'non-veg' || t === 'nonveg' || t === 'non veg')) return false;
      return true;
    })(),
    prepTime,
    restaurantName: subVertical === 'food' ? p.brand || 'ShopIndia Cloud Kitchen' : undefined,
    cuisine: subVertical === 'food' ? p.tags?.[0] || 'Indian & Continental' : undefined,
    requiresPrescription: (() => {
      if (subVertical !== 'pharmacy') return false;
      const tags = (p.tags || []).map((t) => t.toLowerCase().trim());
      if (tags.includes('rx_required') || tags.includes('rx') || tags.includes('prescription_required')) return true;
      if (tags.includes('rx_optional') || tags.includes('prescription_optional') || tags.includes('otc')) return false;
      return p.name.toLowerCase().includes('tablet') || p.name.toLowerCase().includes('capsule');
    })(),
    prescriptionOptional: (() => {
      if (subVertical !== 'pharmacy') return false;
      const tags = (p.tags || []).map((t) => t.toLowerCase().trim());
      return tags.includes('rx_optional') || tags.includes('prescription_optional');
    })(),
    dosageForm: subVertical === 'pharmacy' ? (p.name.includes('Syrup') ? 'Syrup' : 'Tablet / Capsule') : undefined,
    packSize: subVertical === 'pharmacy' ? '10 Units / Strip' : undefined,
    serviceType: subVertical === 'vehicle_service' ? 'vehicle' : vertical === 'services' ? 'home' : undefined,
    serviceSlots:
      p.serviceSlots && p.serviceSlots.length > 0
        ? p.serviceSlots
        : vertical === 'services'
        ? ['08:00 AM', '10:00 AM', '01:00 PM', '04:00 PM', '06:00 PM']
        : [],
    durationEstimate: p.durationEstimate || (vertical === 'services' ? '45 - 90 mins' : undefined),
    warrantyDays: vertical === 'services' ? 30 : undefined,
    vehicleType: subVertical === 'vehicle_service' ? 'both' : undefined,
    serviceLocationType: subVertical === 'vehicle_service' ? 'both' : undefined,
  };
}

/** GET /api/products/vertical-availability — lightweight location check for Shop, Quick, and Services */
router.get('/vertical-availability', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const { lat, lng, city, pincode } = req.query;

    const customerLat = lat !== undefined && lat !== '' && !isNaN(parseFloat(lat)) ? parseFloat(lat) : null;
    const customerLng = lng !== undefined && lng !== '' && !isNaN(parseFloat(lng)) ? parseFloat(lng) : null;
    const customerCity = city ? String(city).trim().toLowerCase() : null;
    const customerPincode = pincode ? String(pincode).trim() : null;
    const hasLocation = (customerLat !== null && customerLng !== null) || Boolean(customerCity) || Boolean(customerPincode);

    const [products, technicians] = await Promise.all([
      prisma.product.findMany({
        where: { status: 'active' },
        select: {
          name: true,
          tags: true,
          fulfillmentType: true,
          categoryId: true,
          category: { select: { id: true, name: true, slug: true } },
          vendor: {
            select: {
              isActive: true,
              isOnline: true,
              supportsQuick: true,
              lat: true,
              lng: true,
              city: true,
              pincode: true,
              deliveryRadiusKm: true,
            },
          },
        },
      }),
      prisma.riderProfile.findMany({
        where: {
          isActive: true,
          isApproved: true,
          isOnline: true,
          partnerType: { in: ['service', 'both'] },
        },
        select: {
          currentLat: true,
          currentLng: true,
          address: true,
          serviceRadiusKm: true,
          skills: true,
        },
      }),
    ]);

    let shop = false;
    let quick = false;
    let services = false;

    for (const p of products) {
      const vertical = mapVertical(p.fulfillmentType);

      if (vertical === 'shop') {
        if (!shop && (!p.vendor || p.vendor.isActive !== false)) {
          shop = true;
        }
        continue;
      }

      if (vertical === 'quick') {
        if (quick) continue;
        if (p.vendor && (p.vendor.isActive === false || p.vendor.supportsQuick === false || p.vendor.isOnline === false)) {
          continue;
        }
        const maxRadius = Math.min(6, Math.max(5, p.vendor?.deliveryRadiusKm || 6));
        if (customerLat !== null && customerLng !== null) {
          if (p.vendor?.lat != null && p.vendor?.lng != null) {
            if (haversineDistanceKm(customerLat, customerLng, p.vendor.lat, p.vendor.lng) <= maxRadius) {
              quick = true;
            }
          } else if (customerCity && p.vendor?.city) {
            const vCity = p.vendor.city.toLowerCase();
            if (vCity.includes(customerCity) || customerCity.includes(vCity)) quick = true;
          }
        } else if (customerCity || customerPincode) {
          const vCity = p.vendor?.city?.toLowerCase() || '';
          const cityMatch = Boolean(customerCity && vCity && (vCity.includes(customerCity) || customerCity.includes(vCity)));
          const pinMatch = Boolean(customerPincode && p.vendor?.pincode && p.vendor.pincode === customerPincode);
          if (cityMatch || pinMatch || (!p.vendor?.city && !p.vendor?.pincode)) {
            quick = true;
          }
        } else {
          quick = true;
        }
        continue;
      }

      if (vertical === 'services') {
        if (services) continue;
        if (!hasLocation) {
          services = true;
          continue;
        }
        const hasTech = technicians.some((tech) =>
          isTechnicianAvailableForService({ tech, product: p, customerLat, customerLng, customerCity })
        );
        if (hasTech) services = true;
      }
    }

    res.json({ shop, quick, services });
  } catch (err) {
    console.error('[Products] vertical-availability error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/products — public storefront catalog */
router.get('/', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const { lat, lng, city, pincode, vertical: requestedVertical } = req.query;

    const customerLat = lat !== undefined && lat !== '' && !isNaN(parseFloat(lat)) ? parseFloat(lat) : null;
    const customerLng = lng !== undefined && lng !== '' && !isNaN(parseFloat(lng)) ? parseFloat(lng) : null;
    const customerCity = city ? String(city).trim().toLowerCase() : null;
    const customerPincode = pincode ? String(pincode).trim() : null;

    const products = await prisma.product.findMany({
      where: { status: 'active' },
      include: {
        variants: true,
        images: { orderBy: { displayOrder: 'asc' } },
        vendor: {
          select: {
            id: true,
            businessName: true,
            category: true,
            city: true,
            pincode: true,
            lat: true,
            lng: true,
            deliveryRadiusKm: true,
            supportsQuick: true,
            isActive: true,
            isOnline: true,
          },
        },
        category: { select: { id: true, name: true, slug: true, vertical: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // If query could involve Services services, fetch active, approved technicians
    let technicians = [];
    if (!requestedVertical || requestedVertical === 'services') {
      try {
        technicians = await prisma.riderProfile.findMany({
          where: {
            isActive: true,
            isApproved: true,
            isOnline: true,
            partnerType: { in: ['service', 'both'] },
          },
          select: {
            id: true,
            currentLat: true,
            currentLng: true,
            address: true,
            serviceRadiusKm: true,
            skills: true,
            isOnline: true,
          },
        });
      } catch (techErr) {
        console.warn('[Products] Technician query warning:', techErr.message);
      }
    }

    const mapped = [];

    for (const p of products) {
      const vertical = mapVertical(p.fulfillmentType);
      const subVertical = mapSubVertical(
        p.fulfillmentType,
        p.category,
        p.tags,
        p.name
      );

      // Filter by requested vertical if query specified
      if (requestedVertical && vertical !== requestedVertical) {
        continue;
      }

      let distanceKm = null;

      // ─── Hyper-Local Filtering for Quick Commerce ──────────────────────────
      if (p.fulfillmentType === 'quick_commerce') {
        // If vendor explicitly turned off quick orders, is offline, or is inactive, exclude
        if (p.vendor && (p.vendor.isActive === false || p.vendor.supportsQuick === false || p.vendor.isOnline === false)) {
          continue;
        }

        const maxRadius = Math.min(6, Math.max(5, p.vendor?.deliveryRadiusKm || 6));

        if (customerLat !== null && customerLng !== null) {
          if (p.vendor?.lat != null && p.vendor?.lng != null) {
            const dist = haversineDistanceKm(customerLat, customerLng, p.vendor.lat, p.vendor.lng);
            if (dist > maxRadius) {
              continue;
            }
            distanceKm = Math.round(dist * 10) / 10;
          } else if (customerCity && p.vendor?.city) {
            const vendorCity = p.vendor.city.toLowerCase();
            if (!vendorCity.includes(customerCity) && !customerCity.includes(vendorCity)) {
              continue;
            }
          }
        } else if (customerCity || customerPincode) {
          // No GPS provided, but city or pincode provided
          let matched = false;
          if (customerCity && p.vendor?.city) {
            const vCity = p.vendor.city.toLowerCase();
            if (vCity.includes(customerCity) || customerCity.includes(vCity)) matched = true;
          }
          if (customerPincode && p.vendor?.pincode && p.vendor.pincode === customerPincode) {
            matched = true;
          }
          if (!matched && (p.vendor?.city || p.vendor?.pincode)) {
            continue;
          }
        }
      }

      // ─── Doorstep Services Technician Availability ─────────────────
      let isServiceAvailable = true;
      let nearbyTechniciansCount = 0;

      if (vertical === 'services') {
        if ((customerLat !== null && customerLng !== null) || customerCity || customerPincode) {
          const matchingTechnicians = technicians.filter((tech) =>
            isTechnicianAvailableForService({ tech, product: p, customerLat, customerLng, customerCity })
          );

          nearbyTechniciansCount = matchingTechnicians.length;
          isServiceAvailable = matchingTechnicians.length > 0;
        }
      }

      mapped.push(
        formatProductRecord(p, {
          vertical,
          subVertical,
          distanceKm,
          isServiceAvailable,
          nearbyTechniciansCount,
        })
      );
    }

    res.json(mapped);
  } catch (err) {
    console.error('[Products] GET error:', err);
    res.status(500).json({ error: err.message });
  }
});

async function findProductByEanCode(rawCode) {
  const code = normalizeEan(rawCode);
  if (!code) return null;
  const product = await prisma.product.findFirst({
    where: {
      status: 'active',
      fulfillmentType: { in: ['traditional', 'quick_commerce'] },
      OR: [
        { ean: { equals: code, mode: 'insensitive' } },
        { variants: { some: { ean: { equals: code, mode: 'insensitive' } } } },
      ],
    },
    include: {
      variants: true,
      images: { orderBy: { displayOrder: 'asc' } },
      vendor: {
        select: {
          id: true,
          businessName: true,
          category: true,
          city: true,
          pincode: true,
          lat: true,
          lng: true,
          deliveryRadiusKm: true,
          supportsQuick: true,
          isActive: true,
          isOnline: true,
        },
      },
      category: { select: { id: true, name: true, slug: true, vertical: true } },
    },
  });
  if (!product) return null;
  const matchedVariant = Array.isArray(product.variants)
    ? product.variants.find((v) => normalizeEan(v.ean) === code)
    : null;
  return {
    ean: code,
    product: formatProductRecord(product),
    matchedVariantId: matchedVariant?.id || null,
  };
}

/**
 * GET /api/products/ean/:code — Lookup an active ShopIndia or Quick product/variant by EAN barcode
 */
router.get('/ean/:code', async (req, res) => {
  try {
    const code = normalizeEan(req.params.code);
    if (!code) {
      return res.status(400).json({ error: 'Valid EAN barcode number is required.' });
    }
    const match = await findProductByEanCode(code);
    if (!match) {
      return res.status(404).json({ error: `No active product found for EAN "${code}".` });
    }
    return res.json(match);
  } catch (err) {
    console.error('[Products] GET /ean/:code error:', err);
    return res.status(500).json({ error: 'Failed to look up EAN product' });
  }
});

/**
 * POST /api/products/decode-barcode — Decode an EAN/UPC barcode from a base64 camera snapshot
 */
router.post('/decode-barcode', async (req, res) => {
  try {
    const { base64, lookup } = req.body || {};
    if (!base64 || typeof base64 !== 'string') {
      return res.status(400).json({ error: 'Image base64 payload is required.' });
    }
    const cleanB64 = base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    const ean = await decodeBarcodeFromBuffer(buffer);
    if (!ean) {
      return res.json({ ean: null, found: false, product: null, matchedVariantId: null });
    }
    if (lookup) {
      const match = await findProductByEanCode(ean);
      return res.json({
        ean,
        found: true,
        product: match?.product || null,
        matchedVariantId: match?.matchedVariantId || null,
      });
    }
    return res.json({ ean, found: true });
  } catch (err) {
    console.error('[Products] POST /decode-barcode error:', err);
    return res.status(500).json({ error: err.message || 'Failed to decode barcode image' });
  }
});

/**
 * GET /api/products/:id — Retrieve single product by exact unique ID (used by shared links & deep links)
 */
router.get('/:id', async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        variants: true,
        images: { orderBy: { displayOrder: 'asc' } },
        vendor: {
          select: {
            id: true,
            businessName: true,
            category: true,
            city: true,
            pincode: true,
            lat: true,
            lng: true,
            deliveryRadiusKm: true,
            supportsQuick: true,
            isActive: true,
            isOnline: true,
          },
        },
        category: { select: { id: true, name: true, slug: true, vertical: true } },
      },
    });
    if (!product || product.status !== 'active') {
      return res.status(404).json({ error: 'Product not found' });
    }
    return res.json(formatProductRecord(product));
  } catch (err) {
    console.error('[Products] GET /:id error:', err);
    return res.status(500).json({ error: 'Failed to load product' });
  }
});

/**
 * POST /api/products/demand-lead
 * Captures demand for unserved localities when customer taps "Notify Me When Available"
 */
router.post('/demand-lead', async (req, res) => {
  try {
    const { userId, phone, category, serviceName, pincode, city, locality, lat, lng } = req.body;

    if (!serviceName) {
      return res.status(400).json({ error: 'Service name is required' });
    }

    let finalLocality = locality ? String(locality).trim() : null;
    let finalCity = city ? String(city).trim() : null;

    if (!finalLocality && finalCity && finalCity.includes(',')) {
      finalLocality = finalCity;
      finalCity = finalCity.split(',').pop().trim();
    }

    const lead = await prisma.serviceDemandLead.create({
      data: {
        userId: userId || null,
        phone: phone || null,
        category: category || 'general_service',
        serviceName,
        pincode: pincode ? String(pincode).trim() : null,
        city: finalCity,
        locality: finalLocality,
        lat: lat ? parseFloat(lat) : null,
        lng: lng ? parseFloat(lng) : null,
        status: 'pending',
      },
    });

    res.status(201).json({ success: true, lead });
  } catch (err) {
    console.error('[DemandLead] Error saving lead:', err);
    res.status(500).json({ error: err.message });
  }
});

function mapVertical(fulfillmentType) {
  switch (String(fulfillmentType || '').toLowerCase()) {
    case 'quick':
    case 'quick_commerce':
      return 'quick';
    case 'hvac':
    case 'hvac_service':
    case 'service':
    case 'services':
    case 'home_service':
    case 'vehicle_service':
      return 'services';
    default:
      return 'shop';
  }
}

function mapSubVertical(fulfillmentType, category, tags, name) {
  const text = `${typeof category === 'string' ? category : (category?.name || '')} ${(tags || []).join(' ')} ${name || ''}`.toLowerCase();

  if (fulfillmentType === 'quick_commerce') {
    const catVertical = (category?.vertical || '').toLowerCase();
    if (catVertical.startsWith('quick_')) {
      return catVertical.replace('quick_', '');
    }
    if (
      text.includes('pharma') ||
      text.includes('medicine') ||
      text.includes('tablet') ||
      text.includes('capsule') ||
      text.includes('syrup') ||
      text.includes('first aid')
    ) {
      return 'pharmacy';
    }
    if (
      text.includes('food') ||
      text.includes('biryani') ||
      text.includes('pizza') ||
      text.includes('burger') ||
      text.includes('meal') ||
      text.includes('paneer butter') ||
      text.includes('kitchen') ||
      text.includes('roll')
    ) {
      return 'food';
    }
    return 'grocery';
  }

  const ft = String(fulfillmentType || '').toLowerCase();
  if (ft === 'hvac' || ft === 'hvac_service' || ft === 'service' || ft === 'services' || ft === 'home_service' || ft === 'vehicle_service') {
    if (
      ft === 'vehicle_service' ||
      text.includes('car') ||
      text.includes('bike') ||
      text.includes('vehicle') ||
      text.includes('mechanic') ||
      text.includes('towing') ||
      text.includes('battery jump') ||
      text.includes('wheel')
    ) {
      return 'vehicle_service';
    }
    return 'home_service';
  }

  return 'fashion';
}

module.exports = router;