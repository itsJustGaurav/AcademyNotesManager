import { Router } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Session from '../models/Session.js';
import User from '../models/User.js';
import Video from '../models/Video.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import { driveApiRequest, getDriveConnection } from '../storage/driveStorage.js';

const router = Router();

function isAuthorizedForVideo(user, video) {
  if (user.role === 'admin') return true;
  if (String(video.courseId) !== String(user.selectedCourse)) return false;
  const authorizedPartIds = [
    ...(user.selectedCourseParts || []).map((id) => String(id)),
    ...(user.selectedCoursePart ? [String(user.selectedCoursePart)] : []),
  ];
  return !video.coursePartId || authorizedPartIds.includes(String(video.coursePartId));
}

router.get('/', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  const filter = { isPublished: true };
  if (req.user.role !== 'admin') {
    if (!req.user.selectedCourse) return res.json([]);
    filter.courseId = req.user.selectedCourse;
    const partIds = [
      ...(req.user.selectedCourseParts || []),
      ...(req.user.selectedCoursePart ? [req.user.selectedCoursePart] : []),
    ];
    filter[partIds.length ? '$or' : 'coursePartId'] = partIds.length
      ? [{ coursePartId: { $in: partIds } }, { coursePartId: null }]
      : null;
  }
  res.json(await Video.find(filter).populate('courseId', 'courseName parts')
    .select('title courseId coursePartId createdAt'));
}));

router.get('/:id/playback', requireAuth, requireApproved, asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Video unavailable' });
  const video = await Video.findOne({ _id: req.params.id, isPublished: true });
  if (!video || !isAuthorizedForVideo(req.user, video)) {
    return res.status(404).json({ message: 'Video unavailable' });
  }
  const token = jwt.sign({
    uid: String(req.user._id),
    deviceId: req.deviceId,
    videoId: String(video._id),
    purpose: 'video-playback',
  }, process.env.JWT_SECRET, { expiresIn: '2h' });
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.json({
    streamUrl: `/api/videos/${video._id}/stream?token=${encodeURIComponent(token)}`,
  });
}));

router.get('/:id/stream', asyncHandler(async (req, res) => {
  let payload;
  try {
    payload = jwt.verify(req.query.token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Playback session expired. Reopen the video.' });
  }
  if (payload.purpose !== 'video-playback' || payload.videoId !== req.params.id ||
      !mongoose.isValidObjectId(payload.uid)) {
    return res.status(401).json({ message: 'Invalid playback session' });
  }
  const [user, session, video, connection] = await Promise.all([
    User.findById(payload.uid),
    Session.findOne({
      userId: payload.uid,
      deviceId: payload.deviceId,
      expiresAt: { $gt: new Date() },
    }),
    Video.findOne({ _id: req.params.id, isPublished: true }),
    getDriveConnection(),
  ]);
  if (!user || user.status === 'blocked' || (user.role !== 'admin' && user.status !== 'approved') ||
      !session) {
    return res.status(401).json({ message: 'Session expired or replaced' });
  }
  if (!video || !isAuthorizedForVideo(user, video)) {
    return res.status(403).json({ message: 'Video access denied' });
  }
  if (!connection) return res.status(503).json({ message: 'Google Drive is not connected' });

  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(video.driveFileId)}`);
  url.searchParams.set('alt', 'media');
  const headers = {};
  if (typeof req.headers.range === 'string') headers.Range = req.headers.range;
  const driveResponse = await driveApiRequest(connection, url, { headers });
  if (!driveResponse.ok && driveResponse.status !== 206) {
    if (driveResponse.status === 404) return res.status(404).json({ message: 'Video file is unavailable in Google Drive' });
    console.error(`[Video stream] Google Drive returned status ${driveResponse.status}`);
    return res.status(502).json({ message: 'Unable to stream video from Google Drive' });
  }

  res.status(driveResponse.status);
  res.setHeader('Content-Type', video.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  for (const header of ['content-length', 'content-range']) {
    const value = driveResponse.headers.get(header);
    if (value) res.setHeader(header, value);
  }
  if (!driveResponse.body) return res.end();
  const { Readable } = await import('node:stream');
  Readable.fromWeb(driveResponse.body).on('error', (error) => {
    if (!res.headersSent) res.status(502).json({ message: 'Video stream interrupted' });
    else res.destroy(error);
  }).pipe(res);
}));

export default router;
