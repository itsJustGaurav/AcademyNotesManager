import express, { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import Course from '../models/Course.js';
import Note from '../models/Note.js';
import Video from '../models/Video.js';
import DriveConnection from '../models/DriveConnection.js';
import DriveOAuthState from '../models/DriveOAuthState.js';
import DriveUpload from '../models/DriveUpload.js';
import Session from '../models/Session.js';
import Announcement from '../models/Announcement.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { deletePdf, storePdf } from '../storage/pdfStorage.js';
import {
  createDriveOAuthClient,
  createDriveResumableUpload,
  decryptDriveSecret,
  deleteDriveFile,
  encryptDriveSecret,
  getDriveConnection,
  getDriveUserEmail,
  MAX_DRIVE_VIDEO_BYTES,
  DRIVE_CHUNK_BYTES,
  queryDriveUpload,
  sendDriveUploadChunk,
} from '../storage/driveStorage.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits:{ fileSize: 25*1024*1024 }, fileFilter: (_,f,cb) => cb(null, f.mimetype === 'application/pdf' && path.extname(f.originalname).toLowerCase()==='.pdf') });
const videoChunk = express.raw({ type: 'application/octet-stream', limit: DRIVE_CHUNK_BYTES });
const videoChunkRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  keyGenerator: (req) => req.user._id.toString(),
  handler: (_, res) => res.status(429).json({
    message: 'Video upload is temporarily rate limited',
    retryAfterSeconds: 60,
  }),
});

function sendFreshJson(res, data) {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'Content-Type': 'application/json; charset=utf-8',
  });
  return res.status(200).end(JSON.stringify(data));
}

async function saveCompletedVideo(upload, file, res) {
  if (!file?.id) throw new Error('Google Drive completed the upload without returning a file ID');
  const video = await Video.create({
    title: upload.title,
    courseId: upload.courseId,
    coursePartId: upload.coursePartId,
    driveFileId: file.id,
    originalName: upload.originalName,
    mimeType: upload.mimeType,
    size: Number(file.size) || upload.totalBytes,
    uploadedBy: upload.userId,
  });
  await upload.deleteOne();
  return res.json({ complete: true, video });
}

async function findOwnedVideoUpload(req, res) {
  if (!mongoose.isValidObjectId(req.params.uploadId)) {
    res.status(404).json({ message: 'Video upload not found' });
    return null;
  }
  const uploadRecord = await DriveUpload.findOne({
    _id: req.params.uploadId,
    userId: req.user._id,
    expiresAt: { $gt: new Date() },
  });
  if (!uploadRecord) {
    res.status(404).json({ message: 'Video upload not found or expired' });
    return null;
  }
  return uploadRecord;
}

