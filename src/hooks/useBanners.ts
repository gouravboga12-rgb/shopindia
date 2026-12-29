import { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api';

export interface BannerItem {
  id: string;
  title?: string;
  subtitle?: string;
  image: string;
  vertical?: string;
  link?: string;
}

const CACHE_TTL_MS = 15_000;
const EMPTY_BANNERS: BannerItem[] = [];

let cachedShopBanners: BannerItem[] | null = null;
let lastFetchedAt = 0;
let inFlightFetch: Promise<BannerItem[]> | null = null;
const preloadedImages = new Set<string>();

function isShopVertical(vertical?: string): boolean {
  const v = String(vertical || '').trim().toLowerCase();
  return !v || v === 'shop' || v === 'traditional' || v === 'all';
}

function preloadBannerImages(banners: BannerItem[]): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const banner of banners) {
    const src = String(banner?.image || '').trim();
    if (!src || preloadedImages.has(src)) continue;
    preloadedImages.add(src);
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
  }
}

async function fetchShopBannersOnce(): Promise<BannerItem[]> {
  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    const attemptFetch = async () => {
      const data = await api.get<{ banners: BannerItem[] }>('/api/banners');
      return (data.banners || []).filter((b) => isShopVertical(b?.vertical) && Boolean(b?.image));
    };

    try {
      const filtered = await attemptFetch();
      cachedShopBanners = filtered;
      lastFetchedAt = Date.now();
      preloadBannerImages(filtered);
      return filtered;
    } catch (err) {
      // Retry once after a short delay for transient mobile network hiccups
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const retried = await attemptFetch();
      cachedShopBanners = retried;
      lastFetchedAt = Date.now();
      preloadBannerImages(retried);
      return retried;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

export function useBanners(fallbackBanners: BannerItem[] = EMPTY_BANNERS) {
  const [banners, setBanners] = useState<BannerItem[]>(() => cachedShopBanners ?? []);
  const [loading, setLoading] = useState<boolean>(() => cachedShopBanners === null);

  const loadBanners = useCallback(async (force = false) => {
    const isFresh = cachedShopBanners !== null && Date.now() - lastFetchedAt < CACHE_TTL_MS;
    if (!force && isFresh) {
      setBanners(cachedShopBanners!);
      setLoading(false);
      preloadBannerImages(cachedShopBanners!);
      return;
    }

    if (cachedShopBanners === null) {
      setLoading(true);
    }

    try {
      const fresh = await fetchShopBannersOnce();
      if (fresh.length > 0) {
        setBanners(fresh);
      } else if (fallbackBanners.length > 0) {
        setBanners(fallbackBanners);
      } else {
        setBanners([]);
      }
    } catch (err) {
      console.error('Failed to load banners:', err);
      if (cachedShopBanners && cachedShopBanners.length > 0) {
        setBanners(cachedShopBanners);
      } else if (fallbackBanners.length > 0) {
        setBanners(fallbackBanners);
      }
    } finally {
      setLoading(false);
    }
  }, [fallbackBanners]);

  useEffect(() => {
    loadBanners(false);
  }, [loadBanners]);

  return { banners, loading, refetch: () => loadBanners(true) };
}
