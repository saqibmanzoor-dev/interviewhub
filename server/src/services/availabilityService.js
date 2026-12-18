import EventType from '../models/EventType.js';
import AvailabilityRule from '../models/AvailabilityRule.js';
import TimeOff from '../models/TimeOff.js';
import Interview from '../models/Interview.js';
import User from '../models/User.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== 'string') return NaN;
  const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return NaN;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return NaN;
  return h * 60 + m;
}

function normalizeTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
    return tz.trim();
  } catch {
    return 'UTC';
  }
}

/**
 * Converts a wall-clock date/time in an IANA time zone into an exact UTC Date,
 * properly accounting for UTC offsets and DST transitions using Intl.
 */
export function zonedWallTimeToUtc(year, month, day, hour, minute, timeZone) {
  const tz = normalizeTimeZone(timeZone);
  const utcGuessMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const getOffsetMs = (ms) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(new Date(ms));

    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = Number(p.value);
    }
    const normalizedHour = map.hour === 24 ? 0 : map.hour;
    const asUtcMs = Date.UTC(map.year, map.month - 1, map.day, normalizedHour, map.minute, map.second, 0);
    return asUtcMs - ms;
  };

  const firstPass = utcGuessMs - getOffsetMs(utcGuessMs);
  const secondPass = utcGuessMs - getOffsetMs(firstPass);
  return new Date(secondPass);
}

/**
 * Formats a UTC Date into YYYY-MM-DD in the given IANA timezone.
 */
