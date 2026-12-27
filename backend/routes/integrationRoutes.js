import express from 'express';
import {
  getEmailStatus,
  getGoogleConnectUrl,
  handleGoogleCallback,
  sendEmailTest,
} from '../controllers/integrationController.js';
import auth from '../middleware/auth.js';
import notInDemo from '../middleware/notInDemo.js';

const router = express.Router();

router.get('/google/connect', auth, notInDemo, getGoogleConnectUrl);
router.get('/google/callback', handleGoogleCallback);
router.get('/email/status', auth, getEmailStatus);
router.post('/email/test', auth, notInDemo, sendEmailTest);

export default router;
