import Booking from '../models/Booking.js';
import OutboxEvent from '../models/OutboxEvent.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { sendBookingNotification } from './bookingNotifications.js';
import { cancelBookingCalendarEvent, updateBookingCalendarEvent } from './googleCalendar.js';
import { getPaymentsForBooking } from './payments.js';

const MAX_ATTEMPTS = 8;
const CLAIM_MS = 2 * 60 * 1000;

export const addToOutbox = (session, events) => (
  OutboxEvent.create(events, { session, ordered: true })
);

export const bookingEmails = (bookingId, type) => (
  ['customer', 'provider'].map((recipient) => ({
    type: 'booking_email',
    bookingId,
    payload: { type, recipient },
  }))
);

const refundPayment = async (booking) => {
  if (booking.paymentStatus !== 'refund_pending') return;

  const payments = getPaymentsForBooking(booking);
  if (!payments) throw new Error('Stripe is not configured, so the refund cannot be sent');

  let paymentIntentId = booking.stripePaymentIntentId;
  if (!paymentIntentId) {
    const session = await payments.checkout.sessions.retrieve(booking.stripeSessionId);
    paymentIntentId = session.payment_intent;
  }

  // The idempotency key means a retry can never refund the customer twice.
  const refund = await payments.refunds.create(
    { payment_intent: paymentIntentId },
    { idempotencyKey: `refund_${booking._id}` }
  );

  await Booking.updateOne(
    { _id: booking._id, paymentStatus: 'refund_pending' },
    { paymentStatus: 'refunded', stripeRefundId: refund.id }
  );
};

const syncCalendar = async ({ booking, business, service }) => {
  if (booking.status === 'cancelled') {
    await cancelBookingCalendarEvent({ business, booking });
    return;
  }
  if (booking.status !== 'confirmed') return;

  const result = await updateBookingCalendarEvent({ business, service, booking });
  await Booking.updateOne(
    { _id: booking._id },
    {
      googleEventId: result.googleEventId || booking.googleEventId || '',
      customerCalendarUrl: result.customerCalendarUrl || booking.customerCalendarUrl,
    }
  );
};

const handle = async (event) => {
  const booking = await Booking.findById(event.bookingId);
  if (!booking) return;

  if (event.type === 'refund') {
    await refundPayment(booking);
    return;
  }

  const [business, service] = await Promise.all([
    User.findById(booking.userId),
    Service.findById(booking.serviceId),
  ]);
  if (!business || !service) return;
  // A demo never contacts the outside world.
  if (business.demoExpiresAt) return;

  if (event.type === 'calendar_sync') {
    await syncCalendar({ booking, business, service });
    return;
  }

  await sendBookingNotification({
    business,
    service,
    booking,
    type: event.payload.type,
    recipientType: event.payload.recipient,
  });
};

// Takes one due event. The update is atomic, so two servers never take the same one.
const claimNext = () => {
  const now = new Date();
  return OutboxEvent.findOneAndUpdate(
    // "processing" rows become due again if the server that took them died.
    { status: { $in: ['pending', 'processing'] }, availableAt: { $lte: now } },
    {
      $set: { status: 'processing', availableAt: new Date(now.getTime() + CLAIM_MS) },
      $inc: { attempts: 1 },
    },
    { sort: { availableAt: 1 }, returnDocument: 'after' }
  );
};

export const processOutbox = async ({ limit = 50 } = {}) => {
  let processed = 0;

  while (processed < limit) {
    const event = await claimNext();
    if (!event) break;
    processed += 1;

    try {
      await handle(event);
      await OutboxEvent.updateOne(
        { _id: event._id },
        { status: 'done', completedAt: new Date(), lastError: '' }
      );
    } catch (error) {
      const gaveUp = event.attempts >= MAX_ATTEMPTS;
      // Wait 10s, 20s, 40s ... up to an hour before trying again.
      const delayMs = Math.min(5000 * 2 ** event.attempts, 60 * 60 * 1000);
      await OutboxEvent.updateOne(
        { _id: event._id },
        {
          status: gaveUp ? 'failed' : 'pending',
          availableAt: new Date(Date.now() + delayMs),
          lastError: String(error.message).slice(0, 500),
        }
      );
      console.error(
        `Outbox ${event.type} for booking ${event.bookingId} failed (attempt ${event.attempts}${gaveUp ? ', giving up' : ''}):`,
        error.message
      );
    }
  }

  return processed;
};
