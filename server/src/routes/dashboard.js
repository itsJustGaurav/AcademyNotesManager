import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Announcement from '../models/Announcement.js';
import Course from '../models/Course.js';
import Note from '../models/Note.js';
import Video from '../models/Video.js';
import User from '../models/User.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';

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
  let noteFilter;
  let videoFilter;
  if (isAdmin) {
    noteFilter = { isPublished: true };
    videoFilter = { isPublished: true };
  } else if (req.user.selectedCourse) {
    noteFilter = {
      courseId: req.user.selectedCourse,
      isPublished: true,
    };
    videoFilter = {
      courseId: req.user.selectedCourse,
      isPublished: true,
    };
    const partIds = [
      ...(req.user.selectedCourseParts || []),
      ...(req.user.selectedCoursePart ? [req.user.selectedCoursePart] : []),
    ];
    noteFilter[partIds.length ? '$or' : 'coursePartId'] = partIds.length
      ? [
          { coursePartId: { $in: partIds } },
          { coursePartId: null },
        ]
      : null;
    videoFilter[partIds.length ? '$or' : 'coursePartId'] = partIds.length
      ? [
          { coursePartId: { $in: partIds } },
          { coursePartId: null },
        ]
      : null;
  } else {
    noteFilter = null;
    videoFilter = null;
  }

  const noteQuery = noteFilter
    ? Note.find(noteFilter).populate('courseId', 'courseName parts')
    : Promise.resolve([]);
  const videoQuery = videoFilter
    ? Video.find(videoFilter).populate('courseId', 'courseName parts')
      .select('title courseId coursePartId createdAt')
    : Promise.resolve([]);
  if (!isAdmin && noteFilter) {
    noteQuery.select('title courseId coursePartId createdAt');
  }

  const [notes, videos, announcements] = await Promise.all([
    noteQuery,
    videoQuery,
    Announcement.find({ ...announcementFilter })
      .populate('courseId', 'courseName')
      .sort(isAdmin ? { createdAt: -1 } : { isHighlighted: -1, createdAt: -1 }),
  ]);
  const data = { notes, videos, announcements };

  if (isAdmin) {
    [data.students, data.courses] = await Promise.all([
      User.find({ role: 'student' })
        .populate('selectedCourse', 'courseName parts')
        .sort({ createdAt: -1 }),
      Course.find({ isActive: true }).select('courseName description parts'),
    ]);
  }

  res.json(data);
}));

export default router;
