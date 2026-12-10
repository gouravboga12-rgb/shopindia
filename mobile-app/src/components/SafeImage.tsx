import React, { useEffect, useState } from 'react';
import { Image, ImageResizeMode, ImageStyle, StyleProp } from 'react-native';
import Constants from 'expo-constants';

const RAW_API = (Constants.expoConfig?.extra?.apiUrl as string) || 'https://api.shopindia.co.in';
const API_BASE = RAW_API.replace(/\/api\/?$/, '').replace(/\/$/, '');

const FALLBACK_IMAGES: Record<'shop' | 'quick' | 'service', string> = {
  shop: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=400&auto=format&fit=crop&q=60',
  quick: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&auto=format&fit=crop&q=60',
  service: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400&auto=format&fit=crop&q=60',
};

export function normalizeImageUri(raw?: string | null, fallbackType: 'shop' | 'quick' | 'service' = 'shop'): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean) return FALLBACK_IMAGES[fallbackType];
  let full = clean;
  if (!clean.startsWith('http://') && !clean.startsWith('https://') && !clean.startsWith('data:')) {
    full = `${API_BASE}${clean.startsWith('/') ? '' : '/'}${clean}`;
  }
  try {
    return full.includes('%') ? full : encodeURI(full);
  } catch {
    return full;
  }
}

interface SafeImageProps {
  uri?: string | null;
  fallbackType?: 'shop' | 'quick' | 'service';
  style?: StyleProp<ImageStyle>;
  resizeMode?: ImageResizeMode;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  uri,
  fallbackType = 'shop',
  style,
  resizeMode = 'contain',
}) => {
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
  }, [uri]);

  const resolved = errored ? FALLBACK_IMAGES[fallbackType] : normalizeImageUri(uri, fallbackType);

  return (
    <Image
      source={{ uri: resolved }}
      style={style}
      resizeMode={resizeMode}
      onError={() => {
        if (!errored) setErrored(true);
      }}
    />
  );
};