export function formatDateInTimeZoneYmd(date, timeZone) {
  const tz = normalizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Calculate available slots for an interviewer and event type on a specific date (YYYY-MM-DD)
 */
export async function calculateAvailableSlots({
  interviewerId,
  eventTypeId,
  dateString,
  requestedTimezone
}) {
  if (typeof dateString !== 'string' || !DATE_RE.test(dateString)) {
    const err = new Error('Invalid date format. Expected YYYY-MM-DD.');
    err.statusCode = 400;
    throw err;
  }

  const [year, month, day] = dateString.split('-').map(Number);
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    const err = new Error('Invalid calendar date.');
    err.statusCode = 400;
    throw err;
  }

  const eventType = await EventType.findById(eventTypeId);
  if (!eventType || !eventType.isActive) {
    const err = new Error('Event type not found or is currently inactive.');
    err.statusCode = 404;
    throw err;
  }

  const interviewer = await User.findById(interviewerId);
  if (!interviewer) {
    const err = new Error('Interviewer not found.');
    err.statusCode = 404;
    throw err;
  }

  const rule = await AvailabilityRule.findOne({ userId: interviewerId });
  const interviewerTz = normalizeTimeZone(rule?.timezone || interviewer.timezone || 'UTC');
  const displayTz = normalizeTimeZone(requestedTimezone || interviewerTz);

  // Local calendar day boundaries in interviewer's timezone
  const localDayStart = zonedWallTimeToUtc(year, month, day, 0, 0, interviewerTz);
  const nextDayUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const localDayEnd = new Date(
    zonedWallTimeToUtc(
      nextDayUtc.getUTCFullYear(),
      nextDayUtc.getUTCMonth() + 1,
      nextDayUtc.getUTCDate(),
      0,
      0,
      interviewerTz
    ).getTime() - 1
  );

  const now = new Date();

  // 1. Horizon constraint
  const maxDays = Math.max(1, Number(eventType.maxBookingHorizonDays ?? 30));
  const horizonLimit = new Date(now.getTime() + maxDays * 24 * 60 * 60 * 1000);
  if (localDayEnd < now || localDayStart > horizonLimit) {
    return { date: dateString, timezone: interviewerTz, displayTimezone: displayTz, slots: [] };
  }

  // 2. Time Off
  const timeOffActive = await TimeOff.findOne({
    userId: interviewerId,
    startDate: { $lte: localDayEnd },
    endDate: { $gte: localDayStart }
  });
  if (timeOffActive) {
    return { date: dateString, timezone: interviewerTz, displayTimezone: displayTz, slots: [] };
  }

  // 3. Daily Limit
  const dailyLimit = Number(eventType.dailyLimit ?? 0);
  if (dailyLimit > 0) {
    const activeBookingsCount = await Interview.countDocuments({
      interviewerIds: interviewerId,
      status: { $in: ['scheduled', 'in-progress'] },
      scheduledStart: { $gte: localDayStart, $lte: localDayEnd }
    });
    if (activeBookingsCount >= dailyLimit) {
      return { date: dateString, timezone: interviewerTz, displayTimezone: displayTz, slots: [] };
    }
  }

  // 4. Allowed intervals for target local date
  let intervals = [];
  const override = rule?.dateOverrides?.find((o) => o.date === dateString);

  if (override) {
    if (override.isUnavailable) {
      return { date: dateString, timezone: interviewerTz, displayTimezone: displayTz, slots: [] };
    }
    intervals = override.intervals || [];
  } else {
    const dayOfWeek = checkDate.getUTCDay();
    const dayKey = WEEKDAYS[dayOfWeek];
    if (rule?.weeklySchedule) {
      const daySchedule = rule.weeklySchedule[dayKey];
      if (daySchedule?.enabled) {
        intervals = daySchedule.intervals || [];
      }
    } else if (dayOfWeek >= 1 && dayOfWeek <= 5) {
      intervals = [{ start: '09:00', end: '17:00' }];
    }
  }

  if (intervals.length === 0) {
    return { date: dateString, timezone: interviewerTz, displayTimezone: displayTz, slots: [] };
  }

  // 5. Fetch existing bookings with wide buffer window (24h padding covers any buffer size)
  const durationMinutes = Math.max(5, Number(eventType.duration ?? 45));
  const durationMs = durationMinutes * 60 * 1000;
  const bufferBeforeMs = Math.max(0, Number(eventType.bufferBefore ?? 0)) * 60 * 1000;
  const bufferAfterMs = Math.max(0, Number(eventType.bufferAfter ?? 0)) * 60 * 1000;
  const slotIntervalMinutes = Math.max(5, Number(eventType.slotIntervalMinutes ?? 30));
  const minimumNoticeMs = Math.max(0, Number(eventType.minimumNoticeHours ?? 0)) * 60 * 60 * 1000;
  const earliestAllowedSlot = new Date(now.getTime() + minimumNoticeMs);

  const queryPadMs = Math.max(4 * 60 * 60 * 1000, bufferBeforeMs + bufferAfterMs + durationMs);
  const existingInterviews = await Interview.find({
    interviewerIds: interviewerId,
    status: { $in: ['scheduled', 'in-progress'] },
    scheduledStart: { $lte: new Date(localDayEnd.getTime() + queryPadMs) },
    scheduledEnd: { $gte: new Date(localDayStart.getTime() - queryPadMs) }
  }).lean();

  const availableSlots = [];

  for (const interval of intervals) {
    const startMins = parseTimeToMinutes(interval.start);
    const endMins = parseTimeToMinutes(interval.end);
    if (!Number.isFinite(startMins) || !Number.isFinite(endMins) || startMins >= endMins) {
      continue;
    }

    for (let cur = startMins; cur + durationMinutes <= endMins; cur += slotIntervalMinutes) {
      const slotHour = Math.floor(cur / 60);
      const slotMinute = cur % 60;
      const slotStart = zonedWallTimeToUtc(year, month, day, slotHour, slotMinute, interviewerTz);
      const slotEnd = new Date(slotStart.getTime() + durationMs);

      if (slotStart < earliestAllowedSlot || slotStart > horizonLimit) {
        continue;
      }

      const protectedStart = slotStart.getTime() - bufferBeforeMs;
      const protectedEnd = slotEnd.getTime() + bufferAfterMs;

      const hasConflict = existingInterviews.some((booking) => {
        const bStart = new Date(booking.scheduledStart).getTime();
        const bEnd = new Date(booking.scheduledEnd).getTime();
        return protectedStart < bEnd && protectedEnd > bStart;
      });

      if (!hasConflict) {
        availableSlots.push({
          start: slotStart.toISOString(),
          end: slotEnd.toISOString(),
          label: `${String(slotHour).padStart(2, '0')}:${String(slotMinute).padStart(2, '0')}`
        });
      }
    }
  }

  return {
    date: dateString,
    timezone: interviewerTz,
    displayTimezone: displayTz,
    eventType: {
      id: eventType._id,
      title: eventType.title,
      duration: durationMinutes
    },
    slots: availableSlots
  };
}
