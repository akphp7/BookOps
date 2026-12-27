import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import Availability from '../models/Availability.js';
import Booking from '../models/Booking.js';
import DemoPayment from '../models/DemoPayment.js';
import OutboxEvent from '../models/OutboxEvent.js';
import Service from '../models/Service.js';
import SlotLock from '../models/SlotLock.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';
import { AppError } from './errors.js';
import { calculatePlatformSplit } from './money.js';
import { DEFAULT_TIMEZONE, minutesToTime, nowInTimezone, timeToMinutes } from './time.js';

export const DEMO_MS = 2 * 60 * 60 * 1000;
const MAX_LIVE_DEMOS = 200;

const SERVICES = [
  { name: 'Haircut', duration: 45, price: 500, description: 'Wash, cut and style.', icon: 'C1.png' },
  { name: 'Hair Spa', duration: 60, price: 1200, description: 'Deep conditioning treatment.', icon: 'C2.png' },
  { name: 'Bridal Makeup Trial', duration: 120, price: 5000, description: 'Full makeup trial session.', icon: 'C4.png' },
  { name: 'Style Consultation', duration: 15, price: 0, description: 'Free quick consultation.', icon: 'C3.png' },
];
const CUSTOMERS = ['Priya Sharma', 'Rahul Verma', 'Ananya Iyer', 'Karan Mehta', 'Neha Gupta', 'Arjun Reddy', 'Fatima Khan', 'Dev Patel'];
const PAYOUT_DETAILS = {
  accountHolderName: 'Demo Owner',
  bankName: 'Demo Bank',
  accountLast4: '1234',
  ifsc: 'DEMO0001234',
  isComplete: true,
};

export const isDemo = (user) => Boolean(user.demoExpiresAt);

const addDays = (date, days) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

// One morning and one afternoon booking per day, so they can never overlap.
const buildBookings = (userId, services) => {
  const today = nowInTimezone(DEFAULT_TIMEZONE).date;
  const bookings = [];

  for (let offset = -28; offset <= 7; offset += 1) {
    const starts = offset < 0 && offset % 3 === 0 ? ['10:00', '15:00'] : ['15:00'];
    if (offset === 0) continue;

    starts.forEach((startTime) => {
      const index = bookings.length;
      const service = services[index % services.length];
      const customerName = CUSTOMERS[index % CUSTOMERS.length];
      const amount = service.price * 100;
      const isPaid = amount > 0;

      bookings.push({
        userId,
        serviceId: service._id,
        customerName,
        customerEmail: `${customerName.toLowerCase().replace(' ', '.')}@example.com`,
        customerAvatar: `A${(index % 9) + 1}.png`,
        date: addDays(today, offset),
        startTime,
        endTime: minutesToTime(timeToMinutes(startTime) + service.duration),
        status: index % 9 === 8 ? 'cancelled' : 'confirmed',
        paymentStatus: isPaid ? 'paid' : 'not_required',
        payoutStatus: isPaid ? 'available' : 'not_required',
        paymentProvider: 'demo',
        stripePaymentIntentId: isPaid ? 'demo_pi_sample' : '',
        amount,
        ...calculatePlatformSplit(amount),
        createdAt: new Date(Date.now() + (Math.min(offset, 0) - 2) * 24 * 60 * 60 * 1000),
      });
    });
  }

  // A cancelled booking that was paid has already been refunded.
  return bookings.map((booking) => (
    booking.status === 'cancelled' && booking.paymentStatus === 'paid'
      ? { ...booking, paymentStatus: 'refunded', payoutStatus: 'reversed' }
      : booking
  ));
};

const addWithdrawal = async (userId, amount, status) => {
  const withdrawal = await Withdrawal.create({ userId, amount, status, payoutSnapshot: PAYOUT_DETAILS });
  await WalletTransaction.create({
    userId,
    withdrawalId: withdrawal._id,
    type: 'withdrawal_hold',
    amount,
    status: 'pending',
    description: 'Withdrawal requested',
  });
};

/**
 * Gives one visitor their own business, filled with sample data. Nobody else can
 * log in to it, and it deletes itself.
 */
export const createDemo = async () => {
  if (await User.countDocuments({ demoExpiresAt: { $gt: new Date() } }) >= MAX_LIVE_DEMOS) {
    throw new AppError(503, 'Many people are trying the demo right now. Please try again in a few minutes');
  }

  const id = crypto.randomBytes(5).toString('hex');
  const user = await User.create({
    name: 'Demo Owner',
    email: `demo-${id}@demo.invalid`,
    // Nobody knows this password. The only way in is the token we return.
    password: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10),
    slug: `demo-salon-${id}`,
    businessName: 'Demo Salon',
    businessDescription: 'Hair, skin and bridal services by appointment.',
    brandTheme: 'rose',
    brandAccent: '#E11D48',
    payoutDetails: PAYOUT_DETAILS,
    usesDemoPayments: true,
    demoExpiresAt: new Date(Date.now() + DEMO_MS),
  });

  try {
    const services = await Service.insertMany(SERVICES.map((service) => ({ ...service, userId: user._id })));
    await Availability.insertMany(Array.from({ length: 7 }, (_, dayOfWeek) => ({
      userId: user._id,
      dayOfWeek,
      slots: [{ startTime: '10:00', endTime: '14:00' }, { startTime: '15:00', endTime: '20:00' }],
    })));

    const bookings = await Booking.insertMany(buildBookings(user._id, services));
    const paid = bookings.filter((booking) => booking.paymentStatus === 'paid');
    await WalletTransaction.insertMany(paid.map((booking) => ({
      userId: user._id,
      bookingId: booking._id,
      type: 'booking_payout',
      amount: booking.providerPayoutAmount,
      description: `Booking payment from ${booking.customerName}`,
      createdAt: booking.createdAt,
    })));

    await addWithdrawal(user._id, 500000, 'paid');
    await addWithdrawal(user._id, 200000, 'pending');
  } catch (error) {
    await deleteBusiness(user._id);
    throw error;
  }

  return user;
};

const deleteBusiness = async (userId) => {
  const bookingIds = await Booking.find({ userId }).distinct('_id');
  await Promise.all([
    OutboxEvent.deleteMany({ bookingId: { $in: bookingIds } }),
    DemoPayment.deleteMany({ bookingId: { $in: bookingIds } }),
    ...[Service, Availability, Booking, WalletTransaction, Withdrawal, SlotLock]
      .map((Model) => Model.deleteMany({ userId })),
  ]);
  // The user goes last: if this stops halfway, the next run finds it again.
  await User.deleteOne({ _id: userId });
};

export const deleteEndedDemos = async ({ now = new Date() } = {}) => {
  const ended = await User.find({ demoExpiresAt: { $lte: now } }).select('_id').limit(50).lean();
  for (const user of ended) await deleteBusiness(user._id);
  return ended.length;
};
