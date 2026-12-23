import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import Video from '../models/Video.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { hasCourseContentAccess } from '../middleware/courseContentAccess.js';
import { videoUploadDir } from '../storage/videoStorage.js';

const router = Router();
router.use(requireAuth, requireApproved);
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 2400,
  keyGenerator: (req) => req.user._id.toString(),
}));

async function findAuthorizedVideo(req, res) {
  const video = await Video.findById(req.params.id);
  if (!video || !video.isPublished) {
    res.status(404).json({ message: 'Video unavailable' });
    return null;
  }
  if (req.user.role !== 'admin' && String(video.courseId) !== String(req.user.selectedCourse)) {
    res.status(403).json({ message: 'Course access denied' });
    return null;
  }
  if (!(await hasCourseContentAccess(req.user, 'videos'))) {
    res.status(404).json({ message: 'Video unavailable' });
    return null;
  }
  if (req.user.role !== 'admin' && video.coursePartId) {
    const authorizedPartIds = [
      ...(req.user.selectedCourseParts || []).map((id) => String(id)),
      ...(req.user.selectedCoursePart ? [String(req.user.selectedCoursePart)] : []),
    ];
    if (!authorizedPartIds.includes(String(video.coursePartId))) {
      res.status(403).json({ message: 'Course part access denied' });
      return null;
    }
  }
  if (video.status !== 'ready') {
    res.status(409).json({ message: video.status === 'processing' ? 'Video is still processing' : 'Video processing failed' });
    return null;
  }
  return video;
}

router.get('/', asyncHandler(async (req, res) => {
  let filter = { isPublished: true };
  if (req.user.role !== 'admin') {
    if (!req.user.selectedCourse) return res.json([]);
    const partIds = [
      ...(req.user.selectedCourseParts || []),
      ...(req.user.selectedCoursePart ? [req.user.selectedCoursePart] : []),
    ];
    filter.courseId = req.user.selectedCourse;
    if (!(await hasCourseContentAccess(req.user, 'videos'))) return res.json([]);
    filter[partIds.length ? '$or' : 'coursePartId'] = partIds.length
      ? [{ coursePartId: { $in: partIds } }, { coursePartId: null }]
      : null;
  }
  const videos = await Video.find(filter).populate('courseId', 'courseName parts').select('title courseId coursePartId status durationSeconds createdAt');
  res.json(videos.sort((a,b) => a.title.localeCompare(b.title, undefined, { numeric:true, sensitivity:'base' })));
}));

router.get('/:id/source', asyncHandler(async (req, res) => {
  const video = await findAuthorizedVideo(req, res);
  if (!video) return;
  const filepath = path.join(videoUploadDir, video.storageName);
  if (!fs.existsSync(filepath)) return res.status(404).json({ message: 'Source video unavailable' });
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('Accept-Ranges', 'bytes');
  res.sendFile(filepath);
}));

router.get('/:id/master.m3u8', asyncHandler(async (req, res) => {
  const video = await findAuthorizedVideo(req, res);
  if (!video) return;
  const filepath = path.join(videoUploadDir, `${video.storageName}.hls`, 'master.m3u8');
  if (!fs.existsSync(filepath)) return res.status(404).json({ message: 'HLS playlist unavailable' });
  res.setHeader('Cache-Control', 'no-store, private');
  res.type('application/vnd.apple.mpegurl');
  res.sendFile(filepath);
}));

router.get('/:id/:variant.m3u8', asyncHandler(async (req, res) => {
  const video = await findAuthorizedVideo(req, res);
  if (!video) return;
  if (!['360p', '720p', '1080p'].includes(req.params.variant)) return res.status(404).json({ message: 'Variant unavailable' });
  const filepath = path.join(videoUploadDir, `${video.storageName}.hls`, `${req.params.variant}.m3u8`);
  if (!fs.existsSync(filepath)) return res.status(404).json({ message: 'Playlist unavailable' });
  res.setHeader('Cache-Control', 'no-store, private');
  res.type('application/vnd.apple.mpegurl');
  res.sendFile(filepath);
}));

router.get('/:id/:segment', asyncHandler(async (req, res) => {
  const segmentMatch = req.params.segment.match(/^((?:360p|720p|1080p)_[a-z0-9_-]+\.ts)$/i);
  if (!segmentMatch) return res.status(404).json({ message: 'Segment unavailable' });
  req.params.variant = req.params.segment.startsWith('360p') ? '360p'
    : req.params.segment.startsWith('720p') ? '720p'
      : '1080p';
  req.params.segment = segmentMatch[1];
  const video = await findAuthorizedVideo(req, res);
  if (!video) return;
  const hlsDir = path.resolve(videoUploadDir, `${video.storageName}.hls`);
  const filepath = path.resolve(hlsDir, req.params.segment);
  if (path.dirname(filepath) !== hlsDir || !fs.existsSync(filepath)) return res.status(404).json({ message: 'Segment unavailable' });
  res.setHeader('Cache-Control', 'no-store, private');
  res.type('video/mp2t');
  res.sendFile(filepath);
}));

router.get('/:id/:variant/:segment', asyncHandler(async (req, res) => {
  const video = await findAuthorizedVideo(req, res);
  if (!video) return;
  if (!['360p', '720p', '1080p'].includes(req.params.variant)) return res.status(404).json({ message: 'Variant unavailable' });
  if (!/^[a-z0-9_-]+\.ts$/i.test(req.params.segment)) return res.status(404).json({ message: 'Segment unavailable' });
  if (!req.params.segment.startsWith(`${req.params.variant}_`)) return res.status(404).json({ message: 'Segment unavailable' });
  const hlsDir = path.resolve(videoUploadDir, `${video.storageName}.hls`);
  const filepath = path.resolve(hlsDir, req.params.segment);
  if (path.dirname(filepath) !== hlsDir || !fs.existsSync(filepath)) return res.status(404).json({ message: 'Segment unavailable' });
  res.setHeader('Cache-Control', 'no-store, private');
  res.type('video/mp2t');
  res.sendFile(filepath);
}));

export default router;
