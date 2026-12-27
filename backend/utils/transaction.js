import mongoose from 'mongoose';

/**
 * Runs `work(session)` as all-or-nothing. MongoDB may run it again after a
 * temporary conflict, so `work` must only touch the database, never call
 * Stripe or send an email.
 */
export const runInTransaction = async (work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};
