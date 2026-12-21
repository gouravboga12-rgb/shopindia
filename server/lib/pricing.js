/**
 * Central Pricing Engine — ShopIndia Platform
 * 
 * Hierarchy: Product > Vendor > Category > Vertical > Global
 * Models supported:
 *   - ADD_ON (Default): Customer Price = Vendor Price + Platform Commission + Gateway Buffer
 *   - DEDUCT (Legacy): Vendor Receives = Customer Price - Platform Commission
 * 
 * Also handles:
 *   - Pan-India (Shiprocket) shipping calculation (Standard fee + Free shipping threshold)
 *   - Quick-commerce distance-based delivery pay & customer delivery fee
 *   - 2% + 18% GST (2.36%) Razorpay gateway fee buffer & safety margin
 */

const prisma = require('./prisma');

// In-memory cache for pricing rules, slabs & settings (TTL: 60s)
let _ruleCache = null;
let _slabsCache = null;
let _settingsCache = null;
let _cacheTimestamp = 0;
const CACHE_TTL_MS = 60 * 1000;

const DEFAULT_COMMISSION_SLABS = [
  { minPrice: 0, maxPrice: 10000, commissionPct: 10, sortOrder: 1 },
  { minPrice: 10000, maxPrice: 100000, commissionPct: 8, sortOrder: 2 },
  { minPrice: 100000, maxPrice: 1000000, commissionPct: 5, sortOrder: 3 },
  { minPrice: 1000000, maxPrice: null, commissionPct: 3, sortOrder: 4 },
];

function invalidatePricingCache() {
  _ruleCache = null;
  _slabsCache = null;
  _settingsCache = null;
  _cacheTimestamp = 0;
}

/**
 * Fetch and cache all active pricing rules, commission slabs, delivery pay rules, and platform settings.
 */
async function getCachedRules() {
  const now = Date.now();
  if (_ruleCache && _slabsCache && _settingsCache && (now - _cacheTimestamp < CACHE_TTL_MS)) {
    return { rules: _ruleCache, slabs: _slabsCache, settings: _settingsCache };
  }

  try {
    const [pricingRules, deliveryRules, commissionSlabs, settings] = await Promise.all([
      prisma.pricingRule.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.deliveryPayRule.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.commissionSlab.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { minPrice: 'asc' }]
      }).catch(() => []),
      prisma.appSetting.findMany()
    ]);

    const settingsMap = {};
    settings.forEach(s => {
      settingsMap[s.key] = s.value;
    });

    _ruleCache = { pricingRules, deliveryRules };
    _slabsCache = commissionSlabs || [];
    _settingsCache = settingsMap;
    _cacheTimestamp = now;

    return { rules: _ruleCache, slabs: _slabsCache, settings: _settingsCache };
  } catch (err) {
    console.warn('[PricingEngine] Failed to load rules from DB, using defaults:', err.message);
    return {
      rules: { pricingRules: [], deliveryRules: [] },
      slabs: [],
      settings: {}
    };
  }
}

/**
 * Resolve commission % from relational CommissionSlab rows strictly for 'shop' or 'quick'
 */
function resolveSlabCommissionPct(slabsList = [], vertical = 'shop', itemPrice = 0) {
  const price = Math.max(0, Number(itemPrice) || 0);
  const verticalSlabs = (slabsList || [])
    .filter(s => s.vertical === vertical && s.isActive !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.minPrice - b.minPrice);

  const activeSlabs = verticalSlabs.length > 0 ? verticalSlabs : DEFAULT_COMMISSION_SLABS;

  for (const slab of activeSlabs) {
    const minP = Number(slab.minPrice) || 0;
    const maxP = slab.maxPrice !== null && slab.maxPrice !== undefined ? Number(slab.maxPrice) : null;
    if (price >= minP && (maxP === null || price <= maxP)) {
      return parseFloat(slab.commissionPct);
    }
  }
  return parseFloat(activeSlabs[activeSlabs.length - 1]?.commissionPct ?? 10);
}

