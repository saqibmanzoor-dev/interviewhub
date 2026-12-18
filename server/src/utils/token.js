import jwt from 'jsonwebtoken';

const DEV_ACCESS_FALLBACK = 'dev-only-interviewhub-access-secret-change-me';
const DEV_REFRESH_FALLBACK = 'dev-only-interviewhub-refresh-secret-change-me';

export function getAccessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET must be configured in production.');
  }
  return DEV_ACCESS_FALLBACK;
}

export function getRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_REFRESH_SECRET must be configured in production.');
  }
  return DEV_REFRESH_FALLBACK;
}

export function generateAccessToken(user) {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      name: user.name,
      organizationId: user.organizationId
    },
    getAccessSecret(),
    { expiresIn: '1d' }
  );
}

export function generateRefreshToken(user) {
  return jwt.sign(
    { id: user._id.toString() },
    getRefreshSecret(),
    { expiresIn: '7d' }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret());
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret());
}
