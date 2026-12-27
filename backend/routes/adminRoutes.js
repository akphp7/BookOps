import express from 'express';
import { getAdminDashboard, loginAdmin, updateWithdrawalStatus } from '../controllers/adminController.js';
import adminAuth from '../middleware/adminAuth.js';
import { loginLimit } from '../middleware/rateLimits.js';

const router = express.Router();

router.post('/login', loginLimit, loginAdmin);
router.get('/dashboard', adminAuth, getAdminDashboard);
router.patch('/withdrawals/:id', adminAuth, updateWithdrawalStatus);

export default router;
