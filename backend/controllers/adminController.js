import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';
import { AppError } from '../utils/errors.js';
import { createAdminToken } from '../utils/tokens.js';
import { optionalText, requireId, requireText } from '../utils/validate.js';
import { changeWithdrawalStatus } from '../utils/withdrawals.js';

const toTotals = (rows) => Object.fromEntries(rows.map((row) => [row._id, row.total]));

// Visitors' demos are pretend money, so they must not appear in real totals.
const REAL_USERS = { demoExpiresAt: null };
const notDemo = async () => ({
  userId: { $nin: await User.find({ demoExpiresAt: { $ne: null } }).distinct('_id') },
});

const getAdminSummary = async () => {
  const $match = await notDemo();
  const [users, bookingTotals, walletTotals, withdrawalTotals] = await Promise.all([
    User.countDocuments(REAL_USERS),
    Booking.aggregate([
      { $match },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          paidBookings: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, 1, 0] } },
          grossRevenue: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$amount', 0] } },
          platformFees: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$platformFeeAmount', 0] } },
        },
      },
    ]),
    WalletTransaction.aggregate([{ $match }, { $group: { _id: '$type', total: { $sum: '$amount' } } }]),
    Withdrawal.aggregate([{ $match }, { $group: { _id: '$status', total: { $sum: '$amount' } } }]),
  ]);

  const bookings = bookingTotals[0] || {};
  const ledger = toTotals(walletTotals);
  const withdrawals = toTotals(withdrawalTotals);

  // The ledger is the only source for money owed to providers.
  const providerPayouts = (ledger.booking_payout || 0) - (ledger.booking_reversal || 0);
  const held = (ledger.withdrawal_hold || 0) - (ledger.withdrawal_reversal || 0);
  const pendingWithdrawals = (withdrawals.pending || 0) + (withdrawals.processing || 0);
  const usersAvailableBalance = Math.max(0, providerPayouts - held);

  return {
    users,
    bookings: bookings.count || 0,
    paidBookings: bookings.paidBookings || 0,
    grossRevenue: bookings.grossRevenue || 0,
    platformFees: bookings.platformFees || 0,
    providerPayouts,
    usersAvailableBalance,
    pendingWithdrawals,
    paidWithdrawals: withdrawals.paid || 0,
    // Provider money the platform is still holding.
    withdrawalHolds: usersAvailableBalance + pendingWithdrawals,
  };
};

// Compares in constant time, so response time gives nothing away.
const isSameText = (a, b) => {
  const digest = (text) => crypto.createHash('sha256').update(text).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
};

const isAdminPasswordValid = async (password) => {
  if (process.env.ADMIN_PASSWORD_HASH) {
    return bcrypt.compare(password, process.env.ADMIN_PASSWORD_HASH);
  }
  return isSameText(password, process.env.ADMIN_PASSWORD);
};

export const loginAdmin = async (req, res) => {
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
  if (!adminEmail || (!process.env.ADMIN_PASSWORD && !process.env.ADMIN_PASSWORD_HASH)) {
    throw new AppError(503, 'Admin login is not configured');
  }

  const { email, password } = req.body || {};
  const passwordValid = typeof password === 'string' && await isAdminPasswordValid(password);
  const emailValid = typeof email === 'string' && email.toLowerCase().trim() === adminEmail;
  if (!passwordValid || !emailValid) {
    throw new AppError(401, 'Invalid admin credentials');
  }

  res.json({
    message: 'Admin logged in successfully',
    token: createAdminToken(adminEmail),
    admin: { email: adminEmail },
  });
};

export const getAdminDashboard = async (req, res) => {
  const realOnly = await notDemo();
  const [users, summary, withdrawals, recentBookings] = await Promise.all([
    User.find(REAL_USERS).select('name email businessName slug payoutDetails createdAt').sort({ createdAt: -1 }).limit(100),
    getAdminSummary(),
    Withdrawal.find(realOnly).populate('userId', 'name email businessName').sort({ createdAt: -1 }).limit(50),
    Booking.find({ ...realOnly, paymentStatus: 'paid' })
      .populate('userId', 'name email businessName')
      .populate('serviceId', 'name')
      .sort({ updatedAt: -1 })
      .limit(10),
  ]);

  res.json({ summary, users, withdrawals, recentBookings });
};

export const updateWithdrawalStatus = async (req, res) => {
  const withdrawalId = requireId(req.params.id, 'Withdrawal id');
  const status = requireText(req.body?.status, 'Status');
  const adminNote = optionalText(req.body?.adminNote, 'Note');

  await changeWithdrawalStatus({ withdrawalId, status, adminNote });

  const [withdrawal, summary] = await Promise.all([
    Withdrawal.findById(withdrawalId).populate('userId', 'name email businessName'),
    getAdminSummary(),
  ]);

  res.json({ message: `Withdrawal marked as ${status}`, withdrawal, summary });
};
