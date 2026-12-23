import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Announcement from '../models/Announcement.js';
import Course from '../models/Course.js';
import Note from '../models/Note.js';
import Video from '../models/Video.js';
import User from '../models/User.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { hasCourseContentAccess } from '../middleware/courseContentAccess.js';

const router = Router();
router.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1200,
  }),
  requireAuth,
  requireApproved,
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    keyGenerator: (req) => req.user._id.toString(),
  }),
);

router.get('/', asyncHandler(async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const announcementFilter = isAdmin
    ? {}
    : {
        isVisible: true,
        $or: [{ courseId: null }, { courseId: req.user.selectedCourse }],
      };
  const [canViewNotes, canViewVideos] = isAdmin
    ? [true, true]
    : await Promise.all([
        hasCourseContentAccess(req.user, 'notes'),
        hasCourseContentAccess(req.user, 'videos'),
      ]);
  let noteFilter;
  let videoFilter;
  const createContentFilter = () => {
    if (!req.user.selectedCourse) return null;
    const filter = {
      courseId: req.user.selectedCourse,
      isPublished: true,
    };
    const partIds = [
      ...(req.user.selectedCourseParts || []),
      ...(req.user.selectedCoursePart ? [req.user.selectedCoursePart] : []),
    ];
    filter[partIds.length ? '$or' : 'coursePartId'] = partIds.length
      ? [
          { coursePartId: { $in: partIds } },
          { coursePartId: null },
        ]
      : null;
    return filter;
  };
  if (isAdmin) {
    noteFilter = { isPublished: true };
    videoFilter = noteFilter;
  } else {
    noteFilter = canViewNotes ? createContentFilter() : null;
    videoFilter = canViewVideos ? createContentFilter() : null;
  }

  const noteQuery = noteFilter
    ? Note.find(noteFilter).populate('courseId', 'courseName parts')
    : Promise.resolve([]);
  if (!isAdmin && noteFilter) {
    noteQuery.select('title courseId coursePartId createdAt');
  }

  const [notes, videos, announcements] = await Promise.all([
    noteQuery,
    videoFilter
      ? Video.find(videoFilter).populate('courseId', 'courseName parts')
      : Promise.resolve([]),
    Announcement.find({ ...announcementFilter })
      .populate('courseId', 'courseName')
      .sort(isAdmin ? { createdAt: -1 } : { isHighlighted: -1, createdAt: -1 }),
  ]);
  const data = { notes, videos, announcements };
  data.notes = [...data.notes].sort((a,b) =>
    String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric:true, sensitivity:'base' })
  );
  data.videos = [...data.videos].sort((a,b) =>
    String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric:true, sensitivity:'base' })
  );

  if (isAdmin) {
    [data.students, data.courses] = await Promise.all([
      User.find({ role: 'student' })
        .populate('selectedCourse', 'courseName parts')
        .sort({ createdAt: -1 }),
      Course.find({ isActive: true }).select('courseName description parts durationDays hideContentAfterDuration notesDurationDays hideNotesAfterDuration videosDurationDays hideVideosAfterDuration'),
    ]);
  }

  res.json(data);
}));

export default router;
