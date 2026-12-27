import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

// Counts are kept in this server's memory. With several servers, use a shared
// store such as Redis instead.
const limiter = ({ minutes, limit, message, ...options }) => rateLimit({
  windowMs: minutes * 60 * 1000,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message },
  skip: (req) => Boolean(req.app.locals.disableRateLimits),
  ...options,
});

const byIpAndEmail = (req) => (
  `${ipKeyGenerator(req.ip)}|${String(req.body?.email || '').toLowerCase().trim()}`
);

export const loginLimit = limiter({
  minutes: 15,
  limit: 10,
  message: 'Too many login attempts. Please try again in 15 minutes',
  keyGenerator: byIpAndEmail,
  skipSuccessfulRequests: true,
});

export const codeRequestLimit = limiter({
  minutes: 15,
  limit: 20,
  message: 'Too many codes requested. Please try again in 15 minutes',
});

export const codeCheckLimit = limiter({
  minutes: 15,
  limit: 60,
  message: 'Too many attempts. Please try again in 15 minutes',
});

export const demoLimit = limiter({
  minutes: 60,
  limit: 10,
  message: 'You have opened many demos. Please try again in an hour',
});

export const bookingLimit = limiter({
  minutes: 15,
  limit: 40,
  message: 'Too many booking attempts. Please try again in 15 minutes',
});