/**
 * Resolve the most specific pricing rule for a given context.
 * Priority: Product > Vendor > Category > Vertical > Global
 */
async function resolvePricingRule({ productId, vendorId, categoryId, vertical = 'shop', itemPrice = null } = {}) {
  const { rules, slabs, settings } = await getCachedRules();
  const list = rules.pricingRules || [];

  // 1. Product level
  if (productId) {
    const r = list.find(r => r.scope === 'product' && r.scopeId === productId);
    if (r) return r;
  }

  // 2. Vendor level
  if (vendorId) {
    const r = list.find(r => r.scope === 'vendor' && r.scopeId === vendorId);
    if (r) return r;
  }

  // 3. Category level
  if (categoryId) {
    const r = list.find(r => r.scope === 'category' && r.scopeId === categoryId);
    if (r) return r;
  }

  // 4. Vertical level ('shop' | 'quick' | 'services') with strict canonical isolation
  const normVertical = (vertical || 'shop').toLowerCase();
  const canonicalVertical = (normVertical === 'quick_commerce' || normVertical === 'quick')
    ? 'quick'
    : (normVertical === 'services' || normVertical === 'hvac_service' || normVertical === 'hvac')
      ? 'services'
      : 'shop';

  // 4a. For Shop India & Quick Shopping: use relational CommissionSlab tiers when itemPrice is known
  if ((canonicalVertical === 'shop' || canonicalVertical === 'quick') && itemPrice != null) {
    const verticalSlabs = (slabs || []).filter(s => s.vertical === canonicalVertical);
    if (verticalSlabs.length > 0) {
      const slabPct = resolveSlabCommissionPct(verticalSlabs, canonicalVertical, itemPrice);
      return {
        id: `slab_${canonicalVertical}`,
        scope: 'slab',
        vertical: canonicalVertical,
        commissionPct: slabPct,
        includeGateway: true,
        isActive: true
      };
    }
  }

  // 4b. Check database vertical pricing rule (and keep Services untouched)
  const verticalRule = list.find(r => r.scope === 'vertical' && (r.vertical === canonicalVertical || r.vertical === normVertical));
  if (verticalRule) return verticalRule;

  // 4c. Strict isolated fallback to appSetting or default slabs
  if (canonicalVertical === 'services') {
    const pct = settings && settings['service_commission_pct'] != null ? parseFloat(settings['service_commission_pct']) : 15.0;
    return {
      id: 'settings_services',
      scope: 'vertical',
      vertical: 'services',
      commissionPct: isNaN(pct) ? 15.0 : pct,
      includeGateway: true,
      isActive: true
    };
  }
  if (canonicalVertical === 'quick') {
    const pct = itemPrice != null
      ? resolveSlabCommissionPct(DEFAULT_COMMISSION_SLABS, 'quick', itemPrice)
      : (settings && settings['quick_commission_pct'] != null ? parseFloat(settings['quick_commission_pct']) : 10.0);
    return {
      id: 'settings_quick',
      scope: 'vertical',
      vertical: 'quick',
      commissionPct: isNaN(pct) ? 10.0 : pct,
      includeGateway: true,
      isActive: true
    };
  }
  if (canonicalVertical === 'shop') {
    const pct = itemPrice != null
      ? resolveSlabCommissionPct(DEFAULT_COMMISSION_SLABS, 'shop', itemPrice)
      : (settings && settings['shop_commission_pct'] != null ? parseFloat(settings['shop_commission_pct']) : 10.0);
    return {
      id: 'settings_shop',
      scope: 'vertical',
      vertical: 'shop',
      commissionPct: isNaN(pct) ? 10.0 : pct,
      includeGateway: true,
      isActive: true
    };
  }

  // 5. Global level
  const globalRule = list.find(r => r.scope === 'global');
  if (globalRule) return globalRule;

  const fallbackPct = settings && settings['shop_commission_pct'] ? parseFloat(settings['shop_commission_pct']) : 10.00;

  // Fallback default rule
  return {
    id: 'default_global',
    scope: 'global',
    commissionPct: fallbackPct,
    includeGateway: true,
    deliveryFeeRules: null,
    isActive: true
  };
}

