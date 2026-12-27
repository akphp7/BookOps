import Stripe from 'stripe';

let testStripe = null;
let client = null;
let clientKey = '';

// Tests use a stand-in so they never call the real Stripe.
export const setStripeForTests = (fake) => {
  testStripe = fake;
};

export const getStripe = () => {
  if (testStripe) return testStripe;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;

  if (key !== clientKey) {
    client = new Stripe(key, { timeout: 10_000, maxNetworkRetries: 2 });
    clientKey = key;
  }
  return client;
};

export const toStripeAmount = (price) => {
  return Math.round(Number(price || 0) * 100);
};
