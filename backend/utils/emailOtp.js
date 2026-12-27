import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import EmailOtp from '../models/EmailOtp.js';
import { sendOtpNotification } from './bookingNotifications.js';
import { AppError } from './errors.js';

const OTP_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 3;
const RESEND_AFTER_MS = 25 * 1000;

const createCode = () => crypto.randomInt(100000, 1000000).toString();

// `showInstead` returns the code instead of emailing it. Only demos use it.
export const requestEmailOtp = async ({ email, purpose, showInstead = false }) => {
  const now = Date.now();
  const recent = await EmailOtp.find({
    email,
    purpose,
    createdAt: { $gte: new Date(now - OTP_TTL_MINUTES * 60 * 1000) },
  }).sort({ createdAt: -1 }).lean();

  if (recent[0] && now - recent[0].createdAt.getTime() < RESEND_AFTER_MS) {
    throw new AppError(429, 'Please wait 30 seconds before asking for another code');
  }
  // Without this, asking for a new code would give a guesser five fresh tries forever.
  if (recent.length >= MAX_CODES_PER_WINDOW) {
    throw new AppError(429, 'Too many codes requested. Please try again in 10 minutes');
  }

  const code = createCode();
  const record = await EmailOtp.create({
    email,
    purpose,
    codeHash: await bcrypt.hash(code, 10),
    expiresAt: new Date(now + OTP_TTL_MINUTES * 60 * 1000),
  });

  try {
    if (!showInstead) await sendOtpNotification({ email, code, purpose });
  } catch (error) {
    // Nobody received this code, so it should not count against the limit.
    await EmailOtp.deleteOne({ _id: record._id });
    throw new AppError(503, error.message);
  }

  // Only the newest code works. The old rows stay until they expire, for the limit above.
  await EmailOtp.updateMany(
    { email, purpose, consumedAt: null, _id: { $ne: record._id } },
    { consumedAt: new Date() }
  );

  return {
    sent: !showInstead,
    email,
    expiresInMinutes: OTP_TTL_MINUTES,
    ...(showInstead ? { demoCode: code } : {}),
  };
};

/**
 * Checks a code without using it up and returns its id. Pass that id to
 * useEmailOtp to spend it.
 */
export const checkEmailOtp = async ({ email, purpose, code }) => {
  const record = await EmailOtp.findOne({
    email,
    purpose,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!record) throw new AppError(400, 'OTP expired or not found');

  // Count the try before comparing. Counting afterwards let many parallel
  // guesses through, because they all read the same old number.
  const counted = await EmailOtp.updateOne(
    { _id: record._id, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } }
  );
  if (counted.modifiedCount === 0) {
    throw new AppError(400, 'Too many OTP attempts. Request a new code.');
  }

  if (!(await bcrypt.compare(String(code).trim(), record.codeHash))) {
    throw new AppError(400, 'Invalid OTP');
  }

  // A correct code should not eat into the customer's tries.
  await EmailOtp.updateOne({ _id: record._id }, { $inc: { attempts: -1 } });
  return record._id;
};

// Spends the code inside the caller's transaction: if that fails, the code stays usable.
export const useEmailOtp = async (otpId, session) => {
  const used = await EmailOtp.updateOne(
    { _id: otpId, consumedAt: null },
    { consumedAt: new Date() },
    { session }
  );
  if (used.modifiedCount === 0) {
    throw new AppError(400, 'This code was already used. Request a new code.');
  }
};
