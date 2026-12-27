import Booking from '../models/Booking.js';
import { timesOverlap } from './overlap.js';

// Stripe needs a checkout page to stay open for at least 30 minutes. The page
// closes after 31, and the slot is held for 35, so nobody can pay for a slot
// that has already been given away.
export const CHECKOUT_MINUTES = 31;
export const HOLD_WINDOW_MS = 35 * 60 * 1000;

// The one definition of "this booking occupies its slot".
export const activeBookingFilter = ({ userId, date, now = new Date() }) => ({
  userId,
  date,
  $or: [
    { status: 'confirmed' },
    { status: 'pending_payment', holdExpiresAt: { $gt: now } },
  ],
});

export const hasSlotConflict = async ({ userId, date, startTime, endTime, excludeBookingId, session }) => {
  const filter = activeBookingFilter({ userId, date });
  if (excludeBookingId) filter._id = { $ne: excludeBookingId };

  const bookings = await Booking.find(filter).select('startTime endTime').session(session ?? null).lean();
  return bookings.some((booking) => (
    timesOverlap(startTime, endTime, booking.startTime, booking.endTime)
  ));
};