/**
 * Calculate item price breakdown.
 * @param {Object} params
 * @param {number} params.vendorPrice - Base payout the vendor receives per unit
 * @param {number} [params.basePrice] - Existing customer-facing price (for legacy deduct model)
 * @param {number} [params.mrp] - Maximum Retail Price (customer price cannot exceed this)
 * @param {Object} [params.rule] - Resolved PricingRule
 * @param {string} [params.model] - 'ADD_ON' or 'DEDUCT'
 */
async function calculateItemPricing({
  vendorPrice,
  basePrice,
  mrp = null,
  rule = null,
  orderTotalForSlab = null,
  context = {}
} = {}) {
  const effectiveItemPrice = orderTotalForSlab != null && Number(orderTotalForSlab) > 0
    ? Number(orderTotalForSlab)
    : (vendorPrice != null && Number(vendorPrice) > 0
        ? Number(vendorPrice)
        : Number(basePrice || 0));
  const resolvedRule = rule || await resolvePricingRule({ ...context, itemPrice: effectiveItemPrice });
  const parsedComm = parseFloat(resolvedRule.commissionPct);
  const commissionPct = Number.isFinite(parsedComm) ? parsedComm : 10.00;
  const includeGateway = resolvedRule.includeGateway !== false;

  // Gateway fee buffer: Razorpay 2% + 18% GST = 2.36%
  const GATEWAY_FEE_PCT = 2.36;

  // Case 1: ADD_ON model (vendor provides vendorPrice)
  if (vendorPrice != null && Number(vendorPrice) > 0) {
    const vPrice = Number(vendorPrice);
    const commissionAmount = Math.round((vPrice * (commissionPct / 100)) * 100) / 100;
    
    // Gateway buffer: if includeGateway is true, buffer is calculated to avoid loss
    let gatewayBuffer = 0;
    if (includeGateway) {
      // (vPrice + commissionAmount) * 2.36% / (1 - 2.36%) approx
      gatewayBuffer = Math.round(((vPrice + commissionAmount) * (GATEWAY_FEE_PCT / 100)) * 100) / 100;
    }

    const platformFee = Math.round((commissionAmount + gatewayBuffer) * 100) / 100;
    let customerPrice = Math.round(vPrice + platformFee);

    // MRP compliance check: customerPrice cannot exceed MRP
    let isCappedAtMrp = false;
    let mrpExceeded = false;
    if (mrp && mrp > 0) {
      if (customerPrice > mrp) {
        mrpExceeded = true;
        // Cap customer price at MRP
        customerPrice = mrp;
        isCappedAtMrp = true;
      }
    }

    return {
      model: 'ADD_ON',
      vendorPrice: vPrice,
      commissionPct,
      commissionAmount,
      gatewayBuffer,
      platformFee,
      customerPrice,
      mrp: mrp || null,
      isCappedAtMrp,
      mrpExceeded,
      ruleId: resolvedRule.id
    };
  }

  // Case 2: DEDUCT model (Legacy or when vendor specifies target customer basePrice)
  const cPrice = Number(basePrice || 0);
  const commissionAmount = Math.round((cPrice * (commissionPct / 100)) * 100) / 100;
  const gatewayBuffer = includeGateway ? Math.round((cPrice * (GATEWAY_FEE_PCT / 100)) * 100) / 100 : 0;
  const platformFee = commissionAmount;
  const computedVendorPrice = Math.max(0, Math.round((cPrice - platformFee) * 100) / 100);

  return {
    model: 'DEDUCT',
    vendorPrice: computedVendorPrice,
    commissionPct,
    commissionAmount,
    gatewayBuffer,
    platformFee,
    customerPrice: cPrice,
    mrp: mrp || null,
    isCappedAtMrp: false,
    mrpExceeded: false,
    ruleId: resolvedRule.id
  };
}

