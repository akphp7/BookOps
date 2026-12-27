import { AppError } from '../utils/errors.js';
import { readToken } from '../utils/tokens.js';

const adminAuth = (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError(401, 'Admin authorization required');

  let decoded;
  try {
    decoded = readToken(token);
  } catch {
    throw new AppError(401, 'Invalid admin token');
  }

  if (decoded.role !== 'admin') throw new AppError(403, 'Admin access required');

  req.admin = { email: decoded.email };
  next();
};

export default adminAuth;
