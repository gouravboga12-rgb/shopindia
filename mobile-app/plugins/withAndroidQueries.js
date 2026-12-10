const { withAndroidManifest } = require('expo/config-plugins');

const QUERY_SCHEMES = ['tel', 'mailto', 'geo', 'https', 'http', 'upi', 'tez', 'phonepe', 'paytmmp', 'bhim'];

/**
 * Adds Android 11+ <queries> intent entries so Linking.openURL('tel:...'), Google Maps,
 * and Razorpay UPI apps work cleanly on Android 11-15.
 */
module.exports = function withAndroidQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!Array.isArray(manifest.queries)) {
      manifest.queries = [{}];
    } else if (manifest.queries.length === 0) {
      manifest.queries.push({});
    }

    const q = manifest.queries[0];
    if (!Array.isArray(q.intent)) {
      q.intent = [];
    }

    const existing = new Set(
      q.intent
        .map((it) => {
          const scheme = it?.data?.[0]?.$?.['android:scheme'];
          return scheme ? String(scheme).toLowerCase() : null;
        })
        .filter(Boolean)
    );

    for (const scheme of QUERY_SCHEMES) {
      if (existing.has(scheme)) continue;
      q.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
        data: [{ $: { 'android:scheme': scheme } }],
      });
    }

    const hasDial = q.intent.some(
      (it) => it?.action?.[0]?.$?.['android:name'] === 'android.intent.action.DIAL'
    );
    if (!hasDial) {
      q.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.DIAL' } }],
        data: [{ $: { 'android:scheme': 'tel' } }],
      });
    }

    return cfg;
  });
};
