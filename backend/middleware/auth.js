import User from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { readToken } from '../utils/tokens.js';

const auth = async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError(401, 'No token provided');

  let decoded;
  try {
    decoded = readToken(token);
  } catch {
    throw new AppError(401, 'Invalid token');
  }

  // The version changes on password reset, which makes every older token invalid.
  const user = decoded.userId && await User.findById(decoded.userId).select('tokenVersion demoExpiresAt').lean();
  if (!user || (decoded.version || 0) !== (user.tokenVersion || 0)) {
    throw new AppError(401, 'Invalid token');
  }

  if (user.demoExpiresAt && user.demoExpiresAt <= new Date()) {
    throw new AppError(401, 'This demo has ended');
  }

  req.user = { id: String(user._id) };
  next();
};

export default auth;
