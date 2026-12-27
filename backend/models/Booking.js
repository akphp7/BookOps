import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    customerEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    customerAvatar: {
      type: String,
      default: 'A1.png',
    },
    date: {
      type: String,
      required: true,
      index: true,
    },
    startTime: {
      type: String,
      required: true,
    },
    endTime: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'pending_payment', 'confirmed', 'cancelled', 'payment_failed'],
      default: 'confirmed',
    },
    paymentStatus: {
      type: String,
      enum: ['not_required', 'pending', 'paid', 'failed', 'refund_pending', 'refunded'],
      default: 'not_required',
    },
    stripeSessionId: {
      type: String,
      default: '',
      index: true,
    },
    paymentProvider: {
      type: String,
      enum: ['stripe', 'demo'],
      default: 'stripe',
    },
    stripePaymentIntentId: {
      type: String,
      default: '',
    },
    stripeRefundId: {
      type: String,
      default: '',
    },
    // Until when an unpaid booking keeps its slot.
    holdExpiresAt: {
      type: Date,
    },
    // Random secret that lets the customer act on this one booking without an account.
    accessToken: {
      type: String,
      select: false,
    },
    amount: {
      type: Number,
      default: 0,
    },
    platformFeeAmount: {
      type: Number,
      default: 0,
    },
    providerPayoutAmount: {
      type: Number,
      default: 0,
    },
    payoutStatus: {
      type: String,
      enum: ['not_required', 'pending', 'available', 'withdrawn', 'reversed'],
      default: 'not_required',
    },
    currency: {
      type: String,
      default: 'inr',
    },
    googleEventId: {
      type: String,
      default: '',
    },
    customerCalendarUrl: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    reminderSent: {
      type: Boolean,
      default: false,
    },
    isRescheduled: {
      type: Boolean,
      default: false,
    },
    rescheduleCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Every slot lookup asks for one business, one day and the active statuses.
bookingSchema.index({ userId: 1, date: 1, status: 1 });
// Lets the background sweep find unpaid bookings whose hold has run out.
bookingSchema.index({ status: 1, holdExpiresAt: 1 });
bookingSchema.index(
  { accessToken: 1 },
  { unique: true, partialFilterExpression: { accessToken: { $type: 'string' } } }
);

const Booking = mongoose.model('Booking', bookingSchema);

export default Booking;
