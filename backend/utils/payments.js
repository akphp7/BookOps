import crypto from 'crypto';
import DemoPayment from '../models/DemoPayment.js';
import { getStripe } from './stripe.js';

const toCheckoutSession = (payment) => {
  const isPaid = payment.status === 'complete';
  const ranOut = payment.status === 'open' && payment.closesAt <= new Date();

  return {
    id: payment.sessionId,
    status: ranOut ? 'expired' : payment.status,
    payment_status: isPaid ? 'paid' : 'unpaid',
    payment_intent: isPaid ? `demo_pi_${payment.sessionId}` : null,
    amount_total: payment.amount,
    metadata: { bookingId: String(payment.bookingId) },
  };
};

const findPayment = async (sessionId) => {
  const payment = await DemoPayment.findOne({ sessionId });
  if (!payment) {
    throw Object.assign(new Error('No such demo payment'), { code: 'resource_missing' });
  }
  return payment;
};

/**
 * Pretend payments, offered through the same few calls we use from Stripe.
 * The rest of the app does not know the difference, so the demo runs the real
 * booking, wallet and refund code.
 */
export const demoPayments = {
  checkout: {
    sessions: {
      create: async (params) => {
        const sessionId = `demo_${crypto.randomBytes(16).toString('hex')}`;
        await DemoPayment.create({
          sessionId,
          bookingId: params.metadata.bookingId,
          amount: params.line_items[0].price_data.unit_amount,
          successUrl: params.success_url.replace('{CHECKOUT_SESSION_ID}', sessionId),
          cancelUrl: params.cancel_url,
          closesAt: new Date(params.expires_at * 1000),
        });
        const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
        return { id: sessionId, url: `${clientUrl}/demo-payment/${sessionId}` };
      },
      retrieve: async (sessionId) => toCheckoutSession(await findPayment(sessionId)),
      expire: async (sessionId) => {
        const closed = await DemoPayment.updateOne({ sessionId, status: 'open' }, { status: 'expired' });
        if (closed.modifiedCount === 0) throw new Error('Demo payment is not open');
      },
    },
  },
  refunds: {
    create: async (params, { idempotencyKey }) => ({ id: `demo_${idempotencyKey}` }),
  },
};

// Only sample and demo businesses are flagged, so a real business can never be
// "paid" with pretend money.
export const getPaymentsFor = (business) => (
  business.usesDemoPayments ? demoPayments : getStripe()
);

export const getPaymentsForBooking = (booking) => (
  booking.paymentProvider === 'demo' ? demoPayments : getStripe()
);
