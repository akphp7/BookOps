import express from 'express';
import {
  decideDemoWithdrawal,
  getDemoPayment,
  payDemoPayment,
  startDemo,
} from '../controllers/demoController.js';
import auth from '../middleware/auth.js';
import { demoLimit } from '../middleware/rateLimits.js';

const router = express.Router();

router.post('/', demoLimit, startDemo);
router.get('/payments/:sessionId', getDemoPayment);
router.post('/payments/:sessionId/pay', payDemoPayment);
router.patch('/withdrawals/:id', auth, decideDemoWithdrawal);

export default router;
