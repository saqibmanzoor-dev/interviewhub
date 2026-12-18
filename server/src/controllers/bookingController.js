import crypto from 'crypto';
import mongoose from 'mongoose';
import EventType from '../models/EventType.js';
import Interview from '../models/Interview.js';
import User from '../models/User.js';
import TimeOff from '../models/TimeOff.js';
import CodingChallenge from '../models/CodingChallenge.js';
import Notification from '../models/Notification.js';
import AuditLog from '../models/AuditLog.js';
import {
  sendBookingConfirmationEmail,
  sendRescheduleEmail,
  sendCancellationEmail
} from '../services/emailService.js';
import { getSafeClientUrl } from '../utils/security.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Per-interviewer in-process mutex prevents TOCTOU double-booking races on standalone MongoDB
const hostBookingLocks = new Map();

async function withHostLock(hostId, fn) {
  const key = String(hostId);
  const prev = hostBookingLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  hostBookingLocks.set(key, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (hostBookingLocks.get(key) === chained) {
      hostBookingLocks.delete(key);
    }
  }
}

function generateMeetingCode() {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(10);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 3).join('')}-${chars.slice(3, 7).join('')}-${chars.slice(7, 10).join('')}`;
}

async function generateUniqueMeetingCode() {
  for (let i = 0; i < 8; i++) {
    const code = generateMeetingCode();
    const exists = await Interview.exists({ meetingCode: code });
    if (!exists) return code;
  }
  return `${generateMeetingCode()}-${crypto.randomBytes(2).toString('hex')}`;
}

function verifyManageToken(providedToken, storedHash) {
  if (!storedHash) return true;
  if (typeof providedToken !== 'string' || !providedToken.trim()) return false;
  const candidateHash = crypto.createHash('sha256').update(providedToken.trim()).digest('hex');
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function isBookingAuthorized(req, interview, providedToken) {
  if (verifyManageToken(providedToken, interview.meetingTokenHash)) {
    return true;
  }
  if (!req.user) return false;
  const uid = req.user._id.toString();
  if (['recruiter', 'admin'].includes(req.user.role)) return true;
  if (interview.candidateId && (interview.candidateId._id || interview.candidateId).toString() === uid) return true;
  if (interview.createdBy && interview.createdBy.toString() === uid) return true;
  if (interview.interviewerIds?.some((h) => (h._id || h).toString() === uid)) return true;
  return false;
}

function sanitizePublicBooking(interviewDoc, includeManageDetails = false) {
  const obj = typeof interviewDoc.toObject === 'function' ? interviewDoc.toObject() : { ...interviewDoc };
  delete obj.meetingTokenHash;
  if (!includeManageDetails) {
    delete obj.attendeeNotes;
    delete obj.bookingAnswers;
  }
  return obj;
}

export async function createPublicBooking(req, res, next) {
  try {
    const {
      eventTypeId,
      slotStart,
      candidateName,
      candidateEmail,
      attendeeNotes = '',
      bookingAnswers = []
    } = req.body || {};

    if (
      !eventTypeId ||
      !mongoose.Types.ObjectId.isValid(String(eventTypeId)) ||
      typeof slotStart !== 'string' ||
      typeof candidateEmail !== 'string' ||
      typeof candidateName !== 'string' ||
      !candidateName.trim() ||
      !EMAIL_REGEX.test(candidateEmail.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please provide valid eventTypeId, slotStart, candidateName, and candidateEmail.'
      });
    }

    const eventType = await EventType.findById(eventTypeId).populate('userId');
    if (!eventType || !eventType.isActive) {
      return res.status(404).json({ success: false, message: 'This event type is no longer active.' });
    }

    const host = eventType.userId;
    if (!host) {
      return res.status(404).json({ success: false, message: 'Interviewer host not found for this event type.' });
    }

    const start = new Date(slotStart);
    if (Number.isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid slotStart date/time.' });
    }

    const now = new Date();
    if (start <= now) {
      return res.status(400).json({ success: false, message: 'Cannot book a time slot in the past.' });
    }

    const durationMins = Math.max(5, Number(eventType.duration ?? 45));
    const end = new Date(start.getTime() + durationMins * 60_000);
    const maxHorizonMs = Math.max(1, Number(eventType.maxBookingHorizonDays ?? 30)) * 24 * 60 * 60 * 1000;
    if (start.getTime() > now.getTime() + maxHorizonMs) {
      return res.status(400).json({ success: false, message: 'Requested slot exceeds the booking horizon.' });
    }

    const bufferBeforeMs = Math.max(0, Number(eventType.bufferBefore ?? 0)) * 60_000;
    const bufferAfterMs = Math.max(0, Number(eventType.bufferAfter ?? 0)) * 60_000;
    const protectedStart = new Date(start.getTime() - bufferBeforeMs);
    const protectedEnd = new Date(end.getTime() + bufferAfterMs);

    const timeOff = await TimeOff.findOne({
      userId: host._id,
      startDate: { $lte: end },
      endDate: { $gte: start }
    });
    if (timeOff) {
      return res.status(409).json({
        success: false,
        message: 'This time slot is unavailable due to interviewer time off.'
      });
    }

    const cleanEmail = candidateEmail.toLowerCase().trim();
    const cleanName = candidateName.trim();

    let starterCode = '// Welcome to your InterviewHub Technical Interview\nfunction solution() {\n  return true;\n}\n';
    if (eventType.challengeId) {
      const challenge = await CodingChallenge.findById(eventType.challengeId);
      if (challenge?.starterCode?.javascript) {
        starterCode = challenge.starterCode.javascript;
      }
    }

    const result = await withHostLock(host._id, async () => {
      const conflictingBooking = await Interview.findOne({
        interviewerIds: host._id,
        status: { $in: ['scheduled', 'in-progress'] },
        scheduledStart: { $lt: protectedEnd },
        scheduledEnd: { $gt: protectedStart }
      });

      if (conflictingBooking) {
        return { conflict: true };
      }

      const dailyLimit = Number(eventType.dailyLimit ?? 0);
      if (dailyLimit > 0) {
        const dayStart = new Date(start);
        dayStart.setUTCHours(0, 0, 0, 0);
        const dayEnd = new Date(start);
        dayEnd.setUTCHours(23, 59, 59, 999);
        const dayCount = await Interview.countDocuments({
          interviewerIds: host._id,
          status: { $in: ['scheduled', 'in-progress'] },
          scheduledStart: { $gte: dayStart, $lte: dayEnd }
        });
        if (dayCount >= dailyLimit) {
          return { limitReached: true };
        }
      }

      let candidate = await User.findOne({ email: cleanEmail });
      if (!candidate) {
        candidate = await User.create({
          name: cleanName,
          email: cleanEmail,
          passwordHash: null,
          role: 'candidate',
          emailVerified: false
        });
      }

      const meetingCode = await generateUniqueMeetingCode();
      const manageToken = crypto.randomBytes(24).toString('hex');
      const meetingTokenHash = crypto.createHash('sha256').update(manageToken).digest('hex');
      const icsUID = `ih-${meetingCode}-${Date.now()}@interviewhub.io`;

      const interview = await Interview.create({
        title: eventType.title,
        description: eventType.description || '',
        candidateId: candidate._id,
        interviewerIds: [host._id],
        eventTypeId: eventType._id,
        createdBy: host._id,
        scheduledStart: start,
        scheduledEnd: end,
        status: 'scheduled',
        meetingCode,
        meetingTokenHash,
        challengeId: eventType.challengeId || null,
        activeCode: starterCode,
        activeLanguage: 'javascript',
        attendeeName: cleanName,
        attendeeEmail: cleanEmail,
        attendeeNotes: typeof attendeeNotes === 'string' ? attendeeNotes : '',
        bookingAnswers: Array.isArray(bookingAnswers) ? bookingAnswers : [],
        icsUID,
        organizationId: host.organizationId || 'default-org'
      });

      return { interview, manageToken };
    });

    if (result.conflict) {
      return res.status(409).json({
        success: false,
        message: 'This time slot was claimed just now or is no longer available. Please select another slot.'
      });
    }
    if (result.limitReached) {
      return res.status(409).json({
        success: false,
        message: 'The interviewer has reached their daily booking limit for this date.'
      });
    }

    const { interview, manageToken } = result;
    const hostTz = host.timezone || 'UTC';

    Notification.create({
      recipientId: host._id,
      type: 'interview_scheduled',
      title: 'New Booking Confirmed',
      message: `${cleanName} booked "${eventType.title}" for ${start.toUTCString()}.`,
      relatedInterviewId: interview._id
    }).catch(() => {});

    AuditLog.create({
      action: 'booking.created',
      resourceType: 'Interview',
      resourceId: interview._id.toString(),
      details: { eventType: eventType.slug, candidateEmail: cleanEmail, meetingCode: interview.meetingCode }
    }).catch(() => {});

    const clientUrl = getSafeClientUrl(req);
    const bookingEmailTasks = [];
    const emailedSet = new Set();

    const queueBookingEmail = ({ email, name, titleText, timeZone }) => {
      const clean = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!clean || emailedSet.has(clean)) return;
      emailedSet.add(clean);
      bookingEmailTasks.push(
        sendBookingConfirmationEmail({
          recipientEmail: clean,
          recipientName: name || 'Participant',
          hostName: host.name,
          hostEmail: host.email,
          eventTitle: titleText,
          scheduledStart: start,
          scheduledEnd: end,
          durationMinutes: durationMins,
          meetingCode: interview.meetingCode,
          manageToken,
          timeZone: timeZone || hostTz,
          clientUrl
        })
      );
    };

    queueBookingEmail({
      email: cleanEmail,
      name: cleanName,
      titleText: eventType.title,
      timeZone: hostTz
    });

    if (host.email && host.notificationPreferences?.emailInvitations !== false) {
      queueBookingEmail({
        email: host.email,
        name: host.name,
        titleText: `${eventType.title} (with ${cleanName})`,
        timeZone: hostTz
      });
    }

    const orgRecruiters = await User.find({
      role: 'recruiter',
      organizationId: host.organizationId || 'default-org'
    })
      .select('name email timezone notificationPreferences')
      .lean()
      .catch(() => []);

    for (const recruiter of orgRecruiters) {
      if (recruiter?.email && recruiter.notificationPreferences?.emailInvitations !== false) {
        queueBookingEmail({
          email: recruiter.email,
          name: recruiter.name || 'Recruiter',
          titleText: `New Booking: ${eventType.title} (${cleanName} with ${host.name})`,
          timeZone: recruiter.timezone || hostTz
        });
      }
    }

    await Promise.allSettled(bookingEmailTasks);

    return res.status(201).json({
      success: true,
      message: 'Interview booked successfully! Confirmation email with calendar invite dispatched.',
      data: {
        interview: sanitizePublicBooking(interview, true),
        meetingCode: interview.meetingCode,
        manageToken,
        host: {
          name: host.name,
          title: host.title,
          avatar: host.avatar,
          timezone: hostTz
        }
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function getBookingByCode(req, res, next) {
  try {
    const code = String(req.params.code || '').trim().toLowerCase();
    const interview = await Interview.findOne({ meetingCode: code })
      .populate('interviewerIds', 'name avatar title bio timezone')
      .populate('candidateId', 'name avatar')
      .populate('eventTypeId', 'title slug duration color bufferBefore bufferAfter cancellationPolicy')
      .populate('challengeId', 'title difficulty category');

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview booking not found.' });
    }

    const token = req.query.token || req.headers['x-booking-token'];
    const canSeeDetails = isBookingAuthorized(req, interview, token);

    return res.json({
      success: true,
      data: sanitizePublicBooking(interview, canSeeDetails)
    });
  } catch (err) {
    return next(err);
  }
}

export async function rescheduleBooking(req, res, next) {
  try {
    const code = String(req.params.code || '').trim().toLowerCase();
    const { newSlotStart, reason = '', token } = req.body || {};

    if (typeof newSlotStart !== 'string' || !newSlotStart) {
      return res.status(400).json({ success: false, message: 'New slot start time is required.' });
    }

    const interview = await Interview.findOne({ meetingCode: code })
      .populate('interviewerIds')
      .populate('candidateId', 'name email')
      .populate('eventTypeId');

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview booking not found.' });
    }

    const providedToken = token || req.query.token || req.headers['x-booking-token'];
    if (!isBookingAuthorized(req, interview, providedToken)) {
      return res.status(403).json({
        success: false,
        message: 'Valid booking management token or participant login is required to reschedule.'
      });
    }

    if (['cancelled', 'completed', 'in-progress'].includes(interview.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot reschedule an interview with status "${interview.status}".`
      });
    }

    const host = interview.interviewerIds?.[0];
    if (!host) {
      return res.status(400).json({ success: false, message: 'No interviewer assigned to this booking.' });
    }

    const start = new Date(newSlotStart);
    if (Number.isNaN(start.getTime()) || start <= new Date()) {
      return res.status(400).json({ success: false, message: 'New slot start time must be a valid future date.' });
    }

    const existingDurationMs =
      interview.scheduledEnd && interview.scheduledStart
        ? Math.max(5 * 60_000, new Date(interview.scheduledEnd).getTime() - new Date(interview.scheduledStart).getTime())
        : 45 * 60_000;
    const durationMs = interview.eventTypeId?.duration
      ? Math.max(5, Number(interview.eventTypeId.duration)) * 60_000
      : existingDurationMs;
    const end = new Date(start.getTime() + durationMs);

    const bufferBeforeMs = Math.max(0, Number(interview.eventTypeId?.bufferBefore ?? 0)) * 60_000;
    const bufferAfterMs = Math.max(0, Number(interview.eventTypeId?.bufferAfter ?? 0)) * 60_000;
    const protectedStart = new Date(start.getTime() - bufferBeforeMs);
    const protectedEnd = new Date(end.getTime() + bufferAfterMs);

    const timeOff = await TimeOff.findOne({
      userId: host._id,
      startDate: { $lte: end },
      endDate: { $gte: start }
    });
    if (timeOff) {
      return res.status(409).json({ success: false, message: 'Interviewer is on time off for the requested slot.' });
    }

    const updated = await withHostLock(host._id, async () => {
      const conflict = await Interview.findOne({
        _id: { $ne: interview._id },
        interviewerIds: host._id,
        status: { $in: ['scheduled', 'in-progress'] },
        scheduledStart: { $lt: protectedEnd },
        scheduledEnd: { $gt: protectedStart }
      });
      if (conflict) return null;

      interview.rescheduleHistory.push({
        previousStart: interview.scheduledStart,
        previousEnd: interview.scheduledEnd,
        rescheduledAt: new Date(),
        reason: typeof reason === 'string' ? reason.trim() : ''
      });
      interview.scheduledStart = start;
      interview.scheduledEnd = end;
      interview.remindersSent = [];
      interview.status = 'scheduled';
      await interview.save();
      return interview;
    });

    if (!updated) {
      return res.status(409).json({
        success: false,
        message: 'The requested new slot conflicts with an existing appointment. Please choose another.'
      });
    }

    const candidateEmail = interview.attendeeEmail || interview.candidateId?.email;
    const candidateName = interview.attendeeName || interview.candidateId?.name || 'Candidate';
    const hostTz = host.timezone || 'UTC';

    const clientUrl = getSafeClientUrl(req);
    const rescheduleEmailTasks = [];
    if (candidateEmail) {
      rescheduleEmailTasks.push(
        sendRescheduleEmail({
          recipientEmail: candidateEmail,
          recipientName: candidateName,
          hostName: host.name,
          eventTitle: interview.title,
          newStart: start,
          meetingCode: interview.meetingCode,
          timeZone: hostTz,
          clientUrl
        })
      );
    }

    if (host.email && host.email.toLowerCase() !== candidateEmail?.toLowerCase()) {
      rescheduleEmailTasks.push(
        sendRescheduleEmail({
          recipientEmail: host.email,
          recipientName: host.name,
          hostName: host.name,
          eventTitle: `Rescheduled: ${interview.title}`,
          newStart: start,
          meetingCode: interview.meetingCode,
          timeZone: hostTz,
          clientUrl
        })
      );
    }

    if (rescheduleEmailTasks.length > 0) {
      await Promise.allSettled(rescheduleEmailTasks);
    }

    AuditLog.create({
      actorId: req.user?._id,
      action: 'booking.rescheduled',
      resourceType: 'Interview',
      resourceId: interview._id.toString(),
      details: { meetingCode: code, newStart: start, reason }
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'Interview successfully rescheduled.',
      data: sanitizePublicBooking(interview, true)
    });
  } catch (err) {
    return next(err);
  }
}

