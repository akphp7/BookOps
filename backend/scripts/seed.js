// Sample-data seeder for BookOps.
//
// Usage (run from the backend folder):
//   node scripts/seed.js --dry                 -> build the data in memory and print a summary (no database needed)
//   node scripts/seed.js                       -> insert 5 sample providers with services, availability, bookings, wallet, withdrawals
//   node scripts/seed.js --own=you@email.com   -> same, and ALSO add sample bookings/wallet data to your own account
//   node scripts/seed.js --clear               -> remove everything this script created (your real data is left alone)
//
// All sample providers log in with:  <name>@seed.bookops.test  /  Password@123
// Everything is written straight to MongoDB, so no email OTP is needed.

import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Service from '../models/Service.js';
import Availability from '../models/Availability.js';
import Booking from '../models/Booking.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';

// Any @seed.<name>.test address, so sample accounts from older runs are cleaned up too.
const SEED_EMAIL_RE = /@seed\.[a-z]+\.test$/;
const SEED_DOMAIN = '@seed.bookops.test';
const SAMPLE_TAG = '(sample data)';
const PASSWORD = 'Password@123';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const CLEAR = args.includes('--clear');
const OWN_EMAIL = (args.find((a) => a.startsWith('--own=')) || '').slice(6).toLowerCase().trim();

