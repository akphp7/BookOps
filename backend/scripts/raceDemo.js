// Demo: two (or more) customers try to book overlapping slots at the same moment.
//   node scripts/raceDemo.js
// Part 1 = the old check-then-create logic  -> usually several bookings get through.
// Part 2 = the new atomic reservation       -> exactly one gets through, the rest get 409.
// It creates a throwaway business, and deletes everything it made when it finishes.
import 'dotenv/config';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import SlotLock from '../models/SlotLock.js';
import User from '../models/User.js';
import { timesOverlap } from '../utils/overlap.js';
import { timeToMinutes, minutesToTime } from '../utils/time.js';
import { createBookingIfSlotFree, SlotUnavailableError, HOLD_WINDOW_MS } from '../utils/slotLock.js';

const PARALLEL = 5; // customers trying at the same time
const DURATION = 30; // minutes
const BASE_START = '09:00';

const tag = `racedemo${Date.now()}`;

// Every attempt starts 5 minutes after the previous one, so all of them overlap each other.
const attempt = (i) => {
  const start = minutesToTime(timeToMinutes(BASE_START) + i * 5);
  const end = minutesToTime(timeToMinutes(start) + DURATION);
  return { startTime: start, endTime: end };
};

const bookingData = (business, service, date, i) => ({
  userId: business._id,
  serviceId: service._id,
  customerName: `Customer ${i + 1}`,
  customerEmail: `${tag}-${i + 1}@racedemo.bookops.test`,
  date,
  ...attempt(i),
  status: 'confirmed',
});

// OLD behaviour: look for a conflict, then (a moment later) insert.
const naiveBook = async (business, service, date, i) => {
  const { startTime, endTime } = attempt(i);
  const existing = await Booking.find({
    userId: business._id,
    date,
    $or: [
      { status: 'confirmed' },
      { status: 'pending_payment', createdAt: { $gte: new Date(Date.now() - HOLD_WINDOW_MS) } },
    ],
  });
  if (existing.some((b) => timesOverlap(startTime, endTime, b.startTime, b.endTime))) {
    return 'rejected';
  }
  await Booking.create(bookingData(business, service, date, i));
  return 'created';
};

// NEW behaviour: atomic check-and-create.
const atomicBook = async (business, service, date, i) => {
  const { startTime, endTime } = attempt(i);
  try {
    await createBookingIfSlotFree({
      userId: business._id,
      date,
      startTime,
      endTime,
      data: bookingData(business, service, date, i),
    });
    return 'created';
  } catch (error) {
    if (error instanceof SlotUnavailableError) return 'rejected';
    throw error;
  }
};

const countOverlappingPairs = (bookings) => {
  let pairs = 0;
  for (let a = 0; a < bookings.length; a += 1) {
    for (let b = a + 1; b < bookings.length; b += 1) {
      if (timesOverlap(bookings[a].startTime, bookings[a].endTime, bookings[b].startTime, bookings[b].endTime)) {
        pairs += 1;
      }
    }
  }
  return pairs;
};

const runRound = async (label, fn, business, service, date) => {
  const results = await Promise.all(
    Array.from({ length: PARALLEL }, (_, i) => fn(business, service, date, i))
  );
  const stored = await Booking.find({ userId: business._id, date });
  const created = results.filter((r) => r === 'created').length;
  console.log(`\n${label}`);
  console.log(`  ${PARALLEL} customers tried to book overlapping slots at the same time`);
  console.log(`  accepted: ${created}   rejected (409): ${results.length - created}`);
  console.log(`  bookings stored: ${stored.length}   overlapping pairs stored: ${countOverlappingPairs(stored)}`);
  return { created, overlaps: countOverlappingPairs(stored) };
};

const main = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('DB connected. Creating a temporary business for the demo...');

  const business = await User.create({
    name: 'Race Demo',
    email: `${tag}@racedemo.bookops.test`,
    password: 'not-a-real-password',
    slug: tag,
    businessName: 'Race Demo (temporary)',
  });

  try {
    const service = await Service.create({
      userId: business._id,
      name: 'Demo slot',
      duration: DURATION,
      price: 0,
    });

    const before = await runRound('PART 1 - old logic (check, then create)', naiveBook, business, service, '2099-01-05');
    const after = await runRound('PART 2 - new logic (atomic reservation)', atomicBook, business, service, '2099-01-06');

    console.log('\nVerdict');
    console.log(`  old logic: ${before.created} accepted, ${before.overlaps} overlapping pairs ${before.created > 1 ? '<- double booking' : '(race did not trigger this run; run again)'}`);
    console.log(`  new logic: ${after.created} accepted, ${after.overlaps} overlapping pairs ${after.created === 1 && after.overlaps === 0 ? '<- correct' : '<- PROBLEM'}`);
  } finally {
    await Booking.deleteMany({ userId: business._id });
    await SlotLock.deleteMany({ userId: business._id });
    await Service.deleteMany({ userId: business._id });
    await User.deleteOne({ _id: business._id });
    console.log('\nTemporary demo data removed.');
    await mongoose.disconnect();
  }
};

main().catch(async (error) => {
  console.error('Demo failed:', error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