export async function cancelBooking(req, res, next) {
  try {
    const code = String(req.params.code || '').trim().toLowerCase();
    const { reason = '', token } = req.body || {};

    const interview = await Interview.findOne({ meetingCode: code })
      .populate('interviewerIds')
      .populate('candidateId', 'name email');

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview booking not found.' });
    }

    const providedToken = token || req.query.token || req.headers['x-booking-token'];
    if (!isBookingAuthorized(req, interview, providedToken)) {
      return res.status(403).json({
        success: false,
        message: 'Valid booking management token or participant login is required to cancel.'
      });
    }

    if (interview.status === 'completed') {
      return res.status(400).json({ success: false, message: 'Cannot cancel a completed interview.' });
    }
    if (interview.status === 'cancelled') {
      return res.json({
        success: true,
        message: 'Interview is already cancelled.',
        data: sanitizePublicBooking(interview, true)
      });
    }

    interview.status = 'cancelled';
    interview.cancellationReason = typeof reason === 'string' ? reason.trim() : '';
    await interview.save();

    const host = interview.interviewerIds?.[0];
    const candidateEmail = interview.attendeeEmail || interview.candidateId?.email;
    const candidateName = interview.attendeeName || interview.candidateId?.name || 'Candidate';
    const hostTz = host?.timezone || 'UTC';

    const cancelEmailTasks = [];
    if (candidateEmail) {
      cancelEmailTasks.push(
        sendCancellationEmail({
          recipientEmail: candidateEmail,
          recipientName: candidateName,
          hostName: host?.name || 'Interviewer',
          eventTitle: interview.title,
          scheduledStart: interview.scheduledStart,
          reason: interview.cancellationReason,
          timeZone: hostTz
        })
      );
    }

    if (host?.email && host.email.toLowerCase() !== candidateEmail?.toLowerCase()) {
      cancelEmailTasks.push(
        sendCancellationEmail({
          recipientEmail: host.email,
          recipientName: host.name,
          hostName: host.name,
          eventTitle: `Cancelled: ${interview.title}`,
          scheduledStart: interview.scheduledStart,
          reason: interview.cancellationReason,
          timeZone: hostTz
        })
      );
    }

    if (cancelEmailTasks.length > 0) {
      await Promise.allSettled(cancelEmailTasks);
    }

    AuditLog.create({
      actorId: req.user?._id,
      action: 'booking.cancelled',
      resourceType: 'Interview',
      resourceId: interview._id.toString(),
      details: { meetingCode: code, reason: interview.cancellationReason }
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'Interview has been cancelled and slot released.',
      data: sanitizePublicBooking(interview, true)
    });
  } catch (err) {
    return next(err);
  }
}
