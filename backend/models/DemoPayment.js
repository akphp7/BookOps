import mongoose from 'mongoose';

// The pretend payment page of a demo booking. It plays the part of a Stripe
// checkout session. No card details are ever asked for or stored.
const demoPaymentSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ['open', 'complete', 'expired'],
      default: 'open',
    },
    successUrl: {
      type: String,
      required: true,
    },
    cancelUrl: {
      type: String,
      required: true,
    },
    closesAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

const DemoPayment = mongoose.model('DemoPayment', demoPaymentSchema);

export default DemoPayment;
