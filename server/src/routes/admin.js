import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import Note from '../models/Note.js';
import Session from '../models/Session.js';
import Announcement from '../models/Announcement.js';
import Video from '../models/Video.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { deletePdf, storePdf } from '../storage/pdfStorage.js';
import {
  assembleVideoChunks,
  deleteVideoFiles,
  ensureVideoStorage,
  videoUploadDir,
} from '../storage/videoStorage.js';
import { scheduleVideoProcessing } from '../storage/videoProcessing.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits:{ fileSize: 25*1024*1024 }, fileFilter: (_,f,cb) => cb(null, f.mimetype === 'application/pdf' && path.extname(f.originalname).toLowerCase()==='.pdf') });
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => {
      try { ensureVideoStorage(); cb(null, videoUploadDir); }
      catch (error) { cb(error); }
    },
    filename: (_, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const allowedMimeTypes = [
      'video/mp4',
      'video/x-matroska',
      'video/quicktime',
      'video/x-msvideo',
      'video/webm',
      'application/octet-stream',
    ];
    const allowedExtensions = ['.mp4', '.mkv', '.mov', '.avi', '.webm'];
    const hasAllowedExtension = allowedExtensions.includes(
      path.extname(file.originalname).toLowerCase(),
    );
    if (allowedMimeTypes.includes(file.mimetype) && hasAllowedExtension) {
      cb(null, true);
    } else {
      cb(new Error('Upload a supported video file'));
    }
  },
});

const videoChunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
});
const VIDEO_CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_VIDEO_SIZE = 5 * 1024 * 1024 * 1024;
const MAX_VIDEO_CHUNKS = Math.ceil(MAX_VIDEO_SIZE / VIDEO_CHUNK_SIZE);
const videoChunkRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 4000,
  keyGenerator: (req) =>
    `${req.user._id.toString()}:${req.query.uploadId || 'missing'}`,
});

function getVideoChunkDir(uploadId) {
  return path.join(videoUploadDir, '.chunks', uploadId);
}

