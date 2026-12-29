import React, { useState } from 'react';
import { Video, X, Image as ImageIcon, Loader2, ScanLine } from 'lucide-react';
import { COLOR_PRESETS, resolveColorNameToHex } from '../../lib/colorUtils';
import { EanScannerModal } from '../../components/common/EanScannerModal';

const API_BASE = import.meta.env.VITE_API_URL ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '').replace(/\/$/, '') : '';

export interface ColorSizeItem {
  name: string;
  vendorPrice: number;
  mrp: number;
  stock: number;
  weightGrams: number;
  sku: string;
  ean?: string;
  isDefault: boolean;
}

export interface ColorGroupDraft {
  uid: string;
  colorName: string;
  colorHex: string;
  images: string[];
  videoUrl: string;
  // Used in Single Price + Colors mode
  vendorPrice: number;
  mrp: number;
  stock: number;
  weightGrams: number;
  sku: string;
  ean?: string;
  isDefault: boolean;
  // Used in Multi-Variant (Sizes/Packs) + Colors mode
  sizes: ColorSizeItem[];
}

interface Props {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  hasVariants: boolean;
  fulfillmentType: 'traditional' | 'quick_commerce';
  subType: string;
  basePrice: number;
  baseMrp: number;
  baseWeightGrams: number;
  token: string | null;
  colorGroups: ColorGroupDraft[];
  onChangeColorGroups: React.Dispatch<React.SetStateAction<ColorGroupDraft[]>>;
}

function getSizePresets(fulfillmentType: string, subType: string): string[] {
  if (fulfillmentType === 'traditional') {
    return ['S', 'M', 'L', 'XL', 'XXL', 'Free Size', '64GB', '128GB', '256GB', '250g', '500g', '1 kg'];
  }
  if (subType === 'food') {
    return ['Quarter', 'Half', 'Full', 'Regular', 'Medium', 'Large'];
  }
  if (subType === 'pharmacy') {
    return ['1 Strip', '2 Strips', 'Full Box', '60 ml', '100 ml'];
  }
  return ['S', 'M', 'L', 'XL', '250g', '500g', '1 kg', 'Pack of 1', 'Pack of 2'];
}

