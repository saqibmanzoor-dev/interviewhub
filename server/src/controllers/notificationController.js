import mongoose from 'mongoose';
import Notification from '../models/Notification.js';

export async function getMyNotifications(req, res, next) {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipientId: req.user._id }).sort({ createdAt: -1 }).limit(50),
      Notification.countDocuments({ recipientId: req.user._id, readAt: null })
    ]);

    return res.json({ success: true, count: notifications.length, unreadCount, data: notifications });
  } catch (err) {
    return next(err);
  }
}

export async function markAsRead(req, res, next) {
  try {
    const { id } = req.params;
    if (id === 'all') {
      await Notification.updateMany({ recipientId: req.user._id, readAt: null }, { readAt: new Date() });
      return res.json({ success: true, message: 'All notifications marked as read.' });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, recipientId: req.user._id },
      { readAt: new Date() },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }

    return res.json({ success: true, message: 'Notification marked as read.', data: updated });
  } catch (err) {
    return next(err);
  }
}
