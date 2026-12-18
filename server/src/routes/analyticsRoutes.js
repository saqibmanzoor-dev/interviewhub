import express from 'express';
import {
  getOverview,
  getInterviewTrends,
  getInterviewerWorkload,
  getActivityStream
} from '../controllers/analyticsController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect);
router.use(authorizeRoles('interviewer', 'recruiter', 'admin'));

router.get('/overview', getOverview);
router.get('/interviews', getInterviewTrends);
router.get('/interviewers', getInterviewerWorkload);
router.get('/activity', getActivityStream);

export default router;
