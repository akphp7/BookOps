import Booking from '../models/Booking.js';
import SlotLock from '../models/SlotLock.js';
import { hasSlotConflict, HOLD_WINDOW_MS } from './activeBookings.js';
import { AppError } from './errors.js';
import { runInTransaction } from './transaction.js';

export { HOLD_WINDOW_MS };

export class SlotUnavailableError extends AppError {
  constructor(message = 'That slot is no longer available') {
    super(409, message);
    this.name = 'SlotUnavailableError';
  }
}

let lockIndexReady = null;
const ensureLockIndex = () => {
  // Make sure the unique (userId, date) index exists before the first lock row is created.
  lockIndexReady ||= SlotLock.init();
  return lockIndexReady;
};

const ensureLockRow = async (userId, date) => {
  try {
    await SlotLock.updateOne(
      { userId, date },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true }
    );
  } catch (error) {
    // Another request created the row at the same moment. That is fine.
    if (error?.code !== 11000) throw error;
  }
};

/**
 * Runs `work(session)` inside a transaction that first writes the lock row for
 * (userId, date). If two requests hit the same business and day together, the
 * second one gets a write conflict, MongoDB retries it after the first commits,
 * and its overlap check then sees the first booking.
 */
export const withSlotLock = async ({ userId, date }, work) => {
  await ensureLockIndex();
  await ensureLockRow(userId, date);

  return runInTransaction(async (session) => {
    await SlotLock.findOneAndUpdate(
      { userId, date },
      { $inc: { version: 1 } },
      { upsert: true, session }
    );
    return work(session);
  });
};

/**
 * Atomically "check the slot is free, then create the booking".
 * `alongside(session, booking)` can add more writes to the same transaction.
 * Throws SlotUnavailableError if the slot was taken.
 */
export const createBookingIfSlotFree = async ({ userId, date, startTime, endTime, data, alongside }) => {
  const booking = await withSlotLock({ userId, date }, async (session) => {
    if (await hasSlotConflict({ userId, date, startTime, endTime, session })) {
      throw new SlotUnavailableError();
    }

    const [created] = await Booking.create([data], { session });
    if (alongside) await alongside(session, created);
    return created;
  });

  // The transaction session is closed now; detach it so booking.save() works later.
  booking.$session(null);
  return booking;
};
