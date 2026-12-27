import Booking from '../models/Booking.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import { hasSlotConflict } from './activeBookings.js';
import { AppError } from './errors.js';
import { addToOutbox, bookingEmails } from './outbox.js';
import { SlotUnavailableError, withSlotLock } from './slotLock.js';
import { runInTransaction } from './transaction.js';

/*
 * Every booking status change happens in this file.
 *
 *   pending_payment -> confirmed        payment arrived
 *   pending_payment -> payment_failed   cancelled or hold ran out
 *   payment_failed  -> confirmed        payment arrived late and the slot is still free
 *   confirmed       -> cancelled        by the provider (final)
 */

/**
 * Called when Stripe says the customer has paid. Safe to call many times.
 * Either the booking is confirmed and the payout recorded, or a refund is
 * queued. There is no third result, so money can never be stuck.
 */
export const confirmPaidBooking = async ({ bookingId, paymentIntentId, amountPaid }) => {
  const found = await Booking.findById(bookingId).select('userId date').lean();
  if (!found) return 'not_found';

  return withSlotLock({ userId: found.userId, date: found.date }, async (session) => {
    const booking = await Booking.findById(bookingId).session(session);

    if (['paid', 'refund_pending', 'refunded'].includes(booking.paymentStatus)) {
      return 'already_processed';
    }

    const canConfirm = ['pending_payment', 'payment_failed'].includes(booking.status)
      && amountPaid === booking.amount
      && !(await hasSlotConflict({
        userId: booking.userId,
        date: booking.date,
        startTime: booking.startTime,
        endTime: booking.endTime,
        excludeBookingId: booking._id,
        session,
      }));

    booking.stripePaymentIntentId = paymentIntentId || '';

    if (!canConfirm) {
      booking.status = 'payment_failed';
      booking.paymentStatus = 'refund_pending';
      booking.payoutStatus = 'not_required';
      await booking.save({ session });
      await addToOutbox(session, [
        { type: 'refund', bookingId },
        { type: 'booking_email', bookingId, payload: { type: 'refunded', recipient: 'customer' } },
      ]);
      return 'refunding';
    }

    booking.status = 'confirmed';
    booking.paymentStatus = 'paid';
    booking.payoutStatus = booking.providerPayoutAmount > 0 ? 'available' : 'not_required';
    await booking.save({ session });

    if (booking.providerPayoutAmount > 0) {
      await WalletTransaction.create([{
        userId: booking.userId,
        bookingId: booking._id,
        type: 'booking_payout',
        amount: booking.providerPayoutAmount,
        currency: booking.currency,
        status: 'available',
        description: `Booking payment from ${booking.customerName}`,
      }], { session });
    }

    await addToOutbox(session, [
      { type: 'calendar_sync', bookingId },
      ...bookingEmails(bookingId, 'confirmed'),
    ]);
    return 'confirmed';
  });
};

// One atomic update: it does nothing if the booking has already moved on.
export const failPendingBooking = (bookingId) => (
  Booking.findOneAndUpdate(
    { _id: bookingId, status: 'pending_payment' },
    { status: 'payment_failed', paymentStatus: 'failed' }
  )
);

export const cancelBooking = ({ bookingId, userId }) => (
  runInTransaction(async (session) => {
    const booking = await Booking.findOne({ _id: bookingId, userId }).session(session);
    if (!booking) throw new AppError(404, 'Booking not found');
    if (!['confirmed', 'pending'].includes(booking.status)) {
      throw new AppError(409, `A booking that is ${booking.status.replace('_', ' ')} cannot be cancelled`);
    }

    const events = [{ type: 'calendar_sync', bookingId }, ...bookingEmails(bookingId, 'cancelled')];
    booking.status = 'cancelled';

    if (booking.paymentStatus === 'paid') {
      booking.paymentStatus = 'refund_pending';
      booking.payoutStatus = 'reversed';
      events.push({ type: 'refund', bookingId });

      const payout = await WalletTransaction.findOne({ bookingId, type: 'booking_payout' }).session(session);
      if (payout) {
        await User.updateOne({ _id: userId }, { $inc: { walletVersion: 1 } }, { session });
        await WalletTransaction.create([{
          userId: booking.userId,
          bookingId: booking._id,
          type: 'booking_reversal',
          amount: payout.amount,
          currency: payout.currency,
          status: 'reversed',
          description: `Refund to ${booking.customerName}`,
        }], { session });
      }
    }

    await booking.save({ session });
    await addToOutbox(session, events);
  })
);

export const moveBooking = ({ bookingId, userId, date, startTime, endTime }) => (
  withSlotLock({ userId, date }, async (session) => {
    const booking = await Booking.findOne({ _id: bookingId, userId }).session(session);
    if (!booking) throw new AppError(404, 'Booking not found');
    if (!['confirmed', 'pending'].includes(booking.status)) {
      throw new AppError(409, `A booking that is ${booking.status.replace('_', ' ')} cannot be rescheduled`);
    }

    if (await hasSlotConflict({ userId, date, startTime, endTime, excludeBookingId: booking._id, session })) {
      throw new SlotUnavailableError('That slot is already booked');
    }

    booking.date = date;
    booking.startTime = startTime;
    booking.endTime = endTime;
    booking.isRescheduled = true;
    booking.rescheduleCount = (booking.rescheduleCount || 0) + 1;
    await booking.save({ session });

    await addToOutbox(session, [
      { type: 'calendar_sync', bookingId },
      ...bookingEmails(bookingId, 'rescheduled'),
    ]);
  })
);
