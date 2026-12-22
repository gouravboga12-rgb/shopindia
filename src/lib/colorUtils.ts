export interface ColorPreset {
  name: string;
  hex: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: 'Midnight Black', hex: '#111827' },
  { name: 'White', hex: '#f8fafc' },
  { name: 'Ocean Blue', hex: '#0284c7' },
  { name: 'Crimson Red', hex: '#be123c' },
  { name: 'Rose Gold', hex: '#e0a899' },
  { name: 'Bottle Green', hex: '#14532d' },
  { name: 'Mustard', hex: '#ca8a04' },
  { name: 'Lavender', hex: '#c4b5fd' },
  { name: 'Maroon', hex: '#7f1d1d' },
  { name: 'Silver', hex: '#94a3b8' },
];

const COLOR_MAP: Record<string, string> = {
  black: '#111827',
  'midnight black': '#0f172a',
  'jet black': '#09090b',
  'matte black': '#1f2937',
  charcoal: '#374151',
  obsidian: '#18181b',
  white: '#f8fafc',
  'off white': '#f5f5dc',
  offwhite: '#f5f5dc',
  ivory: '#fffff0',
  cream: '#fffdd0',
  pearl: '#eae6df',
  snow: '#fffafa',
  red: '#dc2626',
  'crimson red': '#be123c',
  crimson: '#be123c',
  maroon: '#7f1d1d',
  burgundy: '#800020',
  wine: '#722f37',
  cherry: '#c8102e',
  scarlet: '#e11d48',
  ruby: '#9b111e',
  blue: '#2563eb',
  'ocean blue': '#0284c7',
  'sky blue': '#38bdf8',
  skyblue: '#38bdf8',
  'royal blue': '#1d4ed8',
  'navy blue': '#1e3a8a',
  navy: '#1e3a8a',
  denim: '#3b5998',
  cobalt: '#0047ab',
  teal: '#0d9488',
  cyan: '#06b6d4',
  aqua: '#0891b2',
  turquoise: '#14b8a6',
  indigo: '#4f46e5',
  green: '#16a34a',
  'bottle green': '#14532d',
  'forest green': '#166534',
  'olive green': '#4d7c0f',
  olive: '#65a30d',
  mint: '#6ee7b7',
  sage: '#84a98c',
  emerald: '#059669',
  lime: '#65a30d',
  'sea green': '#2e8b57',
  'army green': '#4b5320',
  pistachio: '#93c572',
  yellow: '#eab308',
  mustard: '#ca8a04',
  lemon: '#facc15',
  gold: '#d4af37',
  golden: '#d4af37',
  champagne: '#f7e7ce',
  orange: '#ea580c',
  coral: '#f97316',
  peach: '#fdba74',
  rust: '#b45309',
  amber: '#d97706',
  copper: '#b87333',
  saffron: '#f4c430',
  terracotta: '#c2593f',
  pink: '#ec4899',
  'baby pink': '#f9a8d4',
  'hot pink': '#db2777',
  'rose gold': '#e0a899',
  rose: '#f43f5e',
  magenta: '#c026d3',
  fuchsia: '#d946ef',
  blush: '#f4b6c2',
  salmon: '#fa8072',
  purple: '#7c3aed',
  lavender: '#c4b5fd',
  violet: '#8b5cf6',
  lilac: '#d8b4fe',
  plum: '#6b21a8',
  mauve: '#a8819e',
  grape: '#6f2da8',
  brown: '#78350f',
  tan: '#b45309',
  coffee: '#5c3a21',
  chocolate: '#4e2a1e',
  espresso: '#3c2415',
  beige: '#d6c7a9',
  khaki: '#c3b091',
  sand: '#d6cba8',
  camel: '#c19a6b',
  nude: '#e3bc9a',
  grey: '#6b7280',
  gray: '#6b7280',
  'slate grey': '#475569',
  slate: '#475569',
  silver: '#94a3b8',
  'space grey': '#52525b',
  'space gray': '#52525b',
  ash: '#9ca3af',
  graphite: '#334155',
  bronze: '#92400e',
  multicolor: '#6366f1',
  multi: '#6366f1',
};

