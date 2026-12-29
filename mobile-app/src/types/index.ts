export type PortalRole = 'customer' | 'rider';
export type AppVariant = 'combined' | 'customer' | 'rider';
export type VerticalType = 'shop' | 'quick' | 'services';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  photoUrl?: string;
  role: string;
  vendorId?: string;
  riderProfileId?: string;
  branchId?: string;
  businessName?: string;
  regionName?: string;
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
  description?: string;
  price: number;
  originalPrice: number;
  image: string;
  images?: string[];
  videoUrl?: string | null;
  vertical: VerticalType;
  subVertical?: string;
  category?: string;
  categoryId?: string;
  categorySlug?: string;
  brand?: string;
  brandName?: string;
  ean?: string | null;
  vendorId?: string;
  vendor?: {
    id?: string;
    name?: string;
    city?: string;
    pincode?: string;
  };
  rating: number;
  ratingCount: number;
  stock?: number;
  isOutOfStock?: boolean;
  variants?: ProductVariant[];
  variantId?: string;
  variantName?: string;
  colorName?: string | null;
  colorHex?: string | null;
  weightGrams?: number | null;
  deliveryTime?: string;
  requiresPrescription?: boolean;
  prescriptionOptional?: boolean;
  tags?: string[];
  specs?: Record<string, string>;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface InAppNotification {
  id: string;
  title: string;
  body: string;
  type?: string;
  timestamp: string;
  read?: boolean;
  data?: Record<string, any>;
}