/**
 * Calculate delivery fee for customer and payout for courier/rider.
 * @param {Object} opts
 * @param {string} opts.fulfillmentType - 'traditional' | 'quick_commerce' | 'hvac_service'
 * @param {number} opts.subtotal - Total price of items in cart
 * @param {number} [opts.distanceKm=3.5] - Delivery distance
 * @param {string} [opts.zoneId] - Regional zone or branch ID
 */
async function calculateDeliveryPricing({
  fulfillmentType = 'traditional',
  subtotal = 0,
  distanceKm = 3.5,
  zoneId = null,
  shiprocketRate = null
} = {}) {
  const { rules, settings } = await getCachedRules();

  // 1. Traditional Pan-India Delivery via Shiprocket 3PL (Dynamic Live Rate + Independent Free Shipping Threshold)
  if (fulfillmentType === 'traditional' || fulfillmentType === 'shop') {
    const liveRate = shiprocketRate !== null && shiprocketRate !== undefined
      ? Math.max(0, Number(shiprocketRate) || 0)
      : parseFloat(settings['shiprocket_base_fee'] || 0);
    const shopFreeDeliveryEnabled = String(settings['shiprocket_free_delivery_enabled']) === 'true';
    const shopFreeThreshold = Math.max(0, parseFloat(settings['shiprocket_free_threshold'] || 499) || 0);
    const isFree = shopFreeDeliveryEnabled && shopFreeThreshold > 0 && subtotal >= shopFreeThreshold;

    return {
      type: 'shiprocket',
      fulfillmentType: 'traditional',
      customerDeliveryFee: isFree ? 0 : liveRate,
      riderPay: 0, // No local rider; handled by 3PL courier
      isFreeDelivery: isFree,
      freeDeliveryEnabled: shopFreeDeliveryEnabled,
      freeThreshold: shopFreeThreshold,
      baseFee: liveRate,
      estimatedCourierCost: liveRate,
      adminMargin: isFree ? -liveRate : 0
    };
  }

  // 2. Quick Commerce Delivery via Local Rider Fleet
  if (fulfillmentType === 'quick_commerce' || fulfillmentType === 'quick') {
    const deliveryRules = rules.deliveryRules || [];
    // Find zone-specific rule or global
    let payRule = deliveryRules.find(r => r.scope === 'zone' && r.scopeId === zoneId);
    if (!payRule) {
      payRule = deliveryRules.find(r => r.scope === 'global') || {
        basePayPerOrder: 30,
        payPerKm: 5,
        maxDistanceKm: 15
      };
    }

    const dist = Math.max(0.5, Number(distanceKm) || 3.5);
    const basePay = parseFloat(payRule.basePayPerOrder || 30);
    const perKm = parseFloat(payRule.payPerKm || 5);
    const extraKm = Math.max(0, dist - 2); // First 2 km covered by base
    
    // Rider payout guaranteed
    const riderPay = Math.round(basePay + (extraKm * perKm));

    // Customer quick delivery charge: configured or matches base + perKm
    const customerBase = parseFloat(settings['quick_customer_base_fee'] || 35);
    const customerPerKm = parseFloat(settings['quick_customer_per_km'] || 7);
    const quickFreeDeliveryEnabled = String(settings['quick_free_delivery_enabled']) === 'true';
    const customerFreeThreshold = parseFloat(settings['quick_free_threshold'] || 999);

    let customerDeliveryFee = Math.round(customerBase + (extraKm * customerPerKm));
    let isFreeDelivery = false;
    if (quickFreeDeliveryEnabled && subtotal >= customerFreeThreshold && customerFreeThreshold > 0) {
      customerDeliveryFee = 0;
      isFreeDelivery = true;
    }

    return {
      type: 'rider',
      fulfillmentType: 'quick_commerce',
      customerDeliveryFee,
      riderPay,
      distanceKm: dist,
      isFreeDelivery,
      freeDeliveryEnabled: quickFreeDeliveryEnabled,
      freeThreshold: customerFreeThreshold,
      adminMargin: customerDeliveryFee - riderPay
    };
  }

  // 3. Service Jobs (Doorstep Services)
  // Customers pay the service catalog price directly via Razorpay; no separate inspection charge or delivery fee.
  return {
    type: 'technician',
    fulfillmentType: 'hvac_service',
    customerDeliveryFee: 0,
    riderPay: 0,
    isFreeDelivery: false,
    adminMargin: 0
  };
}

