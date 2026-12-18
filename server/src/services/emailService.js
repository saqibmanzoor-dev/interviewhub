import nodemailer from 'nodemailer';
import { escapeHtml, getSafeClientUrl } from '../utils/security.js';

let transporterPromise = null;

async function getTransporter() {
  if (transporterPromise) return transporterPromise;

  transporterPromise = (async () => {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const port = parseInt(process.env.SMTP_PORT || '465', 10);

    if (process.env.NODE_ENV === 'test') {
      return nodemailer.createTransport({
        streamTransport: true,
        newline: 'unix',
        buffer: true
      });
    }

    if (host && user && pass) {
      return nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        auth: { user, pass },
        pool: false,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
      });
    }

    // Safe local fallback when SMTP is not configured
    console.warn('[EmailService] SMTP_HOST/SMTP_USER/SMTP_PASS not configured; using local streamTransport (emails will NOT be delivered).');
    return nodemailer.createTransport({
      streamTransport: true,
      newline: 'unix',
      buffer: true
    });
  })().catch((err) => {
    transporterPromise = null;
    throw err;
  });

  return transporterPromise;
}

function getFromAddress() {
  return (
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_USER?.trim() ||
    '"InterviewHub" <noreply@interviewhub.io>'
  );
}

function formatDateInTimeZone(dateInput, timeZone = 'UTC') {
  const date = new Date(dateInput);
  try {
    const formattedDate = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone
    }).format(date);
    const formattedTime = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone
    }).format(date);
    return { formattedDate, formattedTime };
  } catch {
    return {
      formattedDate: date.toUTCString(),
      formattedTime: 'UTC'
    };
  }
}

export function isDeliverableEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2) return false;
  const domain = parts[1];
  const mockDomains = ['example.com', 'example.org', 'example.net', 'test.com', 'invalid', 'localhost', 'interviewhub.io'];
  return !mockDomains.includes(domain);
}

function skipNonDeliverable(email, context) {
  if (process.env.NODE_ENV !== 'test') {
    console.warn(`[EmailService] Skipping mock/non-deliverable email (${context}): ${email}`);
  }
  return { success: true, simulated: true };
}

export function generateICS({
  uid,
  title,
  description,
  start,
  end,
  locationUrl,
  organizerName = 'InterviewHub',
  organizerEmail = 'invites@interviewhub.io',
  attendeeName = 'Candidate',
  attendeeEmail = ''
}) {
  const formatICSDate = (date) => {
    return new Date(date).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  };
  const cleanLine = (val) => String(val || '').replace(/[\r\n]+/g, ' ');

  const now = formatICSDate(new Date());
  const dtStart = formatICSDate(start);
  const dtEnd = formatICSDate(end);
  const cleanUid = uid || `ih-${Date.now()}@interviewhub.io`;

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//InterviewHub//Technical Interview Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${cleanLine(cleanUid)}`,
    `DTSTAMP:${now}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${cleanLine(title)}`,
    `DESCRIPTION:${String(description || '').replace(/\r?\n/g, '\\n')}`,
    `URL;VALUE=URI:${cleanLine(locationUrl)}`,
    `LOCATION:${cleanLine(locationUrl)}`,
    `ORGANIZER;CN=${cleanLine(organizerName)}:mailto:${cleanLine(organizerEmail)}`,
    attendeeEmail ? `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=${cleanLine(attendeeName)}:mailto:${cleanLine(attendeeEmail)}` : '',
    'STATUS:CONFIRMED',
    'SEQUENCE:0',
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Interview Reminder',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean).join('\r\n');
}

function wrapEmailLayout(title, bodyHtml) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background-color:#09090b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f4f4f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:560px;background-color:#111113;border:1px solid #27272a;border-radius:12px;overflow:hidden;">
        <tr><td style="padding:24px 28px;border-bottom:1px solid #27272a;">
          <span style="font-size:16px;font-weight:700;color:#fafafa;letter-spacing:-0.02em;">InterviewHub</span>
          <h2 style="margin:12px 0 0;font-size:18px;font-weight:600;color:#fafafa;">${escapeHtml(title)}</h2>
        </td></tr>
        <tr><td style="padding:28px;">${bodyHtml}</td></tr>
        <tr><td style="padding:16px 28px;border-top:1px solid #27272a;text-align:center;font-size:11px;color:#71717a;">
          InterviewHub Technical Scheduling &amp; Live Coding
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function dispatchMail(mailOptions, logContext) {
  try {
    const transport = await getTransporter();
    const info = await transport.sendMail(mailOptions);
    const previewUrl = nodemailer.getTestMessageUrl(info);
    return { success: true, messageId: info.messageId, previewUrl };
  } catch (err) {
    console.error(`[EmailService] Failed (${logContext}):`, err.message);
    return { success: false, error: err.message };
  }
}

