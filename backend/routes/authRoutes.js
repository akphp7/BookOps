import express from 'express';
import {
  getMe,
  loginUser,
  registerUser,
  requestPasswordReset,
  requestRegistrationOtp,
  resetPassword,
  updateProfile,
  verifyRegistrationOtp,
} from '../controllers/authController.js';
import auth from '../middleware/auth.js';
import { codeCheckLimit, codeRequestLimit, loginLimit } from '../middleware/rateLimits.js';

const router = express.Router();

router.post('/register', codeCheckLimit, registerUser);
router.post('/register/request-otp', codeRequestLimit, requestRegistrationOtp);
router.post('/register/verify-otp', codeCheckLimit, verifyRegistrationOtp);
router.post('/login', loginLimit, loginUser);
router.post('/password/request-otp', codeRequestLimit, requestPasswordReset);
router.post('/password/reset', codeCheckLimit, resetPassword);
router.get('/me', auth, getMe);
router.put('/profile', auth, updateProfile);

export default router;
