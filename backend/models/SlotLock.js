import mongoose from 'mongoose';

// One tiny document per (business, date). Every booking write for that day
// first touches this document inside a transaction, so two concurrent
// bookings for the same business and day cannot both pass the overlap check.
const slotLockSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    version: {
      type: Number,
      default: 0,
    },
    // Old lock rows clean themselves up after 30 days.
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 60 * 60 * 24 * 30,
    },
  },
  { versionKey: false }
);

slotLockSchema.index({ userId: 1, date: 1 }, { unique: true });

const SlotLock = mongoose.model('SlotLock', slotLockSchema);

export default SlotLock;
