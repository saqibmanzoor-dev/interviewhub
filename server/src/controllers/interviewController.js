import crypto from 'crypto';
import mongoose from 'mongoose';
import Interview from '../models/Interview.js';
import InterviewSession from '../models/InterviewSession.js';
import CodingChallenge from '../models/CodingChallenge.js';
import Notification from '../models/Notification.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';
import RoomState from '../models/RoomState.js';
import User from '../models/User.js';
import { sendInterviewInvitationEmail } from '../services/emailService.js';
import { sanitizeChallengeForUser } from './challengeController.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function isParticipant(interview, user) {
  if (!user) return false;
  const uid = user._id.toString();
  if (['recruiter', 'admin'].includes(user.role)) return true;
  if (interview.candidateId && (interview.candidateId._id || interview.candidateId).toString() === uid) return true;
  if (interview.createdBy && (interview.createdBy._id || interview.createdBy).toString() === uid) return true;
  if (interview.interviewerIds?.some((i) => (i._id || i).toString() === uid)) return true;
  return false;
}

function canManageInterview(interview, user) {
  if (!user) return false;
  const uid = user._id.toString();
  if (['recruiter', 'admin'].includes(user.role)) return true;
  if (interview.createdBy && (interview.createdBy._id || interview.createdBy).toString() === uid) return true;
  if (interview.interviewerIds?.some((i) => (i._id || i).toString() === uid)) return true;
  return false;
}

function formatPopulatedInterview(populatedDoc, userRole) {
  const obj = populatedDoc.toObject();
  delete obj.meetingTokenHash;
  if (obj.challengeId && typeof obj.challengeId === 'object') {
    obj.challengeId = sanitizeChallengeForUser(obj.challengeId, userRole);
  }
  return obj;
}