// ---------- small helpers ----------
let seedState = 20261122; // fixed seed -> the same data every run
const rand = () => {
  seedState |= 0;
  seedState = (seedState + 0x6d2b79f5) | 0;
  let t = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const pad = (n) => String(n).padStart(2, '0');
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toTime = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const NOW = new Date();
const TODAY = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
const oid = () => new mongoose.Types.ObjectId();

const CUSTOMERS = [
  'Priya Sharma', 'Rahul Verma', 'Ananya Iyer', 'Vikram Singh', 'Neha Gupta', 'Arjun Reddy', 'Sneha Patil',
  'Rohan Mehta', 'Kavya Nair', 'Aditya Joshi', 'Pooja Desai', 'Karan Malhotra', 'Isha Kapoor', 'Manish Yadav',
  'Divya Menon', 'Siddharth Rao', 'Meera Pillai', 'Amit Banerjee', 'Tanvi Kulkarni', 'Harsh Agarwal',
  'Shruti Bose', 'Nikhil Chawla', 'Riya Das', 'Varun Khanna', 'Simran Kaur',
];
const AVATARS = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A15', 'A16'].map((a) => `${a}.png`);
const NOTES = ['', '', '', 'First visit', 'Please confirm by message', 'Running 5 minutes late maybe', 'Prefer morning slots', 'Returning customer'];
const THEME_ACCENT = { emerald: '#047857', indigo: '#4338ca', rose: '#e11d48', amber: '#d97706', slate: '#475569' };

const PROVIDERS = [
  {
    key: 'salon', name: 'Meera Kapoor', businessName: 'Glow Studio Salon', theme: 'rose',
    description: 'Hair, skin and bridal services by appointment.',
    days: [1, 2, 3, 4, 5, 6], windows: [['10:00', '13:00'], ['14:00', '19:00']],
    services: [
      ['Haircut', 45, 500, 'Wash, cut and style.', 'C1.png'],
      ['Hair Spa', 60, 1200, 'Deep conditioning treatment.', 'C2.png'],
      ['Style Consultation', 15, 0, 'Free quick consultation.', 'C3.png'],
      ['Bridal Makeup Trial', 120, 5000, 'Full makeup trial session.', 'C4.png'],
    ],
  },
  {
    key: 'clinic', name: 'Dr. Arvind Rao', businessName: 'CityCare Clinic', theme: 'emerald',
    description: 'General practice and preventive health checkups.',
    days: [1, 2, 3, 4, 5], windows: [['09:00', '13:00'], ['16:00', '19:00']],
    services: [
      ['General Consultation', 30, 600, 'Consultation with the doctor.', 'C5.png'],
      ['Follow-up Visit', 15, 0, 'Free follow-up within 7 days.', 'C6.png'],
      ['Health Checkup', 45, 1500, 'Basic vitals and screening.', 'C7.png'],
      ['Teleconsult', 20, 400, 'Video consultation.', 'C8.png'],
    ],
  },
  {
    key: 'therapy', name: 'Sana Ahmed', businessName: 'Mindful Therapy', theme: 'indigo',
    description: 'Counselling sessions for individuals and couples.',
    days: [1, 2, 3, 4, 5, 6], windows: [['10:00', '13:00'], ['15:00', '19:00']],
    services: [
      ['Intro Call', 15, 0, 'Free introductory call.', 'C2.png'],
      ['Therapy Session', 50, 1500, 'Individual counselling session.', 'C3.png'],
      ['Couples Session', 75, 2500, 'Counselling for couples.', 'C4.png'],
    ],
  },
  {
    key: 'mentor', name: 'Rohit Nair', businessName: 'CodeMentor Academy', theme: 'slate',
    description: 'Mentoring, resume reviews and mock interviews for developers.',
    days: [1, 2, 3, 4, 5, 6, 0], windows: [['18:00', '22:00']],
    services: [
      ['Free Demo Class', 30, 0, 'Try a free class.', 'C5.png'],
      ['1:1 Mentoring', 60, 800, 'One-on-one mentoring.', 'C6.png'],
      ['Resume Review', 30, 300, 'Detailed resume feedback.', 'C7.png'],
      ['Mock Interview', 45, 700, 'Technical mock interview.', 'C8.png'],
    ],
  },
  {
    key: 'fit', name: 'Kabir Singh', businessName: 'FitZone Coaching', theme: 'amber',
    description: 'Personal training and nutrition coaching.',
    days: [0, 1, 2, 3, 4, 5, 6], windows: [['06:00', '10:00'], ['17:00', '21:00']],
    services: [
      ['Trial Session', 30, 0, 'Free trial workout.', 'C1.png'],
      ['Personal Training', 60, 900, 'One-hour training session.', 'C2.png'],
      ['Diet Plan Consult', 30, 500, 'Nutrition planning.', 'C3.png'],
    ],
  },
];

// ---------- data generation ----------
const buildBookings = (p) => {
  const bookings = [];
  for (let off = -45; off <= 14; off += 1) {
    const dateObj = addDays(TODAY, off);
    const date = fmtDate(dateObj);
    const av = p.availability.find((a) => a.dayOfWeek === dateObj.getDay());
    if (!av || p.blockedDates.has(date)) continue;
    if (!chance(off < 0 ? 0.65 : 0.5)) continue;

    const svc = pick(p.services);
    const grid = [];
    av.slots.forEach((w) => {
      let cursor = toMin(w.startTime);
      const end = toMin(w.endTime);
      while (cursor + svc.duration <= end) {
        grid.push({ startTime: toTime(cursor), endTime: toTime(cursor + svc.duration) });
        cursor += svc.duration;
      }
    });
    const chosen = shuffle(grid).slice(0, Math.min(grid.length, randInt(1, 3)));

    chosen.forEach((slot) => {
      const cust = pick(CUSTOMERS);
      const amount = Math.round(svc.price * 100);
      const platformFeeAmount = Math.round(amount * 0.1);
      const providerPayoutAmount = amount - platformFeeAmount;
      const slotStart = new Date(dateObj);
      slotStart.setHours(Math.floor(toMin(slot.startTime) / 60), toMin(slot.startTime) % 60, 0, 0);
      let createdAt = new Date(slotStart.getTime() - randInt(1, 7) * 86400000 - randInt(0, 600) * 60000);
      if (createdAt > NOW) createdAt = new Date(NOW.getTime() - randInt(10, 3000) * 60000);

      let status = 'confirmed';
      let paymentStatus = 'not_required';
      let payoutStatus = 'not_required';
      let isRescheduled = false;
      if (amount > 0) {
        if (off >= 0 && chance(0.1)) {
          status = 'pending_payment'; paymentStatus = 'pending'; payoutStatus = 'pending';
          createdAt = new Date(NOW.getTime() - randInt(2, 20) * 60000); // inside the 30-min hold window
        } else if (chance(0.07)) {
          status = 'payment_failed'; paymentStatus = 'failed'; payoutStatus = 'pending';
        } else {
          paymentStatus = 'paid'; payoutStatus = 'available';
          isRescheduled = chance(0.08);
        }
      } else if (chance(0.15)) {
        status = 'cancelled';
      } else {
        isRescheduled = chance(0.12);
      }

      const _id = oid();
      bookings.push({
        _id,
        userId: p.user._id,
        serviceId: svc._id,
        customerName: cust,
        customerEmail: `${cust.toLowerCase().replace(/[^a-z ]/g, '').replace(/ /g, '.')}${SEED_DOMAIN}`,
        customerAvatar: pick(AVATARS),
        date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status,
        paymentStatus,
        stripeSessionId: amount > 0 ? `cs_test_seed_${_id.toString()}` : '',
        amount,
        platformFeeAmount,
        providerPayoutAmount,
        payoutStatus,
        paymentProvider: 'demo',
        stripePaymentIntentId: paymentStatus === 'paid' ? 'demo_pi_sample' : '',
        ...(status === 'pending_payment' ? { holdExpiresAt: new Date(createdAt.getTime() + 35 * 60000) } : {}),
        currency: 'inr',
        googleEventId: '',
        customerCalendarUrl: '',
        notes: pick(NOTES),
        reminderSent: off < 0,
        isRescheduled,
        rescheduleCount: isRescheduled ? 1 : 0,
        createdAt,
        updatedAt: new Date(createdAt.getTime() + randInt(1, 90) * 60000),
        __v: 0,
      });
    });
  }
  return bookings;
};

const buildWallet = (p, bookings) => {
  const txs = [];
  const withdrawals = [];
  let earned = 0;

  bookings
    .filter((b) => b.status === 'confirmed' && b.paymentStatus === 'paid')
    .forEach((b) => {
      earned += b.providerPayoutAmount;
      txs.push({
        _id: oid(), userId: p.user._id, bookingId: b._id, type: 'booking_payout',
        amount: b.providerPayoutAmount, currency: 'inr', status: 'available',
        description: `Booking payment from ${b.customerName}`,
        createdAt: new Date(b.createdAt.getTime() + 5 * 60000), updatedAt: new Date(b.createdAt.getTime() + 5 * 60000), __v: 0,
      });
    });

  let available = earned;
  const plan = shuffle(['paid', 'rejected', 'processing', 'pending']).slice(0, randInt(2, 4));
  const snapshot = {
    accountHolderName: p.user.payoutDetails?.accountHolderName || p.user.name,
    bankName: p.user.payoutDetails?.bankName || 'HDFC Bank',
    accountLast4: p.user.payoutDetails?.accountLast4 || '1234',
    ifsc: p.user.payoutDetails?.ifsc || 'HDFC0001234',
    upiId: p.user.payoutDetails?.upiId || '',
  };

  plan.forEach((status, i) => {
    let amount = Math.floor((available * (0.2 + rand() * 0.3)) / 100) * 100;
    if (amount < 100) return;
    const createdAt = new Date(NOW.getTime() - (plan.length - i) * 4 * 86400000);
    const wid = oid();
    withdrawals.push({
      _id: wid, userId: p.user._id, amount, currency: 'inr', status, payoutSnapshot: snapshot,
      adminNote: status === 'paid' ? 'seed: paid via bank transfer' : status === 'rejected' ? 'seed: bank details mismatch' : 'seed',
      createdAt, updatedAt: new Date(createdAt.getTime() + 86400000), __v: 0,
    });
    txs.push({
      _id: oid(), userId: p.user._id, withdrawalId: wid, type: 'withdrawal_hold', amount,
      currency: 'inr', status: 'pending', description: 'Withdrawal requested', createdAt, updatedAt: createdAt, __v: 0,
    });
    available -= amount;
    if (status === 'rejected') {
      const rAt = new Date(createdAt.getTime() + 86400000);
      txs.push({
        _id: oid(), userId: p.user._id, withdrawalId: wid, type: 'withdrawal_reversal', amount,
        currency: 'inr', status: 'reversed', description: 'Withdrawal rejected and funds returned', createdAt: rAt, updatedAt: rAt, __v: 0,
      });
      available += amount;
    }
  });

  return { txs, withdrawals, earned, available };
};

const cleanup = async () => {
  const users = await User.find({ email: SEED_EMAIL_RE }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  const bookingIds = (await Booking.find({ $or: [{ userId: { $in: userIds } }, { customerEmail: SEED_EMAIL_RE }] }).select('_id').lean()).map((b) => b._id);
  const withdrawalIds = (await Withdrawal.find({ $or: [{ userId: { $in: userIds } }, { adminNote: /^seed/ }] }).select('_id').lean()).map((w) => w._id);

  const r = {
    wallet: (await WalletTransaction.deleteMany({ $or: [{ userId: { $in: userIds } }, { bookingId: { $in: bookingIds } }, { withdrawalId: { $in: withdrawalIds } }] })).deletedCount,
    withdrawals: (await Withdrawal.deleteMany({ _id: { $in: withdrawalIds } })).deletedCount,
    bookings: (await Booking.deleteMany({ _id: { $in: bookingIds } })).deletedCount,
    services: (await Service.deleteMany({ $or: [{ userId: { $in: userIds } }, { description: SAMPLE_TAG }] })).deletedCount,
    availability: (await Availability.deleteMany({ userId: { $in: userIds } })).deletedCount,
    users: (await User.deleteMany({ _id: { $in: userIds } })).deletedCount,
  };
  console.log('Removed previous sample data:', r);
};

const insert = async (Model, docs) => {
  if (docs.length) await Model.collection.insertMany(docs);
};

const main = async () => {
  if (!DRY) {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set in backend/.env');
    await mongoose.connect(process.env.MONGO_URI);
    console.log('DB Connected');
    await Promise.all([User, Service, Availability, Booking, WalletTransaction, Withdrawal].map((m) => m.init()));
    await cleanup();
    if (CLEAR) { await mongoose.disconnect(); return; }
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const providers = PROVIDERS.map((def, idx) => {
    const createdAt = new Date(TODAY.getTime() - (60 + idx * 3) * 86400000);
    const user = {
      _id: oid(), name: def.name, email: `${def.key}${SEED_DOMAIN}`, password: passwordHash,
      slug: `${def.businessName.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/ +/g, '-')}`,
      businessName: def.businessName, businessDescription: def.description,
      brandTheme: def.theme, brandAccent: THEME_ACCENT[def.theme], timezone: 'Asia/Kolkata',
      usesDemoPayments: true, // paid bookings use the pretend payment page
      googleRefreshToken: '', googleCalendarConnected: false, googleCalendarId: 'primary',
      payoutDetails: {
        accountHolderName: def.name, bankName: 'HDFC Bank', accountLast4: String(1000 + idx * 1111).slice(0, 4),
        ifsc: 'HDFC0001234', upiId: '', isComplete: true, updatedAt: createdAt,
      },
      createdAt, updatedAt: createdAt, __v: 0,
    };
    const services = def.services.map(([name, duration, price, description, icon]) => ({
      _id: oid(), userId: user._id, name, duration, price, description, icon,
      isActive: true, isDeleted: false, createdAt, updatedAt: createdAt, __v: 0,
    }));
    const availability = def.days.map((dayOfWeek) => ({
      _id: oid(), userId: user._id, dayOfWeek,
      slots: def.windows.map(([startTime, endTime]) => ({ startTime, endTime })),
      createdAt, updatedAt: createdAt, __v: 0,
    }));
    return { user, services, availability, blockedDates: new Set(), isOwn: false, newServices: services, newAvailability: availability, newUser: true };
  });

  // optional: add sample data to the user's own account
  if (OWN_EMAIL && !DRY) {
    const own = await User.findOne({ email: OWN_EMAIL }).lean();
    if (!own) throw new Error(`No account found with email ${OWN_EMAIL}. Register it in the app first.`);
    let services = await Service.find({ userId: own._id, isDeleted: { $ne: true }, isActive: true }).lean();
    let newServices = [];
    if (!services.length) {
      newServices = [['Consultation', 30, 500, 'Sample paid service', 'C1.png'], ['Intro Call', 15, 0, 'Sample free service', 'C2.png']]
        .map(([name, duration, price, , icon]) => ({
          _id: oid(), userId: own._id, name, duration, price, description: SAMPLE_TAG, icon,
          isActive: true, isDeleted: false, createdAt: TODAY, updatedAt: TODAY, __v: 0,
        }));
      services = newServices;
    }
    let availability = await Availability.find({ userId: own._id }).lean();
    let newAvailability = [];
    if (!availability.length) {
      newAvailability = [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        _id: oid(), userId: own._id, dayOfWeek,
        slots: [{ startTime: '09:00', endTime: '13:00' }, { startTime: '14:00', endTime: '18:00' }],
        createdAt: TODAY, updatedAt: TODAY, __v: 0,
      }));
      availability = newAvailability;
    }
    const existing = await Booking.find({ userId: own._id }).select('date').lean();
    providers.push({
      user: own, services, availability, blockedDates: new Set(existing.map((b) => b.date)),
      isOwn: true, newServices, newAvailability, newUser: false,
    });
  }

  const out = { users: [], services: [], availability: [], bookings: [], wallet: [], withdrawals: [] };
  providers.forEach((p) => {
    const bookings = buildBookings(p);
    const w = buildWallet(p, bookings);
    if (p.newUser) out.users.push(p.user);
    out.services.push(...p.newServices);
    out.availability.push(...p.newAvailability);
    out.bookings.push(...bookings);
    out.wallet.push(...w.txs);
    out.withdrawals.push(...w.withdrawals);
    const counts = bookings.reduce((a, b) => ({ ...a, [b.status]: (a[b.status] || 0) + 1 }), {});
    console.log(`${p.isOwn ? '(your account) ' : ''}${p.user.businessName || p.user.email}: ${bookings.length} bookings`, counts,
      `| earned ${(w.earned / 100).toFixed(2)} INR, available ${(w.available / 100).toFixed(2)} INR, withdrawals ${w.withdrawals.length}`);
  });

  console.log('\nTotals:', Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
  if (DRY) { console.log('\n--dry run: nothing was written.'); return; }

  await insert(User, out.users);
  await insert(Service, out.services);
  await insert(Availability, out.availability);
  await insert(Booking, out.bookings);
  await insert(WalletTransaction, out.wallet);
  await insert(Withdrawal, out.withdrawals);
  await mongoose.disconnect();

  console.log('\nDone. Log in at /login with any of these (password: ' + PASSWORD + '):');
  providers.filter((p) => p.newUser).forEach((p) => console.log(`  ${p.user.email}   public page: /book/${p.user.slug}`));
  if (OWN_EMAIL) console.log(`Sample bookings were also added to ${OWN_EMAIL}.`);
  console.log('To remove it all later: node scripts/seed.js --clear');
};

main().catch(async (err) => {
  console.error('Seed failed:', err.message);
  try { await mongoose.disconnect(); } catch { /* ignore */ }
  process.exit(1);
});
