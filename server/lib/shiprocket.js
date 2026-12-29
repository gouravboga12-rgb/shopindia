'use strict';
/**
 * Shiprocket 3PL Logistics API Client (Shop India Traditional E-Commerce)
 * Supports Master Platform Credentials with vendor-specific pickup locations,
 * live Courier Serviceability & Rate Calculation, parcel consolidation,
 * 4-step AWB/Pickup/Label booking, cancellation, and live tracking.
 */

const prisma = require('./prisma');

const SHIPROCKET_BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
const RATE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const API_TIMEOUT_MS = 5000;

let cachedToken = null;
let tokenExpiresAt = null;
const _rateCache = new Map();

function isLiveConfigured() {
  const email = (process.env.SHIPROCKET_EMAIL || '').trim();
  const pass = (process.env.SHIPROCKET_PASSWORD || '').trim();
  const mockFlag = String(process.env.SHIPROCKET_MOCK || '').toLowerCase() === 'true';
  return Boolean(email && pass && !mockFlag);
}

function getShiprocketStatus() {
  const live = isLiveConfigured();
  return {
    liveConfigured: live,
    mode: live ? 'live' : 'sandbox_estimator',
    courierSelection: (process.env.SHIPROCKET_COURIER_MODE || 'recommended').toLowerCase(),
  };
}

function isValidIndianPincode(pin) {
  if (!pin) return false;
  const cleaned = String(pin).trim();
  if (cleaned === '999999' || cleaned === '000000') return false;
  return /^[1-9]\d{5}$/.test(cleaned);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = API_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Obtain / refresh Shiprocket JWT auth token
 */
async function getShiprocketToken(forceRefresh = false) {
  if (!isLiveConfigured()) {
    return 'mock_shiprocket_jwt_token';
  }

  if (!forceRefresh && cachedToken && tokenExpiresAt && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  try {
    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.SHIPROCKET_EMAIL.trim(),
        password: process.env.SHIPROCKET_PASSWORD.trim(),
      }),
    });

    if (!res.ok) {
      console.warn(`[Shiprocket] Auth failed (${res.status}). Falling back to sandbox estimator.`);
      return 'mock_shiprocket_jwt_token';
    }

    const data = await res.json();
    if (!data.token) {
      return 'mock_shiprocket_jwt_token';
    }
    cachedToken = data.token;
    // Shiprocket tokens last ~10 days; cache for 9 days
    tokenExpiresAt = Date.now() + 9 * 24 * 60 * 60 * 1000;
    return cachedToken;
  } catch (err) {
    console.warn('[Shiprocket] Auth request failed:', err.message, '- Falling back to sandbox estimator.');
    return 'mock_shiprocket_jwt_token';
  }
}

/**
 * Consolidate multiple items/quantities from the SAME vendor into one Shiprocket parcel
 */
