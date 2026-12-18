import express from 'express';
import {
  createInterview,
  getInterviews,
  getIceServers,
  getInterviewById,
  updateInterview,
  joinInterview,
  syncRoomState,
  endInterview
} from '../controllers/interviewController.js';
import { protect, protectOptional, authorizeRoles } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/', protect, authorizeRoles('interviewer', 'recruiter', 'admin'), createInterview);
router.get('/', protect, getInterviews);
router.get('/ice-servers', getIceServers);
router.get('/:id', protectOptional, getInterviewById);
router.patch('/:id', protect, updateInterview);
router.post('/:id/join', protectOptional, joinInterview);
router.post('/:id/sync', protectOptional, syncRoomState);
router.post('/:id/end', protect, endInterview);

export default router;
