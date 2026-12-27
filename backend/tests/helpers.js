import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Stripe from 'stripe';
import { createApp } from '../app.js';
import Availability from '../models/Availability.js';
import EmailOtp from '../models/EmailOtp.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { setStripeForTests } from '../utils/stripe.js';
import { createUserToken } from '../utils/tokens.js';

// These tests need a throwaway MongoDB replica set. They only ever use
// TEST_MONGO_URI, never MONGO_URI, so they cannot touch real data.
export const TEST_MONGO_URI = process.env.TEST_MONGO_URI;
export const skip = TEST_MONGO_URI ? false : 'TEST_MONGO_URI is not set';
export const CODE = '123456';
export const FAR_DATE = '2099-03-02';

const WEBHOOK_SECRET = 'whsec_test';
const signer = new Stripe('sk_test_unused');

// A stand-in for Stripe that remembers sessions and refunds.
const createFakeStripe = () => {
  const sessions = new Map();
  const refundRows = new Map();
  let failNextCreate = false;

  return {
    refunds: {
      rows: refundRows,
      create: async ({ payment_intent: paymentIntent }, { idempotencyKey }) => {
        if (!refundRows.has(idempotencyKey)) {
          refundRows.set(idempotencyKey, { id: `re_${refundRows.size + 1}`, paymentIntent });
        }
        return refundRows.get(idempotencyKey);
      },
    },
    failNextCreate: () => { failNextCreate = true; },
    pay: (id) => Object.assign(sessions.get(id), { status: 'complete', payment_status: 'paid', payment_intent: `pi_${id}` }),
    checkout: {
      sessions: {
        create: async (params) => {
          if (failNextCreate) {
            failNextCreate = false;
            throw Object.assign(new Error('down'), { type: 'StripeConnectionError' });
          }
          const id = `cs_${sessions.size + 1}`;
          sessions.set(id, {
            id,
            url: `https://stripe.test/${id}`,
            status: 'open',
            payment_status: 'unpaid',
            amount_total: params.line_items[0].price_data.unit_amount,
            metadata: params.metadata,
            params,
          });
          return sessions.get(id);
        },
        retrieve: async (id) => ({ ...sessions.get(id) }),
        expire: async (id) => {
          const session = sessions.get(id);
          if (session.status !== 'open') throw new Error('Session is not open');
          session.status = 'expired';
        },
      },
    },
    webhooks: signer.webhooks,
  };
};

export const startTestServer = async (options = { disableRateLimits: true }) => {
  process.env.JWT_SECRET = 'test-secret';
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.ADMIN_EMAIL = 'admin@test.dev';
  process.env.ADMIN_PASSWORD = 'admin-password';
  delete process.env.BREVO_API_KEY;

  await mongoose.connect(TEST_MONGO_URI, { dbName: `bookops_test_${process.pid}_${Date.now()}` });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const stripe = createFakeStripe();
  setStripeForTests(stripe);

  const server = await new Promise((resolve) => {
    const listening = createApp(options).listen(0, () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (method, path, { body, token, headers } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : body && JSON.stringify(body),
      redirect: 'manual',
    });
    return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
  };

  const sendWebhook = (type, object, secret = WEBHOOK_SECRET) => {
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
    const signature = signer.webhooks.generateTestHeaderString({ payload, secret });
    return call('POST', '/payments/webhook', { body: payload, headers: { 'stripe-signature': signature } });
  };

  const stop = async () => {
    setStripeForTests(null);
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  };

  return { call, stripe, sendWebhook, stop };
};

const codeHash = await bcrypt.hash(CODE, 4);
export const giveCode = (email, purpose = 'booking') => (
  EmailOtp.create({ email, purpose, codeHash, expiresAt: new Date(Date.now() + 600_000) })
);

let counter = 0;
export const createBusiness = async (fields = {}) => {
  counter += 1;
  const slug = `shop-${counter}`;
  const user = await User.create({
    name: 'Owner',
    email: `${slug}@test.dev`,
    password: codeHash,
    slug,
    businessName: `Shop ${counter}`,
    payoutDetails: { accountHolderName: 'Owner', upiId: 'owner@upi', isComplete: true },
    ...fields,
  });
  await Availability.insertMany(Array.from({ length: 7 }, (_, dayOfWeek) => ({
    userId: user._id,
    dayOfWeek,
    slots: [{ startTime: '09:00', endTime: '17:00' }],
  })));
  const free = await Service.create({ userId: user._id, name: 'Free', duration: 30, price: 0 });
  const paid = await Service.create({ userId: user._id, name: 'Paid', duration: 30, price: 500 });
  return { user, slug, free, paid, token: createUserToken(user) };
};

// Books as a new customer with a verified email.
export const book = async (api, business, service, overrides = {}) => {
  counter += 1;
  const customerEmail = `customer-${counter}@test.dev`;
  await giveCode(customerEmail);
  return api.call('POST', `/public/${business.slug}/book`, {
    body: {
      serviceId: String(service._id),
      customerName: 'Customer',
      customerEmail,
      emailOtp: CODE,
      date: FAR_DATE,
      startTime: '09:00',
      ...overrides,
    },
  });
};
