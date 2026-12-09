import type { Product } from '../data/types';

export function isServiceItem(product: any): boolean {
  if (!product) return false;
  return (
    product.vertical === 'services' ||
    product.type === 'hvac_service' ||
    product.fulfillmentType === 'hvac_service'
  );
}

export function isProductOutOfStock(product: Product | null | undefined): boolean {
  if (!product) return false;
  if (isServiceItem(product)) return Boolean(product.isOutOfStock);
  return Boolean(product.isOutOfStock || (typeof product.stock === 'number' && product.stock <= 0));
}

export function getAvailableStock(product: Product | null | undefined): number | null {
  if (!product || isServiceItem(product)) return null;
  if (product.isOutOfStock) return 0;
  return typeof product.stock === 'number' ? Math.max(0, product.stock) : null;
}
