'use strict';

const {
  MultiFormatReader,
  BarcodeFormat,
  DecodeHintType,
  RGBLuminanceSource,
  BinaryBitmap,
  HybridBinarizer,
  GlobalHistogramBinarizer,
} = require('@zxing/library');

/**
 * Normalize an EAN / GTIN / UPC barcode string:
 * trims whitespace, strips dashes/spaces, and returns null when empty.
 */
function normalizeEan(raw) {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).trim().replace(/[\s-]+/g, '').toUpperCase();
  if (!cleaned) return null;
  // Cap at 32 chars for safety while allowing EAN-8, UPC-A, EAN-13, GTIN-14, Code-128
  return cleaned.slice(0, 32);
}

/**
 * Decode a 1D/2D product barcode (EAN-13, EAN-8, UPC-A, UPC-E, Code-128, Code-39)
 * from an image Buffer using Sharp + ZXing.
 */
async function decodeBarcodeFromBuffer(buffer) {
  if (!buffer || !buffer.length) return null;
  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    throw new Error('Image barcode decoder is not available on this server.');
  }

  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);

  const reader = new MultiFormatReader();
  reader.setHints(hints);

  const tryDecodePixels = (data, width, height) => {
    const lum = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    const source = new RGBLuminanceSource(lum, width, height);
    for (const Binarizer of [HybridBinarizer, GlobalHistogramBinarizer]) {
      try {
        const bitmap = new BinaryBitmap(new Binarizer(source));
        const res = reader.decode(bitmap);
        if (res && res.getText()) {
          return normalizeEan(res.getText());
        }
      } catch {
        // try next binarizer / orientation
      }
    }
    return null;
  };

  // Try normalized upright orientation + 90 deg rotation (barcodes held vertically in portrait photos)
  const attempts = [
    sharp(buffer).rotate().resize({ width: 1200, withoutEnlargement: true }).grayscale().normalize().raw().toBuffer({ resolveWithObject: true }),
    sharp(buffer).rotate().rotate(90).resize({ width: 1200, withoutEnlargement: true }).grayscale().normalize().raw().toBuffer({ resolveWithObject: true }),
  ];

  for (const promise of attempts) {
    const { data, info } = await promise;
    const text = tryDecodePixels(data, info.width, info.height);
    if (text) return text;
  }

  return null;
}

module.exports = {
  normalizeEan,
  decodeBarcodeFromBuffer,
};
