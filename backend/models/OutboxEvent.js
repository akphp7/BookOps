import mongoose from 'mongoose';

// A to-do list for work outside our database (emails, calendar, refunds).
// The row is saved in the same transaction as the booking change, so the work
// cannot be forgotten if the server stops right after.
const outboxEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['booking_email', 'calendar_sync', 'refund'],
      required: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'done', 'failed'],
      default: 'pending',
    },
    attempts: {
      type: Number,
      default: 0,
    },
    availableAt: {
      type: Date,
      default: Date.now,
    },
    lastError: {
      type: String,
      default: '',
    },
    // Finished rows are deleted after 7 days. Failed ones stay for a person to see.
    completedAt: {
      type: Date,
      expires: 60 * 60 * 24 * 7,
    },
  },
  { timestamps: true }
);

outboxEventSchema.index({ status: 1, availableAt: 1 });

const OutboxEvent = mongoose.model('OutboxEvent', outboxEventSchema);

export default OutboxEvent;
