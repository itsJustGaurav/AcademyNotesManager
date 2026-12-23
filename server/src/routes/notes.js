import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import Note from '../models/Note.js';
import { requireAuth, requireApproved } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';
import { hasCourseContentAccess } from '../middleware/courseContentAccess.js';
import { getPdfBucket } from '../storage/pdfStorage.js';

const router = Router();
const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'private_uploads');
router.use(requireAuth, requireApproved);

async function findAuthorizedNote(req,res) {
  const note = await Note.findById(req.params.id);
  if (!note || !note.isPublished) { res.status(404).json({message:'Note unavailable'}); return null; }
  if (req.user.role !== 'admin' && String(note.courseId) !== String(req.user.selectedCourse)) {
    res.status(403).json({message:'Course access denied'}); return null;
  }
  if (!(await hasCourseContentAccess(req.user, 'notes'))) {
    res.status(404).json({message:'Note unavailable'}); return null;
  }
  const authorizedPartIds = [
    ...(req.user.selectedCourseParts || []).map((id) => String(id)),
    ...(req.user.selectedCoursePart ? [String(req.user.selectedCoursePart)] : [])
  ];
  if (req.user.role !== 'admin' && note.coursePartId &&
      !authorizedPartIds.includes(String(note.coursePartId))) {
    res.status(403).json({message:'Course part access denied'}); return null;
  }
  if (note.fileId) return {note,fileId:note.fileId};
  const filepath = path.join(uploadDir,note.storageName);
  if (!fs.existsSync(filepath)) { res.status(404).json({message:'File unavailable'}); return null; }
  return {note,filepath};
}
router.get('/', asyncHandler(async (req,res) => {
  if (req.user.role === 'admin') {
    const notes = await Note.find({isPublished:true}).populate('courseId','courseName parts');
    return res.json(notes.sort((a,b) => a.title.localeCompare(b.title, undefined, { numeric:true, sensitivity:'base' })));
  }
  if (!req.user.selectedCourse) return res.json([]);
  if (!(await hasCourseContentAccess(req.user, 'notes'))) return res.json([]);
  const filters = {
    courseId: req.user.selectedCourse,
    isPublished: true,
  };
  const partIds = [
    ...(req.user.selectedCourseParts || []),
    ...(req.user.selectedCoursePart ? [req.user.selectedCoursePart] : [])
  ];
  if (partIds.length) {
    filters.$or = [
      { coursePartId: { $in: partIds } },
      { coursePartId: null },
    ];
  } else {
    filters.coursePartId = null;
  }
  const notes = await Note.find(filters).populate('courseId','courseName parts').select('title courseId coursePartId createdAt');
  res.json(notes.sort((a,b) => a.title.localeCompare(b.title, undefined, { numeric:true, sensitivity:'base' })));
}));
// Return document bytes only after every authorization check. Client renders page-by-page in PDF.js.
// This still cannot prevent screenshots or copying from a capable user.
router.get('/:id/content', asyncHandler(async (req,res) => {
  const result=await findAuthorizedNote(req,res); if(!result) return;
  res.setHeader('Content-Type','application/pdf');
  res.setHeader('Content-Disposition','inline');
  res.setHeader('Cache-Control','no-store, private, max-age=0');
  res.setHeader('Pragma','no-cache');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if (result.fileId) {
    const downloadStream = getPdfBucket().openDownloadStream(result.fileId);
    downloadStream.once('error', (error) => {
      if (!res.headersSent) res.status(404).json({message:'File unavailable'});
      else res.destroy(error);
    });
    downloadStream.pipe(res);
    return;
  }
  res.sendFile(result.filepath);
}));
router.get('/:id/watermark', asyncHandler(async (req,res) => {
  const result=await findAuthorizedNote(req,res); if(!result) return;
  res.setHeader('Cache-Control','no-store');
  res.json({name:req.user.name,email:req.user.email});
}));
export default router;