export async function sendOtpEmail({
  recipientEmail,
  recipientName = 'User',
  otpCode,
  purpose = 'registration',
  expiresInMinutes = 10
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return { success: true, simulated: true };
  }

  const isPasswordReset = purpose === 'password_reset';
  const title = isPasswordReset ? 'Password Reset Verification' : 'Verify Your Email';
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 20px;font-size:14px;color:#a1a1aa;">Use the 6-digit verification code below to continue:</p>
    <div style="background:#09090b;border:1px solid #27272a;border-radius:8px;padding:20px;text-align:center;margin-bottom:20px;">
      <span style="font-size:32px;font-family:monospace;font-weight:700;letter-spacing:8px;color:#fafafa;">${escapeHtml(otpCode)}</span>
    </div>
    <p style="margin:0;font-size:12px;color:#71717a;">Expires in ${Number(expiresInMinutes)} minutes. If you did not request this code, ignore this email.</p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: isPasswordReset ? 'InterviewHub Password Reset Code' : 'Verify your InterviewHub account',
    html: wrapEmailLayout(title, bodyHtml),
    text: `Your InterviewHub verification code is: ${otpCode}. It expires in ${expiresInMinutes} minutes.`
  }, `otp:${recipientEmail}`);
}

export async function sendPasswordResetEmail({
  recipientEmail,
  recipientName = 'User',
  resetToken,
  expiresInMinutes = 60
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return { success: true, simulated: true };
  }

  const origin = getSafeClientUrl();
  const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(recipientEmail)}`;
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 20px;font-size:14px;color:#a1a1aa;">We received a request to reset your InterviewHub password. Click the button below within ${Number(expiresInMinutes)} minutes:</p>
    <p style="margin:0 0 20px;"><a href="${escapeHtml(resetUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Reset Password</a></p>
    <p style="margin:0;font-size:12px;color:#71717a;">If you did not request this reset, you can safely ignore this message.</p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: 'Reset your InterviewHub password',
    html: wrapEmailLayout('Password Reset', bodyHtml),
    text: `Reset your InterviewHub password using this link (valid ${expiresInMinutes}m): ${resetUrl}`
  }, `reset:${recipientEmail}`);
}

export async function sendInterviewInvitationEmail({
  recipientEmail,
  recipientName = 'Candidate',
  hostName = 'Interviewer',
  hostEmail = '',
  interviewTitle,
  scheduledStart,
  durationMinutes = 60,
  meetingCode,
  timeZone = 'UTC',
  clientUrl = ''
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return skipNonDeliverable(recipientEmail, 'invite');
  }

  const origin = (clientUrl && /^https?:\/\//i.test(clientUrl)) ? clientUrl.replace(/\/+$/, '') : getSafeClientUrl();
  const meetingUrl = `${origin}/room/${encodeURIComponent(meetingCode)}`;
  const { formattedDate, formattedTime } = formatDateInTimeZone(scheduledStart, timeZone);

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#a1a1aa;">You are invited to <strong>${escapeHtml(interviewTitle)}</strong> with ${escapeHtml(hostName)}.</p>
    <div style="background:#09090b;border:1px solid #27272a;border-radius:8px;padding:16px;margin-bottom:20px;font-size:13px;color:#d4d4d8;">
      <div><strong>Date:</strong> ${escapeHtml(formattedDate)}</div>
      <div style="margin-top:6px;"><strong>Time:</strong> ${escapeHtml(formattedTime)} (${Number(durationMinutes)} min)</div>
      <div style="margin-top:6px;"><strong>Meeting Code:</strong> <code>${escapeHtml(meetingCode)}</code></div>
    </div>
    <p style="margin:0;"><a href="${escapeHtml(meetingUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Join Interview Room</a></p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Interview Invitation: ${interviewTitle} with ${hostName}`,
    html: wrapEmailLayout('Interview Invitation', bodyHtml),
    text: `Interview Invitation: ${interviewTitle}\nHost: ${hostName} (${hostEmail})\nDate: ${formattedDate} at ${formattedTime} (${durationMinutes} min)\nJoin: ${meetingUrl}`
  }, `invite:${recipientEmail}`);
}

