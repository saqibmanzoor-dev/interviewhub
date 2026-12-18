import express from 'express';
import { getUsers, getUserById, updateMe } from '../controllers/userController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import { serializeUser } from '../utils/security.js';

const router = express.Router();

router.use(protect);
router.get('/me', (req, res) => res.json({ success: true, data: serializeUser(req.user) }));
router.patch('/me', updateMe);
router.put('/me', updateMe);
router.get('/', authorizeRoles('interviewer', 'recruiter', 'admin'), getUsers);
router.get('/:id', getUserById);

export default router;
