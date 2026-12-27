import User from '../models/User.js';
import { getEmailConfigStatus, sendTestEmail } from '../utils/bookingNotifications.js';
import { AppError } from '../utils/errors.js';
import { getGoogleAuthUrl, getGoogleTokens } from '../utils/googleCalendar.js';
import { encryptSecret } from '../utils/secretBox.js';
import { createGoogleState, readGoogleState } from '../utils/tokens.js';

export const getGoogleConnectUrl = async (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) {
    throw new AppError(503, 'Google Calendar is not configured yet');
  }

  res.json({ url: getGoogleAuthUrl(createGoogleState(req.user.id)) });
};

export const handleGoogleCallback = async (req, res) => {
  const backToProfile = (result) => (
    res.redirect(`${process.env.CLIENT_URL || 'http://localhost:5173'}/profile?calendar=${result}`)
  );

  try {
    // Throws unless we signed this state ourselves within the last 10 minutes.
    const userId = readGoogleState(String(req.query.state || ''));
    const tokens = await getGoogleTokens(String(req.query.code || ''));
    if (!tokens.refresh_token) return backToProfile('missing-refresh-token');

    await User.findByIdAndUpdate(userId, {
      googleRefreshToken: encryptSecret(tokens.refresh_token),
      googleCalendarConnected: true,
      googleCalendarId: 'primary',
    });
    return backToProfile('connected');
  } catch (error) {
    console.error('Google Calendar connection failed:', error.message);
    return backToProfile('failed');
  }
};

export const getEmailStatus = async (req, res) => {
  res.json({ email: getEmailConfigStatus() });
};

// Only ever sends to the provider's own address, so it cannot be used to spam others.
export const sendEmailTest = async (req, res) => {
  const user = await User.findById(req.user.id).select('email');

  let result;
  try {
    result = await sendTestEmail(user.email);
  } catch (error) {
    throw new AppError(503, error.message);
  }
  res.json({ message: `Test email sent to ${user.email}`, result });
};