export async function sendMeetingStartedEmail({
  recipientEmail,
  recipientName = 'Recruiter',
  startedByName = 'A participant',
  candidateName = 'Candidate',
  interviewTitle,
  meetingCode,
  startedAt = new Date(),
  timeZone = 'UTC',
  clientUrl = ''
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return skipNonDeliverable(recipientEmail, 'meeting_started');
  }

  const origin = (clientUrl && /^https?:\/\//i.test(clientUrl)) ? clientUrl.replace(/\/+$/, '') : getSafeClientUrl();
  const meetingUrl = `${origin}/room/${encodeURIComponent(meetingCode)}`;
  const { formattedDate, formattedTime } = formatDateInTimeZone(startedAt, timeZone);

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#a1a1aa;">The interview session <strong>${escapeHtml(interviewTitle)}</strong> has just started.</p>
    <div style="background:#09090b;border:1px solid #27272a;border-radius:8px;padding:16px;margin-bottom:20px;font-size:13px;color:#d4d4d8;">
      <div><strong>Started By:</strong> ${escapeHtml(startedByName)}</div>
      <div style="margin-top:6px;"><strong>Candidate:</strong> ${escapeHtml(candidateName)}</div>
      <div style="margin-top:6px;"><strong>Started At:</strong> ${escapeHtml(formattedDate)} at ${escapeHtml(formattedTime)}</div>
      <div style="margin-top:6px;"><strong>Meeting Code:</strong> <code>${escapeHtml(meetingCode)}</code></div>
    </div>
    <p style="margin:0;"><a href="${escapeHtml(meetingUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Join Live Room</a></p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Meeting Started: ${interviewTitle}`,
    html: wrapEmailLayout('Interview Session Started', bodyHtml),
    text: `Meeting Started: ${interviewTitle}\nStarted By: ${startedByName}\nCandidate: ${candidateName}\nStarted At: ${formattedDate} at ${formattedTime}\nJoin Room: ${meetingUrl}`
  }, `started:${recipientEmail}`);
}

export async function sendBookingConfirmationEmail({
  recipientEmail,
  recipientName = 'Candidate',
  hostName = 'Interviewer',
  hostEmail = '',
  eventTitle,
  scheduledStart,
  scheduledEnd,
  durationMinutes = 45,
  meetingCode,
  manageToken = '',
  timeZone = 'UTC',
  clientUrl = ''
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return skipNonDeliverable(recipientEmail, 'booking');
  }

  const origin = (clientUrl && /^https?:\/\//i.test(clientUrl)) ? clientUrl.replace(/\/+$/, '') : getSafeClientUrl();
  const meetingUrl = `${origin}/room/${encodeURIComponent(meetingCode)}`;
  const tokenQuery = manageToken ? `?token=${encodeURIComponent(manageToken)}` : '';
  const rescheduleUrl = `${origin}/booking/${encodeURIComponent(meetingCode)}/reschedule${tokenQuery}`;
  const cancelUrl = `${origin}/booking/${encodeURIComponent(meetingCode)}/cancel${tokenQuery}`;
  const { formattedDate, formattedTime } = formatDateInTimeZone(scheduledStart, timeZone);

  const icsData = generateICS({
    uid: `booking-${meetingCode}@interviewhub.io`,
    title: `${eventTitle}: ${recipientName} & ${hostName}`,
    description: `InterviewHub Session\nMeeting Code: ${meetingCode}\nJoin URL: ${meetingUrl}`,
    start: scheduledStart,
    end: scheduledEnd,
    locationUrl: meetingUrl,
    organizerName: hostName,
    organizerEmail: hostEmail || 'invites@interviewhub.io',
    attendeeName: recipientName,
    attendeeEmail: recipientEmail
  });

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#a1a1aa;">Your session <strong>${escapeHtml(eventTitle)}</strong> with ${escapeHtml(hostName)} is confirmed.</p>
    <div style="background:#09090b;border:1px solid #27272a;border-radius:8px;padding:16px;margin-bottom:20px;font-size:13px;color:#d4d4d8;">
      <div><strong>Date:</strong> ${escapeHtml(formattedDate)}</div>
      <div style="margin-top:6px;"><strong>Time:</strong> ${escapeHtml(formattedTime)} (${Number(durationMinutes)} min)</div>
      <div style="margin-top:6px;"><strong>Room Code:</strong> <code>${escapeHtml(meetingCode)}</code></div>
    </div>
    <p style="margin:0 0 16px;"><a href="${escapeHtml(meetingUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Join Room</a></p>
    <p style="margin:0;font-size:12px;color:#71717a;">
      Need to make changes? <a href="${escapeHtml(rescheduleUrl)}" style="color:#a1a1aa;">Reschedule</a> · <a href="${escapeHtml(cancelUrl)}" style="color:#a1a1aa;">Cancel</a>
    </p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Confirmed: ${eventTitle} with ${hostName}`,
    html: wrapEmailLayout('Booking Confirmed', bodyHtml),
    text: `Confirmed: ${eventTitle} with ${hostName}\nDate: ${formattedDate} at ${formattedTime}\nJoin: ${meetingUrl}\nReschedule: ${rescheduleUrl}\nCancel: ${cancelUrl}`,
    icalEvent: {
      filename: 'interview.ics',
      method: 'REQUEST',
      content: icsData
    }
  }, `booking:${recipientEmail}`);
}

export async function sendRescheduleEmail({
  recipientEmail,
  recipientName = 'Candidate',
  hostName = 'Interviewer',
  eventTitle,
  newStart,
  meetingCode,
  timeZone = 'UTC',
  clientUrl = ''
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return skipNonDeliverable(recipientEmail, 'reschedule');
  }

  const origin = (clientUrl && /^https?:\/\//i.test(clientUrl)) ? clientUrl.replace(/\/+$/, '') : getSafeClientUrl();
  const meetingUrl = `${origin}/room/${encodeURIComponent(meetingCode)}`;
  const { formattedDate, formattedTime } = formatDateInTimeZone(newStart, timeZone);

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#a1a1aa;">Your session <strong>${escapeHtml(eventTitle)}</strong> with ${escapeHtml(hostName)} has been rescheduled to:</p>
    <p style="background:#09090b;border:1px solid #27272a;padding:14px;border-radius:8px;font-weight:600;color:#fafafa;">
      ${escapeHtml(formattedDate)} at ${escapeHtml(formattedTime)}
    </p>
    <p style="margin:16px 0 0;"><a href="${escapeHtml(meetingUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Join Room Link</a></p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Rescheduled: ${eventTitle} with ${hostName}`,
    html: wrapEmailLayout('Session Rescheduled', bodyHtml),
    text: `Rescheduled: ${eventTitle} with ${hostName}\nNew Time: ${formattedDate} at ${formattedTime}\nJoin: ${meetingUrl}`
  }, `reschedule:${recipientEmail}`);
}

