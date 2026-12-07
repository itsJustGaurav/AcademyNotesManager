import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import Note from '../models/Note.js';
import Session from '../models/Session.js';
import Announcement from '../models/Announcement.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { deletePdf, storePdf } from '../storage/pdfStorage.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits:{ fileSize: 25*1024*1024 }, fileFilter: (_,f,cb) => cb(null, f.mimetype === 'application/pdf' && path.extname(f.originalname).toLowerCase()==='.pdf') });
router.use(requireAuth, requireAdmin);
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
  const [students,notes]=await Promise.all([
    User.countDocuments({selectedCoursePart:part._id}),
    Note.countDocuments({coursePartId:part._id})
  ]);
  if(students||notes)return res.status(409).json({message:`Part cannot be deleted: ${students} student(s) and ${notes} note(s) linked.`});
  course.parts.pull(part._id);
  await course.save();
  res.json(course);
}));
router.delete('/courses/:id',asyncHandler(async(req,res)=>{
  const course=await Course.findById(req.params.id);if(!course)return res.status(404).json({message:'Course not found'});
  const [students,notes]=await Promise.all([User.countDocuments({selectedCourse:course._id}),Note.countDocuments({courseId:course._id})]);
  if(students||notes)return res.status(409).json({message:`Course cannot be deleted: ${students} student(s) and ${notes} note(s) linked. Reassign/remove these first.`});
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
