/**
 * Shared input sanitization, escaping, and safe serialization helpers.
 */

export function escapeRegex(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getSafeClientUrl(req = null) {
  const originHeader = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && /^https?:\/\/[^/\s]+$/i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }

  const forwardedHost = (req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim();
  if (forwardedHost && !/^localhost(?::\d+)?$/i.test(forwardedHost) && !/^127\.0\.0\.1(?::\d+)?$/.test(forwardedHost)) {
    const proto = (req?.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const safeProto = proto === 'http' ? 'http' : 'https';
    return `${safeProto}://${forwardedHost}`.replace(/\/+$/, '');
  }

  const configured = process.env.CLIENT_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }

  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelProd) {
    return `https://${vercelProd.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }

  return 'http://localhost:5173';
}

export function serializeUser(user) {
  if (!user) return null;
  const plain = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  const id = plain._id?.toString ? plain._id.toString() : (plain.id || plain._id);
  return {
    _id: id,
    id,
    name: plain.name || '',
    email: plain.email || '',
    role: plain.role || 'candidate',
    title: plain.title || '',
    bio: plain.bio || '',
    avatar: plain.avatar || '',
    timezone: plain.timezone || 'UTC',
    bookingSlug: plain.bookingSlug || '',
    organizationId: plain.organizationId || 'default-org',
    emailVerified: Boolean(plain.emailVerified),
    notificationPreferences: plain.notificationPreferences || {
      emailReminders: true,
      emailInvitations: true
    },
    createdAt: plain.createdAt
  };
}
