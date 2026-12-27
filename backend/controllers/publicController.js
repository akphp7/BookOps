import crypto from 'crypto';
import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { failPendingBooking } from '../utils/bookingLifecycle.js';
import { buildCustomerCalendarUrl } from '../utils/calendarLink.js';
import { abandonCheckout, applyCheckoutSession, createCheckoutSession } from '../utils/checkout.js';
import { checkEmailOtp, requestEmailOtp, useEmailOtp } from '../utils/emailOtp.js';
import { isDemo } from '../utils/demo.js';
import { AppError } from '../utils/errors.js';
import { calculatePlatformSplit } from '../utils/money.js';
import { addToOutbox, bookingEmails } from '../utils/outbox.js';
import { getPaymentsFor, getPaymentsForBooking } from '../utils/payments.js';
import { countFreeSlots, findOfferedSlot, generateSlots } from '../utils/slotGenerator.js';
import { createBookingIfSlotFree, HOLD_WINDOW_MS } from '../utils/slotLock.js';
import { toStripeAmount } from '../utils/stripe.js';
import {
  optionalText, requireDate, requireEmail, requireId, requireText, requireTime,
} from '../utils/validate.js';

const getBusinessBySlug = async (slug) => {
  const business = await User.findOne({ slug }) || await User.findOne({ previousSlugs: slug });
  if (!business) throw new AppError(404, 'Business not found');
  return business;
};

const getActiveService = async (business, serviceId) => {
  const service = await Service.findOne({
    _id: requireId(serviceId, 'Service'),
    userId: business._id,
    isActive: true,
    isDeleted: { $ne: true },
  });
  if (!service) throw new AppError(404, 'Service not found');
  return service;
};

// Demo codes are shown on the screen, so they prove nothing about the email
// address. A separate purpose keeps them from working for a real business.
const getOtpPurpose = (business) => (isDemo(business) ? 'demo_booking' : 'booking');

const toPublicBusiness = (business) => ({
  id: business._id,
  name: business.name,
  slug: business.slug,
  businessName: business.businessName,
  businessDescription: business.businessDescription,
  brandTheme: business.brandTheme,
  brandAccent: business.brandAccent,
  timezone: business.timezone,
  googleCalendarConnected: business.googleCalendarConnected,
  isDemo: isDemo(business),
  usesDemoPayments: business.usesDemoPayments,
});

// Only what the confirmation screen needs. The full record stays private.
const toPublicBooking = (booking) => ({
  serviceId: booking.serviceId,
  date: booking.date,
  startTime: booking.startTime,
  endTime: booking.endTime,
  status: booking.status,
  paymentStatus: booking.paymentStatus,
  customerCalendarUrl: booking.customerCalendarUrl,
});

export const getPublicBusiness = async (req, res) => {
  const business = await getBusinessBySlug(req.params.slug);
  const services = await Service.find({
    userId: business._id,
    isActive: true,
    isDeleted: { $ne: true },
  }).sort({ name: 1 });

  res.json({ business: toPublicBusiness(business), services });
};

export const getPublicSlots = async (req, res) => {
  const date = requireDate(req.query.date);
  const business = await getBusinessBySlug(req.params.slug);
  const service = await getActiveService(business, req.query.serviceId);

  res.json({ slots: await generateSlots({ business, service, date }) });
};

export const getPublicDays = async (req, res) => {
  const business = await getBusinessBySlug(req.params.slug);
  const service = await getActiveService(business, req.query.serviceId);

  res.json({ days: await countFreeSlots({ business, service, days: 7 }) });
};

export const requestPublicBookingOtp = async (req, res) => {
  const email = requireEmail(req.body?.customerEmail, 'Customer email');
  const business = await getBusinessBySlug(req.params.slug);

  const result = await requestEmailOtp({
    email,
    purpose: getOtpPurpose(business),
    showInstead: isDemo(business),
  });
  res.json({ message: 'Verification code sent', result });
};

export const verifyPublicBookingOtp = async (req, res) => {
  const business = await getBusinessBySlug(req.params.slug);
  await checkEmailOtp({
    email: requireEmail(req.body?.customerEmail),
    purpose: getOtpPurpose(business),
    code: requireText(req.body?.emailOtp, 'OTP', { max: 6 }),
  });
  res.json({ message: 'OTP verified' });
};

