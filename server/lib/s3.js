const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  sharp = null;
}

const region = process.env.AWS_REGION || 'us-east-1';
const bucketName = process.env.AWS_S3_BUCKET;
const cloudFrontUrl = process.env.CLOUDFRONT_DOMAIN;

let s3Client = null;
if (bucketName && process.env.AWS_ACCESS_KEY_ID) {
  s3Client = new S3Client({
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    },
  });
}

/**
 * Uploads a file buffer to Amazon S3.
 * Converts AVIF images to JPEG automatically so Android/mobile Image decoders always render them.
 * Returns CloudFront URL, S3 URL, or fallback placeholder URL if S3 is not configured.
 */
async function uploadToS3({ key, body, contentType, isPrivate = false }) {
  let finalKey = key;
  let finalBody = body;
  let finalContentType = contentType;

  const isAvif =
    String(contentType || '').toLowerCase().includes('avif') ||
    String(key || '').toLowerCase().endsWith('.avif');

  if (isAvif && sharp && Buffer.isBuffer(body)) {
    try {
      finalBody = await sharp(body).jpeg({ quality: 88 }).toBuffer();
      finalKey = String(key).replace(/\.avif$/i, '.jpg');
      finalContentType = 'image/jpeg';
    } catch (convErr) {
      console.warn('[S3] AVIF->JPEG conversion warning:', convErr.message);
    }
  }

  if (!s3Client || !bucketName) {
    // Graceful fallback for local dev when S3 credentials/bucket are not provided
    const fallbackUrl = `https://mock-s3.local/${finalKey}`;
    return { key: finalKey, url: fallbackUrl, isPrivate };
  }

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: finalKey,
    Body: finalBody,
    ContentType: finalContentType,
  });

  await s3Client.send(command);

  if (isPrivate) {
    const signedUrl = await getSignedUrl(s3Client, new GetObjectCommand({ Bucket: bucketName, Key: finalKey }), { expiresIn: 3600 });
    return { key: finalKey, url: signedUrl, isPrivate: true };
  }

  const publicUrl = cloudFrontUrl
    ? `${cloudFrontUrl.replace(/\/$/, '')}/${finalKey}`
    : `https://${bucketName}.s3.${region}.amazonaws.com/${finalKey}`;

  return { key: finalKey, url: publicUrl, isPrivate: false };
}

/**
 * Generates a presigned URL for private document access.
 */
async function getPresignedDownloadUrl(key, expiresInSeconds = 3600) {
  if (!s3Client || !bucketName) {
    return `https://mock-s3.local/${key}?signed=true`;
  }
  const command = new GetObjectCommand({ Bucket: bucketName, Key: key });
  return getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds });
}

module.exports = {
  uploadToS3,
  getPresignedDownloadUrl,
};
