import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { checkEmailOtp, requestEmailOtp, useEmailOtp } from '../utils/emailOtp.js';
import { isDemo } from '../utils/demo.js';
import { AppError } from '../utils/errors.js';
import slugify from '../utils/slug.js';
import { isValidTimezone } from '../utils/time.js';
import { createUserToken } from '../utils/tokens.js';
import { runInTransaction } from '../utils/transaction.js';
import { optionalText, requireEmail, requireNewPassword, requireText } from '../utils/validate.js';

const RESET_MESSAGE = 'If that email has an account, a code has been sent';

// Compared against when the email is unknown, so both cases take equally long.
const UNKNOWN_USER_HASH = bcrypt.hashSync('no-such-user', 10);

const toUserResponse = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  slug: user.slug,
  businessName: user.businessName,
  businessDescription: user.businessDescription,
  brandTheme: user.brandTheme,
  brandAccent: user.brandAccent,
  timezone: user.timezone,
  googleCalendarConnected: user.googleCalendarConnected,
  googleCalendarId: user.googleCalendarId,
  payoutDetails: user.payoutDetails,
  stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
  usesDemoPayments: user.usesDemoPayments,
  demoExpiresAt: user.demoExpiresAt,
});

const requireTimezone = (value) => {
  if (!isValidTimezone(value)) throw new AppError(400, 'Timezone is not valid');
  return value;
};

// A slug is free only if nobody uses it now and nobody used it before.
const findFreeSlug = async (text, ownUserId) => {
  const base = slugify(text) || 'business';
  for (let counter = 0; ; counter += 1) {
    const slug = counter === 0 ? base : `${base}-${counter}`;
    const taken = await User.exists({
      $or: [{ slug }, { previousSlugs: slug }],
      ...(ownUserId ? { _id: { $ne: ownUserId } } : {}),
    });
    if (!taken) return slug;
  }
};

const refuseExistingEmail = async (email) => {
  if (await User.exists({ email })) throw new AppError(409, 'Email already exists');
};

export const registerUser = async (req, res) => {
  const body = req.body || {};
  const name = requireText(body.name, 'Name', { max: 100 });
  const email = requireEmail(body.email);
  const password = requireNewPassword(body.password);
  const businessName = optionalText(body.businessName, 'Business name', { max: 100 });
  const businessDescription = optionalText(body.businessDescription, 'Description');
  const timezone = body.timezone ? requireTimezone(body.timezone) : 'Asia/Kolkata';
  const code = requireText(body.emailOtp, 'Email verification code', { max: 6 });

  await refuseExistingEmail(email);
  const otpId = await checkEmailOtp({ email, purpose: 'registration', code });
  const hashedPassword = await bcrypt.hash(password, 10);
  const slug = await findFreeSlug(businessName || name);

  // The code is spent only if the account is really created.
  const user = await runInTransaction(async (session) => {
    await useEmailOtp(otpId, session);
    const [created] = await User.create([{
      name,
      email,
      password: hashedPassword,
      slug,
      businessName,
      businessDescription,
      timezone,
    }], { session });
    return created;
  });

  res.status(201).json({
    message: 'Registered successfully',
    token: createUserToken(user),
    user: toUserResponse(user),
  });
};

export const requestRegistrationOtp = async (req, res) => {
  const email = requireEmail(req.body?.email);
  await refuseExistingEmail(email);

  const result = await requestEmailOtp({ email, purpose: 'registration' });
  res.json({ message: 'Verification code sent', result });
};

export const verifyRegistrationOtp = async (req, res) => {
  const email = requireEmail(req.body?.email);
  const code = requireText(req.body?.emailOtp, 'OTP', { max: 6 });
  await refuseExistingEmail(email);

  await checkEmailOtp({ email, purpose: 'registration', code });
  res.json({ message: 'OTP verified' });
};

export const loginUser = async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new AppError(400, 'Email and password are required');
  }

  const user = await User.findOne({ email: email.toLowerCase().trim() });
  const isMatch = await bcrypt.compare(password, user?.password || UNKNOWN_USER_HASH);
  if (!user || !isMatch) throw new AppError(401, 'Invalid credentials');

  res.json({
    message: 'Logged in successfully',
    token: createUserToken(user),
    user: toUserResponse(user),
  });
};

// Gives the same answer whether or not the account exists, including when a
// known email asks for codes too often.
export const requestPasswordReset = async (req, res) => {
  const email = requireEmail(req.body?.email);
  if (await User.exists({ email, demoExpiresAt: null })) {
    try {
      await requestEmailOtp({ email, purpose: 'password_reset' });
    } catch (error) {
      if (error.status !== 429) throw error;
    }
  }
  res.json({ message: RESET_MESSAGE });
};

export const resetPassword = async (req, res) => {
  const email = requireEmail(req.body?.email);
  const password = requireNewPassword(req.body?.password);
  const code = requireText(req.body?.emailOtp, 'Code', { max: 6 });

  const otpId = await checkEmailOtp({ email, purpose: 'password_reset', code });
  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await runInTransaction(async (session) => {
    await useEmailOtp(otpId, session);
    return User.findOneAndUpdate(
      { email },
      // A new version signs out every device that used the old password.
      { $set: { password: hashedPassword }, $inc: { tokenVersion: 1 } },
      { session, returnDocument: 'after' }
    );
  });
  if (!user) throw new AppError(400, 'OTP expired or not found');

  res.json({
    message: 'Password changed',
    token: createUserToken(user),
    user: toUserResponse(user),
  });
};

export const getMe = async (req, res) => {
  const user = await User.findById(req.user.id).select('-password');
  if (!user) throw new AppError(404, 'User not found');
  res.json({ user: toUserResponse(user) });
};

export const updateProfile = async (req, res) => {
  const { businessName, businessDescription, timezone, brandTheme, brandAccent } = req.body || {};
  const user = await User.findById(req.user.id);
  if (!user) throw new AppError(404, 'User not found');

  if (businessName !== undefined) {
    const nextName = optionalText(businessName, 'Business name', { max: 100 });
    if (nextName !== user.businessName) {
      user.businessName = nextName;

      // A demo keeps its own link, so visitors cannot take names from real users.
      const nextSlug = isDemo(user) ? user.slug : await findFreeSlug(nextName || user.name, user._id);
      if (nextSlug !== user.slug) {
        // Links that were already shared must keep working.
        user.previousSlugs = [...new Set([...user.previousSlugs, user.slug])].filter((slug) => slug !== nextSlug);
        user.slug = nextSlug;
      }
    }
  }
  if (businessDescription !== undefined) {
    user.businessDescription = optionalText(businessDescription, 'Description');
  }
  if (timezone !== undefined) user.timezone = requireTimezone(timezone);
  if (brandTheme !== undefined) user.brandTheme = brandTheme;
  if (brandAccent !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(brandAccent)) throw new AppError(400, 'Accent colour is not valid');
    user.brandAccent = brandAccent;
  }

  await user.save();
  res.json({ message: 'Profile updated successfully', user: toUserResponse(user) });
};
