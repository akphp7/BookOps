import jwt from 'jsonwebtoken';

const verify = (token) => jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });

export const createUserToken = (user, { expiresIn = '7d' } = {}) => (
  jwt.sign({ userId: user._id, version: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn })
);

export const createAdminToken = (email) => (
  jwt.sign({ email, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '12h' })
);

export const readToken = verify;

// Google sends `state` back to us. Signing it proves we created it for this user.
export const createGoogleState = (userId) => (
  jwt.sign({ googleUserId: String(userId) }, process.env.JWT_SECRET, { expiresIn: '10m' })
);

export const readGoogleState = (state) => {
  const { googleUserId } = verify(state);
  if (!googleUserId) throw new Error('Not a Google state token');
  return googleUserId;
};