export const ColorVariantsBuilder: React.FC<Props> = ({
  enabled,
  onToggleEnabled,
  hasVariants,
  fulfillmentType,
  subType,
  basePrice,
  baseMrp,
  baseWeightGrams,
  token,
  colorGroups,
  onChangeColorGroups,
}) => {
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#0284c7');
  const [manualHex, setManualHex] = useState(false);
  const [hint, setHint] = useState('');
  const [uploadingPhotoUid, setUploadingPhotoUid] = useState<string | null>(null);
  const [uploadingVideoUid, setUploadingVideoUid] = useState<string | null>(null);
  const [customSizeInputs, setCustomSizeInputs] = useState<Record<string, string>>({});
  const [scanTarget, setScanTarget] = useState<{ uid: string; sizeIdx?: number } | null>(null);

  const sizePresets = getSizePresets(fulfillmentType, subType);
  const defaultWeight = baseWeightGrams >= 50 ? baseWeightGrams : 500;

  const handleTypeNewColor = (val: string) => {
    setNewColorName(val);
    const resolved = resolveColorNameToHex(val);
    if (resolved && !manualHex) {
      setNewColorHex(resolved);
      setHint(`Auto-matched "${val.trim()}" → ${resolved.toUpperCase()}`);
    } else if (val.trim()) {
      setHint(`Custom color "${val.trim()}" — adjust shade circle if needed.`);
    } else {
      setHint('');
    }
  };

  const addColor = (nameOverride?: string, hexOverride?: string) => {
    const rawName = String(nameOverride ?? newColorName).trim();
    if (!rawName) {
      setHint('Please type a color name or tap a preset chip.');
      return;
    }
    if (colorGroups.some((g) => g.colorName.toLowerCase() === rawName.toLowerCase())) {
      setHint(`"${rawName}" is already added.`);
      return;
    }
    const resolvedHex = hexOverride || (manualHex ? newColorHex : resolveColorNameToHex(rawName) || newColorHex || '#2563eb');
    const uid = `clr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const isFirst = colorGroups.length === 0;
    const newGroup: ColorGroupDraft = {
      uid,
      colorName: rawName,
      colorHex: resolvedHex.toLowerCase(),
      images: [],
      videoUrl: '',
      vendorPrice: basePrice || 0,
      mrp: baseMrp || 0,
      stock: 10,
      weightGrams: defaultWeight,
      sku: '',
      ean: '',
      isDefault: isFirst,
      sizes: hasVariants
        ? [
            {
              name: fulfillmentType === 'traditional' ? 'M' : sizePresets[0] || 'Standard',
              vendorPrice: basePrice || 0,
              mrp: baseMrp || 0,
              stock: 10,
              weightGrams: defaultWeight,
              sku: '',
              ean: '',
              isDefault: isFirst,
            },
          ]
        : [],
    };
    onChangeColorGroups((prev) => [...prev, newGroup]);
    setNewColorName('');
    setManualHex(false);
    setHint(`Added "${rawName}" (${resolvedHex.toUpperCase()})`);
  };

  const handleUploadColorPhotos = async (uid: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingPhotoUid(uid);
    try {
      const formData = new FormData();
      Array.from(files).slice(0, 6).forEach((f) => formData.append('images', f));
      const res = await fetch(`${API_BASE}/api/vendor/products/upload-images`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Color photo upload failed.');
      const urls: string[] = Array.isArray(data.urls) ? data.urls : data.url ? [data.url] : [];
      if (urls.length > 0) {
        onChangeColorGroups((prev) =>
          prev.map((g) => (g.uid === uid ? { ...g, images: [...g.images, ...urls].slice(0, 8) } : g))
        );
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to upload color photos.');
    } finally {
      setUploadingPhotoUid(null);
    }
  };

  const handleUploadColorVideo = async (uid: string, files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      alert('Color video must be under 50 MB.');
      return;
    }
    setUploadingVideoUid(uid);
    try {
      const formData = new FormData();
      formData.append('video', file);
      const res = await fetch(`${API_BASE}/api/vendor/products/upload-video`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Color video upload failed.');
      const url = data.videoUrl || data.url || '';
      if (url) {
        onChangeColorGroups((prev) => prev.map((g) => (g.uid === uid ? { ...g, videoUrl: url } : g)));
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to upload color video.');
    } finally {
      setUploadingVideoUid(null);
    }
  };

  const toggleSizeOnGroup = (uid: string, sizeLabel: string) => {
    const clean = sizeLabel.trim();
    if (!clean) return;
    onChangeColorGroups((prev) =>
      prev.map((g) => {
        if (g.uid !== uid) return g;
        const exists = g.sizes.some((s) => s.name.toLowerCase() === clean.toLowerCase());
        if (exists) {
          const next = g.sizes.filter((s) => s.name.toLowerCase() !== clean.toLowerCase());
          if (next.length > 0 && g.isDefault && !next.some((s) => s.isDefault)) {
            next[0].isDefault = true;
          }
          return { ...g, sizes: next };
        }
        return {
          ...g,
          sizes: [
            ...g.sizes,
            {
              name: clean,
              vendorPrice: g.vendorPrice || basePrice || 0,
              mrp: g.mrp || baseMrp || 0,
              stock: 10,
              weightGrams: g.weightGrams || defaultWeight,
              sku: '',
              ean: '',
              isDefault: g.isDefault && g.sizes.length === 0,
            },
          ],
        };
      })
    );
  };

  const setDefaultColor = (uid: string) => {
    onChangeColorGroups((prev) =>
      prev.map((g) => ({
        ...g,
        isDefault: g.uid === uid,
        sizes: g.sizes.map((s, idx) => ({ ...s, isDefault: g.uid === uid && idx === 0 })),
      }))
    );
  };

  return (
    <div className="p-3.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 space-y-3">
      {/* Enable / Disable Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-bold text-gray-900 block">Color Variants (Optional)</span>
          <span className="text-[10.5px] text-gray-500">
            Enable to let shoppers switch colors with separate photos &amp; optional video
          </span>
        </div>
        <button
          type="button"
          onClick={() => onToggleEnabled(!enabled)}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-bold transition-all cursor-pointer ${
            enabled
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
          }`}
        >
          <span>{enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}</span>
        </button>
      </div>

      {!enabled ? null : (
        <div className="space-y-3 pt-2 border-t border-indigo-200/60">
          {/* Type Any Color Bar */}
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex items-center gap-2 flex-1 px-2.5 py-1.5 rounded-xl bg-white border border-gray-200">
                <input
                  type="color"
                  value={newColorHex}
                  onChange={(e) => {
                    setManualHex(true);
                    setNewColorHex(e.target.value);
                  }}
                  title="Pick or fine-tune shade"
                  className="w-7 h-7 rounded-full border border-gray-200 cursor-pointer shrink-0 p-0 bg-transparent"
                />
                <input
                  type="text"
                  value={newColorName}
                  onChange={(e) => handleTypeNewColor(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addColor();
                    }
                  }}
                  placeholder="Type any color (e.g. Sky Blue, Rose Gold, Peach)..."
                  className="flex-1 min-w-0 text-xs font-semibold outline-none text-gray-900"
                />
                <span className="text-[10px] font-mono text-gray-400 shrink-0">{newColorHex.toUpperCase()}</span>
              </div>
              <button
                type="button"
                onClick={() => addColor()}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                + Add Color
              </button>
            </div>
            {hint && <p className="text-[10.5px] font-medium text-indigo-700">{hint}</p>}

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5">
              {COLOR_PRESETS.map((pr) => {
                const alreadyAdded = colorGroups.some((g) => g.colorName.toLowerCase() === pr.name.toLowerCase());
                return (
                  <button
                    key={pr.name}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => addColor(pr.name, pr.hex)}
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10.5px] font-bold transition-all ${
                      alreadyAdded
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 cursor-default'
                        : 'bg-white text-gray-700 border-gray-200 hover:border-indigo-400 cursor-pointer'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-gray-300 shrink-0"
                      style={{ backgroundColor: pr.hex }}
                    />
                    <span>{alreadyAdded ? `✓ ${pr.name}` : pr.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Added Color Cards */}
          {colorGroups.length === 0 ? (
            <div className="p-4 text-center rounded-xl border border-dashed border-indigo-200 bg-white text-xs text-gray-500">
              No colors added yet. Type a color name above or tap a preset chip.
            </div>
          ) : (
            <div className="space-y-2.5">
              {colorGroups.map((grp) => (
                <div
                  key={grp.uid}
                  className={`p-3 rounded-xl bg-white border space-y-2.5 ${
                    grp.isDefault ? 'border-indigo-500 ring-1 ring-indigo-500/20' : 'border-gray-200'
                  }`}
                >
                  {/* Header: Swatch + Name + Default + Remove */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0 sm:min-w-[160px]">
                      <input
                        type="color"
                        value={grp.colorHex}
                        onChange={(e) => {
                          const hex = e.target.value;
                          onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, colorHex: hex } : g)));
                        }}
                        className="w-7 h-7 rounded-full border border-gray-300 cursor-pointer shrink-0 p-0 bg-transparent"
                      />
                      <input
                        type="text"
                        value={grp.colorName}
                        onChange={(e) => {
                          const val = e.target.value;
                          const autoHex = resolveColorNameToHex(val);
                          onChangeColorGroups((prev) =>
                            prev.map((g) =>
                              g.uid === grp.uid
                                ? { ...g, colorName: val, colorHex: autoHex || g.colorHex }
                                : g
                            )
                          );
                        }}
                        className="flex-1 min-w-0 px-2.5 py-1 border rounded-lg text-xs font-bold text-gray-900"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDefaultColor(grp.uid)}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                          grp.isDefault
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {grp.isDefault ? '★ Default' : 'Set Default'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onChangeColorGroups((prev) => {
                            const next = prev.filter((g) => g.uid !== grp.uid);
                            if (next.length > 0 && !next.some((x) => x.isDefault)) {
                              next[0].isDefault = true;
                            }
                            return next;
                          });
                        }}
                        className="text-[11px] font-bold text-red-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  {/* Per-Color Images + Optional Video */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wide block">
                      {hasVariants
                        ? 'Photos & Optional Video (shared across all sizes of this color)'
                        : 'Photos & Optional Video for this Color'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {grp.images.map((url, imgIdx) => (
                        <div key={`${grp.uid}-img-${imgIdx}`} className="relative w-14 h-14 rounded-xl border border-gray-200 overflow-hidden bg-gray-50">
                          <img src={url} alt={`${grp.colorName} ${imgIdx + 1}`} className="w-full h-full object-cover" />
                          {imgIdx === 0 && (
                            <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[8px] text-center font-bold">
                              Cover
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onChangeColorGroups((prev) =>
                                prev.map((g) =>
                                  g.uid === grp.uid ? { ...g, images: g.images.filter((_, i) => i !== imgIdx) } : g
                                )
                              )
                            }
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}

                      {grp.images.length < 8 && (
                        <label className="h-14 px-2.5 rounded-xl border border-dashed border-gray-300 bg-gray-50 hover:border-indigo-400 text-[10.5px] font-bold text-gray-600 flex flex-col items-center justify-center gap-0.5 cursor-pointer">
                          {uploadingPhotoUid === grp.uid ? (
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-gray-400" />
                          )}
                          <span>+ Photo</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              void handleUploadColorPhotos(grp.uid, e.target.files);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}

                      {grp.videoUrl ? (
                        <div className="h-14 px-2.5 rounded-xl border border-indigo-300 bg-indigo-50 text-[10.5px] font-bold text-indigo-800 flex items-center gap-1.5">
                          <Video className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span>Video Ready</span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeColorGroups((prev) =>
                                prev.map((g) => (g.uid === grp.uid ? { ...g, videoUrl: '' } : g))
                              )
                            }
                            className="p-0.5 rounded-full hover:bg-indigo-200 text-red-600 cursor-pointer"
                            title="Remove video"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <label className="h-14 px-2.5 rounded-xl border border-dashed border-gray-300 bg-gray-50 hover:border-indigo-400 text-[10.5px] font-bold text-gray-600 flex flex-col items-center justify-center gap-0.5 cursor-pointer">
                          {uploadingVideoUid === grp.uid ? (
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                          ) : (
                            <Video className="w-4 h-4 text-gray-400" />
                          )}
                          <span>+ Video</span>
                          <input
                            type="file"
                            accept="video/*"
                            className="hidden"
                            onChange={(e) => {
                              void handleUploadColorVideo(grp.uid, e.target.files);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Fields: Single Price + Colors vs Multi-Variant (Sizes + Colors) */}
                  {!hasVariants ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-gray-100">
                      <div>
                        <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Price ₹ *</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={grp.vendorPrice || ''}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, vendorPrice: val } : g)));
                          }}
                          className="w-full px-2 py-1.5 border rounded-lg text-xs font-bold text-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-gray-600 mb-0.5">MRP ₹</label>
                        <input
                          type="number"
                          min={0}
                          value={grp.mrp || ''}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, mrp: val } : g)));
                          }}
                          className="w-full px-2 py-1.5 border rounded-lg text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Stock *</label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={grp.stock}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value));
                            onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, stock: val } : g)));
                          }}
                          className="w-full px-2 py-1.5 border rounded-lg text-xs font-bold"
                        />
                      </div>
                      {fulfillmentType === 'traditional' && (
                        <div>
                          <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Weight (g)</label>
                          <input
                            type="number"
                            min={10}
                            value={grp.weightGrams || ''}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, weightGrams: val } : g)));
                            }}
                            className="w-full px-2 py-1.5 border rounded-lg text-xs font-bold"
                          />
                        </div>
                      )}
                      <div className="col-span-2 sm:col-span-4">
                        <label className="block text-[10px] font-bold text-gray-600 mb-0.5">Color EAN / Barcode (Optional)</label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={grp.ean || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              onChangeColorGroups((prev) => prev.map((g) => (g.uid === grp.uid ? { ...g, ean: val } : g)));
                            }}
                            placeholder="Scan or enter variant EAN"
                            className="flex-1 px-2 py-1.5 border rounded-lg text-xs font-numbers font-bold bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setScanTarget({ uid: grp.uid })}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <ScanLine className="w-3.5 h-3.5" />
                            <span>Scan</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 pt-2 border-t border-gray-100">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-gray-600 mr-0.5">Sizes / Packs:</span>
                        {sizePresets.map((sz) => {
                          const active = grp.sizes.some((s) => s.name.toLowerCase() === sz.toLowerCase());
                          return (
                            <button
                              key={`${grp.uid}-${sz}`}
                              type="button"
                              onClick={() => toggleSizeOnGroup(grp.uid, sz)}
                              className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold cursor-pointer ${
                                active
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-indigo-400'
                              }`}
                            >
                              {sz}
                            </button>
                          );
                        })}
                        <div className="inline-flex flex-wrap items-center gap-1 ml-0 sm:ml-1">
                          <input
                            type="text"
                            placeholder="Custom..."
                            value={customSizeInputs[grp.uid] || ''}
                            onChange={(e) =>
                              setCustomSizeInputs((prev) => ({ ...prev, [grp.uid]: e.target.value }))
                            }
                            className="w-20 px-1.5 py-0.5 border rounded-md text-[10.5px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const val = (customSizeInputs[grp.uid] || '').trim();
                              if (!val) return;
                              toggleSizeOnGroup(grp.uid, val);
                              setCustomSizeInputs((prev) => ({ ...prev, [grp.uid]: '' }));
                            }}
                            className="px-1.5 py-0.5 rounded-md bg-gray-800 text-white text-[10px] font-bold cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {grp.sizes.length > 0 && (
                        <div className="space-y-1.5">
                          {grp.sizes.map((sz, sIdx) => (
                            <div
                              key={`${grp.uid}-sz-${sIdx}`}
                              className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end p-2 rounded-lg bg-gray-50 border border-gray-200"
                            >
                              <div className="col-span-2 sm:col-span-1 flex items-center justify-between gap-1">
                                <span className="text-xs font-extrabold text-gray-900 truncate">{sz.name}</span>
                                <button
                                  type="button"
                                  onClick={() => toggleSizeOnGroup(grp.uid, sz.name)}
                                  className="text-red-500 hover:text-red-700 cursor-pointer"
                                  title="Remove size"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div>
                                <label className="block text-[9.5px] font-bold text-gray-500">Price ₹ *</label>
                                <input
                                  type="number"
                                  min={1}
                                  required
                                  value={sz.vendorPrice || ''}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    onChangeColorGroups((prev) =>
                                      prev.map((g) =>
                                        g.uid === grp.uid
                                          ? { ...g, sizes: g.sizes.map((x, i) => (i === sIdx ? { ...x, vendorPrice: val } : x)) }
                                          : g
                                      )
                                    );
                                  }}
                                  className="w-full px-2 py-1 border rounded-md text-xs font-bold text-emerald-700 bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[9.5px] font-bold text-gray-500">MRP ₹</label>
                                <input
                                  type="number"
                                  min={0}
                                  value={sz.mrp || ''}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    onChangeColorGroups((prev) =>
                                      prev.map((g) =>
                                        g.uid === grp.uid
                                          ? { ...g, sizes: g.sizes.map((x, i) => (i === sIdx ? { ...x, mrp: val } : x)) }
                                          : g
                                      )
                                    );
                                  }}
                                  className="w-full px-2 py-1 border rounded-md text-xs font-bold bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[9.5px] font-bold text-gray-500">Stock *</label>
                                <input
                                  type="number"
                                  min={0}
                                  required
                                  value={sz.stock}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value));
                                    onChangeColorGroups((prev) =>
                                      prev.map((g) =>
                                        g.uid === grp.uid
                                          ? { ...g, sizes: g.sizes.map((x, i) => (i === sIdx ? { ...x, stock: val } : x)) }
                                          : g
                                      )
                                    );
                                  }}
                                  className="w-full px-2 py-1 border rounded-md text-xs font-bold bg-white"
                                />
                              </div>
                              {fulfillmentType === 'traditional' && (
                                <div>
                                  <label className="block text-[9.5px] font-bold text-gray-500">Weight (g)</label>
                                  <input
                                    type="number"
                                    min={10}
                                    value={sz.weightGrams || ''}
                                    onChange={(e) => {
                                      const val = Number(e.target.value);
                                      onChangeColorGroups((prev) =>
                                        prev.map((g) =>
                                          g.uid === grp.uid
                                            ? { ...g, sizes: g.sizes.map((x, i) => (i === sIdx ? { ...x, weightGrams: val } : x)) }
                                            : g
                                        )
                                      );
                                    }}
                                    className="w-full px-2 py-1 border rounded-md text-xs font-bold bg-white"
                                  />
                                </div>
                              )}
                              <div className="col-span-2 sm:col-span-5">
                                <label className="block text-[9.5px] font-bold text-gray-500 mb-0.5">Variant EAN / Barcode (Optional)</label>
                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={sz.ean || ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      onChangeColorGroups((prev) =>
                                        prev.map((g) =>
                                          g.uid === grp.uid
                                            ? { ...g, sizes: g.sizes.map((x, i) => (i === sIdx ? { ...x, ean: val } : x)) }
                                            : g
                                        )
                                      );
                                    }}
                                    placeholder="Scan or enter EAN for this size"
                                    className="flex-1 px-2 py-1 border rounded-md text-xs font-numbers font-bold bg-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setScanTarget({ uid: grp.uid, sizeIdx: sIdx })}
                                    className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                                  >
                                    <ScanLine className="w-3 h-3" />
                                    <span>Scan</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <EanScannerModal
        isOpen={Boolean(scanTarget)}
        onClose={() => setScanTarget(null)}
        title="Scan Variant EAN Barcode"
        onScanSuccess={(scanned) => {
          if (!scanTarget) return;
          onChangeColorGroups((prev) =>
            prev.map((g) => {
              if (g.uid !== scanTarget.uid) return g;
              if (scanTarget.sizeIdx !== undefined) {
                return {
                  ...g,
                  sizes: g.sizes.map((sz, idx) =>
                    idx === scanTarget.sizeIdx ? { ...sz, ean: scanned } : sz
                  ),
                };
              }
              return { ...g, ean: scanned };
            })
          );
          setScanTarget(null);
        }}
      />
    </div>
  );
};
