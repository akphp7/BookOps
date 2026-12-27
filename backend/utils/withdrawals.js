import WalletTransaction from '../models/WalletTransaction.js';
import Withdrawal from '../models/Withdrawal.js';
import { AppError } from './errors.js';
import { runInTransaction } from './transaction.js';

// What each withdrawal status may change to. Paid and rejected are final.
const NEXT_STATUSES = {
  pending: ['processing', 'paid', 'rejected'],
  processing: ['paid', 'rejected'],
  paid: [],
  rejected: [],
};

// Pass `userId` to allow only that user's own withdrawals.
export const changeWithdrawalStatus = async ({ withdrawalId, status, adminNote, userId }) => {
  if (!Object.hasOwn(NEXT_STATUSES, status)) {
    throw new AppError(400, 'Invalid withdrawal status');
  }

  await runInTransaction(async (session) => {
    const withdrawal = await Withdrawal.findOne({
      _id: withdrawalId,
      ...(userId ? { userId } : {}),
    }).session(session);
    if (!withdrawal) throw new AppError(404, 'Withdrawal not found');

    if (!NEXT_STATUSES[withdrawal.status].includes(status)) {
      throw new AppError(400, `Withdrawal is already ${withdrawal.status} and cannot be changed to ${status}`);
    }

    withdrawal.status = status;
    withdrawal.adminNote = adminNote || withdrawal.adminNote;
    await withdrawal.save({ session });

    if (status === 'rejected') {
      await WalletTransaction.create([{
        userId: withdrawal.userId,
        withdrawalId: withdrawal._id,
        type: 'withdrawal_reversal',
        amount: withdrawal.amount,
        status: 'reversed',
        description: 'Withdrawal rejected and funds returned',
      }], { session });
    }
  });
};
