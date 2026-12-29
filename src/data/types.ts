export type SubVerticalType = 'grocery' | 'food' | 'pharmacy' | 'home_service' | 'vehicle_service' | 'normal_shop';

export interface FoodModifier {
  name: string;
  price: number;
}

export interface ProductVariant {
  id: string;
  name: string;
  colorName?: string | null;
  colorHex?: string | null;
  imageUrl?: string | null;
  images?: string[];
  videoUrl?: string | null;
  price: number;
  vendorPrice?: number;
  mrp?: number;
  stock: number;
  isOutOfStock?: boolean;
  weightGrams?: number | null;
  sku?: string | null;
  ean?: string | null;
  isDefault?: boolean;
}

export interface Product {
  id: string;
  title: string;
  description: string;
  price: number;
  originalPrice: number;
  rating: number;
  ratingCount: number;
  image: string;
  category: string;
  brand: string;
  ean?: string | null;
  vertical: 'shop' | 'quick' | 'services';
  subVertical?: SubVerticalType;
  tags?: string[];
  specs?: Record<string, string>;
  deliveryTime?: string;
  isAssured?: boolean;
  quantity?: number;
  stock?: number;
  isOutOfStock?: boolean;
  variants?: ProductVariant[];
  variantId?: string;
  variantName?: string;
  colorName?: string | null;
  colorHex?: string | null;
  weightGrams?: number | null;
  lengthCm?: number | null;
  breadthCm?: number | null;
  heightCm?: number | null;
  vendorId?: string;
  categoryId?: string;
  images?: string[];
  videoUrl?: string;
  showcaseReviews?: Array<{ name: string; rating: number; title?: string; comment: string; date?: string }>;

  // Food Delivery specifics
  isVeg?: boolean;
  prepTime?: string;
  restaurantName?: string;
  cuisine?: string;
  modifiers?: FoodModifier[];

  // Pharmacy specifics
  requiresPrescription?: boolean;
  dosageForm?: string;
  packSize?: string;
  manufacturer?: string;

  // Services specifics
  serviceType?: 'home' | 'vehicle';
  durationEstimate?: string;
  warrantyDays?: number;
  includedPoints?: string[];
  serviceSlots?: string[];

  // Vehicle Services specifics
  vehicleType?: 'car' | 'bike' | 'both';
  serviceLocationType?: 'doorstep' | 'garage' | 'both';

  // Hyper-local & Services service availability
  distanceKm?: number;
  isServiceAvailable?: boolean;
  nearbyTechniciansCount?: number;
  vendor?: {
    id?: string;
    name?: string;
    city?: string;
    pincode?: string;
    lat?: number;
    lng?: number;
    deliveryRadiusKm?: number;
    distanceKm?: number;
  };
}

export interface Category {
  id: string;
  name: string;
  image: string;
  vertical: 'shop' | 'quick' | 'services';
  subVertical?: SubVerticalType;
  iconName?: string;
}

export const CATEGORIES: Category[] = [];

export const PRODUCTS: Product[] = [];

export const BANNERS: any[] = [];

