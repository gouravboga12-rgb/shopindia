const base = require('./app.json');

const variant = process.env.APP_VARIANT || 'customer';
const isRider = variant === 'rider';

const androidConfig = {
  ...base.expo.android,
  package: isRider ? 'com.shopindia.rider' : 'com.shopindia.app',
  adaptiveIcon: {
    ...(base.expo.android?.adaptiveIcon || {}),
    foregroundImage: isRider
      ? './assets/rider-adaptive-icon.png'
      : './assets/adaptive-icon.png',
    backgroundColor: '#000000',
  },
};

if (isRider) {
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
    extra: {
      ...(base.expo.extra || {}),
      appVariant: isRider ? 'rider' : 'customer',
    },
  },
};
