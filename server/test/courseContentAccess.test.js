import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isCourseContentExpired,
  isCourseContentExpiredFor,
} from '../src/middleware/courseContentAccess.js';

const start = new Date('2026-01-01T00:00:00.000Z');
const course = { durationDays: 30, hideContentAfterDuration: true };

test('course content stays available until the configured duration elapses', () => {
  assert.equal(
    isCourseContentExpired(
      { role: 'student', courseAccessStartedAt: start },
      course,
      new Date('2026-01-30T23:59:59.999Z'),
    ),
    false,
  );
  assert.equal(
    isCourseContentExpired(
      { role: 'student', courseAccessStartedAt: start },
      course,
      new Date('2026-01-31T00:00:00.000Z'),
    ),
    true,
  );
});

test('disabled expiry and admins retain course content access', () => {
  assert.equal(
    isCourseContentExpired(
      { role: 'student', courseAccessStartedAt: start },
      { ...course, hideContentAfterDuration: false },
      new Date('2027-01-01T00:00:00.000Z'),
    ),
    false,
  );
  assert.equal(
    isCourseContentExpired(
      { role: 'admin' },
      course,
      new Date('2027-01-01T00:00:00.000Z'),
    ),
    false,
  );
});

test('missing start date fails closed when expiry is enabled', () => {
  assert.equal(
    isCourseContentExpired(
      { role: 'student' },
      course,
      new Date('2026-01-02T00:00:00.000Z'),
    ),
    true,
  );
});

test('notes and videos expire independently using their own durations', () => {
  const courseWithSeparateDurations = {
    notesDurationDays: 30,
    hideNotesAfterDuration: true,
    videosDurationDays: 90,
    hideVideosAfterDuration: true,
  };
  const student = { role: 'student', courseAccessStartedAt: start };

  assert.equal(
    isCourseContentExpiredFor(student, courseWithSeparateDurations, 'notes', new Date('2026-02-01T00:00:00.000Z')),
    true,
  );
  assert.equal(
    isCourseContentExpiredFor(student, courseWithSeparateDurations, 'videos', new Date('2026-02-01T00:00:00.000Z')),
    false,
  );
  assert.equal(
    isCourseContentExpiredFor(student, courseWithSeparateDurations, 'videos', new Date('2026-04-01T00:00:00.000Z')),
    true,
  );
});

test('courses without separate settings retain their existing shared expiry', () => {
  const student = { role: 'student', courseAccessStartedAt: start };

  assert.equal(
    isCourseContentExpiredFor(student, course, 'notes', new Date('2026-01-31T00:00:00.000Z')),
    true,
  );
  assert.equal(
    isCourseContentExpiredFor(student, course, 'videos', new Date('2026-01-30T00:00:00.000Z')),
    false,
  );
});

test('a disabled content-specific expiry stays available after its duration', () => {
  assert.equal(
    isCourseContentExpiredFor(
      { role: 'student', courseAccessStartedAt: start },
      {
        notesDurationDays: 1,
        hideNotesAfterDuration: false,
        videosDurationDays: 1,
        hideVideosAfterDuration: true,
      },
      'notes',
      new Date('2026-02-01T00:00:00.000Z'),
    ),
    false,
  );
});
