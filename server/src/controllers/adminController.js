import mongoose from 'mongoose';
import User from '../models/User.js';
import Interview from '../models/Interview.js';
import AuditLog from '../models/AuditLog.js';
import Notification from '../models/Notification.js';
import { escapeRegex, serializeUser } from '../utils/security.js';

const VALID_ROLES = ['candidate', 'interviewer', 'recruiter', 'admin'];

export async function getAdminOverview(_req, res, next) {
  try {
    const [totalUsers, totalInterviews, totalAuditLogs, pendingNotifications] = await Promise.all([
      User.countDocuments(),
      Interview.countDocuments(),
      AuditLog.countDocuments(),
      Notification.countDocuments({ readAt: null })
    ]);

    const usersByRole = await User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } }
    ]);

    const recentAudits = await AuditLog.find()
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(20);

    return res.json({
      success: true,
      data: {
        metrics: {
          totalUsers,
          totalInterviews,
          totalAuditLogs,
          pendingNotifications
        },
        usersByRole,
        recentAudits,
        systemHealth: {
          database: mongoose.connection.readyState === 1 ? 'healthy' : 'degraded',
          memoryUsageMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          uptimeSeconds: Math.round(process.uptime()),
          nodeVersion: process.version
        }
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function getAdminUsers(req, res, next) {
  try {
    const { role, search } = req.query;
    const query = {};

    if (typeof role === 'string' && VALID_ROLES.includes(role)) {
      query.role = role;
    }
    if (typeof search === 'string' && search.trim()) {
      const safeSearch = escapeRegex(search.trim());
      query.$or = [
        { name: { $regex: safeSearch, $options: 'i' } },
        { email: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const users = await User.find(query).select('-passwordHash').sort({ createdAt: -1 }).limit(100);
    return res.json({
      success: true,
      count: users.length,
      data: users.map(serializeUser)
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateAdminUserRole(req, res, next) {
  try {
    const { id } = req.params;
    const { role, title } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    if (role !== undefined && (typeof role !== 'string' || !VALID_ROLES.includes(role))) {
      return res.status(400).json({ success: false, message: 'Invalid role.' });
    }

    if (id === req.user._id.toString() && role && role !== 'admin') {
      return res.status(400).json({ success: false, message: 'You cannot demote your own admin account.' });
    }

    const user = await User.findById(id).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (role) user.role = role;
    if (typeof title === 'string') user.title = title.trim();
    await user.save();

    await AuditLog.create({
      actorId: req.user._id,
      action: 'admin.role_changed',
      resourceType: 'User',
      resourceId: user._id.toString(),
      details: { updatedRole: user.role }
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'User role updated successfully.',
      data: serializeUser(user)
    });
  } catch (err) {
    return next(err);
  }
}

export async function getAuditLogs(req, res, next) {
  try {
    const rawLimit = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
    const logs = await AuditLog.find()
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(limit);
    return res.json({ success: true, count: logs.length, data: logs });
  } catch (err) {
    return next(err);
  }
}
