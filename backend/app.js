import crypto from 'crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { handleStripeWebhook } from './controllers/webhookController.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import rejectOperators from './middleware/rejectOperators.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import availabilityRoutes from './routes/availabilityRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import demoRoutes from './routes/demoRoutes.js';
import integrationRoutes from './routes/integrationRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

// Only our own website may call this API from a browser.
const isAllowedOrigin = (origin) => {
  const allowed = (process.env.CLIENT_URL || '').split(',').map((url) => url.trim().replace(/\/$/, ''));
  if (allowed.includes(origin)) return true;
  return process.env.NODE_ENV !== 'production' && LOCAL_ORIGIN.test(origin);
};

// Builds the app without starting it, so tests can run it too.
export const createApp = ({ disableRateLimits = false } = {}) => {
  const app = express();
  app.locals.disableRateLimits = disableRateLimits;

  // Behind a host's proxy, this is needed to see each visitor's real address.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });
  app.use(helmet());
  app.use(cors({
    // No origin means it is not a browser page (Stripe, health checks).
    origin: (origin, callback) => callback(null, !origin || isAllowedOrigin(origin)),
  }));

  // Must come before express.json(): Stripe signs the exact bytes it sent.
  app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);

  app.use(express.json());
  app.use(rejectOperators);

  app.get('/', (req, res) => res.send('API Working!'));
  app.get('/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'database unavailable' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/services', serviceRoutes);
  app.use('/api/availability', availabilityRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/demo', demoRoutes);
  app.use('/api/integrations', integrationRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/public', publicRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
};