function computeParcelDimensions(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      totalWeightGrams: 500,
      weightKg: 0.5,
      lengthCm: 20,
      breadthCm: 15,
      heightCm: 4,
      volumetricWeightKg: 0.24,
      chargeableWeightKg: 0.5,
      dimensionsLabel: '20x15x4 cm',
    };
  }

  let totalWeightGrams = 0;
  let explicitMaxL = 0;
  let explicitMaxB = 0;
  let explicitMaxH = 0;

  for (const it of items) {
    const prod = it.product || it;
    const qty = Math.max(1, Number(it.quantity) || 1);
    const wGrams = Number(prod.weightGrams) > 0 ? Number(prod.weightGrams) : 500;
    totalWeightGrams += wGrams * qty;

    if (Number(prod.lengthCm) > explicitMaxL) explicitMaxL = Number(prod.lengthCm);
    if (Number(prod.breadthCm) > explicitMaxB) explicitMaxB = Number(prod.breadthCm);
    if (Number(prod.heightCm) > explicitMaxH) explicitMaxH = Number(prod.heightCm);
  }

  // Standard weight-tiered shipping package auto-selection
  let finalLength = 20;
  let finalBreadth = 15;
  let finalHeight = 4;

  if (totalWeightGrams <= 500) {
    finalLength = 20; finalBreadth = 15; finalHeight = 4;       // Courier Polybag
  } else if (totalWeightGrams <= 2000) {
    finalLength = 25; finalBreadth = 20; finalHeight = 10;      // Small Box
  } else if (totalWeightGrams <= 5000) {
    finalLength = 35; finalBreadth = 25; finalHeight = 15;      // Medium Box
  } else if (totalWeightGrams <= 10000) {
    finalLength = 42; finalBreadth = 32; finalHeight = 22;      // Large Box
  } else {
    // Bulk Carton (> 10 kg) scaled proportionally
    const scale = Math.cbrt(totalWeightGrams / 10000);
    finalLength = Math.ceil(42 * scale);
    finalBreadth = Math.ceil(32 * scale);
    finalHeight = Math.ceil(22 * scale);
  }

  // Respect explicitly oversized single-item dimensions if larger than auto-tier
  if (explicitMaxL > finalLength) finalLength = Math.ceil(explicitMaxL);
  if (explicitMaxB > finalBreadth) finalBreadth = Math.ceil(explicitMaxB);
  if (explicitMaxH > finalHeight) finalHeight = Math.ceil(explicitMaxH);

  const weightKg = Math.max(0.1, Number((totalWeightGrams / 1000).toFixed(3)));
  const volumetricWeightKg = Number(((finalLength * finalBreadth * finalHeight) / 5000).toFixed(3));
  const chargeableWeightKg = Number(Math.max(weightKg, volumetricWeightKg).toFixed(3));

  return {
    totalWeightGrams: Math.round(totalWeightGrams),
    weightKg,
    lengthCm: finalLength,
    breadthCm: finalBreadth,
    heightCm: finalHeight,
    volumetricWeightKg,
    chargeableWeightKg,
    dimensionsLabel: `${finalLength}x${finalBreadth}x${finalHeight} cm`,
  };
}

function buildSandboxRate({ pickupPincode, deliveryPincode, chargeableWeightKg }) {
  const slabCount = Math.max(1, Math.ceil(chargeableWeightKg / 0.5));
  const extraSlabs = slabCount - 1;

  let baseRate = 92;
  let perSlab = 38;
  let estDays = '4-5';
  let minDays = 4;
  let courierName = 'Delhivery National (Est.)';
  let isSurface = true;

  if (pickupPincode.slice(0, 3) === deliveryPincode.slice(0, 3)) {
    baseRate = 42;
    perSlab = 18;
    estDays = '1';
    minDays = 1;
    courierName = 'Delhivery Express (Est.)';
    isSurface = false;
  } else if (pickupPincode.slice(0, 2) === deliveryPincode.slice(0, 2)) {
    baseRate = 58;
    perSlab = 24;
    estDays = '2-3';
    minDays = 2;
    courierName = 'BlueDart Surface (Est.)';
  } else if (pickupPincode.slice(0, 1) === deliveryPincode.slice(0, 1)) {
    baseRate = 74;
    perSlab = 30;
    estDays = '3-4';
    minDays = 3;
    courierName = 'Xpressbees Air (Est.)';
    isSurface = false;
  }

  const rate = Math.ceil(baseRate + extraSlabs * perSlab);
  const etdDate = new Date(Date.now() + minDays * 24 * 60 * 60 * 1000);
  const etd = etdDate.toLocaleDateString('en-IN', { month: 'short', day: '2-digit', year: 'numeric' });

  return {
    serviceable: true,
    rate,
    courierCompanyId: null,
    courierName,
    estimatedDeliveryDays: estDays,
    etd,
    chargeableWeightKg,
    isSurface,
    isEstimated: true,
  };
}

/**
 * Query Shiprocket Courier Serviceability & Rate Calculation
 */