function shadeHex(hex: string, delta: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 255) + delta);
  const g = clamp(((num >> 8) & 255) + delta);
  const b = clamp((num & 255) + delta);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function resolveColorNameToHex(rawName: string): string | null {
  const name = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!name) return null;
  if (/^#[0-9a-f]{6}$/i.test(name)) return name.toLowerCase();
  if (COLOR_MAP[name]) return COLOR_MAP[name];

  const modMatch = name.match(/^(light|pale|pastel|soft|dark|deep|bright|matte)\s+(.+)$/);
  if (modMatch) {
    const mod = modMatch[1];
    const base = resolveColorNameToHex(modMatch[2]);
    if (base) {
      if (mod === 'light' || mod === 'pale' || mod === 'pastel' || mod === 'soft') {
        return shadeHex(base, 55);
      }
      if (mod === 'dark' || mod === 'deep') {
        return shadeHex(base, -48);
      }
      return base;
    }
  }

  // Browser CSS color check (web only)
  if (typeof document !== 'undefined') {
    const cssProbe = name.replace(/\s+/g, '');
    const testEl = document.createElement('span');
    testEl.style.color = cssProbe;
    if (testEl.style.color) {
      const ctx = document.createElement('canvas').getContext('2d');
      if (ctx) {
        ctx.fillStyle = cssProbe;
        if (/^#[0-9a-f]{6}$/i.test(ctx.fillStyle)) return ctx.fillStyle.toLowerCase();
      }
    }
  }

  for (const [k, hex] of Object.entries(COLOR_MAP)) {
    if (name.includes(k)) return hex;
  }
  return null;
}

export function isLightHex(hex?: string | null): boolean {
  const clean = String(hex || '#111827').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (full.length !== 6) return false;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return (r * 299 + g * 587 + b * 114) / 1000 > 180;
}

export function formatVariantDisplayLabel(v: { name?: string | null; colorName?: string | null }): string {
  const cName = v.colorName ? String(v.colorName).trim() : '';
  const vName = v.name ? String(v.name).trim() : '';
  if (cName && vName && vName.toLowerCase() !== cName.toLowerCase()) {
    return `${cName} • ${vName}`;
  }
  return cName || vName;
}

export interface GroupedColorOption<T = any> {
  key: string;
  colorName: string;
  colorHex: string;
  imageUrl?: string | null;
  images: string[];
  videoUrl?: string | null;
  totalStock: number;
  variants: T[];
}

export function groupVariantsByColor<
  T extends {
    id?: string;
    name?: string;
    colorName?: string | null;
    colorHex?: string | null;
    imageUrl?: string | null;
    images?: string[] | null;
    videoUrl?: string | null;
    stock?: number;
  }
>(variants: T[]): GroupedColorOption<T>[] {
  const map = new Map<string, GroupedColorOption<T>>();
  for (const v of variants) {
    const cName = v.colorName ? String(v.colorName).trim() : '';
    if (!cName) continue;
    const key = cName.toLowerCase();
    const hex = (v.colorHex && /^#[0-9a-fA-F]{6}$/.test(v.colorHex))
      ? v.colorHex.toLowerCase()
      : (resolveColorNameToHex(cName) || '#64748b');
    const vImgs = Array.isArray(v.images) && v.images.length > 0
      ? v.images
      : (v.imageUrl ? [v.imageUrl] : []);
    if (!map.has(key)) {
      map.set(key, {
        key,
        colorName: cName,
        colorHex: hex,
        imageUrl: v.imageUrl || vImgs[0] || null,
        images: [...vImgs],
        videoUrl: v.videoUrl || null,
        totalStock: Number(v.stock || 0),
        variants: [v],
      });
    } else {
      const grp = map.get(key)!;
      grp.variants.push(v);
      grp.totalStock += Number(v.stock || 0);
      if (!grp.imageUrl && v.imageUrl) grp.imageUrl = v.imageUrl;
      if (grp.images.length === 0 && vImgs.length > 0) grp.images = [...vImgs];
      if (!grp.videoUrl && v.videoUrl) grp.videoUrl = v.videoUrl;
    }
  }
  return Array.from(map.values());
}
