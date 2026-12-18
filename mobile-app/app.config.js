const fs = require('fs');
const path = require('path');
const base = require('./app.json');

const variant = process.env.APP_VARIANT || 'customer';
const isRider = variant === 'rider';

let hasRiderFirebaseClient = false;
try {
  const gsPath = path.resolve(__dirname, process.env.GOOGLE_SERVICES_JSON || './google-services.json');
  if (fs.existsSync(gsPath)) {
    const gs = JSON.parse(fs.readFileSync(gsPath, 'utf8'));
    hasRiderFirebaseClient = Boolean(
      Array.isArray(gs?.client) &&
        gs.client.some((c) => c?.client_info?.android_client_info?.package_name === 'com.shopindia.rider')
    );
  }
} catch {
  hasRiderFirebaseClient = false;
}

const RIDER_ONLY_PERMISSIONS = new Set([
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
]);

const filteredPermissions = (base.expo.android?.permissions || []).filter(
  (perm) => isRider || !RIDER_ONLY_PERMISSIONS.has(perm)
);

const filteredPlugins = (base.expo.plugins || []).map((plugin) => {
  if (Array.isArray(plugin) && plugin[0] === 'expo-location') {
    return [
      'expo-location',
      {
        ...(plugin[1] || {}),
        isAndroidBackgroundLocationEnabled: isRider,
        isAndroidForegroundServiceEnabled: isRider,
      },
    ];
  }
  return plugin;
});

const androidConfig = {
  ...base.expo.android,
  permissions: filteredPermissions,
  package: isRider ? 'com.shopindia.rider' : 'com.shopindia.app',
  adaptiveIcon: {
    ...(base.expo.android?.adaptiveIcon || {}),
    foregroundImage: isRider
      ? './assets/rider-adaptive-icon.png'
      : './assets/adaptive-icon.png',
    backgroundColor: '#000000',
  },
};

if (isRider && !hasRiderFirebaseClient) {
  delete androidConfig.googleServicesFile;
} else {
  androidConfig.googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON || './google-services.json';
}

module.exports = {
  ...base,
  expo: {
    ...base.expo,
    name: isRider ? 'ShopIndia Rider' : 'ShopIndia',
    scheme: isRider ? 'shopindiarider' : 'shopindia',
    icon: isRider ? './assets/rider-icon.png' : './assets/icon.png',
    splash: {
      ...(base.expo.splash || {}),
      image: isRider ? './assets/rider-splash-icon.png' : './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#000000',
    },
    android: androidConfig,
    plugins: filteredPlugins,
    extra: {
      ...(base.expo.extra || {}),
      appVariant: isRider ? 'rider' : 'customer',
    },
  },
};
