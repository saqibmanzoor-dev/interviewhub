import mongoose from 'mongoose';
import EventType from '../models/EventType.js';
import User from '../models/User.js';

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function parseBoundedInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(Math.round(num), min), max);
}

export async function getEventTypes(req, res, next) {
  try {
    const eventTypes = await EventType.find({ userId: req.user._id })
      .populate('challengeId', 'title difficulty category')
      .sort({ createdAt: -1 });

    return res.json({ success: true, count: eventTypes.length, data: eventTypes });
  } catch (err) {
    return next(err);
  }
}

export async function createEventType(req, res, next) {
  try {
    const {
      title,
      slug,
      description,
      duration = 45,
      color,
      locationType,
      bookingQuestions = [],
      bufferBefore = 10,
      bufferAfter = 10,
      minimumNoticeHours = 4,
      maxBookingHorizonDays = 30,
      slotIntervalMinutes = 30,
      dailyLimit = 6,
      cancellationPolicy,
      challengeId
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Event type title is required.' });
    }

    const baseSlug = slugify(slug || title) || 'session';
    let finalSlug = baseSlug;
    let counter = 1;
    while (await EventType.findOne({ userId: req.user._id, slug: finalSlug })) {
      finalSlug = `${baseSlug}-${counter++}`;
    }

    const resolvedChallengeId =
      typeof challengeId === 'string' && mongoose.Types.ObjectId.isValid(challengeId)
        ? challengeId
        : null;

    const eventType = await EventType.create({
      userId: req.user._id,
      title: title.trim(),
      slug: finalSlug,
      description: typeof description === 'string' ? description.trim() : '',
      duration: parseBoundedInt(duration, 45, 5, 480),
      color: typeof color === 'string' && color.trim() ? color.trim() : '#3B82F6',
      locationType: typeof locationType === 'string' ? locationType : 'interviewhub_video',
      bookingQuestions: Array.isArray(bookingQuestions) ? bookingQuestions : [],
      bufferBefore: parseBoundedInt(bufferBefore, 10, 0, 240),
      bufferAfter: parseBoundedInt(bufferAfter, 10, 0, 240),
      minimumNoticeHours: parseBoundedInt(minimumNoticeHours, 4, 0, 720),
      maxBookingHorizonDays: parseBoundedInt(maxBookingHorizonDays, 30, 1, 365),
      slotIntervalMinutes: parseBoundedInt(slotIntervalMinutes, 30, 5, 240),
      dailyLimit: parseBoundedInt(dailyLimit, 6, 0, 50),
      cancellationPolicy:
        typeof cancellationPolicy === 'string' && cancellationPolicy.trim()
          ? cancellationPolicy.trim()
          : 'Notice at least 2 hours in advance',
      challengeId: resolvedChallengeId
    });

    return res.status(201).json({ success: true, message: 'Event type created successfully.', data: eventType });
  } catch (err) {
    return next(err);
  }
}

export async function updateEventType(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event type ID.' });
    }

    const eventType = await EventType.findOne({ _id: id, userId: req.user._id });
    if (!eventType) {
      return res.status(404).json({ success: false, message: 'Event type not found or access denied.' });
    }

    const body = req.body || {};
    if (typeof body.title === 'string' && body.title.trim()) eventType.title = body.title.trim();
    if (typeof body.description === 'string') eventType.description = body.description.trim();
    if (typeof body.color === 'string' && body.color.trim()) eventType.color = body.color.trim();
    if (typeof body.locationType === 'string') eventType.locationType = body.locationType;
    if (typeof body.isActive === 'boolean') eventType.isActive = body.isActive;
    if (Array.isArray(body.bookingQuestions)) eventType.bookingQuestions = body.bookingQuestions;
    if (typeof body.cancellationPolicy === 'string') eventType.cancellationPolicy = body.cancellationPolicy.trim();

    if (body.duration !== undefined) eventType.duration = parseBoundedInt(body.duration, eventType.duration, 5, 480);
    if (body.bufferBefore !== undefined) eventType.bufferBefore = parseBoundedInt(body.bufferBefore, eventType.bufferBefore, 0, 240);
    if (body.bufferAfter !== undefined) eventType.bufferAfter = parseBoundedInt(body.bufferAfter, eventType.bufferAfter, 0, 240);
    if (body.minimumNoticeHours !== undefined) eventType.minimumNoticeHours = parseBoundedInt(body.minimumNoticeHours, eventType.minimumNoticeHours, 0, 720);
    if (body.maxBookingHorizonDays !== undefined) eventType.maxBookingHorizonDays = parseBoundedInt(body.maxBookingHorizonDays, eventType.maxBookingHorizonDays, 1, 365);
    if (body.slotIntervalMinutes !== undefined) eventType.slotIntervalMinutes = parseBoundedInt(body.slotIntervalMinutes, eventType.slotIntervalMinutes, 5, 240);
    if (body.dailyLimit !== undefined) eventType.dailyLimit = parseBoundedInt(body.dailyLimit, eventType.dailyLimit, 0, 50);

    if (body.challengeId !== undefined) {
      eventType.challengeId =
        typeof body.challengeId === 'string' && mongoose.Types.ObjectId.isValid(body.challengeId)
          ? body.challengeId
          : null;
    }

    if (typeof body.slug === 'string' && body.slug.trim()) {
      const nextSlug = slugify(body.slug);
      if (nextSlug && nextSlug !== eventType.slug) {
        const collision = await EventType.findOne({
          userId: req.user._id,
          slug: nextSlug,
          _id: { $ne: eventType._id }
        });
        if (collision) {
          return res.status(409).json({ success: false, message: 'You already have an event type with that slug.' });
        }
        eventType.slug = nextSlug;
      }
    }

    await eventType.save();
    return res.json({ success: true, message: 'Event type updated successfully.', data: eventType });
  } catch (err) {
    return next(err);
  }
}

export async function deleteEventType(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event type ID.' });
    }

    const eventType = await EventType.findOneAndDelete({ _id: id, userId: req.user._id });
    if (!eventType) {
      return res.status(404).json({ success: false, message: 'Event type not found.' });
    }

    return res.json({ success: true, message: 'Event type deleted successfully.' });
  } catch (err) {
    return next(err);
  }
}

export async function getPublicEventType(req, res, next) {
  try {
    const { slug, username } = req.params;
    const cleanSlug = String(slug || '').toLowerCase().trim();
    const query = { slug: cleanSlug, isActive: true };

    if (username) {
      const cleanUser = String(username).toLowerCase().trim();
      const user = await User.findOne({
        $or: [{ bookingSlug: cleanUser }, { email: cleanUser }]
      });

      if (!user) {
        return res.status(404).json({ success: false, message: 'Interviewer profile not found.' });
      }
      query.userId = user._id;
    }

    const eventType = await EventType.findOne(query)
      .populate('userId', 'name avatar title bio timezone bookingSlug')
      .populate('challengeId', 'title difficulty category');

    if (!eventType) {
      return res.status(404).json({
        success: false,
        message: 'Interview booking page not found or is currently inactive.'
      });
    }

    return res.json({ success: true, data: eventType });
  } catch (err) {
    return next(err);
  }
}