router.use(requireAuth, requireAdmin);
router.get('/students', asyncHandler(async (_,res) => res.json(await User.find({ role:'student' }).populate('selectedCourse','courseName parts').sort({createdAt:-1}))));
router.get('/announcements', asyncHandler(async (_,res) => res.json(await Announcement.find().populate('courseId','courseName').sort({createdAt:-1}))));
router.get('/videos/progress', (req, res) => {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  const sendProgress = async () => {
    if (closed) return;
    try {
      const videos = await Video.find({})
        .populate('courseId', 'courseName parts')
        .select('title courseId coursePartId status processingProgress processingStage errorMessage isPublished createdAt');
      res.write(`data: ${JSON.stringify(videos)}\n\n`);
    } catch (error) {
      if (!closed) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: 'Unable to read video progress' })}\n\n`);
      }
    }
  };

  void sendProgress();
  const interval = setInterval(sendProgress, 500);
  req.on('close', () => {
    closed = true;
    clearInterval(interval);
  });
});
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
  const student = await User.findById(req.params.id);
  if (!student || student.role !== 'student') return res.status(404).json({message:'Student not found'});
  const setUpdates = { status };
  const addToSet = {};
  let validatedPartIds;
  let courseChanged = false;
  if (courseId !== undefined) {
    if (!mongoose.isValidObjectId(courseId)) return res.status(400).json({message:'Invalid course'});
    const course = await Course.findById(courseId);
    if (!course) return res.status(400).json({message:'Invalid course'});
    courseChanged = String(student.selectedCourse || '') !== String(course._id);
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
    if (!student.selectedCourse) return res.status(400).json({message:'Select a course before approval'});
    const currentCourse = await Course.findById(student.selectedCourse);
    if (currentCourse?.parts?.length && !student.selectedCoursePart) {
      return res.status(400).json({message:'Select a course part before approval'});
    }
    if (student.selectedCoursePart && !student.selectedCourseParts?.length) {
      addToSet.selectedCourseParts = student.selectedCoursePart;
      setUpdates.selectedCoursePart = student.selectedCoursePart;
    }
  }
  if (status === 'approved' && (student.status !== 'approved' || courseChanged || !student.courseAccessStartedAt)) {
    setUpdates.courseAccessStartedAt = new Date();
  } else if (courseChanged) {
    setUpdates.courseAccessStartedAt = null;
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
  const updates={
    selectedCourse:course._id,
    selectedCoursePart,
    selectedCourseParts
  };
  if(courseChanged)updates.courseAccessStartedAt=student.status==='approved'?new Date():null;
  else if(student.status==='approved'&&!student.courseAccessStartedAt)updates.courseAccessStartedAt=new Date();
  const user=await User.findByIdAndUpdate(req.params.id,updates,{new:true}).populate('selectedCourse','courseName parts');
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
  const {
    courseName,
    description,
    durationDays,
    hideContentAfterDuration,
    notesDurationDays,
    hideNotesAfterDuration,
    videosDurationDays,
    hideVideosAfterDuration,
  } = req.body;
  if(!courseName?.trim())return res.status(400).json({message:'Course name required'});
  const updates={courseName:courseName.trim(),description};
  const durationFields = ['durationDays', 'notesDurationDays', 'videosDurationDays'];
  for (const field of durationFields) {
    if (Object.hasOwn(req.body, field)) {
      const value = req.body[field];
      if (value !== null && (!Number.isInteger(value) || value < 1)) {
        return res.status(400).json({message:'Course durations must be positive whole numbers of days'});
      }
      updates[field] = value;
    }
  }
  const hideFields = ['hideContentAfterDuration', 'hideNotesAfterDuration', 'hideVideosAfterDuration'];
  for (const field of hideFields) {
    if (Object.hasOwn(req.body, field)) {
      if (typeof req.body[field] !== 'boolean') {
        return res.status(400).json({message:'Hide-after-duration settings must be boolean'});
      }
      updates[field] = req.body[field];
    }
  }
  const existingCourse=await Course.findById(req.params.id);
  if(!existingCourse)return res.status(404).json({message:'Course not found'});

  const hasDedicatedSettings = [
    'notesDurationDays',
    'hideNotesAfterDuration',
    'videosDurationDays',
    'hideVideosAfterDuration',
  ].some((field) => Object.hasOwn(req.body, field));
  const hasLegacySettings = ['durationDays', 'hideContentAfterDuration']
    .some((field) => Object.hasOwn(req.body, field));
  if (hasLegacySettings && !hasDedicatedSettings) {
    const legacyDuration = updates.durationDays === undefined ? existingCourse.durationDays : updates.durationDays;
    const legacyHide = updates.hideContentAfterDuration === undefined
      ? existingCourse.hideContentAfterDuration
      : updates.hideContentAfterDuration;
    updates.notesDurationDays = legacyDuration;
    updates.hideNotesAfterDuration = legacyHide;
    updates.videosDurationDays = legacyDuration;
    updates.hideVideosAfterDuration = legacyHide;
  }

  const effectiveSettings = [
    {
      duration: updates.notesDurationDays !== undefined
        ? updates.notesDurationDays
        : existingCourse.notesDurationDays ?? existingCourse.durationDays,
      hide: updates.hideNotesAfterDuration !== undefined
        ? updates.hideNotesAfterDuration
        : existingCourse.hideNotesAfterDuration ?? existingCourse.hideContentAfterDuration,
    },
    {
      duration: updates.videosDurationDays !== undefined
        ? updates.videosDurationDays
        : existingCourse.videosDurationDays ?? existingCourse.durationDays,
      hide: updates.hideVideosAfterDuration !== undefined
        ? updates.hideVideosAfterDuration
        : existingCourse.hideVideosAfterDuration ?? existingCourse.hideContentAfterDuration,
    },
  ];
  if (effectiveSettings.some(({hide, duration}) => hide && (!Number.isInteger(duration) || duration < 1))) {
    return res.status(400).json({message:'Set a positive duration before enabling hide-after-duration'});
  }
  try {
    const c=await Course.findByIdAndUpdate(req.params.id,updates,{new:true,runValidators:true});
    if(!c)return res.status(404).json({message:'Course not found'});
    if((c.hideNotesAfterDuration ?? c.hideContentAfterDuration) ||
       (c.hideVideosAfterDuration ?? c.hideContentAfterDuration)){
      await User.updateMany(
        {role:'student',status:'approved',selectedCourse:c._id,$or:[{courseAccessStartedAt:null},{courseAccessStartedAt:{$exists:false}}]},
        {$set:{courseAccessStartedAt:new Date()}},
      );
    }
    res.json(c);
  }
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
    User.countDocuments({selectedCoursePart:part._id}),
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
  const [students,notes,videos]=await Promise.all([
    User.countDocuments({selectedCourse:course._id}),
    Note.countDocuments({courseId:course._id}),
    Video.countDocuments({courseId:course._id})
  ]);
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
router.post('/videos/chunks', videoChunkRateLimit, videoChunkUpload.single('chunk'), asyncHandler(async (req, res) => {
  const { uploadId, chunkIndex, chunkCount } = req.body;
  if (!/^[a-zA-Z0-9-]{36}$/.test(uploadId || '') ||
      !/^\d+$/.test(chunkIndex || '') ||
      !/^\d+$/.test(chunkCount || '') ||
      !req.file) {
    return res.status(400).json({ message: 'Invalid video chunk' });
  }

  const index = Number(chunkIndex);
  const count = Number(chunkCount);
  if (index < 0 || index >= count || count < 1 || count > MAX_VIDEO_CHUNKS) {
    return res.status(400).json({ message: 'Invalid video chunk range' });
  }

  const chunkDir = getVideoChunkDir(uploadId);
  await fs.promises.mkdir(chunkDir, { recursive: true });
  await fs.promises.writeFile(
    path.join(chunkDir, String(index).padStart(6, '0')),
    req.file.buffer,
  );
  res.json({ ok: true, chunkIndex: index });
}));

router.post('/videos/complete', asyncHandler(async (req, res) => {
  const { uploadId, chunkCount, title, courseId, coursePartId, fileName } = req.body;
  if (!/^[a-zA-Z0-9-]{36}$/.test(uploadId || '') ||
      !Number.isInteger(chunkCount) ||
      chunkCount < 1 ||
      chunkCount > MAX_VIDEO_CHUNKS) {
    return res.status(400).json({ message: 'Invalid completed upload' });
  }

  if (!mongoose.isValidObjectId(courseId)) {
    return res.status(400).json({ message: 'Valid course required' });
  }

  const course = await Course.findById(courseId);
  if (!title?.trim() || title.trim().length > 180 || !course) {
    return res.status(400).json({ message: 'Title and valid course required' });
  }

  let coursePart = null;
  if (coursePartId) {
    if (!mongoose.isValidObjectId(coursePartId)) {
      return res.status(400).json({ message: 'Invalid course part' });
    }
    coursePart = course.parts.id(coursePartId);
    if (!coursePart) {
      return res.status(400).json({ message: 'Invalid course part' });
    }
  }

  const chunkDir = getVideoChunkDir(uploadId);
  try {
    await fs.promises.access(chunkDir);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.status(400).json({ message: 'Uploaded chunks not found' });
    }
    throw error;
  }

  let totalBytes = 0;
  for (let index = 0; index < chunkCount; index += 1) {
    const chunkPath = path.join(chunkDir, String(index).padStart(6, '0'));
    let chunkStats;
    try {
      chunkStats = await fs.promises.stat(chunkPath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(400).json({ message: `Missing video chunk ${index + 1}` });
      }
      throw error;
    }
    if (!chunkStats.isFile() || chunkStats.size < 1 || chunkStats.size > VIDEO_CHUNK_SIZE) {
      return res.status(400).json({ message: `Invalid video chunk ${index + 1}` });
    }
    totalBytes += chunkStats.size;
    if (totalBytes > MAX_VIDEO_SIZE) {
      return res.status(413).json({ message: 'Video must be 5 GB or smaller' });
    }
  }

  ensureVideoStorage();
  const extension = path.extname(fileName || '').toLowerCase();
  if (!['.mp4', '.mkv', '.mov', '.avi', '.webm'].includes(extension)) {
    await fs.promises.rm(chunkDir, { recursive: true, force: true });
    return res.status(400).json({ message: 'Upload a supported video file' });
  }

  const storageName = `${crypto.randomUUID()}${extension}`;
  const destination = path.join(videoUploadDir, storageName);
  try {
    await assembleVideoChunks(chunkDir, destination, chunkCount);
  } catch (error) {
    await fs.promises.rm(destination, { force: true });
    console.error('[video complete] Failed to assemble uploaded chunks', {
      uploadId,
      storageName,
      error: error.message,
    });
    const assemblyError = new Error('Unable to store the uploaded video');
    assemblyError.status = 500;
    assemblyError.expose = true;
    throw assemblyError;
  } finally {
    await fs.promises.rm(chunkDir, { recursive: true, force: true });
  }

  let video;
  try {
    video = await Video.create({
      title: title.trim(),
      courseId,
      coursePartId: coursePart?._id || null,
      storageName,
      originalName: fileName,
      uploadedBy: req.user._id,
      status: 'processing',
    });
  } catch (error) {
    await fs.promises.rm(destination, { force: true });
    console.error('[video complete] Failed to create video record', {
      uploadId,
      storageName,
      error: error.message,
    });
    throw error;
  }
  res.status(202).json(video);
  scheduleVideoProcessing(video);
}));

router.post('/videos', videoUpload.single('video'), asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Video required' });
  const { title, courseId, coursePartId } = req.body;
  const course = await Course.findById(courseId);
  if (!title?.trim() || !course) {
    deleteVideoFiles(req.file.filename);
    return res.status(400).json({ message: 'Title and valid course required' });
  }
  let coursePart = null;
  if (coursePartId) {
    coursePart = course.parts.id(coursePartId);
    if (!coursePart) {
      deleteVideoFiles(req.file.filename);
      return res.status(400).json({ message: 'Invalid course part' });
    }
  }
  const video = await Video.create({
    title: title.trim(),
    courseId,
    coursePartId: coursePart?._id || null,
    storageName: req.file.filename,
    originalName: req.file.originalname,
    uploadedBy: req.user._id,
    status: 'processing',
  });
  res.status(202).json(video);
  scheduleVideoProcessing(video);
}));
router.patch('/videos/:id', asyncHandler(async (req, res) => {
  const video = await Video.findById(req.params.id);
  if (!video) return res.status(404).json({ message: 'Video not found' });
  const { title, courseId, coursePartId, isPublished } = req.body;
  if (title !== undefined) {
    if (!title.trim()) return res.status(400).json({ message: 'Title required' });
    video.title = title.trim();
  }
  if (courseId !== undefined) {
    const course = await Course.findById(courseId);
    if (!course) return res.status(400).json({ message: 'Invalid course' });
    video.courseId = course._id;
  }
  if (coursePartId !== undefined) {
    const course = await Course.findById(video.courseId);
    if (coursePartId) {
      const part = course?.parts.id(coursePartId);
      if (!part) return res.status(400).json({ message: 'Invalid course part' });
      video.coursePartId = part._id;
    } else {
      video.coursePartId = null;
    }
  }
  if (isPublished !== undefined) video.isPublished = Boolean(isPublished);
  await video.save();
  res.json(video);
}));
router.post('/videos/:id/retry', asyncHandler(async (req, res) => {
  const video = await Video.findById(req.params.id);
  if (!video) return res.status(404).json({ message: 'Video not found' });
  if (video.status === 'processing') {
    return res.status(409).json({ message: 'Video is already processing' });
  }

  const source = path.join(videoUploadDir, video.storageName);
  if (!fs.existsSync(source)) {
    return res.status(409).json({ message: 'Source video file is missing' });
  }

  await Video.updateOne(
    { _id: video._id },
    {
      $set: {
        status: 'processing',
        processingProgress: 0,
        processingStage: 'Starting video processing',
        errorMessage: null,
      },
    },
  );
  video.status = 'processing';
  video.errorMessage = null;
  video.processingProgress = 0;
  video.processingStage = 'Starting video processing';
  res.status(202).json(video);
  scheduleVideoProcessing(video, { force: true });
}));
router.delete('/videos/:id', asyncHandler(async (req, res) => {
  const video = await Video.findById(req.params.id);
  if (!video) return res.status(404).json({ message: 'Video not found' });
  deleteVideoFiles(video.storageName);
  await video.deleteOne();
  res.json({ ok: true });
}));
export default router;
