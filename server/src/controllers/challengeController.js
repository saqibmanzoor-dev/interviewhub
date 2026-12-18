import mongoose from 'mongoose';
import CodingChallenge from '../models/CodingChallenge.js';
import { escapeRegex } from '../utils/security.js';

const VALID_DIFFICULTIES = ['Easy', 'Medium', 'Hard'];

export function sanitizeChallengeForUser(challengeDoc, userRole) {
  if (!challengeDoc) return null;
  const obj = typeof challengeDoc.toObject === 'function' ? challengeDoc.toObject() : { ...challengeDoc };
  if (!userRole || userRole === 'candidate') {
    obj.testCases = (obj.testCases || []).filter((tc) => !tc.isHidden);
  }
  return obj;
}

export async function getChallenges(req, res, next) {
  try {
    const { difficulty, category, search } = req.query;
    const query = {};

    if (typeof difficulty === 'string' && difficulty.trim()) {
      const normalized = difficulty.trim().charAt(0).toUpperCase() + difficulty.trim().slice(1).toLowerCase();
      if (VALID_DIFFICULTIES.includes(normalized)) {
        query.difficulty = normalized;
      }
    }
    if (typeof category === 'string' && category.trim()) {
      query.category = category.trim();
    }
    if (typeof search === 'string' && search.trim()) {
      query.title = { $regex: escapeRegex(search.trim()), $options: 'i' };
    }

    const challenges = await CodingChallenge.find(query).sort({ difficulty: 1, title: 1 });
    const sanitized = challenges.map((c) => sanitizeChallengeForUser(c, req.user?.role));

    return res.json({ success: true, count: sanitized.length, data: sanitized });
  } catch (err) {
    return next(err);
  }
}

export async function getChallengeById(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid challenge ID.' });
    }

    const challenge = await CodingChallenge.findById(req.params.id);
    if (!challenge) {
      return res.status(404).json({ success: false, message: 'Challenge not found.' });
    }

    return res.json({
      success: true,
      data: sanitizeChallengeForUser(challenge, req.user?.role)
    });
  } catch (err) {
    return next(err);
  }
}

export async function createChallenge(req, res, next) {
  try {
    const { title, description, difficulty, category, starterCode, testCases, hints, supportedLanguages } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({ success: false, message: 'Title and description are required.' });
    }

    const normalizedDiff =
      typeof difficulty === 'string'
        ? difficulty.trim().charAt(0).toUpperCase() + difficulty.trim().slice(1).toLowerCase()
        : 'Medium';

    const challenge = await CodingChallenge.create({
      title: title.trim(),
      description: description.trim(),
      difficulty: VALID_DIFFICULTIES.includes(normalizedDiff) ? normalizedDiff : 'Medium',
      category: typeof category === 'string' && category.trim() ? category.trim() : 'Algorithms',
      supportedLanguages: Array.isArray(supportedLanguages) && supportedLanguages.length
        ? supportedLanguages
        : ['javascript', 'python', 'typescript', 'java', 'cpp'],
      starterCode: starterCode && typeof starterCode === 'object' ? starterCode : {},
      testCases: Array.isArray(testCases) ? testCases : [],
      hints: Array.isArray(hints) ? hints : [],
      createdBy: req.user._id
    });

    return res.status(201).json({ success: true, message: 'Challenge created.', data: challenge });
  } catch (err) {
    return next(err);
  }
}

export async function updateChallenge(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid challenge ID.' });
    }

    const challenge = await CodingChallenge.findById(req.params.id);
    if (!challenge) {
      return res.status(404).json({ success: false, message: 'Challenge not found.' });
    }

    const isOwner = challenge.createdBy && challenge.createdBy.toString() === req.user._id.toString();
    const isAdminOrRecruiter = ['admin', 'recruiter'].includes(req.user.role);
    if (!isOwner && !isAdminOrRecruiter) {
      return res.status(403).json({ success: false, message: 'You do not have permission to edit this challenge.' });
    }

    const body = req.body || {};
    if (typeof body.title === 'string' && body.title.trim()) challenge.title = body.title.trim();
    if (typeof body.description === 'string' && body.description.trim()) challenge.description = body.description.trim();
    if (typeof body.difficulty === 'string') {
      const normalizedDiff = body.difficulty.trim().charAt(0).toUpperCase() + body.difficulty.trim().slice(1).toLowerCase();
      if (VALID_DIFFICULTIES.includes(normalizedDiff)) challenge.difficulty = normalizedDiff;
    }
    if (typeof body.category === 'string' && body.category.trim()) challenge.category = body.category.trim();
    if (Array.isArray(body.supportedLanguages)) challenge.supportedLanguages = body.supportedLanguages;
    if (body.starterCode && typeof body.starterCode === 'object') challenge.starterCode = body.starterCode;
    if (Array.isArray(body.testCases)) challenge.testCases = body.testCases;
    if (Array.isArray(body.hints)) challenge.hints = body.hints;

    await challenge.save();
    return res.json({ success: true, message: 'Challenge updated.', data: challenge });
  } catch (err) {
    return next(err);
  }
}

export async function deleteChallenge(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid challenge ID.' });
    }

    const challenge = await CodingChallenge.findById(req.params.id);
    if (!challenge) {
      return res.status(404).json({ success: false, message: 'Challenge not found.' });
    }

    const isOwner = challenge.createdBy && challenge.createdBy.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Only the creator or an admin can delete this challenge.' });
    }

    await challenge.deleteOne();
    return res.json({ success: true, message: 'Challenge deleted.' });
  } catch (err) {
    return next(err);
  }
}
