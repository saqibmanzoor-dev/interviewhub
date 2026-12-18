import express from 'express';
import {
  getMyAvailability,
  updateMyAvailability,
  getTimeOffList,
  createTimeOff,
  deleteTimeOff,
  getPublicSlots
} from '../controllers/availabilityController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/slots', getPublicSlots);

router.use(protect);
router.use(authorizeRoles('interviewer', 'recruiter', 'admin'));
router.get('/me', getMyAvailability);
router.put('/me', updateMyAvailability);
router.get('/time-off', getTimeOffList);
router.post('/time-off', createTimeOff);
router.delete('/time-off/:id', deleteTimeOff);

export default router;
