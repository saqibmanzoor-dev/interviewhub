import express from 'express';
import {
  getEventTypes,
  createEventType,
  updateEventType,
  deleteEventType,
  getPublicEventType
} from '../controllers/eventTypeController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/public/:slug', getPublicEventType);
router.get('/public/:username/:slug', getPublicEventType);

router.use(protect);
router.use(authorizeRoles('interviewer', 'recruiter', 'admin'));
router.get('/', getEventTypes);
router.post('/', createEventType);
router.put('/:id', updateEventType);
router.delete('/:id', deleteEventType);

export default router;
