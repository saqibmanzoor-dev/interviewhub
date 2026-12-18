import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import passport from 'passport';
import User from '../models/User.js';
import OTPChallenge from '../models/OTPChallenge.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';
import AuditLog from '../models/AuditLog.js';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken
} from '../utils/token.js';
import { sendOtpEmail, sendPasswordResetEmail } from '../services/emailService.js';
import { getSafeClientUrl, serializeUser } from '../utils/security.js';

const PUBLIC_SIGNUP_ROLES = ['candidate', 'interviewer', 'recruiter'];
const ALL_ROLES = ['candidate', 'interviewer', 'recruiter', 'admin'];
const VALID_OTP_PURPOSES = ['registration', 'login', 'password_reset'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function generateUniqueBookingSlug(name) {
  const baseSlug =
    String(name || 'user')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'user';
  let bookingSlug = baseSlug;
  let counter = 1;
  while (await User.findOne({ bookingSlug })) {
    bookingSlug = `${baseSlug}-${counter++}`;
  }
  return bookingSlug;
}

export async function register(req, res, next) {
  try {
    const { name, email, password, role = 'candidate', title } = req.body || {};

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Please provide valid name, email, and password.' });
    }

    const cleanName = name.trim();
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanName || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid name and email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const assignedRole =
      typeof role === 'string' && PUBLIC_SIGNUP_ROLES.includes(role) ? role : 'candidate';
    const bookingSlug = await generateUniqueBookingSlug(cleanName);

    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: assignedRole,
      title: typeof title === 'string' ? title.trim() : '',
      bookingSlug,
      emailVerified: false
    });

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    await AnalyticsEvent.create({
      actorId: user._id,
      eventType: 'user_registered',
      metadata: { role: user.role }
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Registration successful.',
      data: {
        token: accessToken,
        refreshToken,
        user: serializeUser(user)
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function requestRegisterOtp(req, res, next) {
  try {
    const { name, email, password, role = 'candidate', title } = req.body || {};

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Please provide valid name, email, and password.' });
    }

    const cleanName = name.trim();
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanName || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid name and email address.' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(400).json({ success: false, message: 'An account with this email already exists.' });
    }

    const recentChallenge = await OTPChallenge.findOne({
      email: cleanEmail,
      purpose: 'registration',
      createdAt: { $gt: new Date(Date.now() - 60_000) }
    });
    if (recentChallenge) {
      return res.status(429).json({ success: false, message: 'Please wait 60 seconds before requesting a new code.' });
    }

    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

    await OTPChallenge.deleteMany({ email: cleanEmail, purpose: 'registration' });

    const passwordHash = await bcrypt.hash(password, 10);
    const assignedRole =
      typeof role === 'string' && PUBLIC_SIGNUP_ROLES.includes(role) ? role : 'candidate';

    await OTPChallenge.create({
      email: cleanEmail,
      otpHash,
      purpose: 'registration',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      metadata: {
        name: cleanName,
        passwordHash,
        role: assignedRole,
        title: typeof title === 'string' ? title.trim() : ''
      }
    });

    const mailResult = await sendOtpEmail({
      recipientEmail: cleanEmail,
      recipientName: cleanName,
      otpCode: rawOtp,
      purpose: 'registration',
      expiresInMinutes: 10
    });

    if (!mailResult.success) {
      return res.status(502).json({
        success: false,
        message: 'Unable to dispatch verification email right now. Please try again shortly.'
      });
    }

    return res.json({
      success: true,
      message: `A 6-digit verification code has been dispatched to ${cleanEmail}.`
    });
  } catch (err) {
    return next(err);
  }
}

export async function verifyRegisterOtp(req, res, next) {
  try {
    const { email, otp } = req.body || {};
    if (typeof email !== 'string' || typeof otp !== 'string') {
      return res.status(400).json({ success: false, message: 'Email and verification code are required.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanOtp = otp.trim();
    if (!cleanEmail || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid 6-digit verification code.' });
    }

    // Atomically increment attempts before verifying to prevent concurrent brute-force races
    const challenge = await OTPChallenge.findOneAndUpdate(
      {
        email: cleanEmail,
        purpose: 'registration',
        isUsed: false,
        expiresAt: { $gt: new Date() },
        $expr: { $lt: ['$attempts', '$maxAttempts'] }
      },
      { $inc: { attempts: 1 } },
      { new: true }
    );

    if (!challenge) {
      return res.status(400).json({
        success: false,
        message: 'Verification code is invalid, expired, or has exceeded maximum attempts.'
      });
    }

    const inputHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');
    const a = Buffer.from(inputHash, 'hex');
    const b = Buffer.from(challenge.otpHash, 'hex');
    const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!isMatch) {
      if (challenge.attempts >= challenge.maxAttempts) {
        await OTPChallenge.deleteOne({ _id: challenge._id });
      }
      return res.status(400).json({ success: false, message: 'Incorrect verification code. Please check and try again.' });
    }

    // Atomically mark used so concurrent replays of the correct OTP cannot run twice
    const consumed = await OTPChallenge.findOneAndUpdate(
      { _id: challenge._id, isUsed: false },
      { $set: { isUsed: true } },
      { new: true }
    );
    if (!consumed) {
      return res.status(400).json({ success: false, message: 'Verification code has already been used.' });
    }

    const { name, passwordHash, role, title } = challenge.metadata || {};
    let user = await User.findOne({ email: cleanEmail });
    if (!user) {
      const bookingSlug = await generateUniqueBookingSlug(name || cleanEmail.split('@')[0]);
      user = await User.create({
        name: name || cleanEmail.split('@')[0],
        email: cleanEmail,
        passwordHash,
        role: PUBLIC_SIGNUP_ROLES.includes(role) ? role : 'candidate',
        title: title || '',
        bookingSlug,
        emailVerified: true
      });
    } else {
      user.emailVerified = true;
      await user.save();
    }

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    await AuditLog.create({
      actorId: user._id,
      action: 'auth.otp_verified',
      resourceType: 'User',
      resourceId: user._id.toString(),
      details: { email: cleanEmail }
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'Email successfully verified! Welcome to InterviewHub.',
      data: {
        token: accessToken,
        refreshToken,
        user: serializeUser(user)
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function resendOtp(req, res, next) {
  try {
    const { email, purpose = 'registration' } = req.body || {};
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }
    if (typeof purpose !== 'string' || !VALID_OTP_PURPOSES.includes(purpose)) {
      return res.status(400).json({ success: false, message: 'Invalid verification purpose.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const existingChallenge = await OTPChallenge.findOne({ email: cleanEmail, purpose });

    if (purpose === 'registration' && !existingChallenge) {
      return res.status(400).json({ success: false, message: 'No pending registration found for this email.' });
    }

    if (purpose !== 'registration') {
      const user = await User.findOne({ email: cleanEmail });
      if (!user) {
        return res.json({ success: true, message: 'If an account exists for this email, a new code has been sent.' });
      }
    }

    if (existingChallenge && Date.now() - existingChallenge.createdAt.getTime() < 60_000) {
      return res.status(429).json({ success: false, message: 'Please wait 60 seconds before requesting a new code.' });
    }

    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

    await OTPChallenge.deleteMany({ email: cleanEmail, purpose });
    await OTPChallenge.create({
      email: cleanEmail,
      otpHash,
      purpose,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      metadata: existingChallenge?.metadata || {}
    });

    const mailResult = await sendOtpEmail({
      recipientEmail: cleanEmail,
      recipientName: existingChallenge?.metadata?.name || 'User',
      otpCode: rawOtp,
      purpose,
      expiresInMinutes: 10
    });

    if (!mailResult.success) {
      return res.status(502).json({
        success: false,
        message: 'Unable to dispatch verification email right now.'
      });
    }

    return res.json({ success: true, message: `New verification code dispatched to ${cleanEmail}.` });
  } catch (err) {
    return next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Please provide email and password.' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
    if (!user || !user.passwordHash) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    await AnalyticsEvent.create({
      actorId: user._id,
      eventType: 'user_logged_in',
      metadata: { role: user.role }
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'Login successful.',
      data: {
        token: accessToken,
        refreshToken,
        user: serializeUser(user)
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function demoLogin(req, res, next) {
  try {
    if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DEMO_LOGIN !== 'true') {
      return res.status(403).json({
        success: false,
        message: 'Demo login is disabled in production.'
      });
    }

    const { role = 'candidate' } = req.body || {};
    if (typeof role !== 'string' || !ALL_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid demo role.' });
    }

    const user = await User.findOne({ role }).sort({ createdAt: 1 });
    if (!user) {
      return res.status(404).json({ success: false, message: `No demo user found for role: ${role}` });
    }

    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user);

    return res.json({
      success: true,
      message: `Logged in as demo ${role}`,
      data: {
        token: accessToken,
        refreshToken,
        user: serializeUser(user)
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function getMe(req, res, next) {
  try {
    return res.json({
      success: true,
      data: {
        user: serializeUser(req.user)
      }
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * Verifies a Google ID Token (credential) from Google Identity Services,
 * or initiates Passport Google OAuth 2.0 when configured.
 * Never trusts raw unverified email addresses and never escalates user roles.
 */
export async function googleAuth(req, res, next) {
  try {
    const credential = req.body?.credential;

    if (typeof credential === 'string' && credential.trim()) {
      const configuredClientId = process.env.GOOGLE_CLIENT_ID?.trim();
      const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential.trim())}`;
      const googleRes = await fetch(verifyUrl);

      if (!googleRes.ok) {
        return res.status(401).json({ success: false, message: 'Invalid or expired Google credential.' });
      }

      const payload = await googleRes.json();
      if (configuredClientId && payload.aud !== configuredClientId) {
        return res.status(401).json({ success: false, message: 'Google token audience mismatch.' });
      }
      if (payload.email_verified !== 'true' && payload.email_verified !== true) {
        return res.status(401).json({ success: false, message: 'Google account email is not verified.' });
      }

      const email = String(payload.email || '').toLowerCase().trim();
      if (!EMAIL_REGEX.test(email)) {
        return res.status(400).json({ success: false, message: 'Invalid Google profile email.' });
      }

      let user = await User.findOne({ email });
      if (!user) {
        const displayName = String(payload.name || email.split('@')[0]).trim();
        const bookingSlug = await generateUniqueBookingSlug(displayName);
        user = await User.create({
          name: displayName,
          email,
          role: 'candidate',
          avatar: typeof payload.picture === 'string' ? payload.picture : '',
          bookingSlug,
          emailVerified: true,
          authProviders: [{ provider: 'google', providerUserId: String(payload.sub || email) }]
        });
      }

      const accessToken = generateAccessToken(user);
      const refreshToken = generateRefreshToken(user);

      return res.json({
        success: true,
        message: 'Authenticated successfully with Google.',
        data: {
          token: accessToken,
          refreshToken,
          user: serializeUser(user)
        }
      });
    }

    if (req.method === 'GET' && passport._strategies?.google) {
      return passport.authenticate('google', {
        scope: ['profile', 'email'],
        prompt: 'select_account',
        session: false
      })(req, res, next);
    }

    return res.status(400).json({
      success: false,
      message: 'Google OAuth requires a verified Google ID token or configured Google OAuth credentials.'
    });
  } catch (err) {
    return next(err);
  }
}

export async function googleCallback(req, res, next) {
  const clientUrl = getSafeClientUrl();

  if (passport._strategies?.google) {
    return passport.authenticate('google', { session: false }, (err, user) => {
      if (err || !user) {
        return res.redirect(`${clientUrl}/login?error=${encodeURIComponent(err?.message || 'Google authentication failed')}`);
      }
      const token = generateAccessToken(user);
      // Pass short-lived token in URL fragment (#) so it is never sent in server logs or Referer headers
      return res.redirect(`${clientUrl}/auth/callback#token=${encodeURIComponent(token)}`);
    })(req, res, next);
  }

  return res.redirect(`${clientUrl}/login?error=${encodeURIComponent('Google OAuth is not configured on this server.')}`);
}

export async function logout(_req, res) {
  return res.json({ success: true, message: 'Logged out successfully.' });
}

export async function forgotPassword(req, res, next) {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail });

    // Always return identical message to prevent account enumeration
    const genericMessage = 'If an account exists with this email, password reset instructions have been sent.';

    if (!user) {
      return res.json({ success: true, message: genericMessage });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    user.passwordResetTokenHash = tokenHash;
    user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save();

    await sendPasswordResetEmail({
      recipientEmail: cleanEmail,
      recipientName: user.name,
      resetToken: rawToken,
      expiresInMinutes: 60
    });

    return res.json({
      success: true,
      message: genericMessage,
      ...(process.env.NODE_ENV === 'test' ? { data: { resetToken: rawToken } } : {})
    });
  } catch (err) {
    return next(err);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const { token, newPassword, email } = req.body || {};

    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'A valid password reset token is required.' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
    const query = {
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() }
    };
    if (typeof email === 'string' && email.trim()) {
      query.email = email.toLowerCase().trim();
    }

    const user = await User.findOne(query).select('+passwordResetTokenHash +passwordResetExpiresAt');
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired password reset token.' });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    await user.save();

    return res.json({
      success: true,
      message: 'Password has been reset successfully. You may now log in with your new credentials.'
    });
  } catch (err) {
    return next(err);
  }
}

export async function refreshToken(req, res) {
  try {
    const { refreshToken: rToken } = req.body || {};
    if (typeof rToken !== 'string' || !rToken.trim()) {
      return res.status(400).json({ success: false, message: 'Refresh token is required.' });
    }

    const decoded = verifyRefreshToken(rToken.trim());
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid refresh token.' });
    }

    const newAccessToken = generateAccessToken(user);
    return res.json({
      success: true,
      data: {
        token: newAccessToken,
        user: serializeUser(user)
      }
    });
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired refresh token.' });
  }
}
