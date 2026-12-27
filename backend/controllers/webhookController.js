import { applyCheckoutSession } from '../utils/checkout.js';
import { AppError } from '../utils/errors.js';
import { getStripe } from '../utils/stripe.js';

/**
 * Stripe calls this itself when a payment finishes, so a booking is confirmed
 * even if the customer closes the tab. An error here makes Stripe try again.
 */
export const handleStripeWebhook = async (req, res) => {
  const stripe = getStripe();
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    throw new AppError(503, 'Stripe webhooks are not configured');
  }

  let event;
  try {
    // Proves the message really came from Stripe.
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch {
    throw new AppError(400, 'Invalid webhook signature');
  }

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.expired') {
    await applyCheckoutSession(event.data.object);
  }
  res.json({ received: true });
};
