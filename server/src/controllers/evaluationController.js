import mongoose from 'mongoose';
import InterviewEvaluation from '../models/InterviewEvaluation.js';
import Interview from '../models/Interview.js';
import Notification from '../models/Notification.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';

function isInterviewParticipant(interview, user) {
  const uid = user._id.toString();
  if (['recruiter', 'admin'].includes(user.role)) return true;
  if (interview.candidateId && interview.candidateId.toString() === uid) return true;
  if (interview.createdBy && interview.createdBy.toString() === uid) return true;
  if (interview.interviewerIds?.some((id) => id.toString() === uid)) return true;
  return false;
}

export async function createEvaluation(req, res, next) {
  try {
    const { interviewId } = req.params;
    const { ratings, recommendation, candidateFeedback, privateNotes } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(interviewId)) {
      return res.status(400).json({ success: false, message: 'Invalid interview ID.' });
    }

    const interview = await Interview.findById(interviewId);
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    if (!['interviewer', 'recruiter', 'admin'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Only interviewers, recruiters, or admins can submit evaluations.' });
    }

    const isAssignedInterviewer =
      interview.interviewerIds?.some((id) => id.toString() === req.user._id.toString()) ||
      (interview.createdBy && interview.createdBy.toString() === req.user._id.toString());
    if (req.user.role === 'interviewer' && !isAssignedInterviewer) {
      return res.status(403).json({ success: false, message: 'You are not assigned as an interviewer for this session.' });
    }

    let evaluation = await InterviewEvaluation.findOne({ interviewId, evaluatorId: req.user._id });
    if (evaluation) {
      if (ratings && typeof ratings === 'object') {
        evaluation.ratings = {
          ...(evaluation.ratings?.toObject ? evaluation.ratings.toObject() : evaluation.ratings),
          ...ratings
        };
      }
      if (recommendation) evaluation.recommendation = recommendation;
      if (candidateFeedback !== undefined) evaluation.candidateFeedback = candidateFeedback;
      if (privateNotes !== undefined) evaluation.privateNotes = privateNotes;
      evaluation.submittedAt = new Date();
      await evaluation.save();
    } else {
      evaluation = await InterviewEvaluation.create({
        interviewId,
        evaluatorId: req.user._id,
        candidateId: interview.candidateId,
        ratings,
        recommendation,
        candidateFeedback,
        privateNotes,
        submittedAt: new Date()
      });
    }

    if (typeof candidateFeedback === 'string' && candidateFeedback.trim() && interview.candidateId) {
      Notification.create({
        recipientId: interview.candidateId,
        type: 'feedback_submitted',
        title: 'Interview Feedback Available',
        message: `Feedback for your interview "${interview.title}" has been submitted.`,
        relatedInterviewId: interview._id
      }).catch(() => {});
    }

    AnalyticsEvent.create({
      actorId: req.user._id,
      eventType: 'evaluation_submitted',
      interviewId: interview._id,
      metadata: { recommendation, overallScore: ratings?.overallScore }
    }).catch(() => {});

    return res.status(201).json({ success: true, message: 'Evaluation submitted successfully.', data: evaluation });
  } catch (err) {
    return next(err);
  }
}

export async function getEvaluationsByInterview(req, res, next) {
  try {
    const { interviewId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(interviewId)) {
      return res.status(400).json({ success: false, message: 'Invalid interview ID.' });
    }

    const interview = await Interview.findById(interviewId);
    if (!interview) {
      return res.status(404).json({ success: false, message: 'Interview not found.' });
    }

    if (!isInterviewParticipant(interview, req.user)) {
      return res.status(403).json({ success: false, message: 'Access denied. You are not a participant in this interview.' });
    }

    const evaluations = await InterviewEvaluation.find({ interviewId })
      .populate('evaluatorId', 'name email avatar title role')
      .populate('candidateId', 'name email avatar role');

    const isCandidate = req.user.role === 'candidate';
    const sanitized = evaluations.map((ev) => {
      const obj = ev.toObject();
      if (isCandidate) delete obj.privateNotes;
      return obj;
    });

    return res.json({ success: true, count: sanitized.length, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

export async function getCandidateEvaluations(req, res, next) {
  try {
    const { candidateId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(candidateId)) {
      return res.status(400).json({ success: false, message: 'Invalid candidate ID.' });
    }

    const isSelf = req.user._id.toString() === candidateId;
    const isRecruiterOrAdmin = ['recruiter', 'admin'].includes(req.user.role);
    const isInterviewer = req.user.role === 'interviewer';

    if (!isSelf && !isRecruiterOrAdmin && !isInterviewer) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const query = { candidateId };
    if (isInterviewer && !isSelf) {
      query.evaluatorId = req.user._id;
    }

    const evaluations = await InterviewEvaluation.find(query)
      .populate('interviewId', 'title scheduledStart scheduledEnd actualStart actualEnd status')
      .populate('evaluatorId', 'name avatar title');

    const sanitized = evaluations.map((ev) => {
      const obj = ev.toObject();
      if (req.user.role === 'candidate') delete obj.privateNotes;
      return obj;
    });

    return res.json({ success: true, count: sanitized.length, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

export async function getAllEvaluations(req, res, next) {
  try {
    const isCandidate = req.user.role === 'candidate';
    const isInterviewer = req.user.role === 'interviewer';

    let query = {};
    if (isCandidate) {
      query = { candidateId: req.user._id };
    } else if (isInterviewer) {
      query = { evaluatorId: req.user._id };
    }

    const evaluations = await InterviewEvaluation.find(query)
      .populate('interviewId', 'title scheduledStart scheduledEnd actualStart actualEnd status meetingCode')
      .populate('evaluatorId', 'name email avatar title role')
      .populate('candidateId', 'name email avatar role')
      .sort({ createdAt: -1 });

    const sanitized = evaluations.map((ev) => {
      const obj = ev.toObject();
      if (isCandidate) delete obj.privateNotes;
      return obj;
    });

    return res.json({ success: true, count: sanitized.length, data: sanitized });
  } catch (err) {
    return next(err);
  }
}
