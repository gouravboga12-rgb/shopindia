import { api } from './api';
import type { Product } from '../data/types';

export function cleanEanCode(raw?: string | null): string {
  return String(raw || '').trim().replace(/[\s-]+/g, '').toUpperCase().slice(0, 32);
}

export const EAN_VARIANT_SESSION_KEY = 'shopindia_ean_variant_id';

export async function lookupProductByEan(
  rawCode: string,
  localProducts?: Product[]
): Promise<{ product: Product | null; matchedVariantId: string | null; code: string }> {
  const code = cleanEanCode(rawCode);
  if (!code) return { product: null, matchedVariantId: null, code: '' };

  if (Array.isArray(localProducts) && localProducts.length > 0) {
    for (const p of localProducts) {
      if (cleanEanCode(p.ean) === code) {
        return { product: p, matchedVariantId: null, code };
      }
      if (Array.isArray(p.variants)) {
        const mv = p.variants.find((v) => cleanEanCode(v.ean) === code);
        if (mv) {
          return { product: p, matchedVariantId: mv.id, code };
        }
      }
    }
  }

  try {
    const res = await api.get<{ product?: Product; matchedVariantId?: string | null }>(
      `/api/products/ean/${encodeURIComponent(code)}`
    );
    if (res?.product?.id) {
      return {
        product: res.product,
        matchedVariantId: res.matchedVariantId || null,
        code,
      };
    }
  } catch {
    // Fall back to search results when not found by exact EAN
  }

  return { product: null, matchedVariantId: null, code };
}
