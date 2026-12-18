import mongoose from 'mongoose';
import User from '../models/User.js';
import { escapeRegex, serializeUser } from '../utils/security.js';

const VALID_ROLES = ['candidate', 'interviewer', 'recruiter', 'admin'];

export async function getUsers(req, res, next) {
  try {
    const { role, search } = req.query;
    const query = {};

    if (req.user.organizationId) {
      query.organizationId = req.user.organizationId;
    }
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

export async function getUserById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid user ID.' });
    }

    const isSelf = id === req.user._id.toString();
    const isStaff = ['interviewer', 'recruiter', 'admin'].includes(req.user.role);
    if (!isSelf && !isStaff) {
      return res.status(403).json({ success: false, message: 'Forbidden: cannot view other user profiles.' });
    }

    const user = await User.findById(id).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    return res.json({ success: true, data: serializeUser(user) });
  } catch (err) {
    return next(err);
  }
}

export async function updateMe(req, res, next) {
  try {
    const { name, title, avatar, bio, timezone, bookingSlug, notificationPreferences } = req.body || {};
    const user = await User.findById(req.user._id).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (typeof name === 'string' && name.trim()) user.name = name.trim();
    if (typeof title === 'string') user.title = title.trim();
    if (typeof avatar === 'string') user.avatar = avatar.trim();
    if (typeof bio === 'string') user.bio = bio.trim();

    if (typeof timezone === 'string' && timezone.trim()) {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: timezone.trim() });
        user.timezone = timezone.trim();
      } catch {
        return res.status(400).json({ success: false, message: `Invalid IANA timezone: ${timezone}` });
      }
    }

    if (typeof bookingSlug === 'string' && bookingSlug.trim()) {
      const normalized = bookingSlug
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      if (!normalized) {
        return res.status(400).json({ success: false, message: 'Booking slug must contain letters or numbers.' });
      }
      const existing = await User.findOne({ bookingSlug: normalized, _id: { $ne: user._id } });
      if (existing) {
        return res.status(409).json({ success: false, message: 'That booking slug is already taken.' });
      }
      user.bookingSlug = normalized;
    }

    if (notificationPreferences && typeof notificationPreferences === 'object') {
      user.notificationPreferences = {
        emailReminders:
          typeof notificationPreferences.emailReminders === 'boolean'
            ? notificationPreferences.emailReminders
            : Boolean(user.notificationPreferences?.emailReminders ?? true),
        emailInvitations:
          typeof notificationPreferences.emailInvitations === 'boolean'
            ? notificationPreferences.emailInvitations
            : Boolean(user.notificationPreferences?.emailInvitations ?? true)
      };
    }

    await user.save();
    return res.json({ success: true, message: 'Profile updated.', data: serializeUser(user) });
  } catch (err) {
    return next(err);
  }
}
