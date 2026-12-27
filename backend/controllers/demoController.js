import Booking from '../models/Booking.js';
import DemoPayment from '../models/DemoPayment.js';
import User from '../models/User.js';
import { applyCheckoutSession } from '../utils/checkout.js';
import { createDemo, DEMO_MS, isDemo } from '../utils/demo.js';
import { AppError } from '../utils/errors.js';
import { demoPayments } from '../utils/payments.js';
import { createUserToken } from '../utils/tokens.js';
import { requireId, requireText } from '../utils/validate.js';
import { changeWithdrawalStatus } from '../utils/withdrawals.js';

export const startDemo = async (req, res) => {
  const user = await createDemo();
  res.status(201).json({
    message: 'Demo ready',
    token: createUserToken(user, { expiresIn: DEMO_MS / 1000 }),
  });
};

const findOpenPayment = async (sessionId) => {
  const payment = await DemoPayment.findOne({ sessionId: requireText(sessionId, 'Payment') });
  if (!payment) throw new AppError(404, 'Payment not found');
  return payment;
};

export const getDemoPayment = async (req, res) => {
  const payment = await findOpenPayment(req.params.sessionId);
  const booking = await Booking.findById(payment.bookingId)
    .populate('serviceId', 'name')
    .populate('userId', 'businessName name');
  if (!booking) throw new AppError(404, 'Payment not found');

  res.json({
    payment: {
      amount: payment.amount,
      isOpen: payment.status === 'open' && payment.closesAt > new Date(),
      businessName: booking.userId?.businessName || booking.userId?.name,
      serviceName: booking.serviceId?.name,
      date: booking.date,
      startTime: booking.startTime,
      endTime: booking.endTime,
      cancelUrl: payment.cancelUrl,
    },
  });
};

export const payDemoPayment = async (req, res) => {
  const { sessionId, successUrl } = await findOpenPayment(req.params.sessionId);
  const paid = await DemoPayment.updateOne(
    { sessionId, status: 'open', closesAt: { $gt: new Date() } },
    { status: 'complete' }
  );
  if (paid.modifiedCount === 0) throw new AppError(409, 'This payment page is closed');

  // What Stripe's webhook would trigger.
  await applyCheckoutSession(await demoPayments.checkout.sessions.retrieve(sessionId));
  res.json({ message: 'Demo payment complete', redirectUrl: successUrl });
};

// In a demo the visitor may also play the platform admin, for their own
// withdrawals only. The real admin panel stays closed.
export const decideDemoWithdrawal = async (req, res) => {
  const user = await User.findById(req.user.id).select('demoExpiresAt').lean();
  if (!isDemo(user)) throw new AppError(403, 'Only available in the demo');

  const status = requireText(req.body?.status, 'Status');
  await changeWithdrawalStatus({
    withdrawalId: requireId(req.params.id, 'Withdrawal id'),
    status,
    userId: req.user.id,
  });
  res.json({ message: `Withdrawal marked as ${status}` });
};
