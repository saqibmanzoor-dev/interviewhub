import crypto from 'crypto';
import mongoose from 'mongoose';
import Interview from '../models/Interview.js';
import InterviewSession from '../models/InterviewSession.js';
import CodingChallenge from '../models/CodingChallenge.js';
import Notification from '../models/Notification.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';
import RoomState from '../models/RoomState.js';
import ChatMessage from '../models/ChatMessage.js';
import User from '../models/User.js';
import { sendInterviewInvitationEmail, sendMeetingStartedEmail } from '../services/emailService.js';
import { getSafeClientUrl } from '../utils/security.js';
import { sanitizeChallengeForUser } from './challengeController.js';

function summarizeEmailResults(settled) {
  const summary = { sent: 0, simulated: 0, failed: 0 };
  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value?.success) {
      if (item.value.simulated) summary.simulated += 1;
      else summary.sent += 1;
    } else {
      summary.failed += 1;
    }
  }
  return summary;
}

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
    const clientUrl = getSafeClientUrl(req);
    const emailTasks = [];
    const emailedSet = new Set();

    const queueInvite = ({ email, name, titleText, timeZone }) => {
      const clean = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (!clean || emailedSet.has(clean)) return;
      emailedSet.add(clean);
      emailTasks.push(
        sendInterviewInvitationEmail({
          recipientEmail: clean,
          recipientName: name || 'Participant',
          hostName: req.user.name || 'Interviewer',
          hostEmail: req.user.email || '',
          interviewTitle: titleText,
          scheduledStart: start,
          durationMinutes,
          meetingCode: interview.meetingCode,
          timeZone: timeZone || hostTz,
          clientUrl
        })
      );
    };

    if (resolvedCandidate.email) {
      queueInvite({
        email: resolvedCandidate.email,
        name: resolvedCandidate.name || 'Candidate',
        titleText: interview.title,
        timeZone: hostTz
      });
    }

    if (req.user.email && req.user.notificationPreferences?.emailInvitations !== false) {
      queueInvite({
        email: req.user.email,
        name: req.user.name || 'Interviewer',
        titleText: `${interview.title} (with ${resolvedCandidate.name})`,
        timeZone: hostTz
      });
    }

    for (const interviewer of populated.interviewerIds || []) {
      if (interviewer?.email && interviewer.notificationPreferences?.emailInvitations !== false) {
        queueInvite({
          email: interviewer.email,
          name: interviewer.name || 'Interviewer',
          titleText: `${interview.title} (with ${resolvedCandidate.name})`,
          timeZone: interviewer.timezone || hostTz
        });
      }
    }

    const orgRecruiters = await User.find({
      role: 'recruiter',
      organizationId: interview.organizationId || 'default-org'
    })
      .select('name email timezone notificationPreferences')
      .lean()
      .catch(() => []);

    for (const recruiter of orgRecruiters) {
      if (recruiter?.email && recruiter.notificationPreferences?.emailInvitations !== false) {
        queueInvite({
          email: recruiter.email,
          name: recruiter.name || 'Recruiter',
          titleText: `${interview.title} (with ${resolvedCandidate.name})`,
          timeZone: recruiter.timezone || hostTz
        });
      }
    }

    const emailResults = await Promise.allSettled(emailTasks);
    const emailDelivery = summarizeEmailResults(emailResults);

    return res.status(201).json({
      success: true,
      message: 'Interview scheduled successfully.',
      data: formatPopulatedInterview(populated, req.user.role),
      emailDelivery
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
      const joinedInterviewIds = await InterviewSession.distinct('interviewId', {
        participantIds: req.user._id
      });
      const candidateClauses = [{ candidateId: req.user._id }];
      if (typeof req.user.email === 'string' && req.user.email.trim()) {
        candidateClauses.push({ attendeeEmail: req.user.email.toLowerCase().trim() });
      }
      if (joinedInterviewIds.length > 0) {
        candidateClauses.push({ _id: { $in: joinedInterviewIds } });
      }
      query.$or = candidateClauses;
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

// Short-lived cache for dynamic TURN credentials fetched from Metered API
let cachedMeteredIce = { servers: null, expiresAt: 0 };

const DEFAULT_STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

/**
 * Returns WebRTC ICE (STUN + TURN) servers for the interview room.
 * Supports:
 * 1) Dynamic Metered TURN API via METERED_DOMAIN + METERED_API_KEY (recommended on Vercel)
 * 2) Static TURN credentials via TURN_URL + TURN_USERNAME + TURN_CREDENTIAL
 * 3) Public STUN + OpenRelay fallback when no custom TURN env vars are configured
 */
export async function getIceServers(_req, res) {
  try {
    const servers = [...DEFAULT_STUN_SERVERS];
    let turnConfigured = false;

    const meteredDomain = process.env.METERED_DOMAIN?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const meteredApiKey = process.env.METERED_API_KEY?.trim();

    if (meteredDomain && meteredApiKey) {
      if (cachedMeteredIce.servers && Date.now() < cachedMeteredIce.expiresAt) {
        servers.push(...cachedMeteredIce.servers);
        turnConfigured = true;
      } else {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4000);
          const resp = await fetch(
            `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (resp.ok) {
            const list = await resp.json();
            if (Array.isArray(list) && list.length > 0) {
              cachedMeteredIce = { servers: list, expiresAt: Date.now() + 5 * 60_000 };
              servers.push(...list);
              turnConfigured = true;
            }
          }
        } catch (err) {
          console.warn('[ICE] Failed to fetch Metered TURN credentials:', err.message);
        }
      }
    }

    const staticTurnUrl = process.env.TURN_URL?.trim();
    if (!turnConfigured && staticTurnUrl) {
      const turnConfig = {
        urls: staticTurnUrl.split(',').map((u) => u.trim()).filter(Boolean)
      };
      if (process.env.TURN_USERNAME?.trim()) turnConfig.username = process.env.TURN_USERNAME.trim();
      if (process.env.TURN_CREDENTIAL?.trim()) turnConfig.credential = process.env.TURN_CREDENTIAL.trim();
      if (turnConfig.urls.length > 0) {
        servers.push(turnConfig);
        turnConfigured = true;
      }
    }

    if (!turnConfigured) {
      servers.push({
        urls: [
          'turn:openrelay.metered.ca:80',
          'turn:openrelay.metered.ca:443',
          'turn:openrelay.metered.ca:443?transport=tcp'
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject'
      });
    }

    return res.json({
      success: true,
      data: {
        iceServers: servers,
        turnConfigured
      }
    });
  } catch (err) {
    console.error('[getIceServers Error]', err.message);
    return res.json({
      success: true,
      data: {
        iceServers: DEFAULT_STUN_SERVERS,
        turnConfigured: false
      }
    });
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

    const startedInterview = await Interview.findOneAndUpdate(
      { _id: interview._id, status: 'scheduled' },
      { $set: { status: 'in-progress', actualStart: new Date() } },
      { new: true }
    );

    if (startedInterview) {
      interview.status = startedInterview.status;
      interview.actualStart = startedInterview.actualStart;
    }

    let session = null;
    if (req.user) {
      const joinEvent = {
        eventType: 'join',
        userId: req.user._id,
        timestamp: new Date(),
        metadata: { role: req.user.role }
      };

      session = await InterviewSession.findOneAndUpdate(
        { interviewId: interview._id, sessionStatus: 'active' },
        {
          $addToSet: { participantIds: req.user._id },
          $push: { connectionEvents: joinEvent }
        },
        { new: true }
      );

      if (!session) {
        session = await InterviewSession.create({
          interviewId: interview._id,
          participantIds: [req.user._id],
          startedAt: new Date(),
          sessionStatus: 'active',
          connectionEvents: [joinEvent]
        });
      }

      AnalyticsEvent.create({
        actorId: req.user._id,
        eventType: 'interview_started',
        interviewId: interview._id
      }).catch(() => {});
    }

    const populated = await Interview.findById(interview._id)
      .populate('candidateId', 'name email avatar role')
      .populate('interviewerIds', 'name email avatar role title timezone notificationPreferences')
      .populate('createdBy', 'name email role timezone notificationPreferences')
      .populate('challengeId');

    let emailDelivery = null;
    if (startedInterview) {
      const clientUrl = getSafeClientUrl(req);
      const startedByName = req.user?.name || populated.attendeeName || populated.candidateId?.name || 'A participant';
      const candidateName = populated.attendeeName || populated.candidateId?.name || 'Candidate';

      const orgRecruiters = await User.find({
        role: 'recruiter',
        organizationId: interview.organizationId || 'default-org'
      })
        .select('_id name email timezone notificationPreferences')
        .lean()
        .catch(() => []);

      const staffRecipients = [
        ...(populated.interviewerIds || []),
        ...(populated.createdBy ? [populated.createdBy] : []),
        ...orgRecruiters
      ];

      const notifiedUserIds = new Set();
      const emailedSet = new Set();
      const startEmailTasks = [];

      for (const staff of staffRecipients) {
        if (!staff) continue;
        const staffId = (staff._id || staff.id)?.toString();
        if (staffId && !notifiedUserIds.has(staffId)) {
          notifiedUserIds.add(staffId);
          if (!req.user || req.user._id.toString() !== staffId) {
            Notification.create({
              recipientId: staffId,
              type: 'interview_started',
              title: 'Interview Session Started',
              message: `"${interview.title}" has started (${startedByName} joined).`,
              relatedInterviewId: interview._id
            }).catch(() => {});
          }
        }

        const cleanEmail = typeof staff.email === 'string' ? staff.email.trim().toLowerCase() : '';
        if (cleanEmail && !emailedSet.has(cleanEmail) && staff.notificationPreferences?.emailInvitations !== false) {
          emailedSet.add(cleanEmail);
          startEmailTasks.push(
            sendMeetingStartedEmail({
              recipientEmail: cleanEmail,
              recipientName: staff.name || 'Recruiter',
              startedByName,
              candidateName,
              interviewTitle: interview.title,
              meetingCode: interview.meetingCode,
              startedAt: startedInterview.actualStart || new Date(),
              timeZone: staff.timezone || 'UTC',
              clientUrl
            })
          );
        }
      }

      if (startEmailTasks.length > 0) {
        const results = await Promise.allSettled(startEmailTasks);
        emailDelivery = summarizeEmailResults(results);
      }
    }

    const formatted = formatPopulatedInterview(populated, req.user?.role || 'candidate');
    if (formatted.candidateId && typeof formatted.candidateId === 'object') {
      delete formatted.candidateId.email;
    }
    if (Array.isArray(formatted.interviewerIds)) {
      formatted.interviewerIds = formatted.interviewerIds.map((i) =>
        i && typeof i === 'object' ? { _id: i._id, name: i.name, avatar: i.avatar, role: i.role, title: i.title } : i
      );
    }
    delete formatted.createdBy;

    return res.json({
      success: true,
      message: 'Joined interview session.',
      data: {
        interview: formatted,
        session,
        emailDelivery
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
      { interviewId: interview._id, sessionStatus: 'active' },
      { $set: { sessionStatus: 'closed', endedAt: now } }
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
 * Uses atomic MongoDB operations so concurrent polling from multiple peers never collides
 * or drops WebRTC signaling messages.
 */
export async function syncRoomState(req, res) {
  try {
    const rawId = String(req.params.id || '').trim();
    const {
      sessionId,
      name,
      role,
      mic = true,
      video = true,
      leave = false,
      codeUpdate,
      languageUpdate,
      newMessage,
      outgoingSignals = []
    } = req.body || {};

    if (!rawId) {
      return res.status(400).json({ success: false, message: 'Room code is required.' });
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const interview = isObjectId
      ? await Interview.findById(rawId).select('_id meetingCode activeCode activeLanguage status challengeId').populate('challengeId')
      : await Interview.findOne({ meetingCode: rawId.toLowerCase() }).select('_id meetingCode activeCode activeLanguage status challengeId').populate('challengeId');

    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview room not found.' });
    }

    const cleanCode = (interview.meetingCode || interview._id.toString()).toLowerCase();
    const cleanSessionId = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim().slice(0, 128) : '';
    const verifiedRole = req.user?.role || (role === 'candidate' ? 'candidate' : 'candidate');
    const verifiedName = req.user?.name || (typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : 'Guest');
    const now = new Date();
    const cutoff = new Date(now.getTime() - 12_000);
    const sigCutoff = new Date(now.getTime() - 30_000);

    // Ensure RoomState document exists atomically
    await RoomState.updateOne(
      { meetingCode: cleanCode },
      {
        $setOnInsert: {
          meetingCode: cleanCode,
          activeCode: interview.activeCode || '',
          activeLanguage: interview.activeLanguage || 'javascript',
          participants: [],
          messages: [],
          signals: []
        }
      },
      { upsert: true }
    );

    // Update or remove participant atomically without overwriting other peers
    if (cleanSessionId) {
      if (leave) {
        await RoomState.updateOne(
          { meetingCode: cleanCode },
          { $pull: { participants: { sessionId: cleanSessionId } } }
        );
      } else {
        const pObj = {
          sessionId: cleanSessionId,
          name: verifiedName,
          role: verifiedRole,
          mic: Boolean(mic),
          video: Boolean(video),
          lastSeen: now
        };
        const updated = await RoomState.updateOne(
          { meetingCode: cleanCode, 'participants.sessionId': cleanSessionId },
          { $set: { 'participants.$': pObj } }
        );
        if (updated.matchedCount === 0) {
          await RoomState.updateOne(
            { meetingCode: cleanCode },
            { $push: { participants: pObj } }
          );
        }
      }
    }

    // Prune stale participants atomically
    await RoomState.updateOne(
      { meetingCode: cleanCode },
      { $pull: { participants: { lastSeen: { $lte: cutoff } } } }
    );

    // Atomic code/language update
    const codeSet = {};
    if (typeof codeUpdate === 'string') codeSet.activeCode = codeUpdate;
    if (typeof languageUpdate === 'string' && languageUpdate.trim()) {
      codeSet.activeLanguage = languageUpdate.trim();
    }
    if (Object.keys(codeSet).length > 0) {
      await RoomState.updateOne({ meetingCode: cleanCode }, { $set: codeSet });
      Interview.updateOne({ _id: interview._id }, { $set: codeSet }).catch(() => {});
    }

    // Atomic chat message append with dedup
    if (newMessage && typeof newMessage.message === 'string' && newMessage.message.trim()) {
      const msgId = String(newMessage.id || `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
      const cleanText = newMessage.message.trim().slice(0, 2000);
      const msgResult = await RoomState.updateOne(
        { meetingCode: cleanCode, 'messages.id': { $ne: msgId } },
        {
          $push: {
            messages: {
              $each: [{
                id: msgId,
                senderName: verifiedName,
                senderRole: verifiedRole,
                message: cleanText,
                createdAt: now
              }],
              $slice: -100
            }
          }
        }
      );
      if (msgResult.modifiedCount > 0) {
        ChatMessage.create({
          interviewId: interview._id,
          senderId: req.user?._id || null,
          senderClientId: cleanSessionId || 'sync_guest',
          senderName: verifiedName,
          senderRole: verifiedRole,
          message: cleanText
        }).catch(() => {});
      }
    }

    // Atomic outgoing WebRTC signal push (never clobbers other peers' signals)
    if (Array.isArray(outgoingSignals) && cleanSessionId && outgoingSignals.length > 0) {
      const validSignals = [];
      for (const sig of outgoingSignals.slice(0, 25)) {
        if (
          sig &&
          typeof sig.toSessionId === 'string' &&
          sig.toSessionId.trim() &&
          ['offer', 'answer', 'ice-candidate'].includes(sig.type) &&
          sig.payload !== undefined &&
          sig.payload !== null
        ) {
          validSignals.push({
            signalId: crypto.randomUUID(),
            fromSessionId: cleanSessionId,
            toSessionId: sig.toSessionId.trim().slice(0, 128),
            type: sig.type,
            payload: sig.payload,
            createdAt: now
          });
        }
      }
      if (validSignals.length > 0) {
        await RoomState.updateOne(
          { meetingCode: cleanCode },
          { $push: { signals: { $each: validSignals, $slice: -200 } } }
        );
      }
    }

    // Read fresh room snapshot
    const room = await RoomState.findOne({ meetingCode: cleanCode }).lean();
    const allParticipants = (room?.participants || []).filter(
      (p) => p && p.lastSeen && new Date(p.lastSeen) > cutoff
    );

    // Extract incoming signals addressed to this session, then atomically pull only delivered + expired ones
    const myIncomingSignals = [];
    const deliveredSignalIds = [];
    if (cleanSessionId && Array.isArray(room?.signals)) {
      for (const s of room.signals) {
        if (s && s.toSessionId === cleanSessionId && s.createdAt && new Date(s.createdAt) > sigCutoff) {
          myIncomingSignals.push({
            fromSessionId: s.fromSessionId,
            toSessionId: s.toSessionId,
            type: s.type,
            payload: s.payload,
            createdAt: s.createdAt
          });
          if (s.signalId) deliveredSignalIds.push(s.signalId);
        }
      }
    }

    if (deliveredSignalIds.length > 0 || (room?.signals || []).length > 0) {
      const pullQuery = deliveredSignalIds.length > 0
        ? { $or: [{ signalId: { $in: deliveredSignalIds } }, { createdAt: { $lte: sigCutoff } }] }
        : { createdAt: { $lte: sigCutoff } };
      await RoomState.updateOne(
        { meetingCode: cleanCode },
        { $pull: { signals: pullQuery } }
      );
    }

    const sanitizedChallenge = interview.challengeId
      ? sanitizeChallengeForUser(interview.challengeId, verifiedRole)
      : null;

    memRoomCache.set(cleanCode, {
      meetingCode: cleanCode,
      participants: allParticipants,
      updatedAt: now
    });
    pruneRoomCache();

    return res.json({
      success: true,
      data: {
        roomCode: cleanCode,
        interviewStatus: interview.status,
        participants: allParticipants,
        activeCode: room?.activeCode ?? interview.activeCode ?? '',
        activeLanguage: room?.activeLanguage ?? interview.activeLanguage ?? 'javascript',
        challenge: sanitizedChallenge,
        messages: (room?.messages || []).map((m) => ({
          _id: m.id || m._id?.toString(),
          id: m.id,
          senderName: m.senderName,
          senderRole: m.senderRole,
          message: m.message,
          createdAt: m.createdAt
        })),
        signals: myIncomingSignals
      }
    });
  } catch (err) {
    console.error('[syncRoomState Error]', err.message);
    return res.status(500).json({ success: false, message: 'Room sync error.' });
  }
}
