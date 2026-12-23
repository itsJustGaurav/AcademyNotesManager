import Course from '../models/Course.js';

const millisecondsPerDay = 24 * 60 * 60 * 1000;

function isExpired(user, hideAfterDuration, durationDays, now) {
  if (
    user.role === 'admin' ||
    !hideAfterDuration ||
    !Number.isInteger(durationDays) ||
    durationDays < 1
  ) {
    return false;
  }

  const startedAt = user.courseAccessStartedAt
    ? new Date(user.courseAccessStartedAt).getTime()
    : Number.NaN;
  if (!Number.isFinite(startedAt)) return true;

  const expiresAt = startedAt + durationDays * millisecondsPerDay;
  return now.getTime() >= expiresAt;
}

export function isCourseContentExpired(user, course, now = new Date()) {
  return isExpired(user, course?.hideContentAfterDuration, course?.durationDays, now);
}

export function isCourseContentExpiredFor(user, course, contentType, now = new Date()) {
  const durationKey = contentType === 'notes' ? 'notesDurationDays' : 'videosDurationDays';
  const hideKey = contentType === 'notes' ? 'hideNotesAfterDuration' : 'hideVideosAfterDuration';
  const hasDedicatedSettings = course?.[durationKey] !== undefined || course?.[hideKey] !== undefined;
  return hasDedicatedSettings
    ? isExpired(user, course?.[hideKey], course?.[durationKey], now)
    : isCourseContentExpired(user, course, now);
}

export async function hasCourseContentAccess(user, contentType) {
  if (user.role === 'admin') return true;
  if (!user.selectedCourse) return false;

  const course = await Course.findById(user.selectedCourse)
    .select('durationDays hideContentAfterDuration notesDurationDays hideNotesAfterDuration videosDurationDays hideVideosAfterDuration')
    .lean();
  return Boolean(course && !isCourseContentExpiredFor(user, course, contentType));
}
