export const COLORS = {
  bg: '#FAF9F6',
  card: '#FFFFFF',
  navy: '#0F2C59',
  navyDark: '#0C2346',
  graphite: '#1C1C1E',
  slate: '#64748B',
  border: '#E2E8F0',
  shopBlue: '#1A73E8',
  quickGreen: '#17B169',
  quickOrange: '#F97316',
  servicesGold: '#D97706',
  danger: '#DC2626',
  warning: '#F59E0B',
  success: '#16A34A',
  white: '#FFFFFF',
} as const;

export const PORTAL_META = {
  customer: {
    id: 'customer' as const,
    title: 'Customer Storefront',
    subtitle: 'Shop India • 10-Min Quick • Doorstep Services',
    accent: '#1A73E8',
    bgTint: '#EFF6FF',
    endpoint: '/api/customer/login',
  },
  rider: {
    id: 'rider' as const,
    title: 'Rider & Technician',
    subtitle: 'Live Radar Dispatches, GPS Tracking & Earnings',
    accent: '#F97316',
    bgTint: '#FFF7ED',
    endpoint: '/api/rider/auth/login',
  },
};