export async function sendCancellationEmail({
  recipientEmail,
  recipientName = 'Candidate',
  hostName = 'Interviewer',
  eventTitle,
  scheduledStart,
  reason = '',
  timeZone = 'UTC'
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return skipNonDeliverable(recipientEmail, 'cancel');
  }

  const { formattedDate, formattedTime } = formatDateInTimeZone(scheduledStart, timeZone);
  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 12px;font-size:14px;color:#a1a1aa;">The interview session <strong>${escapeHtml(eventTitle)}</strong> originally scheduled for ${escapeHtml(formattedDate)} at ${escapeHtml(formattedTime)} has been cancelled.</p>
    ${reason ? `<p style="margin:0;font-size:13px;color:#71717a;font-style:italic;">Reason: "${escapeHtml(reason)}"</p>` : ''}
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Cancelled: ${eventTitle} with ${hostName}`,
    html: wrapEmailLayout('Session Cancelled', bodyHtml),
    text: `Cancelled: ${eventTitle} originally scheduled for ${formattedDate} at ${formattedTime}.${reason ? ` Reason: ${reason}` : ''}`
  }, `cancel:${recipientEmail}`);
}

export async function sendReminderEmail({
  recipientEmail,
  recipientName = 'Candidate',
  hostName = 'Interviewer',
  eventTitle,
  meetingCode,
  offsetMinutes = 15
}) {
  if (!recipientEmail) return { success: false, reason: 'no_email' };
  if (!isDeliverableEmail(recipientEmail)) {
    return { success: true, simulated: true };
  }

  const origin = getSafeClientUrl();
  const meetingUrl = `${origin}/room/${encodeURIComponent(meetingCode)}`;
  const timeText = offsetMinutes >= 60 ? `${Math.round(offsetMinutes / 60)} hour(s)` : `${offsetMinutes} minutes`;

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#e4e4e7;">Hi <strong>${escapeHtml(recipientName)}</strong>,</p>
    <p style="margin:0 0 16px;font-size:14px;color:#a1a1aa;">Your interview <strong>${escapeHtml(eventTitle)}</strong> with ${escapeHtml(hostName)} starts in approximately <strong>${escapeHtml(timeText)}</strong>.</p>
    <p style="margin:0;"><a href="${escapeHtml(meetingUrl)}" style="background:#fafafa;color:#09090b;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;font-size:14px;">Enter Room Now</a></p>
  `;

  return dispatchMail({
    from: getFromAddress(),
    to: recipientEmail,
    subject: `Reminder: ${eventTitle} starts in ${timeText}`,
    html: wrapEmailLayout('Interview Starting Soon', bodyHtml),
    text: `Reminder: ${eventTitle} with ${hostName} starts in ${timeText}. Join: ${meetingUrl}`
  }, `reminder:${recipientEmail}`);
}
