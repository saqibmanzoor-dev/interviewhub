import Interview from '../models/Interview.js';
import { sendReminderEmail } from '../services/emailService.js';

let intervalTimer = null;
let isRunning = false;

export async function processReminders() {
  if (isRunning) return;
  isRunning = true;

  try {
    const now = new Date();
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const upcomingInterviews = await Interview.find({
      status: 'scheduled',
      scheduledStart: { $gte: now, $lte: next24h }
    })
      .populate('interviewerIds', 'name email notificationPreferences')
      .populate('candidateId', 'name email notificationPreferences');

    for (const interview of upcomingInterviews) {
      const diffMs = new Date(interview.scheduledStart).getTime() - now.getTime();
      const diffMinutes = Math.round(diffMs / 60_000);
      const milestones = [15, 60];

      for (const milestone of milestones) {
        if (Math.abs(diffMinutes - milestone) > 2) continue;

        const alreadySent = interview.remindersSent?.some((r) => r.offsetMinutes === milestone);
        if (alreadySent) continue;

        const host = interview.interviewerIds?.[0];
        const candidateEmail = interview.attendeeEmail || interview.candidateId?.email;
        const candidateName = interview.attendeeName || interview.candidateId?.name || 'Candidate';
        const candidateWantsEmails = interview.candidateId?.notificationPreferences?.emailReminders !== false;

        let deliveredAny = false;

        if (candidateEmail && candidateWantsEmails) {
          const candRes = await sendReminderEmail({
            recipientEmail: candidateEmail,
            recipientName: candidateName,
            hostName: host?.name || 'Interviewer',
            eventTitle: interview.title,
            meetingCode: interview.meetingCode,
            offsetMinutes: milestone
          });
          if (candRes.success) deliveredAny = true;
        }

        if (host?.email && host.notificationPreferences?.emailReminders !== false) {
          const hostRes = await sendReminderEmail({
            recipientEmail: host.email,
            recipientName: host.name,
            hostName: host.name,
            eventTitle: `${interview.title} (with ${candidateName})`,
            meetingCode: interview.meetingCode,
            offsetMinutes: milestone
          });
          if (hostRes.success) deliveredAny = true;
        }

        if (deliveredAny) {
          await Interview.updateOne(
            { _id: interview._id, 'remindersSent.offsetMinutes': { $ne: milestone } },
            { $push: { remindersSent: { offsetMinutes: milestone, sentAt: new Date() } } }
          );
        }
      }
    }
  } catch (err) {
    console.error('[ReminderWorker] Error processing scheduled reminders:', err.message);
  } finally {
    isRunning = false;
  }
}

export function startReminderWorker(intervalMs = 60_000) {
  if (intervalTimer) return;
  intervalTimer = setInterval(processReminders, intervalMs);
  if (typeof intervalTimer.unref === 'function') {
    intervalTimer.unref();
  }
}

export function stopReminderWorker() {
  if (intervalTimer) {
    clearInterval(intervalTimer);
    intervalTimer = null;
  }
}
