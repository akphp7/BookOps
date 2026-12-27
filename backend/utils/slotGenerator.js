import Availability from '../models/Availability.js';
import Booking from '../models/Booking.js';
import { activeBookingFilter } from './activeBookings.js';
import { timesOverlap } from './overlap.js';
import { addDays, getDayOfWeek, minutesToTime, nowInTimezone, timeToMinutes } from './time.js';

/**
 * Pure function: no database, so it can be tested on its own.
 * `after` hides slots that start at or before that minute of the day.
 */
export const buildSlots = ({ windows, duration, bookings, after = -1 }) => {
  // A duration of 0 (or less) would never move the cursor forward, and the loop
  // below would run until the server is out of memory.
  if (!Number.isInteger(duration) || duration <= 0) {
    return [];
  }

  const slots = [];

  windows.forEach((window) => {
    let cursor = timeToMinutes(window.startTime);
    const end = timeToMinutes(window.endTime);

    while (cursor + duration <= end) {
      const startTime = minutesToTime(cursor);
      const endTime = minutesToTime(cursor + duration);
      const hasConflict = bookings.some((booking) => (
        timesOverlap(startTime, endTime, booking.startTime, booking.endTime)
      ));

      if (cursor > after && !hasConflict) {
        slots.push({ startTime, endTime });
      }

      cursor += duration;
    }
  });

  return slots;
};

const loadDay = async ({ business, date }) => {
  const today = nowInTimezone(business.timezone);
  if (date < today.date) return { windows: [] };

  const availability = await Availability.findOne({
    userId: business._id,
    dayOfWeek: getDayOfWeek(date),
  }).lean();

  return {
    windows: availability?.slots || [],
    after: date === today.date ? today.minutes : -1,
  };
};

// Slots a customer can pick right now.
export const generateSlots = async ({ business, service, date }) => {
  const { windows, after } = await loadDay({ business, date });
  if (windows.length === 0) return [];

  const bookings = await Booking.find(activeBookingFilter({ userId: business._id, date }))
    .select('startTime endTime')
    .lean();

  return buildSlots({ windows, duration: service.duration, bookings, after });
};

// How many free times each of the next days has, starting today.
export const countFreeSlots = async ({ business, service, days }) => {
  const today = nowInTimezone(business.timezone);
  const dates = Array.from({ length: days }, (_, index) => addDays(today.date, index));

  const [availability, bookings] = await Promise.all([
    Availability.find({ userId: business._id }).lean(),
    Booking.find(activeBookingFilter({ userId: business._id, date: { $in: dates } }))
      .select('date startTime endTime')
      .lean(),
  ]);

  return dates.map((date) => {
    const windows = availability.find((day) => day.dayOfWeek === getDayOfWeek(date))?.slots || [];
    const slots = buildSlots({
      windows,
      duration: service.duration,
      bookings: bookings.filter((booking) => booking.date === date),
      after: date === today.date ? today.minutes : -1,
    });
    return { date, freeSlots: slots.length };
  });
};

/**
 * Looks up the slot that starts at `startTime` in the business's own timetable.
 * The end time comes from here, never from the browser. Returns undefined if the
 * business does not offer that start time. Whether it is still free is decided
 * later, under the slot lock.
 */
export const findOfferedSlot = async ({ business, service, date, startTime }) => {
  const { windows, after } = await loadDay({ business, date });
  return buildSlots({ windows, duration: service.duration, bookings: [], after })
    .find((slot) => slot.startTime === startTime);
};
