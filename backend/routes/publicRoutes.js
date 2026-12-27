import express from 'express';
import {
  cancelPublicBookingPayment,
  createPublicBooking,
  getBookingStatus,
  getPublicBusiness,
  getPublicDays,
  getPublicSlots,
  requestPublicBookingOtp,
  verifyPublicBookingOtp,
} from '../controllers/publicController.js';
import { bookingLimit, codeCheckLimit, codeRequestLimit } from '../middleware/rateLimits.js';

const router = express.Router();

router.get('/booking/status', getBookingStatus);
router.post('/booking/cancel-payment', cancelPublicBookingPayment);
router.get('/:slug', getPublicBusiness);
router.get('/:slug/days', getPublicDays);
router.get('/:slug/slots', getPublicSlots);
router.post('/:slug/request-otp', codeRequestLimit, requestPublicBookingOtp);
router.post('/:slug/verify-otp', codeCheckLimit, verifyPublicBookingOtp);
router.post('/:slug/book', bookingLimit, createPublicBooking);

export default router;
