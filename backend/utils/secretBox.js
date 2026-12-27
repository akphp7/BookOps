import crypto from 'crypto';

// Encrypts secrets we must be able to read back, such as Google refresh tokens.
// (Passwords are hashed instead, because we never need to read those back.)
const PREFIX = 'v1:';

const getKey = () => crypto.hkdfSync(
  'sha256',
  process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET,
  '',
  'bookops-google-token',
  32
);

export const encryptSecret = (text) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(getKey()), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
};

export const decryptSecret = (stored) => {
  // Tokens saved before encryption was added.
  if (!stored.startsWith(PREFIX)) return stored;

  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(getKey()), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
};