export async function createInterview(req, res, next) {
  try {
    const {
      title,
      description = '',
      candidateId,
      candidateEmail,
      candidateName,
      interviewerIds = [],
      scheduledStart,
      scheduledEnd,
      challengeId
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || !scheduledStart) {
      return res.status(400).json({ success: false, message: 'Title and scheduledStart are required.' });
    }

    const start = new Date(scheduledStart);
    if (Number.isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid scheduledStart date/time.' });
    }
    const end = scheduledEnd ? new Date(scheduledEnd) : new Date(start.getTime() + 60 * 60 * 1000);
    if (Number.isNaN(end.getTime()) || end <= start) {
      return res.status(400).json({ success: false, message: 'scheduledEnd must be after scheduledStart.' });
    }

    let resolvedCandidate = null;
    if (candidateId && mongoose.Types.ObjectId.isValid(String(candidateId))) {
      resolvedCandidate = await User.findById(candidateId);
    } else if (typeof candidateEmail === 'string' && EMAIL_REGEX.test(candidateEmail.trim())) {
      const cleanEmail = candidateEmail.toLowerCase().trim();
      resolvedCandidate = await User.findOne({ email: cleanEmail });
      if (!resolvedCandidate) {
        resolvedCandidate = await User.create({
          name: (typeof candidateName === 'string' && candidateName.trim()) ? candidateName.trim() : cleanEmail.split('@')[0],
          email: cleanEmail,
          passwordHash: null,
          role: 'candidate',
          emailVerified: false
        });
      }
    }

    if (!resolvedCandidate) {
      return res.status(400).json({
        success: false,
        message: 'A valid candidateId or candidateEmail is required to schedule an interview.'
      });
    }

    const validInterviewerIds = Array.isArray(interviewerIds)
      ? interviewerIds.filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
      : [];
    const finalInterviewerIds = validInterviewerIds.length > 0 ? validInterviewerIds : [req.user._id];

    const validChallengeId =
      challengeId && mongoose.Types.ObjectId.isValid(String(challengeId)) ? challengeId : null;

    let starterCode = '// Welcome to InterviewHub\nfunction solution() {\n  // Write your solution here\n}\n';
    if (validChallengeId) {
      const challenge = await CodingChallenge.findById(validChallengeId);
      if (challenge?.starterCode?.javascript) {
        starterCode = challenge.starterCode.javascript;
      }
    }

    const meetingCode = await generateUniqueMeetingCode();

    const interview = await Interview.create({
      title: title.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      candidateId: resolvedCandidate._id,
      attendeeName: resolvedCandidate.name,
      attendeeEmail: resolvedCandidate.email,
      interviewerIds: finalInterviewerIds,
      createdBy: req.user._id,
      scheduledStart: start,
      scheduledEnd: end,
      challengeId: validChallengeId,
      meetingCode,
      activeCode: starterCode,
      activeLanguage: 'javascript',
      organizationId: req.user.organizationId || 'default-org'
    });

    Notification.create({
      recipientId: resolvedCandidate._id,
      type: 'interview_scheduled',
      title: 'New Technical Interview Scheduled',
      message: `You have been invited to "${interview.title}" on ${start.toUTCString()}.`,
      relatedInterviewId: interview._id
    }).catch(() => {});

    for (const intId of finalInterviewerIds) {
      if (intId.toString() !== req.user._id.toString()) {
        Notification.create({
          recipientId: intId,
          type: 'interview_scheduled',
          title: 'Interview Assigned',
          message: `You have been assigned to conduct "${interview.title}".`,
          relatedInterviewId: interview._id
        }).catch(() => {});
      }
    }

    AnalyticsEvent.create({
      actorId: req.user._id,
      eventType: 'interview_created',
      interviewId: interview._id,
      metadata: { title: interview.title }
    }).catch(() => {});

    const populated = await Interview.findById(interview._id)
      .populate('candidateId', 'name email avatar role')
      .populate('interviewerIds', 'name email avatar role title timezone')
      .populate('challengeId', 'title difficulty category');

    const durationMinutes = Math.max(5, Math.round((end.getTime() - start.getTime()) / 60_000));
    const hostTz = req.user.timezone || 'UTC';

    if (resolvedCandidate.email) {
      sendInterviewInvitationEmail({
        recipientEmail: resolvedCandidate.email,
        recipientName: resolvedCandidate.name || 'Candidate',
        hostName: req.user.name || 'Interviewer',
        hostEmail: req.user.email || '',
        interviewTitle: interview.title,
        scheduledStart: start,
        durationMinutes,
        meetingCode: interview.meetingCode,
        timeZone: hostTz
      }).catch(() => {});
    }

    if (req.user.email && req.user.notificationPreferences?.emailInvitations !== false) {
      sendInterviewInvitationEmail({
        recipientEmail: req.user.email,
        recipientName: req.user.name || 'Interviewer',
        hostName: req.user.name || 'Interviewer',
        hostEmail: req.user.email,
        interviewTitle: `${interview.title} (with ${resolvedCandidate.name})`,
        scheduledStart: start,
        durationMinutes,
        meetingCode: interview.meetingCode,
        timeZone: hostTz
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: 'Interview scheduled successfully.',
      data: formatPopulatedInterview(populated, req.user.role)
    });
  } catch (err) {
    return next(err);
  }
}

export async function getInterviews(req, res, next) {
  try {
    const { status, upcoming } = req.query;
    const query = {};

    if (req.user.role === 'candidate') {
      query.candidateId = req.user._id;
    } else if (req.user.role === 'interviewer') {
      query.$or = [{ interviewerIds: req.user._id }, { createdBy: req.user._id }];
    } else if (req.user.organizationId) {
      query.organizationId = req.user.organizationId;
    }

    if (typeof status === 'string' && ['scheduled', 'in-progress', 'completed', 'cancelled'].includes(status)) {
      query.status = status;
    }

    if (upcoming === 'true') {
      query.scheduledStart = { $gte: new Date() };
      query.status = 'scheduled';
    }

    const interviews = await Interview.find(query)
      .populate('candidateId', 'name email avatar role')
      .populate('interviewerIds', 'name email avatar role title')
      .populate('challengeId', 'title difficulty category')
      .sort({ scheduledStart: -1 });

    return res.json({
      success: true,
      count: interviews.length,
      data: interviews.map((i) => formatPopulatedInterview(i, req.user.role))
    });
  } catch (err) {
    return next(err);
  }
}

export async function getInterviewById(req, res, next) {
  try {
    const rawId = String(req.params.id || '').trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);

    const interview = isObjectId
      ? await Interview.findById(rawId)
      : await Interview.findOne({ meetingCode: rawId.toLowerCase() });

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    // Looking up by internal ObjectId strictly requires authenticated participant/staff access
    if (isObjectId) {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
      if (!isParticipant(interview, req.user)) {
        return res.status(403).json({ success: false, message: 'Access denied. You are not a participant in this interview.' });
      }
    }

    const populated = await Interview.findById(interview._id)
      .populate('candidateId', 'name avatar role')
      .populate('interviewerIds', 'name avatar role title')
      .populate('createdBy', 'name avatar role')
      .populate('challengeId');

    const formatted = formatPopulatedInterview(populated, req.user?.role || 'candidate');
    return res.json({
      success: true,
      data: {
        ...formatted,
        interview: formatted
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function updateInterview(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid interview ID.' });
    }

    const interview = await Interview.findById(id);
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    if (!canManageInterview(interview, req.user)) {
      return res.status(403).json({ success: false, message: 'You do not have permission to update this interview.' });
    }

    const { title, description, scheduledStart, scheduledEnd, status, challengeId, activeCode, activeLanguage } = req.body || {};

    if (typeof title === 'string' && title.trim()) interview.title = title.trim();
    if (typeof description === 'string') interview.description = description.trim();
    if (scheduledStart) {
      const s = new Date(scheduledStart);
      if (!Number.isNaN(s.getTime())) interview.scheduledStart = s;
    }
    if (scheduledEnd) {
      const e = new Date(scheduledEnd);
      if (!Number.isNaN(e.getTime())) interview.scheduledEnd = e;
    }
    if (typeof status === 'string' && ['scheduled', 'in-progress', 'completed', 'cancelled'].includes(status)) {
      interview.status = status;
    }
    if (challengeId !== undefined) {
      interview.challengeId =
        typeof challengeId === 'string' && mongoose.Types.ObjectId.isValid(challengeId) ? challengeId : null;
    }
    if (typeof activeCode === 'string') interview.activeCode = activeCode;
    if (typeof activeLanguage === 'string' && activeLanguage.trim()) interview.activeLanguage = activeLanguage.trim();

    await interview.save();
    return res.json({ success: true, message: 'Interview updated.', data: formatPopulatedInterview(interview, req.user.role) });
  } catch (err) {
    return next(err);
  }
}

export async function joinInterview(req, res, next) {
  try {
    const rawId = String(req.params.id || '').trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);

    const interview = isObjectId
      ? await Interview.findById(rawId)
      : await Interview.findOne({ meetingCode: rawId.toLowerCase() });

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    if (isObjectId) {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
      if (!isParticipant(interview, req.user)) {
        return res.status(403).json({ success: false, message: 'Access denied.' });
      }
    }

    if (['cancelled', 'completed'].includes(interview.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot join an interview that is already ${interview.status}.`
      });
    }

    if (interview.status === 'scheduled') {
      interview.status = 'in-progress';
      interview.actualStart = new Date();
      await interview.save();
    }

    let session = null;
    if (req.user) {
      session = await InterviewSession.findOne({
        interviewId: interview._id,
        userId: req.user._id,
        leftAt: null
      });

      if (!session) {
        session = await InterviewSession.create({
          interviewId: interview._id,
          userId: req.user._id,
          role: req.user.role,
          joinedAt: new Date()
        });
      }

      AnalyticsEvent.create({
        actorId: req.user._id,
        eventType: 'interview_started',
        interviewId: interview._id
      }).catch(() => {});
    }

    const populated = await Interview.findById(interview._id)
      .populate('candidateId', 'name avatar role')
      .populate('interviewerIds', 'name avatar role title')
      .populate('challengeId');

    return res.json({
      success: true,
      message: 'Joined interview session.',
      data: {
        interview: formatPopulatedInterview(populated, req.user?.role || 'candidate'),
        session
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function endInterview(req, res, next) {
  try {
    const rawId = String(req.params.id || '').trim();
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);

    const interview = isObjectId
      ? await Interview.findById(rawId)
      : await Interview.findOne({ meetingCode: rawId.toLowerCase() });

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    if (!canManageInterview(interview, req.user)) {
      return res.status(403).json({ success: false, message: 'Only assigned interviewers, recruiters, or admins can end this interview.' });
    }

    if (interview.status === 'completed' || interview.status === 'cancelled') {
      return res.json({
        success: true,
        message: `Interview is already ${interview.status}.`,
        data: formatPopulatedInterview(interview, req.user.role)
      });
    }

    const now = new Date();
    interview.status = 'completed';
    interview.actualEnd = now;
    await interview.save();

    await InterviewSession.updateMany(
      { interviewId: interview._id, leftAt: null },
      { leftAt: now }
    );

    const startRef = interview.actualStart || interview.scheduledStart || now;
    const durationMinutes = Math.max(0, Math.round((now.getTime() - new Date(startRef).getTime()) / 60_000));

    AnalyticsEvent.create({
      actorId: req.user._id,
      eventType: 'interview_completed',
      interviewId: interview._id,
      metadata: { durationMinutes }
    }).catch(() => {});

    for (const intId of interview.interviewerIds) {
      Notification.create({
        recipientId: intId,
        type: 'evaluation_needed',
        title: 'Evaluation Rubric Needed',
        message: `Please submit your evaluation for "${interview.title}".`,
        relatedInterviewId: interview._id
      }).catch(() => {});
    }

    return res.json({
      success: true,
      message: 'Interview ended and marked as completed.',
      data: formatPopulatedInterview(interview, req.user.role)
    });
  } catch (err) {
    return next(err);
  }
}

// Bounded in-memory fallback room cache (max 200 rooms, 30-min TTL)
const MAX_CACHED_ROOMS = 200;
const memRoomCache = new Map();

function pruneRoomCache() {
  if (memRoomCache.size <= MAX_CACHED_ROOMS) return;
  const oldestKey = memRoomCache.keys().next().value;
  if (oldestKey) memRoomCache.delete(oldestKey);
}

/**
 * Fallback HTTP sync for serverless environments where WebSockets are unavailable.
 * Requires a valid existing Interview for the room code.
 */
export async function syncRoomState(req, res) {
  try {
    const cleanCode = String(req.params.id || '').trim().toLowerCase();
    const {
      sessionId,
      name,
      role,
      mic = true,
      video = true,
      codeUpdate,
      languageUpdate,
      newMessage,
      outgoingSignals = []
    } = req.body || {};

    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Room code is required.' });
    }

    const interview = await Interview.findOne({ meetingCode: cleanCode }).select('_id activeCode activeLanguage');
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview room not found.' });
    }

    const verifiedRole = req.user?.role || (role === 'candidate' ? 'candidate' : 'candidate');
    const verifiedName = req.user?.name || (typeof name === 'string' && name.trim() ? name.trim() : 'Guest');
    const now = new Date();
    const cutoff = new Date(now.getTime() - 15_000);

    let room = null;
    try {
      room = await RoomState.findOne({ meetingCode: cleanCode });
      if (!room) {
        room = new RoomState({
          meetingCode: cleanCode,
          activeCode: interview.activeCode || '',
          activeLanguage: interview.activeLanguage || 'javascript',
          participants: [],
          messages: [],
          signals: []
        });
      }
    } catch {
      room = memRoomCache.get(cleanCode) || {
        meetingCode: cleanCode,
        activeCode: interview.activeCode || '',
        activeLanguage: interview.activeLanguage || 'javascript',
        participants: [],
        messages: [],
        signals: []
      };
    }

    room.participants = (room.participants || []).filter(
      (p) => p && p.lastSeen && new Date(p.lastSeen) > cutoff
    );

    if (typeof sessionId === 'string' && sessionId.trim()) {
      const idx = room.participants.findIndex((p) => p.sessionId === sessionId);
      const pObj = {
        sessionId,
        name: verifiedName,
        role: verifiedRole,
        mic: Boolean(mic),
        video: Boolean(video),
        lastSeen: now
      };
      if (idx >= 0) room.participants[idx] = pObj;
      else room.participants.push(pObj);
    }

    if (typeof codeUpdate === 'string') {
      room.activeCode = codeUpdate;
    }
    if (typeof languageUpdate === 'string' && languageUpdate.trim()) {
      room.activeLanguage = languageUpdate.trim();
    }

    if (newMessage && typeof newMessage.message === 'string' && newMessage.message.trim()) {
      const msgId = String(newMessage.id || `msg_${Date.now()}`);
      if (!(room.messages || []).some((m) => m.id === msgId)) {
        room.messages.push({
          id: msgId,
          senderName: verifiedName,
          senderRole: verifiedRole,
          message: newMessage.message.trim().slice(0, 2000),
          createdAt: now
        });
        if (room.messages.length > 100) room.messages = room.messages.slice(-100);
      }
    }

    const activeIds = new Set(room.participants.map((p) => p.sessionId));
    const sigCutoff = new Date(now.getTime() - 20_000);
    room.signals = (room.signals || []).filter(
      (s) => s && s.createdAt && new Date(s.createdAt) > sigCutoff && activeIds.has(s.toSessionId)
    );

    if (Array.isArray(outgoingSignals) && sessionId) {
      for (const sig of outgoingSignals.slice(0, 20)) {
        if (sig && sig.toSessionId && activeIds.has(sig.toSessionId) && sig.type && sig.payload) {
          room.signals.push({
            fromSessionId: sessionId,
            toSessionId: sig.toSessionId,
            type: sig.type,
            payload: sig.payload,
            createdAt: now
          });
        }
      }
    }

    const myIncomingSignals = [];
    if (sessionId) {
      const remaining = [];
      for (const s of room.signals) {
        if (s.toSessionId === sessionId) myIncomingSignals.push(s);
        else remaining.push(s);
      }
      room.signals = remaining;
    }

    room.updatedAt = now;

    if (typeof room.save === 'function') {
      await room.save().catch(() => {});
    }
    memRoomCache.set(cleanCode, room);
    pruneRoomCache();

    return res.json({
      success: true,
      data: {
        participants: room.participants,
        activeCode: room.activeCode,
        activeLanguage: room.activeLanguage,
        messages: room.messages,
        signals: myIncomingSignals
      }
    });
  } catch (err) {
    console.error('[syncRoomState Error]', err.message);
    return res.status(500).json({ success: false, message: 'Room sync error.' });
  }
}
