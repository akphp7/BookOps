import mongoose from 'mongoose';
import User from '../models/User.js';
import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';
import { isDemo } from '../utils/demo.js';
import { AppError } from '../utils/errors.js';
import { runInTransaction } from '../utils/transaction.js';
import { optionalText, requireText } from '../utils/validate.js';
import { getWalletSummary } from '../utils/wallet.js';

const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

const maskAccountNumber = (accountNumber = '') => {
  const digits = String(accountNumber).replace(/\D/g, '');
  return digits.slice(-4);
};

export const getPaymentOverview = async (req, res) => {
  const userId = toObjectId(req.user.id);
  const [user, wallet, transactions, withdrawals] = await Promise.all([
    User.findById(userId).select('payoutDetails demoExpiresAt'),
    getWalletSummary(userId),
    WalletTransaction.find({ userId }).sort({ createdAt: -1 }).limit(15),
    Withdrawal.find({ userId }).sort({ createdAt: -1 }).limit(10),
  ]);

  res.json({
    payoutDetails: user?.payoutDetails || {},
    wallet,
    transactions,
    withdrawals,
    isDemo: isDemo(user),
  });
};

export const updatePayoutDetails = async (req, res) => {
  const body = req.body || {};
  const accountNumber = optionalText(body.accountNumber, 'Account number', { max: 40 });
  const upiId = optionalText(body.upiId, 'UPI ID', { max: 100 });

  if (!body.accountHolderName || (!accountNumber && !upiId)) {
    throw new AppError(400, 'Account holder and a bank account or UPI ID are required');
  }

  const payoutDetails = {
    accountHolderName: requireText(body.accountHolderName, 'Account holder', { max: 100 }),
    bankName: optionalText(body.bankName, 'Bank name', { max: 100 }),
    accountLast4: accountNumber ? maskAccountNumber(accountNumber) : '',
    ifsc: optionalText(body.ifsc, 'IFSC', { max: 20 }),
    upiId,
    isComplete: true,
    updatedAt: new Date(),
  };

  const user = await User.findByIdAndUpdate(
    req.user.id,
    { payoutDetails },
    { returnDocument: 'after' }
  ).select('payoutDetails');

  res.json({ message: 'Payout details saved', payoutDetails: user.payoutDetails });
};

export const requestWithdrawal = async (req, res) => {
  const userId = toObjectId(req.user.id);
  const amount = Math.round(Number(req.body?.amount));

  if (!Number.isSafeInteger(amount) || amount < 100) {
    throw new AppError(400, 'Withdrawal amount must be at least 100 paise');
  }

  const withdrawal = await runInTransaction(async (session) => {
    // Writing to the user row first makes withdrawals by one user wait for each
    // other, so each one sees the balance left by the one before.
    const user = await User.findOneAndUpdate(
      { _id: userId },
      { $inc: { walletVersion: 1 } },
      { session, returnDocument: 'after' }
    ).select('payoutDetails');

    if (!user?.payoutDetails?.isComplete) {
      throw new AppError(400, 'Add payout details before requesting a withdrawal');
    }

    const { available } = await getWalletSummary(userId, session);
    if (amount > available) {
      throw new AppError(400, 'Withdrawal amount exceeds available balance');
    }

    const [created] = await Withdrawal.create([{
      userId,
      amount,
      payoutSnapshot: user.payoutDetails,
    }], { session });

    await WalletTransaction.create([{
      userId,
      withdrawalId: created._id,
      type: 'withdrawal_hold',
      amount,
      status: 'pending',
      description: 'Withdrawal requested',
    }], { session });

    return created;
  });

  res.status(201).json({ message: 'Withdrawal requested', withdrawal });
};