async function getShiprocketRates({
  pickupPincode,
  deliveryPincode,
  weightKg = 0.5,
  lengthCm = 15,
  breadthCm = 15,
  heightCm = 10,
  declaredValue = 500,
  cod = 0,
} = {}) {
  const pickupPin = String(pickupPincode || '').trim();
  const deliveryPin = String(deliveryPincode || '').trim();

  if (!isValidIndianPincode(pickupPin)) {
    return {
      serviceable: false,
      reason: 'Vendor store pickup pincode is missing or invalid.',
      chargeableWeightKg: weightKg,
    };
  }
  if (!isValidIndianPincode(deliveryPin)) {
    return {
      serviceable: false,
      reason: `Delivery pincode "${deliveryPin || 'N/A'}" is invalid or unserviceable.`,
      chargeableWeightKg: weightKg,
    };
  }

  const deadWeightKg = Math.max(0.1, Number(weightKg) || 0.5);
  const l = Math.max(1, Math.ceil(Number(lengthCm) || 15));
  const b = Math.max(1, Math.ceil(Number(breadthCm) || 15));
  const h = Math.max(1, Math.ceil(Number(heightCm) || 10));
  const volWeightKg = Number(((l * b * h) / 5000).toFixed(3));
  const chargeableWeightKg = Number(Math.max(deadWeightKg, volWeightKg).toFixed(3));

  const cacheSlab = Math.ceil(chargeableWeightKg * 2) / 2;
  const cacheKey = `${pickupPin}_${deliveryPin}_${cacheSlab}_cod${cod ? 1 : 0}_${isLiveConfigured() ? 'live' : 'sim'}`;
  const cached = _rateCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, chargeableWeightKg };
  }

  if (!isLiveConfigured()) {
    const simResult = buildSandboxRate({
      pickupPincode: pickupPin,
      deliveryPincode: deliveryPin,
      chargeableWeightKg,
    });
    _rateCache.set(cacheKey, { data: simResult, expiresAt: Date.now() + RATE_CACHE_TTL_MS });
    return simResult;
  }

  const executeLiveQuery = async (forceRefresh = false) => {
    const token = await getShiprocketToken(forceRefresh);
    if (token === 'mock_shiprocket_jwt_token') {
      return null;
    }

    const qs = new URLSearchParams({
      pickup_postcode: pickupPin,
      delivery_postcode: deliveryPin,
      cod: String(cod ? 1 : 0),
      weight: String(deadWeightKg),
      length: String(l),
      breadth: String(b),
      height: String(h),
      declared_value: String(Math.max(1, Math.round(Number(declaredValue) || 500))),
    });

    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/serviceability/?${qs.toString()}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return res;
  };

  try {
    let res = await executeLiveQuery(false);
    if (res && res.status === 401) {
      res = await executeLiveQuery(true);
    }

    if (!res) {
      const simResult = buildSandboxRate({ pickupPincode: pickupPin, deliveryPincode: deliveryPin, chargeableWeightKg });
      return simResult;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[Shiprocket] Serviceability HTTP ${res.status}:`, errText);
      const simResult = buildSandboxRate({ pickupPincode: pickupPin, deliveryPincode: deliveryPin, chargeableWeightKg });
      return { ...simResult, fallbackWarning: true };
    }

    const json = await res.json();
    const companies = json?.data?.available_courier_companies || [];
    if (!Array.isArray(companies) || companies.length === 0) {
      return {
        serviceable: false,
        reason: `No Shiprocket courier partner services ${pickupPin} → ${deliveryPin}.`,
        chargeableWeightKg,
        isEstimated: false,
      };
    }

    const mode = (process.env.SHIPROCKET_COURIER_MODE || 'cheapest').toLowerCase();
    const recId = json?.data?.recommended_courier_company_id;

    let chosen = null;
    if (mode === 'recommended' && recId) {
      chosen = companies.find((c) => Number(c.courier_company_id) === Number(recId));
    }
    if (!chosen) {
      // Cheapest & reliable: prefer rating >= 3.8 and surface/standard mode first, then lowest rate
      const wellRated = companies.filter((c) => Number(c.rating || 4.0) >= 3.8);
      const pool = wellRated.length > 0 ? wellRated : companies;
      const surfacePool = pool.filter((c) => c.is_surface === true || c.is_surface === 1 || String(c.courier_name || '').toLowerCase().includes('surface'));
      const finalPool = surfacePool.length > 0 ? surfacePool : pool;
      const sorted = [...finalPool].sort((a, b) => Number(a.rate || a.freight_charge || 99999) - Number(b.rate || b.freight_charge || 99999));
      chosen = sorted[0];
    }

    const result = {
      serviceable: true,
      rate: Math.ceil(Number(chosen.rate || chosen.freight_charge || 0)),
      courierCompanyId: chosen.courier_company_id ? Number(chosen.courier_company_id) : null,
      courierName: chosen.courier_name || 'Shiprocket Courier',
      estimatedDeliveryDays: String(chosen.estimated_delivery_days || '3-4'),
      etd: chosen.etd || null,
      chargeableWeightKg: Number(chosen.chargeable_weight || chargeableWeightKg),
      isSurface: Boolean(chosen.is_surface),
      isEstimated: false,
    };

    _rateCache.set(cacheKey, { data: result, expiresAt: Date.now() + RATE_CACHE_TTL_MS });
    return result;
  } catch (err) {
    console.warn('[Shiprocket] Serviceability request error:', err.message);
    const simResult = buildSandboxRate({ pickupPincode: pickupPin, deliveryPincode: deliveryPin, chargeableWeightKg });
    return { ...simResult, fallbackWarning: true };
  }
}

function invalidateRateCacheForPincode(pincode) {
  if (!pincode) return;
  const cleanPin = String(pincode).trim();
  if (!cleanPin) return;
  const prefix = `${cleanPin}:`;
  for (const key of _rateCache.keys()) {
    if (key.startsWith(prefix)) {
      _rateCache.delete(key);
    }
  }
}

/**
 * Build deterministic 36-char sanitized pickup nickname and sync to Shiprocket.
 * When forceNew=true (vendor changed name, phone, address, or pincode), rotates
 * to a fresh versioned nickname because Shiprocket's addpickup API does not overwrite
 * existing pickup nicknames in place.
 */
async function ensureVendorPickupLocation(vendor, { forceNew = false } = {}) {
  if (!vendor || !vendor.id) return 'Store_Default';
  const cleanId = vendor.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  const suffix = Date.now().toString(36).slice(-5).toUpperCase();
  const nickname = forceNew
    ? `SI_VND_${cleanId}_${suffix}`.slice(0, 36)
    : (vendor.shiprocketPickupLocation || `SI_VND_${cleanId}`).slice(0, 36);

  if (!forceNew && vendor.shiprocketPickupSynced) {
    return nickname;
  }

  if (!isLiveConfigured()) {
    if (forceNew) {
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          shiprocketPickupLocation: nickname,
          shiprocketPickupSynced: false,
        },
      }).catch(() => {});
    }
    return nickname;
  }

  const token = await getShiprocketToken();
  if (token === 'mock_shiprocket_jwt_token') {
    if (forceNew) {
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          shiprocketPickupLocation: nickname,
          shiprocketPickupSynced: false,
        },
      }).catch(() => {});
    }
    return nickname;
  }

  const cleanPhone = String(vendor.phone || '9999999999').replace(/\D/g, '').slice(-10).padStart(10, '9');
  const cleanAddr = String(vendor.street || vendor.businessName || 'Store Address').trim().slice(0, 80);

  try {
    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/settings/company/addpickup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        pickup_location: nickname,
        name: (vendor.contactName || vendor.businessName || 'Merchant').slice(0, 50),
        email: vendor.email || 'vendor@shopindia.in',
        phone: cleanPhone,
        address: cleanAddr,
        city: vendor.city || 'Hyderabad',
        state: vendor.state || 'Telangana',
        country: 'India',
        pin_code: String(vendor.pincode || '500001').trim(),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok || String(data.message || '').toLowerCase().includes('already')) {
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          shiprocketPickupLocation: nickname,
          shiprocketPickupSynced: true,
        },
      }).catch(() => {});
    } else if (forceNew) {
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          shiprocketPickupLocation: nickname,
          shiprocketPickupSynced: false,
        },
      }).catch(() => {});
    }
    return nickname;
  } catch (err) {
    console.warn('[Shiprocket] ensureVendorPickupLocation error:', err.message);
    if (forceNew) {
      await prisma.vendor.update({
        where: { id: vendor.id },
        data: {
          shiprocketPickupLocation: nickname,
          shiprocketPickupSynced: false,
        },
      }).catch(() => {});
    }
    return nickname;
  }
}

async function registerPickupLocation(vendor, options = {}) {
  const nickname = await ensureVendorPickupLocation(vendor, options);
  return { success: true, pickup_location: nickname };
}

/**
 * Create a 3PL shipment on Shiprocket (Ad-hoc Order -> Assign AWB -> Generate Pickup -> Label)
 */
async function createShiprocketOrder({ order, vendor }) {
  const token = await getShiprocketToken();
  const parcel = computeParcelDimensions(order.items || []);

  if (token === 'mock_shiprocket_jwt_token' || !isLiveConfigured()) {
    const randomAwb = `SR${Math.floor(100000000 + Math.random() * 900000000)}IN`;
    const chosenCourier = order.courierName || 'Delhivery Express (Est.)';

    return {
      success: true,
      shipmentId: `SR_SHP_${order.id.slice(0, 8)}`,
      shiprocketOrderId: `SR_ORD_${Math.floor(100000 + Math.random() * 900000)}`,
      awbCode: randomAwb,
      courierName: chosenCourier,
      labelUrl: `https://apiv2.shiprocket.in/v1/external/courier/generate/label?awb_code=${randomAwb}`,
      manifestUrl: `https://apiv2.shiprocket.in/v1/external/manifests/print?order_id=${order.id}`,
      trackingUrl: `https://shiprocket.co/tracking/${randomAwb}`,
      currentStatus: 'AWB_ASSIGNED',
      parcel,
    };
  }

  try {
    const customer = order.customer || {};
    const deliveryAddress = [order.deliveryLine1, order.deliveryLine2].filter(Boolean).join(', ') || 'Customer Delivery Address';
    const deliveryCity = order.deliveryCity || 'Hyderabad';
    const deliveryPincode = order.deliveryPincode || '500001';
    const deliveryState = order.deliveryState || 'Telangana';
    const customerName = order.deliveryName || customer.name || 'Customer';
    const rawCustomerPhone = order.deliveryPhone || customer.phone || '9999999999';
    const customerPhone = String(rawCustomerPhone).replace(/\D/g, '').slice(-10) || '9999999999';
    const customerEmail = customer.email || 'customer@shopindia.in';
    const pickupLocation = await ensureVendorPickupLocation(vendor);

    const payload = {
      order_id: order.orderNumber,
      order_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      pickup_location: pickupLocation,
      billing_customer_name: customerName,
      billing_last_name: '',
      billing_address: deliveryAddress.slice(0, 80),
      billing_address_2: deliveryAddress.length > 80 ? deliveryAddress.slice(80, 160) : '',
      billing_city: deliveryCity,
      billing_pincode: deliveryPincode,
      billing_state: deliveryState,
      billing_country: 'India',
      billing_email: customerEmail,
      billing_phone: customerPhone,
      shipping_is_billing: true,
      order_items: (order.items || []).map((item) => ({
        name: item.name,
        sku: item.variantSku || `SKU-${(item.variantId || item.productId || item.id || 'ITEM').slice(0, 8)}`,
        units: item.quantity,
        selling_price: item.vendorPrice || item.price,
      })),
      payment_method: order.paymentMethod === 'cod' || order.paymentMethod === 'COD' ? 'COD' : 'Prepaid',
      sub_total: order.subtotal || order.total,
      length: parcel.lengthCm,
      breadth: parcel.breadthCm,
      height: parcel.heightCm,
      weight: parcel.weightKg,
    };

    const createRes = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/orders/create/adhoc`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    }, 10000);

    const createData = await createRes.json();
    if (!createRes.ok || !createData.shipment_id) {
      throw new Error(createData.message || 'Shiprocket adhoc order creation failed');
    }

    const shipmentId = createData.shipment_id;
    const shiprocketOrderId = createData.order_id;

    // Step 2: Assign AWB (preferring courier quoted at checkout)
    let awbCode = createData.awb_code || null;
    let courierName = createData.courier_name || order.courierName || 'Shiprocket Courier';

    try {
      const awbPayload = { shipment_id: shipmentId };
      if (order.courierCompanyId) {
        awbPayload.courier_id = order.courierCompanyId;
      }
      const awbRes = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/assign/awb`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(awbPayload),
      }, 10000);
      const awbJson = await awbRes.json().catch(() => ({}));
      const awbDetails = awbJson?.response?.data || {};
      if (awbDetails.awb_code) awbCode = awbDetails.awb_code;
      if (awbDetails.courier_name) courierName = awbDetails.courier_name;
    } catch (awbErr) {
      console.warn('[Shiprocket] Assign AWB warning:', awbErr.message);
    }

    // Step 3: Schedule Pickup
    try {
      await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/generate/pickup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ shipment_id: [shipmentId] }),
      }, 8000);
    } catch (pickupErr) {
      console.warn('[Shiprocket] Generate pickup warning:', pickupErr.message);
    }

    // Step 4: Generate Printable PDF Label URL
    let labelUrl = null;
    try {
      const labelRes = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/generate/label`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ shipment_id: [shipmentId] }),
      }, 8000);
      const labelJson = await labelRes.json().catch(() => ({}));
      labelUrl = labelJson.label_url || null;
    } catch (labelErr) {
      console.warn('[Shiprocket] Generate label warning:', labelErr.message);
    }

    return {
      success: true,
      shipmentId: String(shipmentId),
      shiprocketOrderId: shiprocketOrderId ? String(shiprocketOrderId) : null,
      awbCode,
      courierName,
      labelUrl,
      trackingUrl: awbCode ? `https://shiprocket.co/tracking/${awbCode}` : null,
      currentStatus: awbCode ? 'AWB_ASSIGNED' : 'ORDER_GENERATED',
      parcel,
    };
  } catch (err) {
    console.error('[Shiprocket] Order creation failed:', err);
    throw err;
  }
}

