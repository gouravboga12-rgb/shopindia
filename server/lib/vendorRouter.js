'use strict';
/**
 * Smart Nearby Vendor Consolidation Router — STRICTLY for Shop India ('traditional') ONLY.
 *
 * Implements Cost-Aware Nearby Vendor Consolidation:
 *   Case 1: Multiple nearby vendors stock all ordered items -> pick lowest live Shiprocket rate -> fastest ETA -> nearest GPS.
 *   Case 2: Closer vendor missing 1 item vs another vendor stocking ALL items -> compare consolidated 1-parcel vs split rate.
 *   Case 3: No single vendor has all items -> Weighted Greedy Set-Cover split across minimum nearby vendors.
 *
 * Price Protection Guard: Never routes an item to an alternative vendor whose price exceeds the listing price clicked by customer.
 */

const prisma = require('./prisma');
const { computeParcelDimensions, getShiprocketRates } = require('./shiprocket');

function haversineKm(lat1, lng1, lat2, lng2) {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function pincodeProximityScore(pinA, pinB) {
  const a = String(pinA || '').trim();
  const b = String(pinB || '').trim();
  if (!a || !b) return 9999;
  if (a === b) return 1;
  if (a.slice(0, 3) === b.slice(0, 3)) return 10;
  if (a.slice(0, 2) === b.slice(0, 2)) return 100;
  if (a.slice(0, 1) === b.slice(0, 1)) return 500;
  return 1500;
}

function estimateDistanceKm(vendor, deliveryPincode, deliveryLat, deliveryLng) {
  const gpsDist = haversineKm(vendor?.lat, vendor?.lng, deliveryLat, deliveryLng);
  if (gpsDist !== null) return gpsDist;
  return pincodeProximityScore(vendor?.pincode, deliveryPincode);
}

function parseMinEtaDays(etdStr) {
  if (!etdStr) return 5;
  const m = String(etdStr).match(/\d+/);
  return m ? parseInt(m[0], 10) : 5;
}

function normalizeProductMatchKey(p) {
  const name = String(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const brand = String(p.brand || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const cat = String(p.categoryId || '');
  return `${name}::${brand}::${cat}`;
}

function findMatchingVariantForItem(product, originalItem, isSameProduct) {
  if (!originalItem?.variantId && !originalItem?.variantName) return null;
  const list = Array.isArray(product?.variants) ? product.variants : [];
  if (isSameProduct && originalItem.variantId) {
    const byId = list.find((v) => v.id === originalItem.variantId);
    if (byId) return byId;
  }
  if (originalItem.variantName) {
    const targetName = String(originalItem.variantName).trim().toLowerCase();
    return list.find((v) => String(v.name || '').trim().toLowerCase() === targetName) || null;
  }
  return null;
}

async function quoteVendorGroup({ vendor, assignedEntries, deliveryPincode, distanceKm }) {
  const parcel = computeParcelDimensions(
    assignedEntries.map((e) => ({
      weightGrams: e.chosenVariant?.weightGrams ?? e.originalItem.weightGrams ?? e.chosenProduct.weightGrams,
      lengthCm: e.chosenProduct.lengthCm,
      breadthCm: e.chosenProduct.breadthCm,
      heightCm: e.chosenProduct.heightCm,
      quantity: e.quantity,
    }))
  );

  const itemsSubtotal = assignedEntries.reduce(
    (sum, e) => {
      const unitP = e.chosenVariant
        ? Number(e.chosenVariant.vendorPrice != null && e.chosenVariant.vendorPrice > 0 ? e.chosenVariant.vendorPrice : e.chosenVariant.price)
        : e.originalItem.variantId
        ? Number(e.originalItem.vendorPrice ?? e.originalItem.price ?? 0)
        : Number(e.chosenProduct.vendorPrice ?? e.chosenProduct.basePrice ?? 0);
      return sum + (unitP * e.quantity);
    },
    0
  );

  const shiprocket = await getShiprocketRates({
    pickupPincode: vendor?.pincode,
    deliveryPincode,
    weightKg: parcel.weightKg,
    lengthCm: parcel.lengthCm,
    breadthCm: parcel.breadthCm,
    heightCm: parcel.heightCm,
    declaredValue: itemsSubtotal || 500,
    cod: 0,
  });

  return {
    vendorId: vendor?.id || null,
    vendorName: vendor?.businessName || 'ShopIndia Partner Store',
    vendorCity: vendor?.city || 'India',
    pickupPincode: vendor?.pincode || null,
    distanceKm,
    parcel,
    shiprocket,
    items: assignedEntries.map((e) => {
      const mv = e.chosenVariant || null;
      const vPrice = mv
        ? Number(mv.vendorPrice != null && mv.vendorPrice > 0 ? mv.vendorPrice : mv.price)
        : e.originalItem.variantId
        ? Number(e.originalItem.vendorPrice ?? e.originalItem.price ?? e.chosenProduct.vendorPrice ?? e.chosenProduct.basePrice ?? 0)
        : Number(e.chosenProduct.vendorPrice ?? e.chosenProduct.basePrice ?? e.originalItem.price ?? 0);
      return {
        ...e.originalItem,
        productId: e.chosenProduct.id,
        originalProductId: e.originalItem.productId,
        variantId: mv?.id || e.originalItem.variantId || null,
        variantName: mv?.name || e.originalItem.variantName || null,
        vendorId: e.chosenProduct.vendorId,
        name: (mv?.name || e.originalItem.variantName)
          ? `${e.chosenProduct.name} (${mv?.name || e.originalItem.variantName})`
          : e.chosenProduct.name,
        price: vPrice,
        vendorPrice: vPrice,
        basePrice: Number(mv?.price ?? e.chosenProduct.basePrice ?? e.originalItem.price ?? 0),
        mrp: mv?.mrp ?? e.originalItem.mrp ?? e.chosenProduct.mrp,
        categoryId: e.chosenProduct.categoryId,
        categoryName: e.originalItem.categoryName,
        weightGrams: mv?.weightGrams ?? e.originalItem.weightGrams ?? e.chosenProduct.weightGrams,
        lengthCm: e.chosenProduct.lengthCm,
        breadthCm: e.chosenProduct.breadthCm,
        heightCm: e.chosenProduct.heightCm,
        fulfillmentType: 'traditional',
        vertical: 'shop',
        routedFromOriginal: e.chosenProduct.id !== e.originalItem.productId,
      };
    }),
  };
}

/**
 * Route Shop India traditional items across nearby vendors and calculate live Shiprocket parcel rates.
 */
async function routeTraditionalItems({
  traditionalItems = [],
  deliveryPincode,
  deliveryLat = null,
  deliveryLng = null,
} = {}) {
  if (!Array.isArray(traditionalItems) || traditionalItems.length === 0) {
    return { groups: [], allServiceable: true, totalShippingFee: 0 };
  }

  const requestedIds = Array.from(new Set(traditionalItems.map((i) => i.productId).filter(Boolean)));
  const dbProducts = await prisma.product.findMany({
    where: { id: { in: requestedIds } },
    include: {
      variants: true,
      vendor: {
        select: {
          id: true,
          businessName: true,
          city: true,
          state: true,
          pincode: true,
          lat: true,
          lng: true,
          isActive: true,
          isOnline: true,
          approvalStatus: true,
        },
      },
    },
  });
  const dbProdMap = new Map(dbProducts.map((p) => [p.id, p]));

  // Find alternative active/approved Shop India vendors carrying identical items (matching Name + Brand + Category)
  const namesToMatch = Array.from(new Set(dbProducts.map((p) => p.name).filter(Boolean)));
  let candidatePool = dbProducts;
  if (namesToMatch.length > 0) {
    candidatePool = await prisma.product.findMany({
      where: {
        status: 'active',
        fulfillmentType: 'traditional',
        OR: [
          { id: { in: requestedIds } },
          {
            isOutOfStock: false,
            stock: { gt: 0 },
            name: { in: namesToMatch, mode: 'insensitive' },
            vendor: {
              isActive: true,
              isOnline: true,
              approvalStatus: 'approved',
            },
          },
        ],
      },
      include: {
        variants: true,
        vendor: {
          select: {
            id: true,
            businessName: true,
            city: true,
            state: true,
            pincode: true,
            lat: true,
            lng: true,
            isActive: true,
            isOnline: true,
            approvalStatus: true,
          },
        },
      },
    });
  }

  // Group candidates by normalized identity
  const poolByMatchKey = new Map();
  for (const p of candidatePool) {
    const key = normalizeProductMatchKey(p);
    if (!poolByMatchKey.has(key)) poolByMatchKey.set(key, []);
    poolByMatchKey.get(key).push(p);
  }

  // Build eligible candidate vendors for each cart line item
  const itemRequirements = [];
  for (let idx = 0; idx < traditionalItems.length; idx++) {
    const item = traditionalItems[idx];
    const orig = dbProdMap.get(item.productId);
    const qty = Math.max(1, Number(item.quantity) || 1);

    if (!orig) {
      itemRequirements.push({
        idx,
        originalItem: item,
        quantity: qty,
        candidates: [],
      });
      continue;
    }

    // Strict variant-aware stock & price-protection filtering
    const hasVariantReq = Boolean(item.variantId || item.variantName);
    const origVariant = hasVariantReq ? findMatchingVariantForItem(orig, item, true) : null;
    const origPrice = origVariant
      ? Number(origVariant.vendorPrice != null && origVariant.vendorPrice > 0 ? origVariant.vendorPrice : origVariant.price)
      : Number(orig.vendorPrice ?? orig.basePrice ?? item.price ?? 0);
    const key = normalizeProductMatchKey(orig);
    const sameProducts = poolByMatchKey.get(key) || [orig];

    let eligible = sameProducts.filter((cand) => {
      if (cand.isOutOfStock) return false;
      const isSame = cand.id === orig.id;
      const matchedVar = hasVariantReq ? findMatchingVariantForItem(cand, item, isSame) : null;
      if (hasVariantReq) {
        if (!matchedVar) return false;
        if (Number(matchedVar.stock ?? cand.stock ?? 0) < qty) return false;
      } else if (Number(cand.stock || 0) < qty) {
        return false;
      }
      if (!cand.vendor || cand.vendor.isActive === false) return false;
      if (isSame) return true; // Original item always eligible if in stock
      if (cand.vendor.isOnline === false || cand.vendor.approvalStatus !== 'approved') return false;
      if (!cand.vendor.pincode) return false;
      const candPrice = matchedVar
        ? Number(matchedVar.vendorPrice != null && matchedVar.vendorPrice > 0 ? matchedVar.vendorPrice : matchedVar.price)
        : Number(cand.vendorPrice ?? cand.basePrice ?? 0);
      return candPrice > 0 && candPrice <= origPrice;
    });

    // Fallback to original product if no in-stock alternatives found (order endpoint will catch stock failure)
    if (eligible.length === 0) {
      eligible = [orig];
    }

    // Deduplicate per vendor (keep lowest priced SKU per vendor for this requirement)
    const byVendor = new Map();
    for (const cand of eligible) {
      const vid = cand.vendorId || 'platform';
      const existing = byVendor.get(vid);
      if (!existing || (cand.vendorPrice ?? cand.basePrice) < (existing.vendorPrice ?? existing.basePrice)) {
        byVendor.set(vid, cand);
      }
    }

    itemRequirements.push({
      idx,
      originalItem: item,
      quantity: qty,
      origVendorId: orig.vendorId,
      candidates: Array.from(byVendor.values()),
    });
  }

  // Collect vendor metadata + distances
  const vendorMeta = new Map();
  for (const req of itemRequirements) {
    for (const cand of req.candidates) {
      if (cand.vendor && !vendorMeta.has(cand.vendorId)) {
        vendorMeta.set(cand.vendorId, {
          vendor: cand.vendor,
          distanceKm: estimateDistanceKm(cand.vendor, deliveryPincode, deliveryLat, deliveryLng),
        });
      }
    }
  }

  // Step 1: Identify Complete-Cart Vendors (stocking ALL N requested items)
  const completeVendors = [];
  for (const [vid, meta] of vendorMeta.entries()) {
    const canFulfillAll = itemRequirements.every((req) => req.candidates.some((c) => c.vendorId === vid));
    if (canFulfillAll) {
      completeVendors.push({ vid, ...meta });
    }
  }

  completeVendors.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));

  let bestCompleteOption = null;
  if (completeVendors.length > 0) {
    // Evaluate complete-cart vendors STRICTLY near -> far in batches of 3 (up to 9 vendors)
    // Stop as soon as a batch yields a Shiprocket-serviceable option.
    const maxToCheck = Math.min(completeVendors.length, 9);
    let fallbackFirst = null;
    for (let offset = 0; offset < maxToCheck; offset += 3) {
      const batch = completeVendors.slice(offset, offset + 3);
      const batchEvaluations = await Promise.all(
        batch.map(async (cv) => {
          const assignedEntries = itemRequirements.map((req) => {
            const chosenProduct = req.candidates.find((c) => c.vendorId === cv.vid);
            const chosenVariant = findMatchingVariantForItem(
              chosenProduct,
              req.originalItem,
              chosenProduct.id === req.originalItem.productId
            );
            return {
              originalItem: req.originalItem,
              quantity: req.quantity,
              chosenProduct,
              chosenVariant,
            };
          });
          const group = await quoteVendorGroup({
            vendor: cv.vendor,
            assignedEntries,
            deliveryPincode,
            distanceKm: cv.distanceKm,
          });
          return { cv, group };
        })
      );

      if (!fallbackFirst && batchEvaluations.length > 0) {
        fallbackFirst = batchEvaluations[0];
      }

      const serviceableBatch = batchEvaluations.filter((e) => e.group.shiprocket.serviceable);
      if (serviceableBatch.length > 0) {
        serviceableBatch.sort((a, b) => {
          const rateDiff = (a.group.shiprocket.rate || 99999) - (b.group.shiprocket.rate || 99999);
          if (rateDiff !== 0) return rateDiff;
          const etaDiff = parseMinEtaDays(a.group.shiprocket.estimatedDeliveryDays) - parseMinEtaDays(b.group.shiprocket.estimatedDeliveryDays);
          if (etaDiff !== 0) return etaDiff;
          return (a.cv.distanceKm ?? 9999) - (b.cv.distanceKm ?? 9999);
        });
        bestCompleteOption = serviceableBatch[0];
        break;
      }
    }
    if (!bestCompleteOption && fallbackFirst) {
      bestCompleteOption = fallbackFirst;
    }
  }

  // Step 2: Check whether we also need Greedy Set-Cover Split
  // Triggered when no complete vendor exists, OR best complete vendor is unserviceable, OR distance > 100km (Case 2 safety guard)
  const shouldEvaluateSplit =
    !bestCompleteOption ||
    !bestCompleteOption.group.shiprocket.serviceable ||
    (bestCompleteOption.cv.distanceKm ?? 9999) > 100;

  let splitGroups = null;
  if (shouldEvaluateSplit) {
    const uncovered = new Set(itemRequirements.map((r) => r.idx));
    const chosenAssignments = new Map(); // vendorId -> { vendor, distanceKm, entries[] }

    while (uncovered.size > 0) {
      // Score every candidate vendor by how many uncovered items they cover, then proximity
      const coverageByVendor = new Map();
      for (const req of itemRequirements) {
        if (!uncovered.has(req.idx)) continue;
        for (const cand of req.candidates) {
          const vid = cand.vendorId || 'platform';
          if (!coverageByVendor.has(vid)) {
            const meta = vendorMeta.get(vid);
            coverageByVendor.set(vid, {
              vid,
              vendor: cand.vendor,
              distanceKm: meta ? meta.distanceKm : 9999,
              isOriginalCount: 0,
              matches: [],
            });
          }
          const rec = coverageByVendor.get(vid);
          rec.matches.push({ req, cand });
          if (cand.vendorId === req.origVendorId) rec.isOriginalCount += 1;
        }
      }

      const rankedVendors = Array.from(coverageByVendor.values()).sort((a, b) => {
        if (b.matches.length !== a.matches.length) return b.matches.length - a.matches.length;
        if ((a.distanceKm ?? 9999) !== (b.distanceKm ?? 9999)) return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
        return b.isOriginalCount - a.isOriginalCount;
      });

      const winner = rankedVendors[0];
      if (!winner) break;

      if (!chosenAssignments.has(winner.vid)) {
        chosenAssignments.set(winner.vid, {
          vendor: winner.vendor,
          distanceKm: winner.distanceKm,
          entries: [],
        });
      }
      const bucket = chosenAssignments.get(winner.vid);
      for (const m of winner.matches) {
        const chosenVariant = findMatchingVariantForItem(
          m.cand,
          m.req.originalItem,
          m.cand.id === m.req.originalItem.productId
        );
        bucket.entries.push({
          originalItem: m.req.originalItem,
          quantity: m.req.quantity,
          chosenProduct: m.cand,
          chosenVariant,
        });
        uncovered.delete(m.req.idx);
      }
    }

    splitGroups = await Promise.all(
      Array.from(chosenAssignments.values()).map((b) =>
        quoteVendorGroup({
          vendor: b.vendor,
          assignedEntries: b.entries,
          deliveryPincode,
          distanceKm: b.distanceKm,
        })
      )
    );
  }

  // Decide Final Groups: Complete Single-Vendor vs Split Multi-Vendor
  let finalGroups;
  if (bestCompleteOption && !splitGroups) {
    finalGroups = [bestCompleteOption.group];
  } else if (bestCompleteOption && splitGroups) {
    const completeValid = bestCompleteOption.group.shiprocket.serviceable;
    const splitValid = splitGroups.every((g) => g.shiprocket.serviceable);
    const completeRate = bestCompleteOption.group.shiprocket.rate || 0;
    const splitRate = splitGroups.reduce((s, g) => s + (g.shiprocket.rate || 0), 0);

    // Prefer single-box consolidation unless split is serviceable AND cheaper by > ₹10
    if (completeValid && (!splitValid || completeRate <= splitRate + 10)) {
      finalGroups = [bestCompleteOption.group];
    } else if (splitValid) {
      finalGroups = splitGroups;
    } else {
      finalGroups = [bestCompleteOption.group];
    }
  } else {
    finalGroups = splitGroups || [];
  }

  const allServiceable = finalGroups.length > 0 && finalGroups.every((g) => g.shiprocket.serviceable);
  const totalShippingFee = finalGroups.reduce((s, g) => s + (Number(g.shiprocket?.rate) || 0), 0);

  return {
    groups: finalGroups,
    allServiceable,
    totalShippingFee,
  };
}

module.exports = {
  routeTraditionalItems,
  haversineKm,
  pincodeProximityScore,
};
