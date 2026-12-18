import mongoose from 'mongoose';
import AvailabilityRule from '../models/AvailabilityRule.js';
import TimeOff from '../models/TimeOff.js';
import User from '../models/User.js';
import EventType from '../models/EventType.js';
import { calculateAvailableSlots } from '../services/availabilityService.js';

const DEFAULT_WEEKLY_SCHEDULE = {
  monday: { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] },
  tuesday: { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] },
  wednesday: { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] },
  thursday: { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] },
  friday: { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] },
  saturday: { enabled: false, intervals: [] },
  sunday: { enabled: false, intervals: [] }
};

export async function getMyAvailability(req, res, next) {
  try {
    const rule = await AvailabilityRule.findOneAndUpdate(
      { userId: req.user._id },
      {
        $setOnInsert: {
          userId: req.user._id,
          timezone: req.user.timezone || 'UTC',
          weeklySchedule: DEFAULT_WEEKLY_SCHEDULE,
          dateOverrides: []
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json({ success: true, data: rule });
  } catch (err) {
    return next(err);
  }
}

export async function updateMyAvailability(req, res, next) {
  try {
    const { timezone, weeklySchedule, dateOverrides } = req.body || {};

    let validTz = null;
    if (typeof timezone === 'string' && timezone.trim()) {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: timezone.trim() });
        validTz = timezone.trim();
      } catch {
        return res.status(400).json({ success: false, message: `Invalid timezone: ${timezone}` });
      }
    }

    let rule = await AvailabilityRule.findOne({ userId: req.user._id });
    if (!rule) {
      rule = new AvailabilityRule({
        userId: req.user._id,
        timezone: validTz || req.user.timezone || 'UTC',
        weeklySchedule: DEFAULT_WEEKLY_SCHEDULE
      });
    }

    if (validTz) rule.timezone = validTz;
    if (weeklySchedule && typeof weeklySchedule === 'object') {
      rule.weeklySchedule = weeklySchedule;
    }
    if (Array.isArray(dateOverrides)) {
      rule.dateOverrides = dateOverrides;
    }

    await rule.save();

    if (validTz) {
      await User.findByIdAndUpdate(req.user._id, { timezone: validTz });
    }

    return res.json({ success: true, message: 'Availability rules saved successfully.', data: rule });
  } catch (err) {
    return next(err);
  }
}

export async function getTimeOffList(req, res, next) {
  try {
    const timeOff = await TimeOff.find({ userId: req.user._id }).sort({ startDate: 1 });
    return res.json({ success: true, count: timeOff.length, data: timeOff });
  } catch (err) {
    return next(err);
  }
}

export async function createTimeOff(req, res, next) {
  try {
    const { title, startDate, endDate, timezone } = req.body || {};
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'Start date and end date are required.' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid start or end date.' });
    }
    if (start > end) {
      return res.status(400).json({ success: false, message: 'End date must be on or after start date.' });
    }

    const timeOff = await TimeOff.create({
      userId: req.user._id,
      title: typeof title === 'string' && title.trim() ? title.trim() : 'Time Off',
      startDate: start,
      endDate: end,
      timezone: typeof timezone === 'string' && timezone.trim() ? timezone.trim() : (req.user.timezone || 'UTC')
    });

    return res.status(201).json({ success: true, message: 'Time off recorded successfully.', data: timeOff });
  } catch (err) {
    return next(err);
  }
}

export async function deleteTimeOff(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid time off ID.' });
    }

    const timeOff = await TimeOff.findOneAndDelete({ _id: id, userId: req.user._id });
    if (!timeOff) {
      return res.status(404).json({ success: false, message: 'Time off record not found.' });
    }
    return res.json({ success: true, message: 'Time off record removed.' });
  } catch (err) {
    return next(err);
  }
}

export async function getPublicSlots(req, res, next) {
  try {
    const { eventTypeId, date, timezone } = req.query;

    if (!eventTypeId || !date || !mongoose.Types.ObjectId.isValid(String(eventTypeId))) {
      return res.status(400).json({
        success: false,
        message: 'Valid eventTypeId and date (YYYY-MM-DD) parameters are required.'
      });
    }

    const eventType = await EventType.findById(eventTypeId);
    if (!eventType || !eventType.isActive) {
      return res.status(404).json({ success: false, message: 'Event type not found or inactive.' });
    }

    const result = await calculateAvailableSlots({
      interviewerId: eventType.userId,
      eventTypeId,
      dateString: String(date),
      requestedTimezone: typeof timezone === 'string' ? timezone : undefined
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}
