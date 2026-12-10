'use strict';

/**
 * Extract raw buffer, filename, and MIME type from either a Multer file
 * OR a base64 / data-URI JSON payload (used reliably by React Native Android).
 */
function parseUploadPayload(req, fallbackPrefix = 'doc') {
  if (req.file && req.file.buffer) {
    return {
      buffer: req.file.buffer,
      originalname: req.file.originalname || `${fallbackPrefix}_${Date.now()}.jpg`,
      mimetype: req.file.mimetype || 'image/jpeg',
    };
  }

  const rawB64 = req.body?.imageBase64 || req.body?.fileBase64 || req.body?.dataUri;
  if (!rawB64 || typeof rawB64 !== 'string') {
    return null;
  }

  let mimeType = req.body?.mimeType || 'image/jpeg';
  let base64Body = rawB64.trim();
  const dataUriMatch = base64Body.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUriMatch) {
    mimeType = dataUriMatch[1] || mimeType;
    base64Body = dataUriMatch[2];
  }

  const buffer = Buffer.from(base64Body, 'base64');
  if (!buffer || buffer.length === 0) {
    return null;
  }

  const ext = (mimeType.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg';
  const fileName = req.body?.fileName || `${fallbackPrefix}_${Date.now()}.${ext}`;
  return {
    buffer,
    originalname: fileName,
    mimetype: mimeType,
  };
}

module.exports = { parseUploadPayload };