/**
 * Calculate full checkout breakdown for a cart / order.
 */
async function calculateCartTotals({
  items = [],
  fulfillmentType = 'traditional',
  distanceKm = 3.5,
  zoneId = null,
  couponDiscount = 0,
  shiprocketRate = null,
  orderSubtotalOverride = null
} = {}) {
  const { settings } = await getCachedRules();
  let subtotal = 0;
  let totalVendorPayout = 0;
  let totalTechnicianPayout = 0;
  let totalAdminCommission = 0;
  const processedItems = [];

  const isService = fulfillmentType === 'hvac_service' || fulfillmentType === 'services';
  const rawItemsSubtotal = (items || []).reduce((sum, it) => {
    const q = Number(it.quantity) || 1;
    const isPhys =
      it.fulfillmentType === 'traditional' ||
      it.fulfillmentType === 'quick_commerce' ||
      it.vertical === 'shop' ||
      it.vertical === 'quick';
    const isItemSvc =
      !isPhys &&
      (isService || it.fulfillmentType === 'hvac_service' || it.vertical === 'services');
    const p = isItemSvc
      ? Number(it.basePrice ?? it.price ?? it.vendorPrice ?? 0)
      : Number(it.vendorPrice ?? it.price ?? it.basePrice ?? 0);
    return sum + p * q;
  }, 0);
  const wholeVerticalSubtotal =
    orderSubtotalOverride != null && Number(orderSubtotalOverride) > 0
      ? Number(orderSubtotalOverride)
      : rawItemsSubtotal;

  for (const item of items) {
    const qty = Number(item.quantity) || 1;

    // Defense-in-depth: Determine if the specific item is a physical good or a service
    const isPhysicalItem = item.fulfillmentType === 'traditional' || 
                           item.fulfillmentType === 'quick_commerce' || 
                           item.vertical === 'shop' || 
                           item.vertical === 'quick';
    const isItemService = !isPhysicalItem && (isService || item.fulfillmentType === 'hvac_service' || item.vertical === 'services');

    const basePrice = isItemService
      ? Number(item.basePrice ?? item.price ?? item.vendorPrice ?? 0)
      : Number(item.vendorPrice ?? item.price ?? item.basePrice ?? 0);

    const itemPricing = await calculateItemPricing({
      vendorPrice: basePrice,
      basePrice,
      mrp: item.mrp,
      orderTotalForSlab: isItemService ? null : wholeVerticalSubtotal,
      context: {
        productId: item.productId,
        vendorId: item.vendorId,
        categoryId: item.categoryId,
        vertical: item.vertical || (isItemService ? 'services' : (fulfillmentType === 'quick_commerce' || fulfillmentType === 'quick' ? 'quick' : 'shop'))
      }
    });

    if (isItemService) {
      // In Services, admin commission is DEDUCTED from the catalog price
      // Customer pays the flat catalog price; technician receives the guaranteed technician pay
      const itemSubtotal = Math.round(basePrice * qty * 100) / 100;
      let technicianPayout = 0;
      let commissionAmount = 0;

      if (Number(item.vendorPrice) > 0 && Number(item.vendorPrice) < basePrice) {
        technicianPayout = Math.round(Number(item.vendorPrice) * qty * 100) / 100;
        commissionAmount = Math.max(0, Math.round((itemSubtotal - technicianPayout) * 100) / 100);
      } else {
        commissionAmount = Math.round((basePrice * (itemPricing.commissionPct / 100)) * 100) / 100 * qty;
        technicianPayout = Math.max(0, Math.round((itemSubtotal - commissionAmount) * 100) / 100);
      }

      subtotal += itemSubtotal;
      totalVendorPayout += 0; // Services are handled by technicians, not product vendors
      totalTechnicianPayout += technicianPayout;
      totalAdminCommission += commissionAmount;

      processedItems.push({
        ...item,
        quantity: qty,
        customerUnitPrice: basePrice,
        vendorUnitPrice: Math.round((technicianPayout / qty) * 100) / 100,
        commissionAmountPerUnit: Math.round((commissionAmount / qty) * 100) / 100,
        itemSubtotal,
        itemVendorTotal: technicianPayout
      });
    } else {
      // In Shop India & Quick Shopping, Vendor gets 100% of basePrice (zero cuts)
      // Admin commission is added on top as markup
      const itemSubtotal = basePrice * qty;
      const vendorPayout = itemSubtotal; // 100% to vendor!
      const commissionAmount = Math.round((basePrice * (itemPricing.commissionPct / 100)) * 100) / 100 * qty;

      subtotal += itemSubtotal;
      totalVendorPayout += vendorPayout;
      totalAdminCommission += commissionAmount;

      processedItems.push({
        ...item,
        quantity: qty,
        customerUnitPrice: basePrice,
        vendorUnitPrice: basePrice, // Full 100% to vendor
        commissionAmountPerUnit: Math.round((basePrice * (itemPricing.commissionPct / 100)) * 100) / 100,
        itemSubtotal,
        itemVendorTotal: vendorPayout
      });
    }
  }

  // Delivery Pricing (evaluate free delivery threshold against whole vertical subtotal)
  const delivery = await calculateDeliveryPricing({
    fulfillmentType,
    subtotal: wholeVerticalSubtotal,
    distanceKm,
    zoneId,
    shiprocketRate
  });

  const discount = Math.min(subtotal, Math.max(0, Number(couponDiscount) || 0));
  const deliveryFee = delivery.customerDeliveryFee || 0;

  // Base Total before platform charge
  // For Services: Customer pays exactly the catalog price (subtotal - discount). Commission is deducted internally.
  // For E-commerce & Quick Commerce: Base total includes subtotal + delivery + admin commission markup
  const baseTotal = isService
    ? Math.max(0, subtotal - discount)
    : Math.max(0, (subtotal - discount + deliveryFee + totalAdminCommission));

  // Independent 3% Platform Charge on overall order value (to eliminate gateway fees & avoid losses)
  // For services, the 20% platform commission already covers payment processing and profit
  const platformChargeRate = parseFloat(settings['platform_charge_pct'] || 3.0) / 100;
  const platformProtectionFee = isService
    ? 0
    : Math.round((baseTotal * platformChargeRate) * 100) / 100;

  // Final Total charged to customer (via Razorpay or COD)
  const finalCustomerTotal = Math.round((baseTotal + platformProtectionFee) * 100) / 100;

  // Customer Platform Fee on receipt (cleanly bundles the admin markup + 3% charge; zero mention of 3% or security)
  const customerPlatformFee = isService
    ? 0
    : Math.round((totalAdminCommission + platformProtectionFee) * 100) / 100;

  // Admin Margins & Rider/Technician Payout
  const deliveryMargin = delivery.adminMargin || 0;
  const totalRiderPayout = isService ? totalTechnicianPayout : (delivery.riderPay || 0);
  const platformNetProfit = Math.round(
    (totalAdminCommission + deliveryMargin + platformProtectionFee) * 100
  ) / 100;

  return {
    items: processedItems,
    subtotal,
    delivery,
    deliveryFee,
    discount,
    customerPlatformFee,
    platformProtectionFee,
    finalCustomerTotal,
    totalVendorPayout,
    totalRiderPayout,
    totalAdminCommission,
    deliveryMargin,
    platformNetProfit
  };
}

