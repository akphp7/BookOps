import Booking from '../models/Booking.js';
import mongoose from 'mongoose';
import { CHECKOUT_MINUTES } from './activeBookings.js';
import { confirmPaidBooking, failPendingBooking } from './bookingLifecycle.js';
import { getPaymentsForBooking } from './payments.js';

export const createCheckoutSession = ({ payments, booking, business, service }) => {
  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const slug = encodeURIComponent(business.slug);

  return payments.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    customer_email: booking.customerEmail,
    expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: booking.currency,
          unit_amount: booking.amount,
          product_data: {
            name: service.name,
            description: `${booking.date} ${booking.startTime}-${booking.endTime}`,
          },
        },
      },
    ],
    metadata: { bookingId: String(booking._id) },
    success_url: `${clientUrl}/booking/success?session_id={CHECKOUT_SESSION_ID}&slug=${slug}`,
    cancel_url: `${clientUrl}/booking/cancelled?token=${booking.accessToken}&slug=${slug}`,
  }, { idempotencyKey: `checkout_${booking._id}` });
};

/**
 * Brings a booking in line with what Stripe says about its checkout session.
 * The webhook, the success page and the background sweep all come through here,
 * so it does not matter which one arrives first.
 */
export const applyCheckoutSession = async (checkoutSession) => {
  const bookingId = checkoutSession.metadata?.bookingId;
  if (!mongoose.isObjectIdOrHexString(bookingId)) return 'not_found';

  if (checkoutSession.payment_status === 'paid') {
    return confirmPaidBooking({
      bookingId,
      paymentIntentId: checkoutSession.payment_intent,
      amountPaid: checkoutSession.amount_total,
    });
  }

  if (checkoutSession.status === 'expired') {
    await failPendingBooking(bookingId);
    return 'expired';
  }

  return 'unpaid';
};

const closeCheckout = async (payments, sessionId) => {
  try {
    await payments.checkout.sessions.expire(sessionId);
  } catch (error) {
    // Already paid or already closed. If it was paid, the webhook or the sweep handles it.
    console.warn(`Checkout ${sessionId} could not be closed:`, error.message);
  }
};

// The customer pressed "back" on the payment page.
export const abandonCheckout = async (accessToken) => {
  const booking = await Booking.findOneAndUpdate(
    { accessToken, status: 'pending_payment' },
    { status: 'payment_failed', paymentStatus: 'failed' }
  );
  if (!booking) return false;

  const payments = getPaymentsForBooking(booking);
  if (payments && booking.stripeSessionId) await closeCheckout(payments, booking.stripeSessionId);
  return true;
};

/**
 * Finds unpaid bookings whose hold has run out and asks Stripe what happened.
 * This also rescues a customer who paid and closed the tab when no webhook came.
 */
export const sweepExpiredHolds = async ({ now = new Date(), limit = 50 } = {}) => {
  const bookings = await Booking.find({ status: 'pending_payment', holdExpiresAt: { $lte: now } })
    .sort({ holdExpiresAt: 1 })
    .limit(limit)
    .select('stripeSessionId paymentProvider');

  for (const booking of bookings) {
    if (!booking.stripeSessionId) {
      await failPendingBooking(booking._id);
      continue;
    }

    const payments = getPaymentsForBooking(booking);
    if (!payments) continue;

    try {
      const checkoutSession = await payments.checkout.sessions.retrieve(booking.stripeSessionId);
      const result = await applyCheckoutSession(checkoutSession);
      if (result === 'unpaid') {
        await closeCheckout(payments, booking.stripeSessionId);
        await failPendingBooking(booking._id);
      }
    } catch (error) {
      if (error.code === 'resource_missing') {
        await failPendingBooking(booking._id);
      } else {
        console.error(`Could not check payment for booking ${booking._id}:`, error.message);
      }
    }
  }
};
