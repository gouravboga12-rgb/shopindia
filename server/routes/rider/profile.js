const express = require('express');
const multer = require('multer');
const prisma = require('../../lib/prisma');
const { verifyToken } = require('../../middleware/auth');
const { requireRole } = require('../../middleware/rbac');
const { uploadToS3 } = require('../../lib/s3');
const { parseUploadPayload } = require('../../lib/uploadDocHelper');
const { normalizeServiceRadiusKm, isValidCoordPair } = require('../../lib/riderEligibility');
const { geocodeIndianAddress } = require('../../lib/geocode');

const router = express.Router();
router.use(verifyToken, requireRole('rider'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
});

/**
 * GET /api/rider/profile
 * Get authenticated rider profile & KYC verification status
 */
router.get('/', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      include: {
        riderProfile: {
          include: {
            branch: { select: { id: true, name: true, city: true } },
          },
        },
      },
    });

    if (!user || !user.riderProfile) {
      return res.status(404).json({ error: 'Rider profile not found.' });
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar || user.riderProfile?.photoUrl || null,
      },
      profile: user.riderProfile,
    });
  } catch (err) {
    console.error('Fetch rider profile error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/rider/profile/upload-doc
 * Direct upload of Rider KYC documents (Driving License, Aadhaar, PAN, RC, Avatar) to AWS S3.
 * Supports both multipart/form-data ('document' or 'file') and JSON base64 payloads.
 */
router.post('/upload-doc', upload.fields([{ name: 'document', maxCount: 1 }, { name: 'file', maxCount: 1 }]), async (req, res) => {
  try {
    if (!req.file && req.files) {
      req.file = req.files.document?.[0] || req.files.file?.[0] || null;
    }
    const parsedFile = parseUploadPayload(req, req.body?.docType || 'rider_doc');
    if (!parsedFile) {
      return res.status(400).json({ error: 'No document file or base64 image provided.' });
    }

    const docType = req.body.docType || 'general';
    const norm = String(docType).toLowerCase();
    const isPhoto = norm === 'avatar' || norm === 'photo' || norm === 'profile_photo';

    // Lock KYC document uploads after initial registration (only allow profile photo updates)
    if (!isPhoto) {
      const currentProfile = await prisma.riderProfile.findUnique({
        where: { userId: req.user.userId },
        select: { aadhaarUrl: true, rcUrl: true, isApproved: true },
      });
      if (currentProfile && (currentProfile.isApproved || currentProfile.aadhaarUrl || currentProfile.rcUrl)) {
        return res.status(403).json({
          error: 'KYC documents are locked after registration. Please contact Admin to update identity or vehicle documents.',
        });
      }
    }

    const safeName = parsedFile.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    const key = `rider-docs/${req.user.userId}/${docType}-${Date.now()}-${safeName}`;

    const result = await uploadToS3({
      key,
      body: parsedFile.buffer,
      contentType: parsedFile.mimetype,
      isPrivate: false,
    });

    // Instantly persist document URL to database so uploads are never lost
    const updateData = {};
    if (norm === 'rc') updateData.rcUrl = result.url;
    else if (norm === 'license' || norm === 'dl') updateData.licenseUrl = result.url;
    else if (norm === 'aadhaar' || norm === 'aadhar') updateData.aadhaarUrl = result.url;
    else if (norm === 'pan') updateData.panUrl = result.url;
    else if (isPhoto) updateData.photoUrl = result.url;

    let updatedProfile = null;
    if (Object.keys(updateData).length > 0) {
      updatedProfile = await prisma.riderProfile.update({
        where: { userId: req.user.userId },
        data: updateData,
      }).catch(err => console.warn('[RiderUpload] Auto-save profile update warning:', err.message));
    }
    if (isPhoto) {
      await prisma.user.update({
        where: { id: req.user.userId },
        data: { avatar: result.url },
      }).catch(err => console.warn('[RiderUpload] Auto-save user avatar warning:', err.message));
    }

    res.json({
      success: true,
      url: result.url,
      key,
      docType,
      profile: updatedProfile,
    });
  } catch (err) {
    console.error('Rider doc upload error:', err);
    res.status(500).json({ error: err.message || 'S3 document upload failed' });
  }
});

/**
 * PATCH /api/rider/profile
 * Full update for rider details: Name, Phone, Vehicle, KYC, Bank/UPI, Address, Radius
 * Strictly persisted to AWS RDS PostgreSQL
 */
router.patch('/', async (req, res) => {
  try {
    const {
      name,
      phone,
      avatar,
      serviceRadiusKm,
      vehicleType,
      vehicleNumber,
      licenseNumber,
      licenseUrl,
      aadhaarNumber,
      aadhaarUrl,
      panNumber,
      panUrl,
      rcUrl,
      photoUrl,
      address,
      currentLat,
      currentLng,
      partnerType,
      skills,
      experienceYears,
      upiId,
      accountHolder,
      accountNumber,
      ifsc,
      bankName,
    } = req.body;

    const resolvedPhoto =
      photoUrl !== undefined
        ? (photoUrl ? String(photoUrl).trim() : null)
        : avatar !== undefined
        ? (avatar ? String(avatar).trim() : null)
        : undefined;

    // 1. Update User model if personal details changed
    let updatedUser = null;
    if (name !== undefined || phone !== undefined || resolvedPhoto !== undefined) {
      const userData = {};
      if (name !== undefined) userData.name = name.trim();
      if (phone !== undefined) userData.phone = phone.trim();
      if (resolvedPhoto !== undefined) userData.avatar = resolvedPhoto;

      updatedUser = await prisma.user.update({
        where: { id: req.user.userId },
        data: userData,
        select: { id: true, name: true, email: true, phone: true, avatar: true },
      });
    }

    // Lock KYC fields after registration: fetch existing profile first
    const existingProfile = await prisma.riderProfile.findUnique({
      where: { userId: req.user.userId },
    });
    const isKycLocked = Boolean(
      existingProfile && (existingProfile.isApproved || existingProfile.aadhaarUrl || existingProfile.rcUrl)
    );

    const normUpper = (v) => String(v || '').trim().toUpperCase();
    const normStr = (v) => String(v || '').trim();
    const kycChanged =
      isKycLocked &&
      ((vehicleNumber !== undefined && normUpper(vehicleNumber) !== normUpper(existingProfile.vehicleNumber)) ||
        (licenseNumber !== undefined && normUpper(licenseNumber) !== normUpper(existingProfile.licenseNumber)) ||
        (licenseUrl !== undefined && normStr(licenseUrl) !== normStr(existingProfile.licenseUrl)) ||
        (aadhaarNumber !== undefined && normStr(aadhaarNumber) !== normStr(existingProfile.aadhaarNumber)) ||
        (aadhaarUrl !== undefined && normStr(aadhaarUrl) !== normStr(existingProfile.aadhaarUrl)) ||
        (panNumber !== undefined && normUpper(panNumber) !== normUpper(existingProfile.panNumber)) ||
        (panUrl !== undefined && normStr(panUrl) !== normStr(existingProfile.panUrl)) ||
        (rcUrl !== undefined && normStr(rcUrl) !== normStr(existingProfile.rcUrl)));

    if (kycChanged) {
      return res.status(403).json({
        error: 'KYC identity & vehicle documents are locked after registration. Contact Admin to request a change.',
      });
    }

    // 2. Update RiderProfile model
    const data = {};
    if (serviceRadiusKm !== undefined) data.serviceRadiusKm = normalizeServiceRadiusKm(serviceRadiusKm);
    if (!isKycLocked) {
      if (vehicleType !== undefined) data.vehicleType = vehicleType;
      if (vehicleNumber !== undefined) data.vehicleNumber = vehicleNumber.trim().toUpperCase();
      if (licenseNumber !== undefined) data.licenseNumber = licenseNumber.trim().toUpperCase();
      if (licenseUrl !== undefined) data.licenseUrl = licenseUrl;
      if (aadhaarNumber !== undefined) data.aadhaarNumber = aadhaarNumber.trim();
      if (aadhaarUrl !== undefined) data.aadhaarUrl = aadhaarUrl;
      if (panNumber !== undefined) data.panNumber = panNumber.trim().toUpperCase();
      if (panUrl !== undefined) data.panUrl = panUrl;
      if (rcUrl !== undefined) data.rcUrl = rcUrl;
    }
    if (resolvedPhoto !== undefined) data.photoUrl = resolvedPhoto;
    if (address !== undefined) {
      data.address = address;
      // If rider manually edited address text without phone GPS coords, auto-geocode once so radius stays accurate
      if (currentLat === undefined && currentLng === undefined) {
        const cleanAddr = typeof address === 'string' ? address.trim() : '';
        const prevAddr = (existingProfile?.address || '').trim();
        if (cleanAddr.length >= 5 && cleanAddr !== prevAddr) {
          try {
            const pinMatch = cleanAddr.match(/\b([1-9][0-9]{5})\b/);
            const geo = await geocodeIndianAddress({
              addressLine: cleanAddr,
              pincode: pinMatch ? pinMatch[1] : undefined,
            });
            if (geo && isValidCoordPair(geo.lat, geo.lng)) {
              data.currentLat = Number(geo.lat);
              data.currentLng = Number(geo.lng);
            }
          } catch (_) {}
        }
      }
    }
    if (currentLat !== undefined) data.currentLat = parseFloat(currentLat);
    if (currentLng !== undefined) data.currentLng = parseFloat(currentLng);
    if (partnerType !== undefined) data.partnerType = partnerType;
    if (skills !== undefined) {
      data.skills = Array.isArray(skills)
        ? skills
        : typeof skills === 'string' && skills.trim()
        ? [skills.trim()]
        : [];
    }
    if (experienceYears !== undefined) data.experienceYears = parseInt(experienceYears, 10) || 1;
    if (upiId !== undefined) data.upiId = upiId.trim();
    if (accountHolder !== undefined) data.accountHolder = accountHolder.trim();
    if (accountNumber !== undefined) data.accountNumber = accountNumber.trim();
    if (ifsc !== undefined) data.ifsc = ifsc.trim().toUpperCase();
    if (bankName !== undefined) data.bankName = bankName.trim();

    const updatedProfile = await prisma.riderProfile.update({
      where: { userId: req.user.userId },
      data,
      include: {
        branch: { select: { id: true, name: true, city: true } },
      },
    });

    if (!updatedUser) {
      updatedUser = await prisma.user.findUnique({
        where: { id: req.user.userId },
        select: { id: true, name: true, email: true, phone: true, avatar: true },
      });
    }

    res.json({
      success: true,
      profile: updatedProfile,
      user: updatedUser,
    });
  } catch (err) {
    console.error('Update rider profile error:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/rider/profile/status
 * Toggle Online/Offline and update live GPS coordinates
 */
router.patch('/status', async (req, res) => {
  try {
    const { isOnline, currentLat, currentLng, address } = req.body;
    const data = {};
    if (isOnline !== undefined) data.isOnline = Boolean(isOnline);
    if (currentLat !== undefined && Number.isFinite(parseFloat(currentLat))) data.currentLat = parseFloat(currentLat);
    if (currentLng !== undefined && Number.isFinite(parseFloat(currentLng))) data.currentLng = parseFloat(currentLng);
    if (address !== undefined && typeof address === 'string' && address.trim()) data.address = address.trim();

    const updated = await prisma.riderProfile.update({
      where: { userId: req.user.userId },
      data,
    });

    res.json({
      success: true,
      isOnline: updated.isOnline,
      currentLat: updated.currentLat,
      currentLng: updated.currentLng,
      address: updated.address,
    });
  } catch (err) {
    console.error('Toggle rider status error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
