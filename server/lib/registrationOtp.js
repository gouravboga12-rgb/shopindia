'use strict';

const jwt = require('jsonwebtoken');
const { sendSignupOtpEmail } = require('./mailer');

const OTP_TTL_MS = 15 * 60 * 1000;
const _otpStore = new Map();

function makeKey(role, email) {
  return `${String(role || 'partner').toLowerCase()}:${String(email || '').toLowerCase().trim()}`;
}

async function sendRegistrationOtp({ email, name, role }) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('Please enter a valid email address.');
    err.status = 400;
    throw err;
  }

  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  _otpStore.set(makeKey(role, cleanEmail), {
    otp,
    expiresAt: Date.now() + OTP_TTL_MS,
  });

  const mailResult = await sendSignupOtpEmail({
    to: cleanEmail,
    name: name || 'Partner',
    otp,
  });

  return {
    success: true,
    message: `Verification OTP sent to ${cleanEmail}.`,
    devOtp: mailResult?.devMode ? otp : undefined,
  };
}

function verifyRegistrationOtp({ email, otp, role }) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const cleanOtp = String(otp || '').trim();
  const entry = _otpStore.get(makeKey(role, cleanEmail));

  if (!entry || Date.now() > entry.expiresAt) {
    const err = new Error('OTP has expired or was not requested. Please request a new code.');
    err.status = 400;
    throw err;
  }
  if (entry.otp !== cleanOtp) {
    const err = new Error('Incorrect OTP code. Please check your email and try again.');
    err.status = 400;
    throw err;
  }

  const verificationToken = jwt.sign(
    { email: cleanEmail, role: String(role || '').toLowerCase(), purpose: 'reg_otp' },
    process.env.JWT_SECRET,
    { expiresIn: '30m' }
  );

  return { success: true, verificationToken };
}

function assertVerifiedRegistrationEmail({ email, role, otp, verificationToken }) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const normRole = String(role || '').toLowerCase();

  if (verificationToken) {
    try {
      const decoded = jwt.verify(verificationToken, process.env.JWT_SECRET);
      if (
        decoded?.purpose === 'reg_otp' &&
        decoded?.email === cleanEmail &&
        decoded?.role === normRole
      ) {
        _otpStore.delete(makeKey(normRole, cleanEmail));
        return true;
      }
    } catch (_) {
      // fall through to raw OTP check
    }
  }

  if (otp) {
    const entry = _otpStore.get(makeKey(normRole, cleanEmail));
    if (entry && Date.now() <= entry.expiresAt && entry.otp === String(otp).trim()) {
      _otpStore.delete(makeKey(normRole, cleanEmail));
      return true;
    }
  }

  const err = new Error('Email OTP verification is required before registering. Please verify your email first.');
  err.status = 400;
  throw err;
}

module.exports = {
  sendRegistrationOtp,
  verifyRegistrationOtp,
  assertVerifiedRegistrationEmail,
};
