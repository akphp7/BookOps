import Booking from '../models/Booking.js';
import User from '../models/User.js';
import { cancelBooking, moveBooking } from '../utils/bookingLifecycle.js';
import { buildCustomerCalendarUrl } from '../utils/calendarLink.js';
import { AppError } from '../utils/errors.js';
import { isInPast, isValidTimeRange, minutesToTime, nowInTimezone } from '../utils/time.js';
import { requireDate, requireId, requireTime } from '../utils/validate.js';

const loadBooking = (id) => (
  Booking.findById(id).populate('serviceId', 'name duration price')
);

const PAGE_SIZE = 10;
const HIDDEN_STATUSES = ['pending_payment', 'payment_failed'];

const addCalendarUrls = (bookings, business) => bookings.map((booking) => {
  if (booking.customerCalendarUrl || !business || !booking.serviceId) {
    return booking;
  }

  return {
    ...booking,
    customerCalendarUrl: buildCustomerCalendarUrl({
      business,
      service: booking.serviceId,
      booking,
    }),
  };
});

// The three tabs on the Bookings page. Every visible booking is in exactly one.
const getViews = (timezone) => {
  const now = nowInTimezone(timezone);
  const time = minutesToTime(now.minutes);
  const notCancelled = { $nin: [...HIDDEN_STATUSES, 'cancelled'] };

  return {
    upcoming: {
      filter: {
        status: notCancelled,
        $or: [{ date: { $gt: now.date } }, { date: now.date, endTime: { $gt: time } }],
      },
      sort: { date: 1, startTime: 1, _id: 1 },
    },
    past: {
      filter: {
        status: notCancelled,
        $or: [{ date: { $lt: now.date } }, { date: now.date, endTime: { $lte: time } }],
      },
      sort: { date: -1, startTime: -1, _id: -1 },
    },
    cancelled: {
      filter: { status: 'cancelled' },
      sort: { date: -1, startTime: -1, _id: -1 },
    },
  };
};

// One page of one tab, plus how many bookings each tab has.
const listBookingPage = async (req, res) => {
  const { view, date, rescheduled } = req.query;
  const business = await User.findById(req.user.id).select('name businessName timezone').lean();
  const views = getViews(business?.timezone);
  if (!Object.hasOwn(views, view)) throw new AppError(400, 'Unknown bookings view');

  const base = { userId: req.user.id };
  if (date) base.date = requireDate(date);
  if (rescheduled === 'true') base.isRescheduled = true;
  // $and keeps the chosen date and the tab's own date rule apart.
  const buildQuery = (name) => ({ $and: [base, views[name].filter] });

  const names = Object.keys(views);
  const totals = await Promise.all(names.map((name) => Booking.countDocuments(buildQuery(name))));
  const counts = Object.fromEntries(names.map((name, index) => [name, totals[index]]));

  const pages = Math.max(1, Math.ceil(counts[view] / PAGE_SIZE));
  const page = Math.min(Math.max(1, Number.parseInt(req.query.page, 10) || 1), pages);

  const bookings = await Booking.find(buildQuery(view))
    .sort(views[view].sort)
    .skip((page - 1) * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .populate('serviceId', 'name duration price')
    .lean();

  res.json({ bookings: addCalendarUrls(bookings, business), counts, page, pages });
};

export const listBookings = async (req, res) => {
  if (req.query.view) return listBookingPage(req, res);

  const { status, date } = req.query;
  const query = { userId: req.user.id };

  if (status === 'rescheduled') query.isRescheduled = true;
  query.status = status && status !== 'rescheduled'
    ? String(status)
    : { $nin: HIDDEN_STATUSES };
  if (date) query.date = requireDate(date);

  const [bookings, business] = await Promise.all([
    Booking.find(query)
      .populate('serviceId', 'name duration price')
      .sort({ createdAt: -1 })
      .lean(),
    User.findById(req.user.id).select('name businessName').lean(),
  ]);

  res.json({ bookings: addCalendarUrls(bookings, business) });
};

// "Cancelled" is the only change a provider can make here. Confirming is up to
// the payment, and a cancelled booking stays cancelled.
export const updateBookingStatus = async (req, res) => {
  const bookingId = requireId(req.params.id, 'Booking id');
  if (req.body?.status !== 'cancelled') {
    throw new AppError(400, 'Invalid booking status');
  }

  await cancelBooking({ bookingId, userId: req.user.id });

  res.json({
    message: 'Booking updated',
    booking: await loadBooking(bookingId),
    email: { sent: 'processing' },
  });
};

export const rescheduleBooking = async (req, res) => {
  const bookingId = requireId(req.params.id, 'Booking id');
  const date = requireDate(req.body?.date);
  const startTime = requireTime(req.body?.startTime, 'Start time');
  const endTime = requireTime(req.body?.endTime, 'End time');

  if (!isValidTimeRange(startTime, endTime)) {
    throw new AppError(400, 'End time must be after start time');
  }

  const business = await User.findById(req.user.id).select('timezone').lean();
  if (isInPast({ date, startTime, timezone: business.timezone })) {
    throw new AppError(400, 'A booking cannot be moved to a time in the past');
  }

  await moveBooking({ bookingId, userId: req.user.id, date, startTime, endTime });

  res.json({
    message: 'Booking rescheduled',
    booking: await loadBooking(bookingId),
    email: { sent: 'processing' },
  });
};
