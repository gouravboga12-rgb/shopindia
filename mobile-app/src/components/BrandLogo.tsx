import React from 'react';
import { Image, StyleSheet } from 'react-native';
import Svg, { Path, Rect, Text as SvgText, TSpan, Circle } from 'react-native-svg';
import { COLORS } from '../constants/theme';
import { resolveImageUrl } from './ProductDetailModal';

interface BrandLogoProps {
  name: string;
  logo?: string | null;
  color?: string;
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

export const BrandLogo: React.FC<BrandLogoProps> = ({ name, logo, color = COLORS.navy }) => {
  const key = normalize(name);

  if (logo && !logo.endsWith('.svg') && !logo.startsWith('data:image/svg')) {
    return (
      <Image
        source={{ uri: resolveImageUrl(logo) }}
        style={styles.img}
        resizeMode="contain"
      />
    );
  }

  switch (key) {
    case 'apple':
      return (
        <Svg width={28} height={28} viewBox="0 0 24 24">
          <Path
            fill="#111827"
            d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.67-.81 1.12-1.94.99-3.08-.96.04-2.13.64-2.82 1.45-.61.71-1.15 1.86-1.01 2.97 1.07.08 2.17-.54 2.84-1.34z"
          />
        </Svg>
      );

    case 'nike':
      return (
        <Svg width={44} height={24} viewBox="0 0 60 24">
          <Path
            fill="#111827"
            d="M16.3 20.4c-3.7 0-6.6-1.4-8.1-4.1-1.1-2-1.1-4.7 0-7.5 1-2.5 2.9-5 5-7.4-.9 2-1.7 4.2-1.4 6.2.4 2.7 2.4 4.1 5.6 3.9 2.3-.1 4.9-.8 7.5-1.5L56 1.8 25.1 17.6c-3.2 1.6-6.2 2.8-8.8 2.8z"
          />
        </Svg>
      );

    case 'puma':
      return (
        <Svg width={68} height={28} viewBox="0 0 110 40">
          <Path
            fill="#047857"
            d="M72 12c4-3 8-4 13-3 3 .7 5.5 2.4 7.5 4.4 1.3 1.3 3.5.7 3.5-.7 0-1-.9-2.2-2.3-3.2 3.3.3 5.9 2 7.2 4.5 1.3 2.5.3 4.8-2.1 4.2-1.8-.4-3.7-1.4-5.7-2.2-2.2-.8-4.8-1-7.4-.1-2.5.9-4.5 2.8-6.4 5.3-.9 1.2-2.6.8-2.6-.7 0-1.3.4-2.8 1.2-4.2-2-.6-4.2-.6-6.3.2-1.3.5-2.1-.9-1.1-1.9 1.3-1.2 2.9-2 4.5-2.6z"
          />
          <SvgText
            x="38"
            y="28"
            fontSize="18"
            fontWeight="900"
            fontStyle="italic"
            fill="#047857"
            textAnchor="middle"
          >
            PUMA
          </SvgText>
        </Svg>
      );

    case 'samsung':
      return (
        <Svg width={72} height={28} viewBox="0 0 120 40">
          <Rect x="4" y="6" width="112" height="28" rx="14" fill="#1D4ED8" />
          <SvgText
            x="60"
            y="24"
            fontSize="13.5"
            fontWeight="900"
            letterSpacing="1.2"
            fill="#FFFFFF"
            textAnchor="middle"
          >
            SAMSUNG
          </SvgText>
        </Svg>
      );

    case 'sony':
      return (
        <Svg width={68} height={28} viewBox="0 0 100 36">
          <SvgText
            x="50"
            y="24"
            fontSize="18"
            fontWeight="900"
            letterSpacing="2.5"
            fill="#111827"
            textAnchor="middle"
          >
            SONY
          </SvgText>
        </Svg>
      );

    case 'oneplus':
      return (
        <Svg width={70} height={28} viewBox="0 0 110 36">
          <Rect x="6" y="7" width="22" height="22" rx="4" stroke="#E11D48" strokeWidth="2.4" fill="none" />
          <SvgText x="17" y="22.5" fontSize="13" fontWeight="900" fill="#E11D48" textAnchor="middle">
            1+
          </SvgText>
          <SvgText x="68" y="22.5" fontSize="14" fontWeight="900" fill="#111827" textAnchor="middle">
            OnePlus
          </SvgText>
        </Svg>
      );

    case 'levis':
      return (
        <Svg width={68} height={28} viewBox="0 0 100 40">
          <Path
            fill="#C41230"
            d="M4 4h92v23c-11 7-26 10-46 10S15 34 4 27V4z"
          />
          <SvgText
            x="50"
            y="23"
            fill="#FFFFFF"
            fontWeight="900"
            fontSize="15"
            letterSpacing="1"
            textAnchor="middle"
          >
            LEVI&apos;S
          </SvgText>
        </Svg>
      );

    case 'boat':
      return (
        <Svg width={64} height={28} viewBox="0 0 100 40">
          <SvgText
            x="50"
            y="27"
            fill="#E11D48"
            fontWeight="900"
            fontStyle="italic"
            fontSize="21"
            textAnchor="middle"
          >
            bo<TSpan fill="#111827">A</TSpan>t
          </SvgText>
        </Svg>
      );

    case 'wildcraft':
      return (
        <Svg width={74} height={28} viewBox="0 0 120 38">
          <Path fill="#D97706" d="M12 24l6-12 4 7 4-9 6 14z" />
          <SvgText
            x="72"
            y="23"
            fill="#D97706"
            fontWeight="900"
            fontSize="12"
            letterSpacing="1"
            textAnchor="middle"
          >
            WILDCRAFT
          </SvgText>
        </Svg>
      );

    case 'lego':
      return (
        <Svg width={56} height={28} viewBox="0 0 80 38">
          <Rect x="8" y="4" width="64" height="30" rx="5" fill="#DC2626" />
          <SvgText
            x="40"
            y="24"
            fill="#FACC15"
            stroke="#111827"
            strokeWidth="0.8"
            fontWeight="900"
            fontStyle="italic"
            fontSize="16"
            textAnchor="middle"
          >
            LEGO
          </SvgText>
        </Svg>
      );

    case 'voltas':
      return (
        <Svg width={68} height={28} viewBox="0 0 100 36">
          <Circle cx="16" cy="18" r="7" fill="#0284C7" />
          <SvgText
            x="58"
            y="23"
            fill="#0284C7"
            fontWeight="900"
            fontSize="14.5"
            letterSpacing="1.2"
            textAnchor="middle"
          >
            VOLTAS
          </SvgText>
        </Svg>
      );

    default: {
      const label = String(name || 'B').trim();
      const initials = label.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
      return (
        <Svg width={74} height={32} viewBox="0 0 116 40">
          <Rect x="2" y="4" width="112" height="32" rx="10" fill={`${color}14`} stroke={`${color}35`} strokeWidth="1.2" />
          <SvgText
            x="58"
            y="25"
            fill={color}
            fontWeight="900"
            fontSize={label.length > 9 ? '11.5' : '13.5'}
            textAnchor="middle"
          >
            {label.length > 12 ? initials : label}
          </SvgText>
        </Svg>
      );
    }
  }
};

const styles = StyleSheet.create({
  img: {
    width: '90%',
    height: 30,
  },
});