router.get('/drive/callback', asyncHandler(async (req, res) => {
  const frontendUrl = (process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || '').trim().replace(/\/+$/, '');
  const finish = (result) => res.redirect(303, `${frontendUrl}/?drive=${result}`);
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (!state || state.length > 200) return res.status(400).send('Invalid Google Drive connection state');
  const stateHash = crypto.createHash('sha256').update(state).digest('hex');
  const savedState = await DriveOAuthState.findOneAndDelete({
    stateHash,
    expiresAt: { $gt: new Date() },
  });
  if (!savedState) return res.status(400).send('Google Drive connection request expired. Please try again.');
  const adminUser = await User.findById(savedState.userId);
  if (!adminUser || adminUser.role !== 'admin' || adminUser.status === 'blocked') {
    return res.status(403).send('The administrator account is no longer active');
  }
  if (req.query.error) return finish('error');
  if (typeof req.query.code !== 'string') return finish('error');

  const oauthClient = createDriveOAuthClient();
  const { tokens } = await oauthClient.getToken(req.query.code);
  oauthClient.setCredentials(tokens);
  const accessToken = tokens.access_token || (await oauthClient.getAccessToken()).token;
  if (!accessToken) throw new Error('Google did not provide an access token');
  const email = await getDriveUserEmail(accessToken);
  const existing = await getDriveConnection();
  let encryptedRefreshToken = existing?.email.toLowerCase() === email.toLowerCase()
    ? existing.encryptedRefreshToken
    : null;
  if (tokens.refresh_token) encryptedRefreshToken = encryptDriveSecret(tokens.refresh_token);
  if (!encryptedRefreshToken) {
    throw new Error('Google did not provide a refresh token. Disconnect the app in Google Account permissions, then connect again.');
  }
  await DriveConnection.findOneAndUpdate(
    { key: 'primary' },
    { $set: { email, encryptedRefreshToken } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  finish('connected');
}));

router.use(requireAuth, requireAdmin);
router.get('/drive/status', asyncHandler(async (_, res) => {
  const connection = await getDriveConnection();
  return sendFreshJson(res, {
    connected: Boolean(connection),
    email: connection?.email || null,
    configured: Boolean(
      process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REDIRECT_URI &&
      process.env.GOOGLE_DRIVE_TOKEN_KEY
    ),
  });
}));
router.post('/drive/connect', asyncHandler(async (req, res) => {
  const oauthClient = createDriveOAuthClient();
  encryptDriveSecret('configuration-check');
  const state = crypto.randomBytes(32).toString('base64url');
  await DriveOAuthState.create({
    stateHash: crypto.createHash('sha256').update(state).digest('hex'),
    userId: req.user._id,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  const authorizationUrl = oauthClient.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'],
    state,
  });
  res.json({ authorizationUrl });
}));
router.delete('/drive', asyncHandler(async (_, res) => {
  await DriveConnection.deleteOne({ key: 'primary' });
  res.json({ ok: true });
}));
router.get('/videos', asyncHandler(async (_, res) => {
  const videos = await Video.find().populate('courseId', 'courseName parts').sort({ createdAt: -1 });
  return sendFreshJson(res, videos);
}));
router.post('/videos/uploads', asyncHandler(async (req, res) => {
  const { title, courseId, coursePartId, originalName, mimeType, size } = req.body;
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanName = typeof originalName === 'string'
    ? path.basename(originalName.replaceAll('\\', '/')).trim()
    : '';
  const byteCount = Number(size);
  if (!cleanTitle || cleanTitle.length > 120 || !cleanName || cleanName.length > 255 ||
      typeof mimeType !== 'string' || !mimeType.startsWith('video/') ||
      !Number.isSafeInteger(byteCount) || byteCount <= 0 || byteCount > MAX_DRIVE_VIDEO_BYTES) {
    return res.status(400).json({ message: 'A title, video file, and valid video size are required' });
  }
  if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({ message: 'Valid course required' });
  const course = await Course.findById(courseId);
  if (!course) return res.status(400).json({ message: 'Valid course required' });
  let coursePart = null;
  if (coursePartId) {
    coursePart = course.parts.id(coursePartId);
    if (!coursePart) return res.status(400).json({ message: 'Invalid course part' });
  }
  const connection = await getDriveConnection();
  if (!connection) return res.status(409).json({ message: 'Connect Google Drive before uploading videos' });
  const uploadUrl = await createDriveResumableUpload(connection, {
    filename: cleanName,
    mimeType,
    size: byteCount,
  });
  const uploadRecord = await DriveUpload.create({
    userId: req.user._id,
    title: cleanTitle,
    courseId: course._id,
    coursePartId: coursePart?._id || null,
    originalName: cleanName,
    mimeType,
    totalBytes: byteCount,
    encryptedUploadUrl: encryptDriveSecret(uploadUrl),
    expiresAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
  });
  res.status(201).json({
    uploadId: uploadRecord._id,
    uploadedBytes: 0,
    chunkBytes: DRIVE_CHUNK_BYTES,
  });
}));
router.get('/videos/uploads/:uploadId', asyncHandler(async (req, res) => {
  const uploadRecord = await findOwnedVideoUpload(req, res);
  if (!uploadRecord) return;
  const connection = await getDriveConnection();
  if (!connection) return res.status(409).json({ message: 'Google Drive is disconnected' });
  const uploadUrl = decryptDriveSecret(uploadRecord.encryptedUploadUrl);
  const status = await queryDriveUpload(connection, uploadUrl, uploadRecord.totalBytes);
  if (status.complete) return saveCompletedVideo(uploadRecord, status.file, res);
  uploadRecord.uploadedBytes = status.uploadedBytes;
  await uploadRecord.save();
  res.json({
    uploadId: uploadRecord._id,
    uploadedBytes: uploadRecord.uploadedBytes,
    totalBytes: uploadRecord.totalBytes,
    originalName: uploadRecord.originalName,
    title: uploadRecord.title,
    courseId: uploadRecord.courseId,
    coursePartId: uploadRecord.coursePartId,
  });
}));
router.put('/videos/uploads/:uploadId', videoChunkRateLimit, videoChunk, asyncHandler(async (req, res) => {
  const uploadRecord = await findOwnedVideoUpload(req, res);
  if (!uploadRecord) return;
  const chunk = req.body;
  const start = Number(req.get('X-Upload-Offset'));
  if (!Buffer.isBuffer(chunk) || !chunk.length || chunk.length > DRIVE_CHUNK_BYTES ||
      !Number.isSafeInteger(start) || start < 0 || start + chunk.length > uploadRecord.totalBytes ||
      (start + chunk.length < uploadRecord.totalBytes && chunk.length % (256 * 1024) !== 0)) {
    return res.status(400).json({ message: 'Invalid video upload chunk' });
  }
  const connection = await getDriveConnection();
  if (!connection) return res.status(409).json({ message: 'Google Drive is disconnected' });
  const uploadUrl = decryptDriveSecret(uploadRecord.encryptedUploadUrl);
  if (uploadRecord.uploadedBytes !== start) {
    return res.status(409).json({
      message: 'Upload position changed; check the current upload position',
      uploadedBytes: uploadRecord.uploadedBytes,
    });
  }
  const status = await sendDriveUploadChunk(connection, uploadUrl, chunk, start, uploadRecord.totalBytes);
  if (status.complete) return saveCompletedVideo(uploadRecord, status.file, res);
  uploadRecord.uploadedBytes = status.uploadedBytes;
  await uploadRecord.save();
  res.json({
    complete: false,
    uploadedBytes: uploadRecord.uploadedBytes,
    totalBytes: uploadRecord.totalBytes,
  });
}));
router.delete('/videos/uploads/:uploadId', asyncHandler(async (req, res) => {
  const uploadRecord = await findOwnedVideoUpload(req, res);
  if (!uploadRecord) return;
  await uploadRecord.deleteOne();
  res.json({ ok: true });
}));
router.post('/videos/:id/unpublish', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Video not found' });
  const video = await Video.findByIdAndUpdate(req.params.id, { isPublished: false }, { new: true });
  if (!video) return res.status(404).json({ message: 'Video not found' });
  res.json(video);
}));
router.post('/videos/:id/publish', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Video not found' });
  const video = await Video.findByIdAndUpdate(req.params.id, { isPublished: true }, { new: true });
  if (!video) return res.status(404).json({ message: 'Video not found' });
  res.json(video);
}));
router.delete('/videos/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Video not found' });
  const video = await Video.findById(req.params.id);
  if (!video) return res.status(404).json({ message: 'Video not found' });
  const connection = await getDriveConnection();
  if (!connection) return res.status(409).json({ message: 'Reconnect Google Drive before deleting this video' });
  await deleteDriveFile(connection, video.driveFileId);
  await video.deleteOne();
  res.json({ ok: true });
}));
router.get('/students', asyncHandler(async (_,res) => res.json(await User.find({ role:'student' }).populate('selectedCourse','courseName parts').sort({createdAt:-1}))));
router.get('/announcements', asyncHandler(async (_,res) => res.json(await Announcement.find().populate('courseId','courseName').sort({createdAt:-1}))));
router.post('/announcements', asyncHandler(async (req,res) => {
  const { title, message, courseId = null, isVisible = true, isHighlighted = false } = req.body;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
    return res.status(400).json({message:'Title is required (max 120 characters)'});
  }
  if (typeof message !== 'string' || !message.trim() || message.trim().length > 2000) {
    return res.status(400).json({message:'Message is required (max 2000 characters)'});
  }
  if (typeof isVisible !== 'boolean' || typeof isHighlighted !== 'boolean') {
    return res.status(400).json({message:'Visibility and highlight must be booleans'});
  }
  let selectedCourse = null;
  if (courseId) {
    if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({message:'Invalid course'});
    selectedCourse = await Course.findById(courseId);
    if (!selectedCourse) return res.status(400).json({message:'Invalid course'});
  }
  const announcement = await Announcement.create({
    title: title.trim(),
    message: message.trim(),
    courseId: selectedCourse?._id || null,
    isVisible,
    isHighlighted,
    createdBy: req.user._id
  });
  res.status(201).json(await announcement.populate('courseId','courseName'));
}));
router.patch('/announcements/:id', asyncHandler(async (req,res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({message:'Announcement not found'});
  const announcement = await Announcement.findById(req.params.id);
  if (!announcement) return res.status(404).json({message:'Announcement not found'});
  const { title, message, courseId, isVisible, isHighlighted } = req.body;
  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
      return res.status(400).json({message:'Title is required (max 120 characters)'});
    }
    announcement.title = title.trim();
  }
  if (message !== undefined) {
    if (typeof message !== 'string' || !message.trim() || message.trim().length > 2000) {
      return res.status(400).json({message:'Message is required (max 2000 characters)'});
    }
    announcement.message = message.trim();
  }
  if (courseId !== undefined) {
    if (!courseId) announcement.courseId = null;
    else {
      if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({message:'Invalid course'});
      const course = await Course.findById(courseId);
      if (!course) return res.status(400).json({message:'Invalid course'});
      announcement.courseId = course._id;
    }
  }
  if (isVisible !== undefined) {
    if (typeof isVisible !== 'boolean') return res.status(400).json({message:'isVisible must be a boolean'});
    announcement.isVisible = isVisible;
  }
  if (isHighlighted !== undefined) {
    if (typeof isHighlighted !== 'boolean') return res.status(400).json({message:'isHighlighted must be a boolean'});
    announcement.isHighlighted = isHighlighted;
  }
  await announcement.save();
  res.json(await announcement.populate('courseId','courseName'));
}));
router.delete('/announcements/:id', asyncHandler(async (req,res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({message:'Announcement not found'});
  const announcement = await Announcement.findByIdAndDelete(req.params.id);
  if (!announcement) return res.status(404).json({message:'Announcement not found'});
  res.json({ok:true});
}));
router.patch('/students/:id/status', asyncHandler(async (req,res) => {
  const { status, courseId, coursePartId, coursePartIds } = req.body;
  if (!['approved','rejected','blocked','pending'].includes(status)) return res.status(400).json({message:'Invalid status'});
  const setUpdates = { status };
  const addToSet = {};
  let validatedPartIds;
  if (courseId !== undefined) {
    if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({message:'Invalid course'});
    const course = await Course.findById(courseId);
    if (!course) return res.status(400).json({message:'Invalid course'});
    setUpdates.selectedCourse = course._id;
    if (status === 'approved' && course.parts.length && !coursePartId) {
      return res.status(400).json({message:'Select a course part before approval'});
    }
    if (Array.isArray(coursePartIds)) {
      validatedPartIds=[];
      for (const id of coursePartIds) {
        const part = course.parts.id(id);
        if (!part) return res.status(400).json({message:'Invalid course part'});
        if (!validatedPartIds.some((selectedId) => String(selectedId) === String(part._id))) {
          validatedPartIds.push(part._id);
        }
      }
      setUpdates.selectedCourseParts=validatedPartIds;
    }
    if (coursePartId) {
      const part = course.parts.id(coursePartId);
      if (!part) return res.status(400).json({message:'Invalid course part'});
      setUpdates.selectedCoursePart = part._id;
      if (validatedPartIds) {
        if (!validatedPartIds.some((selectedId) => String(selectedId) === String(part._id))) {
          validatedPartIds.push(part._id);
        }
        setUpdates.selectedCourseParts = validatedPartIds;
      } else {
        addToSet.selectedCourseParts = part._id;
      }
    } else {
      setUpdates.selectedCoursePart = null;
    }
  } else if (status === 'approved') {
    const current = await User.findById(req.params.id);
    if (!current?.selectedCourse) return res.status(400).json({message:'Select a course before approval'});
    const currentCourse = await Course.findById(current.selectedCourse);
    if (currentCourse?.parts?.length && !current.selectedCoursePart) {
      return res.status(400).json({message:'Select a course part before approval'});
    }
    if (current.selectedCoursePart && !current.selectedCourseParts?.length) {
      addToSet.selectedCourseParts = current.selectedCoursePart;
      setUpdates.selectedCoursePart = current.selectedCoursePart;
    }
  }
  const update = { $set: setUpdates };
  if (Object.keys(addToSet).length) update.$addToSet = addToSet;
  const user = await User.findByIdAndUpdate(req.params.id,update,{new:true}).populate('selectedCourse','courseName parts');
  if (!user) return res.status(404).json({message:'Student not found'});
  if (status !== 'approved') await Session.deleteMany({userId:user._id});
  res.json(user);
}));
router.delete('/students/:id', asyncHandler(async (req,res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({message:'Student not found'});
  }
  const student = await User.findOneAndDelete({ _id: req.params.id, role: 'student' });
  if (!student) return res.status(404).json({message:'Student not found'});
  await Session.deleteMany({ userId: student._id });
  res.json({ok:true});
}));
router.patch('/students/:id/course', asyncHandler(async(req,res)=>{
  const {courseId,coursePartId=null,coursePartIds}=req.body;
  const course=await Course.findById(courseId);
  if(!course)return res.status(400).json({message:'Invalid course'});
  const student=await User.findById(req.params.id);
  if(!student)return res.status(404).json({message:'Student not found'});
  const courseChanged=!student.selectedCourse||String(student.selectedCourse)!==String(course._id);
  let selectedCoursePart=null;
  let selectedCourseParts=[];
  if(Array.isArray(coursePartIds)){
    for(const id of coursePartIds){
      const part=course.parts.id(id);
      if(!part)return res.status(400).json({message:'Invalid course part'});
      if(!selectedCourseParts.some(selectedId=>String(selectedId)===String(part._id)))selectedCourseParts.push(part._id);
    }
  }else if(!courseChanged&&(student.selectedCourseParts?.length||student.selectedCoursePart)){
    selectedCourseParts=[...(student.selectedCourseParts||[])];
    if(student.selectedCoursePart&&!selectedCourseParts.some(id=>String(id)===String(student.selectedCoursePart))){
      selectedCourseParts.push(student.selectedCoursePart);
    }
  }
  if(coursePartId){
    const part=course.parts.id(coursePartId);
    if(!part)return res.status(400).json({message:'Invalid course part'});
    selectedCoursePart=part._id;
    if(!selectedCourseParts.some(id=>String(id)===String(part._id)))selectedCourseParts.push(part._id);
  }
  const user=await User.findByIdAndUpdate(req.params.id,{
    selectedCourse:course._id,
    selectedCoursePart,
    selectedCourseParts
  },{new:true}).populate('selectedCourse','courseName parts');
  if(!user)return res.status(404).json({message:'Student not found'});
  res.json(user);
}));
router.post('/courses', asyncHandler(async (req,res) => {
  const courseName = typeof req.body?.courseName === 'string' ? req.body.courseName.trim() : '';
  const { description } = req.body || {};
  if (!courseName) return res.status(400).json({message:'Course name required'});
  try {
    res.status(201).json(await Course.create({courseName,description}));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({message:'Course name already exists'});
    throw error;
  }
}));
router.patch('/courses/:id', asyncHandler(async(req,res)=>{
  const {courseName,description}=req.body;
  if(!courseName?.trim())return res.status(400).json({message:'Course name required'});
  try { const c=await Course.findByIdAndUpdate(req.params.id,{courseName:courseName.trim(),description},{new:true}); if(!c)return res.status(404).json({message:'Course not found'});res.json(c); }
  catch(e){if(e.code===11000)return res.status(409).json({message:'Course name already exists'});throw e;}
}));
router.post('/courses/:id/parts', asyncHandler(async(req,res)=>{
  const name=typeof req.body?.name==='string'?req.body.name.trim(): '';
  if(!name||name.length>100)return res.status(400).json({message:'Part name is required (max 100 characters)'});
  const course=await Course.findById(req.params.id);
  if(!course)return res.status(404).json({message:'Course not found'});
  if(course.parts.some(part=>part.name.toLowerCase()===name.toLowerCase())){
    return res.status(409).json({message:'This part already exists in the course'});
  }
  course.parts.push({name});
  await course.save();
  res.status(201).json(course);
}));
router.patch('/courses/:id/parts/:partId', asyncHandler(async(req,res)=>{
  const name=typeof req.body?.name==='string'?req.body.name.trim(): '';
  if(!name||name.length>100)return res.status(400).json({message:'Part name is required (max 100 characters)'});
  const course=await Course.findById(req.params.id);
  if(!course)return res.status(404).json({message:'Course not found'});
  const part=course.parts.id(req.params.partId);
  if(!part)return res.status(404).json({message:'Course part not found'});
  if(course.parts.some(item=>String(item._id)!==String(part._id)&&item.name.toLowerCase()===name.toLowerCase())){
    return res.status(409).json({message:'This part already exists in the course'});
  }
  part.name=name;
  await course.save();
  res.json(course);
}));
router.delete('/courses/:id/parts/:partId', asyncHandler(async(req,res)=>{
  const course=await Course.findById(req.params.id);
  if(!course)return res.status(404).json({message:'Course not found'});
  const part=course.parts.id(req.params.partId);
  if(!part)return res.status(404).json({message:'Course part not found'});
  const [students,notes,videos]=await Promise.all([
    User.countDocuments({$or:[{selectedCoursePart:part._id},{selectedCourseParts:part._id}]}),
    Note.countDocuments({coursePartId:part._id}),
    Video.countDocuments({coursePartId:part._id})
  ]);
  if(students||notes||videos)return res.status(409).json({message:`Part cannot be deleted: ${students} student(s), ${notes} note(s), and ${videos} video(s) linked.`});
  course.parts.pull(part._id);
  await course.save();
  res.json(course);
}));
router.delete('/courses/:id',asyncHandler(async(req,res)=>{
  const course=await Course.findById(req.params.id);if(!course)return res.status(404).json({message:'Course not found'});
  const [students,notes,videos]=await Promise.all([User.countDocuments({selectedCourse:course._id}),Note.countDocuments({courseId:course._id}),Video.countDocuments({courseId:course._id})]);
  if(students||notes||videos)return res.status(409).json({message:`Course cannot be deleted: ${students} student(s), ${notes} note(s), and ${videos} video(s) linked. Reassign/remove these first.`});
  await course.deleteOne();res.json({ok:true});
}));
router.post('/notes', upload.single('pdf'), asyncHandler(async (req,res) => {
  if (!req.file) return res.status(400).json({message:'PDF required (max 25MB)'});
  const { title, courseId, coursePartId } = req.body;
  const course = await Course.findById(courseId);
  if (!title || !course) return res.status(400).json({message:'Title and valid course required'});
  let coursePart = null;
  if (coursePartId) {
    coursePart = course.parts.id(coursePartId);
    if (!coursePart) return res.status(400).json({message:'Invalid course part'});
  }
  const storageName = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
  const fileId = await storePdf(req.file.buffer, storageName, { originalName: req.file.originalname });
  let note;
  try {
    note = await Note.create({title,courseId,coursePartId:coursePart?._id || null,storageName,fileId,originalName:req.file.originalname,uploadedBy:req.user._id});
  } catch (error) {
    await deletePdf(fileId);
    throw error;
  }
  res.status(201).json(note);
}));
router.patch('/notes/:id',upload.single('pdf'),asyncHandler(async(req,res)=>{
  const note=await Note.findById(req.params.id);if(!note)return res.status(404).json({message:'Note not found'});
  const {title,courseId,coursePartId}=req.body;const course=await Course.findById(courseId);
  if(!title?.trim()||!course)return res.status(400).json({message:'Title and valid course required'});
  let coursePart=null;
  if(coursePartId){
    coursePart=course.parts.id(coursePartId);
    if(!coursePart)return res.status(400).json({message:'Invalid course part'});
  }
  note.title=title.trim();note.courseId=course._id;note.coursePartId=coursePart?._id||null;
  let newFileId;
  const previousFileId=note.fileId;
  if(req.file){
    note.storageName=`${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
    note.originalName=req.file.originalname;
    newFileId=await storePdf(req.file.buffer,note.storageName,{originalName:req.file.originalname});
    note.fileId=newFileId;
  }
  try {
    await note.save();
  } catch (error) {
    if (newFileId) await deletePdf(newFileId);
    throw error;
  }
  if(newFileId && previousFileId) await deletePdf(previousFileId);
  res.json(note);
}));
router.delete('/notes/:id', asyncHandler(async (req,res) => {
  const note = await Note.findById(req.params.id);
  if (!note) return res.status(404).json({message:'Note not found'});
  if (note.fileId) await deletePdf(note.fileId);
  await note.deleteOne();
  res.json({ok:true});
}));
router.get('/sessions', asyncHandler(async(_,res)=>res.json(await Session.find({expiresAt:{$gt:new Date()}}).populate('userId','name email status').select('userId deviceId lastActive expiresAt'))));
router.delete('/sessions/:userId',asyncHandler(async(req,res)=>{await Session.deleteMany({userId:req.params.userId});res.json({ok:true});}));
router.post('/notes/:id/unpublish',asyncHandler(async(req,res)=>{const n=await Note.findByIdAndUpdate(req.params.id,{isPublished:false},{new:true});if(!n)return res.status(404).json({message:'Not found'});res.json(n);}));
export default router;
