import express from 'express';
import {
  createPublicBooking,
  getBookingByCode,
  rescheduleBooking,
  cancelBooking
} from '../controllers/bookingController.js';
import { protectOptional } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/public', createPublicBooking);
router.get('/:code', protectOptional, getBookingByCode);
router.post('/:code/reschedule', protectOptional, rescheduleBooking);
router.post('/:code/cancel', protectOptional, cancelBooking);

export default router;