/**
 * Cancel Shiprocket order(s) when Shop India order is cancelled before dispatch
 */
async function cancelShiprocketOrder(shiprocketOrderIds = []) {
  if (!isLiveConfigured() || !Array.isArray(shiprocketOrderIds) || shiprocketOrderIds.length === 0) {
    return { success: true, skipped: true };
  }
  const numericIds = shiprocketOrderIds.map((id) => Number(id)).filter((n) => !isNaN(n) && n > 0);
  if (numericIds.length === 0) return { success: true, skipped: true };

  try {
    const token = await getShiprocketToken();
    if (token === 'mock_shiprocket_jwt_token') return { success: true, skipped: true };

    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/orders/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: numericIds }),
    }, 8000);
    const data = await res.json().catch(() => ({}));
    return { success: res.ok, data };
  } catch (err) {
    console.warn('[Shiprocket] Cancel order warning:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Track an AWB tracking code
 */
async function trackAwb(awbCode) {
  const token = await getShiprocketToken();
  if (token === 'mock_shiprocket_jwt_token' || !isLiveConfigured()) {
    return {
      awb: awbCode,
      status: 'IN_TRANSIT',
      activities: [
        { date: new Date().toISOString(), activity: 'Package Picked Up from Vendor Hub', location: 'Vendor Origin Hub' },
        { date: new Date(Date.now() - 3600000).toISOString(), activity: 'Manifest Generated', location: 'Vendor Store' },
      ],
    };
  }

  try {
    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/track/awb/${awbCode}`, {
      headers: { Authorization: `Bearer ${token}` },
    }, 8000);
    return await res.json();
  } catch (err) {
    console.error('[Shiprocket] Track AWB error:', err);
    throw err;
  }
}

/**
 * Generate official Shiprocket 4x6 Shipping Label PDF for a shipment
 */
async function generateShiprocketLabel(shipmentId) {
  if (!shipmentId || !isLiveConfigured()) {
    return { success: false, labelUrl: null };
  }
  const token = await getShiprocketToken();
  if (!token || token === 'mock_shiprocket_jwt_token') {
    return { success: false, labelUrl: null };
  }
  try {
    const res = await fetchWithTimeout(`${SHIPROCKET_BASE_URL}/courier/generate/label`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ shipment_id: [Number(shipmentId)] }),
    }, 8000);
    const data = await res.json();
    return {
      success: Boolean(res.ok && data?.label_url),
      labelUrl: data?.label_url || null,
    };
  } catch (err) {
    console.warn('[Shiprocket] Generate label warning:', err.message);
    return { success: false, labelUrl: null };
  }
}

module.exports = {
  isLiveConfigured,
  getShiprocketStatus,
  isValidIndianPincode,
  getShiprocketToken,
  computeParcelDimensions,
  getShiprocketRates,
  ensureVendorPickupLocation,
  registerPickupLocation,
  invalidateRateCacheForPincode,
  createShiprocketOrder,
  cancelShiprocketOrder,
  trackAwb,
  generateShiprocketLabel,
};