export const createPublicBooking = async (req, res) => {
  const body = req.body || {};

  // 1. Clean the input.
  const customerName = requireText(body.customerName, 'Name', { max: 100 });
  const customerEmail = requireEmail(body.customerEmail);
  const date = requireDate(body.date);
  const requestedStart = requireTime(body.startTime, 'Start time');
  const notes = optionalText(body.notes, 'Notes');
  const code = requireText(body.emailOtp, 'Email verification code', { max: 6 });
  const customerAvatar = /^A\d{1,2}\.png$/.test(body.customerAvatar) ? body.customerAvatar : 'A1.png';

  // 2. Work out the slot and the price ourselves. The browser only says which one it wants.
  const business = await getBusinessBySlug(req.params.slug);
  const service = await getActiveService(business, body.serviceId);
  const slot = await findOfferedSlot({ business, service, date, startTime: requestedStart });
  if (!slot) throw new AppError(400, 'This service cannot be booked at that time');

  const amount = toStripeAmount(service.price);
  const isPaid = amount > 0;
  const payments = isPaid ? getPaymentsFor(business) : null;
  if (isPaid && !payments) throw new AppError(503, 'Stripe payments are not configured yet');

  // 3. Is this really the customer's email address?
  const otpId = await checkEmailOtp({ email: customerEmail, purpose: getOtpPurpose(business), code });

  // 4. Take the slot, spend the code and queue the emails: all of it or none of it.
  const details = { date, ...slot, customerName, customerEmail, notes };
  const booking = await createBookingIfSlotFree({
    userId: business._id,
    date,
    ...slot,
    data: {
      ...details,
      userId: business._id,
      serviceId: service._id,
      customerAvatar,
      amount,
      ...calculatePlatformSplit(amount),
      currency: 'inr',
      paymentProvider: business.usesDemoPayments ? 'demo' : 'stripe',
      status: isPaid ? 'pending_payment' : 'confirmed',
      paymentStatus: isPaid ? 'pending' : 'not_required',
      payoutStatus: isPaid ? 'pending' : 'not_required',
      holdExpiresAt: isPaid ? new Date(Date.now() + HOLD_WINDOW_MS) : undefined,
      accessToken: crypto.randomBytes(24).toString('hex'),
      customerCalendarUrl: buildCustomerCalendarUrl({ business, service, booking: details }),
    },
    alongside: async (session, created) => {
      await useEmailOtp(otpId, session);
      if (!isPaid) {
        await addToOutbox(session, [
          { type: 'calendar_sync', bookingId: created._id },
          ...bookingEmails(created._id, 'confirmed'),
        ]);
      }
    },
  });

  if (!isPaid) {
    return res.status(201).json({
      message: 'Booking confirmed',
      booking: toPublicBooking(booking),
      customerCalendarUrl: booking.customerCalendarUrl,
      email: { sent: 'processing' },
    });
  }

  // 5. Send the customer to the payment page. If that fails, give the slot back at once.
  let checkout;
  try {
    checkout = await createCheckoutSession({ payments, booking, business, service });
  } catch (error) {
    await failPendingBooking(booking._id);
    throw error;
  }
  await Booking.updateOne({ _id: booking._id }, { stripeSessionId: checkout.id });

  return res.status(201).json({ message: 'Continue to payment', checkoutUrl: checkout.url });
};

// The success page asks here. The long random session id is what proves access.
export const getBookingStatus = async (req, res) => {
  const stripeSessionId = requireText(req.query.session_id, 'Payment session');
  const booking = await Booking.findOne({ stripeSessionId }).select('status paymentStatus paymentProvider');
  if (!booking) throw new AppError(404, 'Booking not found');

  const isSettled = ['paid', 'refund_pending', 'refunded'].includes(booking.paymentStatus);
  if (!isSettled) {
    const payments = getPaymentsForBooking(booking);
    if (!payments) throw new AppError(503, 'Stripe payments are not configured yet');

    const result = await applyCheckoutSession(await payments.checkout.sessions.retrieve(stripeSessionId));
    if (result === 'unpaid' || result === 'expired') {
      throw new AppError(402, 'Payment was not completed. No booking was created.');
    }
  }

  const latest = await Booking.findById(booking._id).populate('serviceId', 'name duration price');
  res.json({ booking: toPublicBooking(latest) });
};

export const cancelPublicBookingPayment = async (req, res) => {
  const cancelled = await abandonCheckout(requireText(req.body?.token, 'Booking token'));
  res.json({
    message: cancelled
      ? 'Payment was not completed. No booking was created.'
      : 'No pending booking to cancel',
  });
};