/**
 * Simulator function for the Admin Live Profit/Loss Calculator.
 */
async function simulatePricing({
  vendorPrice = 100,
  mrp = 150,
  commissionPct = 10,
  includeGateway = true,
  fulfillmentType = 'traditional',
  distanceKm = 3.5,
  shippingFee = 49,
  freeDeliveryEnabled = false,
  freeShippingAbove = 499,
  riderBasePay = 30,
  riderPayPerKm = 5
} = {}) {
  const vPrice = parseFloat(vendorPrice) || 0;
  const parsedCommPct = parseFloat(commissionPct);
  const commPct = Number.isFinite(parsedCommPct) ? parsedCommPct : 10;
  const GATEWAY_FEE_PCT = 2.36;

  // 1. Commission amount
  const commissionAmount = Math.round((vPrice * (commPct / 100)) * 100) / 100;
  
  // 2. Gateway buffer
  const gatewayBuffer = includeGateway ? Math.round(((vPrice + commissionAmount) * (GATEWAY_FEE_PCT / 100)) * 100) / 100 : 0;
  const platformFee = Math.round((commissionAmount + gatewayBuffer) * 100) / 100;
  
  // 3. Customer price
  let customerPrice = Math.round(vPrice + platformFee);
  let isCappedAtMrp = false;
  if (mrp && mrp > 0 && customerPrice > mrp) {
    customerPrice = mrp;
    isCappedAtMrp = true;
  }

  // 4. Delivery calculations
  let customerDelivery = 0;
  let deliveryCost = 0;
  let deliveryMargin = 0;

  if (fulfillmentType === 'traditional' || fulfillmentType === 'shop') {
    const isFree = freeDeliveryEnabled && (customerPrice >= freeShippingAbove);
    customerDelivery = isFree ? 0 : parseFloat(shippingFee);
    deliveryCost = 45; // Estimated Shiprocket courier cost
    deliveryMargin = customerDelivery - deliveryCost;
  } else if (fulfillmentType === 'services' || fulfillmentType === 'hvac_service') {
    // Doorstep Services: Customer pays catalog service price; no extra visit fee
    customerDelivery = 0;
    deliveryCost = 0;
    deliveryMargin = 0;
  } else {
    // Quick commerce
    const dist = Math.max(0.5, parseFloat(distanceKm) || 3.5);
    const extraKm = Math.max(0, dist - 2);
    const riderPay = Math.round(parseFloat(riderBasePay) + (extraKm * parseFloat(riderPayPerKm)));
    customerDelivery = Math.round(35 + (extraKm * 7));
    deliveryCost = riderPay;
    deliveryMargin = customerDelivery - deliveryCost;
  }

  const grossTotal = customerPrice + customerDelivery;
  const gatewayFeeActual = Math.round((grossTotal * (GATEWAY_FEE_PCT / 100)) * 100) / 100;

  // Net Profit to Super Admin
  const netProfit = Math.round(
    (commissionAmount + (includeGateway ? gatewayBuffer : 0) + deliveryMargin - gatewayFeeActual) * 100
  ) / 100;

  return {
    vendorPrice: vPrice,
    mrp: mrp || null,
    commissionPct: commPct,
    commissionAmount,
    gatewayBuffer,
    platformFee,
    customerPrice,
    isCappedAtMrp,
    customerDelivery,
    deliveryCost,
    deliveryMargin,
    grossTotal,
    gatewayFeeActual,
    netProfit,
    isProfitable: netProfit >= 0
  };
}

module.exports = {
  DEFAULT_COMMISSION_SLABS,
  resolveSlabCommissionPct,
  resolvePricingRule,
  calculateItemPricing,
  calculateDeliveryPricing,
  calculateCartTotals,
  simulatePricing,
  invalidatePricingCache,
  getCachedRules
};
