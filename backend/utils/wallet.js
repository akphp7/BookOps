import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';

const totalsBy = async (Model, field, userId, session) => {
  const rows = await Model.aggregate([
    { $match: { userId } },
    { $group: { _id: `$${field}`, total: { $sum: '$amount' } } },
  ]).session(session ?? null);

  return Object.fromEntries(rows.map((row) => [row._id, row.total]));
};

/**
 * The balance is always added up from the ledger, never stored.
 * Pass `session` to read it inside a transaction.
 */
export const getWalletSummary = async (userId, session) => {
  // One after the other: a transaction cannot run two reads at the same time.
  const ledger = await totalsBy(WalletTransaction, 'type', userId, session);
  const withdrawals = await totalsBy(Withdrawal, 'status', userId, session);

  const earned = (ledger.booking_payout || 0) - (ledger.booking_reversal || 0);
  const withdrawnOrPending = (ledger.withdrawal_hold || 0) - (ledger.withdrawal_reversal || 0);

  return {
    earned,
    withdrawnOrPending,
    pendingWithdrawals: (withdrawals.pending || 0) + (withdrawals.processing || 0),
    paidWithdrawals: withdrawals.paid || 0,
    // Below zero means a refund came after the money was withdrawn. Nothing can be
    // withdrawn until new earnings have covered it.
    available: Math.max(0, earned - withdrawnOrPending),
  };
};
