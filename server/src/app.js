import './config/env.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { errorHandler } from './middleware/errorHandler.js';
import { ensureDBConnected } from './config/db.js';
import passport, { configurePassport } from './config/passport.js';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import interviewRoutes from './routes/interviewRoutes.js';
import challengeRoutes from './routes/challengeRoutes.js';
import codeExecutionRoutes from './routes/codeExecutionRoutes.js';
import evaluationRoutes from './routes/evaluationRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import eventTypeRoutes from './routes/eventTypeRoutes.js';
import availabilityRoutes from './routes/availabilityRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

configurePassport();

const app = express();
app.set('trust proxy', 1);

// Security Middleware
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

// Explicit CORS allowlist + automatic same-origin support (for Vercel aliases & previews)
function getAllowedOrigins() {
  const configured = [
    ...(process.env.CORS_ORIGINS || '').split(','),
    process.env.CLIENT_URL || '',
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
    process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : ''
  ]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return new Set(configured);
}

function isOriginAllowed(req, origin) {
  if (!origin) return true;
  const normalized = origin.replace(/\/+$/, '');

  // Always allow genuine same-origin requests (browsers send Origin on same-origin POST/PUT/PATCH)
  const reqHost = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (reqHost && (normalized === `https://${reqHost}` || normalized === `http://${reqHost}`)) {
    return true;
  }

  // Allow localhost / LAN dev origins in non-production environments
  if (
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(normalized)
  ) {
    return true;
  }

  return getAllowedOrigins().has(normalized);
}

app.use(cors((req, callback) => {
  const origin = req.headers.origin;
  if (isOriginAllowed(req, origin)) {
    return callback(null, { origin: true, credentials: true });
  }
  return callback(new Error('Origin not allowed by CORS'));
}));

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(passport.initialize());

// URL Normalizer for Vercel Serverless Function rewrites
app.use((req, res, next) => {
  if (req.url.startsWith('/v1/')) {
    req.url = '/api' + req.url;
  }
  next();
});

const isTestEnv = process.env.NODE_ENV === 'test';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 1000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication requests. Please try again later.' }
});

const codeExecLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTestEnv ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many code executions. Please wait a moment.' }
});

// Health check endpoint (registered before DB middleware so liveness/transport checks never block on DB)
app.get(['/health', '/api/health', '/api/v1/health'], (_req, res) => {
  res.json({
    status: 'ok',
    service: 'InterviewHub API',
    environment: process.env.NODE_ENV || 'development',
    isServerless: Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME),
    timestamp: new Date().toISOString()
  });
});

// Ensure MongoDB connection is active before processing database operations
app.use('/api/v1', ensureDBConnected);
app.use('/v1', ensureDBConnected);

function mountApiRoutes(prefix) {
  app.use(`${prefix}/auth`, authLimiter, authRoutes);
  app.use(`${prefix}/users`, userRoutes);
  app.use(`${prefix}/interviews`, interviewRoutes);
  app.use(`${prefix}/event-types`, eventTypeRoutes);
  app.use(`${prefix}/availability`, availabilityRoutes);
  app.use(`${prefix}/bookings`, bookingRoutes);
  app.use(`${prefix}/admin`, adminRoutes);
  app.use(`${prefix}/challenges`, challengeRoutes);
  app.use(`${prefix}/code-executions`, codeExecLimiter, codeExecutionRoutes);
  app.use(`${prefix}/evaluations`, evaluationRoutes);
  app.use(`${prefix}/analytics`, analyticsRoutes);
  app.use(`${prefix}/notifications`, notificationRoutes);
}

mountApiRoutes('/api/v1');
mountApiRoutes('/v1');

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Central error handler
app.use(errorHandler);

export default app;
