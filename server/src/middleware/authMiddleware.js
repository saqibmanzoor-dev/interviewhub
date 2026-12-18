import mongoose from 'mongoose';
import User from '../models/User.js';
import { verifyAccessToken } from '../utils/token.js';

function extractBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token && token !== 'null' && token !== 'undefined') {
      return token;
    }
  }
  return null;
}

async function resolveUserFromToken(token) {
  const decoded = verifyAccessToken(token);
  const rawUserId = decoded?.id || decoded?._id;
  if (!rawUserId || !mongoose.Types.ObjectId.isValid(rawUserId)) {
    return null;
  }
  return User.findById(rawUserId).select('-passwordHash');
}

export async function protect(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please sign in.'
      });
    }

    const user = await resolveUserFromToken(token);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired session token.'
      });
    }

    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired session token.'
    });
  }
}

export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: role '${req.user?.role || 'anonymous'}' is not authorized to access this resource.`
      });
    }
    return next();
  };
}

export const authorize = authorizeRoles;

export async function protectOptional(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      req.user = null;
      return next();
    }

    const user = await resolveUserFromToken(token);
    req.user = user || null;
    return next();
  } catch {
    req.user = null;
    return next();
  }
}
